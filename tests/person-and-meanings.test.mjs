import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { createSqlStore } from '../lib/sql-store.ts';
import { RoomService } from '../lib/rooms.ts';
import { parseAnalyses } from '../lib/gemini.ts';
import { dictionaryCommand } from '../lib/dictionary-service.ts';
import {
  ANALYSIS_POLICY,
  validateAnalysis,
  nounDecision,
  isMeaningPrompt,
  meaningOptions,
} from '../lib/word-analysis.ts';

function makeFixture(provider) {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../database/schema.sql', import.meta.url), 'utf8'));
  let now = 10_000;
  const store = createSqlStore(
    async (q, p) => db.prepare(q).all(...p),
    () => now,
    async (work) => {
      db.exec('BEGIN');
      try {
        const v = await work(async (q, p) => db.prepare(q).all(...p));
        db.exec('COMMIT');
        return v;
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    }
  );
  const service = new RoomService(store, provider, () => now);
  const tokens = Array.from({ length: 4 }, () => crypto.randomUUID() + crypto.randomUUID());
  return {
    db,
    store,
    service,
    tokens,
    cmd: (i, action, extra = {}, code) =>
      service.command({ code, token: tokens[i], action, commandId: crypto.randomUUID(), ...extra }),
  };
}

test('validateAnalysis and nounDecision support person names and dual meanings', () => {
  const purePerson = validateAnalysis('สมชาย', {
    syllables: ['สม', 'ชาย'],
    category: 'noun',
    nounType: 'person',
    reason: 'ชื่อบุคคลไทย',
    suggestions: [],
    titleContext: '',
  });
  assert.equal(nounDecision(purePerson), 'accept');
  assert.equal(isMeaningPrompt(purePerson), false);

  const dualValid = validateAnalysis('อาทิตย์', {
    syllables: ['อา', 'ทิตย์'],
    category: 'noun',
    nounType: 'common',
    reason: 'ดวงอาทิตย์ / วันอาทิตย์',
    suggestions: [],
    titleContext: '',
    altMeanings: [{ category: 'noun', nounType: 'person', meaning: 'ชื่อคน / ชื่อเล่นไทย' }],
  });
  assert.equal(nounDecision(dualValid), 'accept');
  assert.equal(isMeaningPrompt(dualValid), false);
  assert.equal(meaningOptions(dualValid).length, 2);

  const dualConflict = validateAnalysis('แดง', {
    syllables: ['แดง'],
    category: 'adjective',
    nounType: 'none',
    reason: 'สีแดงต้องมีคำว่าสีนำหน้า',
    suggestions: ['สีแดง'],
    titleContext: '',
    altMeanings: [{ category: 'noun', nounType: 'person', meaning: 'ชื่อคน / ชื่อเล่นไทย' }],
  });
  assert.equal(isMeaningPrompt(dualConflict), true);
  assert.equal(nounDecision(dualConflict), 'review');

  // Exceeding 2 altMeanings fails validation
  assert.throws(() =>
    validateAnalysis('แดง', {
      syllables: ['แดง'],
      category: 'adjective',
      nounType: 'none',
      reason: 'สี',
      suggestions: [],
      titleContext: '',
      altMeanings: [
        { category: 'noun', nounType: 'person', meaning: '1' },
        { category: 'noun', nounType: 'common', meaning: '2' },
        { category: 'noun', nounType: 'proper', meaning: '3' },
      ],
    })
  );
});

test('parseAnalyses keeps valid person/altMeanings and ignores malformed optional alt', () => {
  const parsed = parseAnalyses(['แดง', 'ลิซ่า'], {
    items: [
      {
        word: 'แดง',
        reading: ['แดง'],
        syllables: ['แดง'],
        category: 'adjective',
        nounType: 'none',
        reason: 'สีแดง',
        suggestions: ['สีแดง'],
        titleContext: '',
        misspelled: false,
        altMeanings: [
          { category: 'noun', nounType: 'person', meaning: 'ชื่อคนไทย', titleContext: '' },
          { category: 'noun', nounType: 'song', meaning: 'เพลง', titleContext: '' }, // missing required titleContext -> skipped safely
        ],
      },
      {
        word: 'ลิซ่า',
        reading: ['ลิ', 'ซ่า'],
        syllables: ['ลิ', 'ซ่า'],
        category: 'noun',
        nounType: 'person',
        reason: 'ศิลปินชาวไทย',
        suggestions: [],
        titleContext: 'BLACKPINK',
        misspelled: false,
        altMeanings: [],
      },
    ],
  });
  assert.equal(parsed['แดง'].altMeanings?.length, 1);
  assert.equal(parsed['แดง'].altMeanings?.[0].nounType, 'person');
  assert.equal(parsed['ลิซ่า'].nounType, 'person');
  assert.equal(ANALYSIS_POLICY, 'thai-noun-titles-v4-person-multi-sense');
});

test('dual-meaning word in DB asks owner, accepts person choice without overwriting DB, and rejects non-noun choice', async () => {
  const provider = {
    configured: false,
    model: 'test',
    analyze: async () => ({}),
    reviewAnalysis: async () => ({}),
    judgeConnection: async () => ({ connected: true, reason: 'ok' }),
    segment: async () => ({}),
  };
  const f = makeFixture(provider);
  await f.store.saveAnalyses('test', {
    ทะเล: {
      syllables: ['ทะ', 'เล'],
      category: 'noun',
      nounType: 'common',
      reason: 'คำนาม',
      suggestions: [],
      titleContext: '',
    },
    แดง: {
      syllables: ['แดง'],
      category: 'adjective',
      nounType: 'none',
      reason: 'สีแดงต้องมีคำว่าสีนำหน้า',
      suggestions: ['สีแดง'],
      titleContext: '',
      altMeanings: [{ category: 'noun', nounType: 'person', meaning: 'ชื่อคน / ชื่อเล่นไทย' }],
    },
  });

  const created = await f.cmd(0, 'create', { mode: 'online', name: 'เอ', seconds: 30, randomStarter: false });
  const code = created.code;
  await f.cmd(1, 'join', { name: 'บี' }, code);
  await f.cmd(2, 'join', { name: 'ซี' }, code);
  let state = await f.cmd(0, 'start', { manual: false }, code);
  state = await f.cmd(0, 'submit', { text: 'แดง', turn: state.turnNumber }, code);
  assert.equal(state.status, 'playing');
  assert.equal(state.meaningPrompts.length, 1);
  const wordId = state.meaningPrompts[0].id;

  // Non-owner cannot answer meaning prompt
  await assert.rejects(() => f.cmd(1, 'confirmMeaning', { wordId, optionIndex: 1 }, code), /เจ้าของคำ/);

  // Owner picks person meaning (index 1) -> accepted, game continues, DB keeps BOTH meanings
  const accepted = await f.cmd(0, 'confirmMeaning', { wordId, optionIndex: 1 }, code);
  assert.equal(accepted.status, 'playing');
  assert.equal(accepted.meaningPrompts.length, 0);
  const dbEntry = await f.store.getDictionary('แดง');
  assert.equal(dbEntry.analysis.category, 'adjective');
  assert.equal(dbEntry.analysis.altMeanings?.length, 1);
  assert.equal(dbEntry.analysis.altMeanings[0].nounType, 'person');

  // Guest plays another dual-meaning word and picks non-noun meaning (index 0) -> eliminated as not_noun
  await f.store.saveAnalyses('test', {
    เขียว: {
      syllables: ['เขียว'],
      category: 'adjective',
      nounType: 'none',
      reason: 'สีเขียวต้องมีคำว่าสีนำหน้า',
      suggestions: ['สีเขียว'],
      titleContext: '',
      altMeanings: [{ category: 'noun', nounType: 'person', meaning: 'ชื่อคน / ชื่อเล่นไทย' }],
    },
  });
  let s2 = await f.cmd(1, 'submit', { text: 'เขียว', turn: accepted.turnNumber }, code);
  const gWordId = s2.meaningPrompts[0].id;
  s2 = await f.cmd(1, 'confirmMeaning', { wordId: gWordId, optionIndex: 0 }, code);
  assert.equal(s2.status, 'ended');
  assert.equal(s2.result.reason, 'not_noun');
  f.db.close();
});

test('explainSpelling with asPersonName + keepOriginalAsAlt saves dual meaning to DB', async () => {
  const providerCalls = [];
  const provider = {
    configured: true,
    model: 'test-model',
    analyze: async (words) =>
      Object.fromEntries(
        words.map((w) => [
          w,
          {
            syllables: [w],
            category: 'other',
            nounType: 'none',
            reason: 'อาจสะกดผิดจาก นนทบุรี',
            suggestions: ['นนทบุรี'],
            titleContext: '',
            misspelled: true,
          },
        ])
      ),
    reviewAnalysis: async (input) => {
      providerCalls.push(input);
      return {
        verdict: 'agree',
        analysis: {
          syllables: ['นนท์'],
          category: 'noun',
          nounType: 'person',
          reason: 'ชื่อเล่นคนไทย',
          suggestions: [],
          titleContext: '',
          altMeanings: [{ category: 'other', nounType: 'none', meaning: 'อาจสะกดผิดจาก นนทบุรี' }],
        },
        reason: 'เก็บทั้งชื่อคนและความหมายเดิมแล้ว',
      };
    },
    judgeConnection: async () => ({ connected: true, reason: 'ok' }),
    segment: async (words) => Object.fromEntries(words.map((w) => [w, [w]])),
  };

  const f = makeFixture(provider);
  await f.store.saveAnalyses('test-model', {
    ทะเล: { syllables: ['ทะ', 'เล'], category: 'noun', nounType: 'common', reason: 'คำนาม', suggestions: [], titleContext: '' },
    นนท์: {
      syllables: ['นนท์'],
      category: 'other',
      nounType: 'none',
      reason: 'อาจสะกดผิดจาก นนทบุรี',
      suggestions: ['นนทบุรี'],
      titleContext: '',
      misspelled: true,
    },
  });
  const created = await f.cmd(0, 'create', { mode: 'online', name: 'เอ', seconds: 30, randomStarter: false });
  const code = created.code;
  await f.cmd(1, 'join', { name: 'บี' }, code);
  let state = await f.cmd(0, 'start', { manual: false }, code);
  state = await f.cmd(0, 'submit', { text: 'นนท์', turn: state.turnNumber }, code);
  assert.equal(state.spellingPrompts.length, 1);

  const res = await f.cmd(0, 'explainSpelling', {
    wordId: state.spellingPrompts[0].id,
    explanation: 'เป็นชื่อเล่นคนไทย เช่น พี่นนท์',
    asPersonName: true,
    keepOriginalAsAlt: true,
  }, code);
  assert.equal(providerCalls.length, 1);
  assert.equal(providerCalls[0].proposal.nounType, 'person');
  assert.equal(providerCalls[0].proposal.altMeanings?.length, 1);
  assert.equal(res.status, 'playing');

  const saved = await f.store.getDictionary('นนท์');
  assert.equal(saved.analysis.nounType, 'person');
  assert.equal(saved.analysis.altMeanings?.length, 1);

  // Dictionary editor can also save dual meanings directly
  const edited = await dictionaryCommand(f.store, {
    action: 'save',
    code,
    token: f.tokens[0],
    originalWord: 'นนท์',
    word: 'นนท์',
    expectedUpdatedAt: saved.updatedAt,
    analysis: {
      syllables: ['นนท์'],
      category: 'noun',
      nounType: 'person',
      reason: 'ชื่อเล่นคนไทย',
      suggestions: [],
      titleContext: 'ชื่อบุคคล',
      altMeanings: [{ category: 'noun', nounType: 'proper', meaning: 'คำย่อจังหวัดนนทบุรี' }],
    },
  });
  assert.equal(edited.entry.analysis.altMeanings?.length, 1);
  assert.equal(edited.entry.analysis.altMeanings[0].meaning, 'คำย่อจังหวัดนนทบุรี');
  f.db.close();
});
