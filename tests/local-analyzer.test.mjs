import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { analyzeLocally } from '../lib/local-analyzer.ts';
import { createSqlStore } from '../lib/sql-store.ts';
import { RoomService } from '../lib/rooms.ts';

const schema = readFileSync(new URL('../database/schema.sql', import.meta.url), 'utf8');

test('analyzeLocally resolves color rules, การ/ความ nominalization, and dictionary compounds without LLM', async () => {
  const dbMap = {
    วิ่ง: { syllables: ['วิ่ง'], category: 'verb', nounType: 'none', reason: 'กริยา', suggestions: ['การวิ่ง'], titleContext: '' },
    สุข: { syllables: ['สุข'], category: 'adjective', nounType: 'none', reason: 'คุณศัพท์', suggestions: ['ความสุข'], titleContext: '' },
    ปลา: { syllables: ['ปลา'], category: 'noun', nounType: 'common', reason: 'คำนาม', suggestions: [], titleContext: '' },
    ทะเล: { syllables: ['ทะ', 'เล'], category: 'noun', nounType: 'common', reason: 'คำนาม', suggestions: [], titleContext: '' },
    ฉัน: { syllables: ['ฉัน'], category: 'noun', nounType: 'common', reason: 'สรรพนาม', suggestions: [], titleContext: '' },
  };
  const lookup = async (words) =>
    Object.fromEntries(words.filter((w) => dbMap[w]).map((w) => [w, dbMap[w]]));

  // Colors
  const red = await analyzeLocally('สีแดง', lookup);
  assert.equal(red?.category, 'noun');
  assert.equal(red?.nounType, 'common');
  assert.deepEqual(red?.syllables, ['สี', 'แดง']);

  const bareRed = await analyzeLocally('แดง', lookup);
  assert.equal(bareRed?.category, 'adjective');
  assert.deepEqual(bareRed?.suggestions, ['สีแดง']);

  // Dual-meaning noun colors stay null so LLM/context handles them
  assert.equal(await analyzeLocally('ส้ม', lookup), null);
  assert.equal(await analyzeLocally('ฟ้า', lookup), null);

  // การ / ความ nominalization
  const run = await analyzeLocally('การวิ่ง', lookup);
  assert.equal(run?.category, 'noun');
  assert.equal(run?.nounType, 'nominalized');
  assert.deepEqual(run?.syllables, ['การ', 'วิ่ง']);

  const happy = await analyzeLocally('ความสุข', lookup);
  assert.equal(happy?.category, 'noun');
  assert.equal(happy?.nounType, 'nominalized');
  assert.deepEqual(happy?.syllables, ['ความ', 'สุข']);

  // Compound nouns from dictionary
  const seaFish = await analyzeLocally('ปลาทะเล', lookup);
  assert.equal(seaFish?.category, 'noun');
  assert.equal(seaFish?.nounType, 'common');
  assert.deepEqual(seaFish?.syllables, ['ปลา', 'ทะ', 'เล']);

  // Pronouns excluded from compounding
  assert.equal(await analyzeLocally('ฉันปลา', lookup), null);
});

test('RoomService submit resolves locally with zero LLM calls even when provider is unconfigured', async () => {
  const db = new DatabaseSync(':memory:');
  db.exec(schema);
  const store = createSqlStore(async (q, p) => db.prepare(q).all(...p), () => 1000);
  await store.saveAnalyses('seed', {
    ทะเล: { syllables: ['ทะ', 'เล'], category: 'noun', nounType: 'common', reason: 'คำนาม', suggestions: [], titleContext: '' },
    ปลา: { syllables: ['ปลา'], category: 'noun', nounType: 'common', reason: 'คำนาม', suggestions: [], titleContext: '' },
    วิ่ง: { syllables: ['วิ่ง'], category: 'verb', nounType: 'none', reason: 'กริยา', suggestions: ['การวิ่ง'], titleContext: '' },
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

  // Local rule: การวิ่ง (nominalized from cached verb วิ่ง)
  state = await service.command(cmd('submit', { ...auth, text: 'การวิ่ง', turn: state.turnNumber }));
  assert.equal(state.chain.at(-1)?.check, 'valid');
  assert.deepEqual(state.chain.at(-1)?.syllables, ['การ', 'วิ่ง']);

  // Local rule: สีแดง (color rule)
  state = await service.command(cmd('submit', { ...auth, text: 'สีแดง', turn: state.turnNumber }));
  assert.equal(state.chain.at(-1)?.check, 'valid');
  assert.deepEqual(state.chain.at(-1)?.syllables, ['สี', 'แดง']);

  // Local compound: ปลาทะเล -> catches duplicate ทะ/เล with opening word ทะเล? Wait: adjacent is สีแดง, so valid and stored!
  state = await service.command(cmd('submit', { ...auth, text: 'ปลาทะเล', turn: state.turnNumber }));
  assert.equal(state.chain.at(-1)?.check, 'valid');
  assert.deepEqual(state.chain.at(-1)?.syllables, ['ปลา', 'ทะ', 'เล']);
  assert.equal(modelCalls, 0);

  db.close();
});
