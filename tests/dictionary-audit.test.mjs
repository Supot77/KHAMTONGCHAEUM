import test from 'node:test';
import assert from 'node:assert/strict';
import { auditDictionaryRows, summarizeAudit } from '../lib/dictionary-audit.ts';
import { ANALYSIS_POLICY } from '../lib/word-analysis.ts';

const row = (word, analysisObj, overrides = {}) => ({
  word,
  analysis: typeof analysisObj === 'string' ? analysisObj : JSON.stringify(analysisObj),
  source: 'model',
  model: 'gemini-3.5-flash-lite',
  policy: ANALYSIS_POLICY,
  updated_at: 1000,
  ...overrides,
});

const noun = (syllables, extra = {}) => ({
  syllables,
  category: 'noun',
  nounType: 'common',
  reason: 'ทดสอบ',
  suggestions: [],
  titleContext: '',
  ...extra,
});

test('auditDictionaryRows flags broken/stale rows and computes safe local repairs', async () => {
  const rows = [
    // Valid baseline + protected player entry
    row('แมว', noun(['แมว'])),
    row('ทัพพี', noun(['ทัพ', 'พี'])),
    row('ภาพยนตร์', noun(['ภาพ', 'ยนตร์']), { source: 'players', model: 'players-editor' }),
    // Repairable via local-rules (English loanword + color rule)
    row('BUS', noun(['BUS'])),
    row('แดง', noun(['แดง']), { policy: 'old-policy' }),
    // Repairable via local-translit (untransliterated mixed English)
    row('กาแฟ Latte', noun(['กา', 'แฟ', 'Latte'])),
    // Repairable via local-aligner (invalid phonetic syllables in legacy DB or missing echo/implicit-a)
    row('วิทยาศาสตร์', noun(['วิท', 'ทะ', 'ยา', 'ศาสตร์'])),
    row('ศาสนา', noun(['ศาส', 'นา'])),
    row('กล้องโทรทรรศน์', noun(['กล้อง', 'โทร', 'ทรรศน์'])),
    // Corrupted JSON requiring model review
    row('คำพัง', '{broken-json'),
  ];

  const audited = await auditDictionaryRows(rows);
  const byWord = Object.fromEntries(audited.map((e) => [e.word, e]));
  const summary = summarizeAudit(audited);

  assert.equal(summary.total, 10);
  assert.deepEqual(byWord['แมว'].issues, []);
  assert.deepEqual(byWord['ทัพพี'].issues, [], 'valid word with พพ must not be flagged as typo');

  // Protected player entry is flagged for visibility but MUST NOT propose auto-repair
  assert.ok(byWord['ภาพยนตร์'].issues.includes('missing_sound_unit_split'));
  assert.equal(byWord['ภาพยนตร์'].repair, null);
  assert.equal(byWord['ภาพยนตร์'].needsModelReview, false);

  // Local repairs
  assert.equal(byWord['BUS'].repair?.source, 'local-rules');
  assert.deepEqual(byWord['BUS'].repair?.after.syllables, ['บัส']);

  assert.ok(byWord['แดง'].issues.includes('color_rule_mismatch'));
  assert.equal(byWord['แดง'].repair?.after.category, 'adjective');

  assert.equal(byWord['กาแฟ Latte'].repair?.source, 'local-translit');
  assert.deepEqual(byWord['กาแฟ Latte'].repair?.after.syllables, ['กา', 'แฟ', 'ลา', 'เต้']);

  assert.equal(byWord['วิทยาศาสตร์'].repair?.source, 'local-aligner');
  assert.deepEqual(byWord['วิทยาศาสตร์'].repair?.after.syllables, ['วิท', 'ท', 'ยา', 'ศาสตร์']);

  assert.equal(byWord['ศาสนา'].repair?.source, 'local-aligner');
  assert.deepEqual(byWord['ศาสนา'].repair?.after.syllables, ['ศาส', 'ส', 'นา']);

  assert.equal(byWord['กล้องโทรทรรศน์'].repair?.source, 'local-aligner');
  assert.deepEqual(byWord['กล้องโทรทรรศน์'].repair?.after.syllables, ['กล้อง', 'โท', 'ร', 'ทรรศน์']);

  // Unrepairable broken JSON is marked needsModelReview
  assert.ok(byWord['คำพัง'].issues.includes('invalid_json'));
  assert.equal(byWord['คำพัง'].repair, null);
  assert.equal(byWord['คำพัง'].needsModelReview, true);

  assert.equal(summary.localRepairable, 6);
  assert.equal(summary.needsModelReview, 1);
  assert.equal(summary.protectedPlayers, 1);
});

test('auditDictionaryRows flags suspicious noun typos using BKTree against known dictionary nouns', async () => {
  const audited = await auditDictionaryRows([
    row('มหาสมุทร', noun(['ม', 'หา', 'ส', 'มุทร'])),
    row('มหสมุทร', noun(['มห', 'ส', 'มุทร'])),
  ]);
  const byWord = Object.fromEntries(audited.map((e) => [e.word, e]));
  assert.deepEqual(byWord['มหาสมุทร'].issues, []);
  assert.ok(byWord['มหสมุทร'].issues.includes('possible_typo'));
  assert.deepEqual(byWord['มหสมุทร'].typoSuggestions, ['มหาสมุทร']);
  assert.equal(byWord['มหสมุทร'].needsModelReview, true);
});
