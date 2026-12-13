import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { BKTree, checkSpellingLocally, damerauLevenshtein } from '../lib/spell-checker.ts';
import { createSqlStore } from '../lib/sql-store.ts';
import { RoomService } from '../lib/rooms.ts';

const schema = readFileSync(new URL('../database/schema.sql', import.meta.url), 'utf8');

test('damerauLevenshtein and BKTree rank close Thai candidates accurately', () => {
  assert.equal(damerauLevenshtein('หางเสือ', 'หางเวือ'), 1);
  assert.equal(damerauLevenshtein('วิททยาศาสตร์', 'วิทยาศาสตร์'), 1);

  const tree = new BKTree(['วิทยาศาสตร์', 'มหาสมุทร', 'หางเสือ', 'จินตนาการ', 'กระบะ']);
  const hits = tree.search('มหสมุทร', 1);
  assert.deepEqual(hits.map((h) => h.word), ['มหาสมุทร']);
});

test('checkSpellingLocally flags high-confidence typos and avoids false positives on valid words', () => {
  const vocab = ['วิทยาศาสตร์', 'มหาสมุทร', 'หางเสือ', 'จินตนาการ', 'กระบะ', 'กระดาษ'];

  // High-confidence typos
  const t1 = checkSpellingLocally('วิททยาศาสตร์', vocab);
  assert.equal(t1?.misspelled, true);
  assert.deepEqual(t1?.suggestions, ['วิทยาศาสตร์']);

  const t2 = checkSpellingLocally('มหสมุทร', vocab);
  assert.equal(t2?.misspelled, true);
  assert.deepEqual(t2?.suggestions, ['มหาสมุทร']);

  const t3 = checkSpellingLocally('หางเวือ', vocab);
  assert.equal(t3?.misspelled, true);
  assert.deepEqual(t3?.suggestions, ['หางเสือ']);

  const t4 = checkSpellingLocally('จินตนการ', vocab);
  assert.equal(t4?.misspelled, true);
  assert.deepEqual(t4?.suggestions, ['จินตนาการ']);

  // Valid words or short words must NOT be falsely flagged
  assert.equal(checkSpellingLocally('วิทยาศาสตร์', vocab), null);
  assert.equal(checkSpellingLocally('กรง', vocab), null);
  assert.equal(checkSpellingLocally('แมวป่า', vocab), null);
  assert.equal(checkSpellingLocally('กระดาน', vocab), null);
});

test('RoomService prompts owner locally on typo without calling LLM', async () => {
  const db = new DatabaseSync(':memory:');
  db.exec(schema);
  const store = createSqlStore(async (q, p) => db.prepare(q).all(...p), () => 1000);
  await store.saveAnalyses('seed', {
    ทะเล: { syllables: ['ทะ', 'เล'], category: 'noun', nounType: 'common', reason: 'คำนาม', suggestions: [], titleContext: '' },
    มหาสมุทร: { syllables: ['ม', 'หา', 'ส', 'มุทร'], category: 'noun', nounType: 'common', reason: 'คำนาม', suggestions: [], titleContext: '' },
  });

  let modelCalls = 0;
  const provider = {
    configured: false,
    model: 'unused',
    analyze: async () => { modelCalls++; throw new Error('Must not call LLM'); },
    reviewAnalysis: async () => { modelCalls++; throw new Error('Must not call LLM'); },
    judgeConnection: async () => { modelCalls++; throw new Error('Must not call LLM'); },
    segment: async () => { modelCalls++; throw new Error('Must not call LLM'); },
  };

  const service = new RoomService(store, provider, () => 1000);
  const token = crypto.randomUUID() + crypto.randomUUID();
  const cmd = (action, rest = {}) => ({ action, commandId: crypto.randomUUID(), token, ...rest });

  const created = await service.command(cmd('create', { mode: 'shared', names: ['เอ', 'บี'], seconds: 30 }));
  const auth = { code: created.code, token };
  let state = await service.command(cmd('start', auth));

  state = await service.command(cmd('submit', { ...auth, text: 'มหสมุทร', turn: state.turnNumber }));
  assert.equal(state.status, 'playing');
  assert.equal(state.chain.at(-1)?.check, 'review');
  assert.equal(state.chain.at(-1)?.analysis?.misspelled, true);
  assert.deepEqual(state.chain.at(-1)?.analysis?.suggestions, ['มหาสมุทร']);
  assert.equal(modelCalls, 0);

  db.close();
});
