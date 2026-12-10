import test from 'node:test';
import assert from 'node:assert/strict';
import { RoomService } from '../lib/rooms.ts';
import { createProvider } from '../lib/gemini.ts';

class MemoryStore {
  rows = new Map();
  facts = {};
  async read(code) { const row = this.rows.get(code); return row ? structuredClone(row) : null; }
  async insert(game) { if (this.rows.has(game.code)) return false; this.rows.set(game.code, { game: structuredClone(game), revision: 0 }); return true; }
  async write(code, revision, game) { if (this.rows.get(code)?.revision !== revision) return false; this.rows.set(code, { game: structuredClone(game), revision: revision + 1 }); return true; }
  async touch(code) { return this.rows.has(code); }
  async remove(code, revision) { if (this.rows.get(code)?.revision !== revision) return false; this.rows.delete(code); return true; }
  async pruneExpired() { return 0; }
  async randomNoun() { return { text: 'ทะเล', analysis: { syllables: ['ทะ', 'เล'], category: 'noun', nounType: 'common', reason: 'คำนามจากฐานทดสอบ', suggestions: [], titleContext: '' } }; }
  async analyses(model, words) { return Object.fromEntries(words.filter(w => this.facts[w]).map(w => [w, this.facts[w].analysis])); }
  async saveAnalyses(model, entries, source = 'model') { for (const [w, analysis] of Object.entries(entries)) this.facts[w] = { analysis: structuredClone(analysis), source }; }
  async claimAnalyses(words) { return words; }
  async releaseAnalyses() {}
  async cached() { return {}; }
  async cache() {}
}

const token = () => crypto.randomUUID() + crypto.randomUUID();
const cmd = (action, rest = {}) => ({ action, commandId: crypto.randomUUID(), ...rest });

function makeProvider() {
  const reviewCalls = [];
  const provider = {
    configured: true,
    model: 'test-model',
    reviewCalls,
    async analyze(words) {
      return Object.fromEntries(
        words.map((w) => {
          if (w === 'กะบ') {
            return [w, { syllables: ['กะ', 'บ'], category: 'uncertain', nounType: 'none', reason: 'อาจสะกดผิดจาก กระบะ', suggestions: ['กระบะ'], titleContext: '', misspelled: true }];
          }
          if (w === 'กระบะ') {
            return [w, { syllables: ['กระ', 'บะ'], category: 'noun', nounType: 'common', reason: 'คำนามสามัญ', suggestions: ['กระบะ'], titleContext: '', misspelled: false }];
          }
          if (w === 'ทรงเชง') {
            return [w, { syllables: ['ทรง', 'เชง'], category: 'uncertain', nounType: 'none', reason: 'ไม่แน่ใจว่าพิมพ์ผิดจาก ทรงผม หรือไม่', suggestions: ['ทรงผม'], titleContext: '', misspelled: true }];
          }
          return [w, { syllables: [w], category: 'noun', nounType: 'common', reason: 'คำนาม', suggestions: [], titleContext: '', misspelled: false }];
        })
      );
    },
    async reviewAnalysis(input) {
      reviewCalls.push(input);
      if (input.word === 'ทรงเชง' && input.request?.includes('แต่งรถ')) {
        return {
          verdict: 'revise',
          analysis: { syllables: ['ทรง', 'เชง'], category: 'noun', nounType: 'common', reason: 'คำนามในวัฒนธรรมแต่งรถมอเตอร์ไซค์', suggestions: ['ทรงเชง'], titleContext: '' },
          reason: 'รับรองตามคำอธิบายของผู้เล่น',
        };
      }
      return {
        verdict: 'revise',
        analysis: { syllables: [input.word], category: 'other', nounType: 'none', reason: 'ยังไม่ถือเป็นคำนาม', suggestions: [], titleContext: '' },
        reason: 'ยังไม่ผ่านเป็นคำนาม',
      };
    },
    async judgeConnection() { return { connected: true, reason: 'ok' }; },
    async segment(words) { return Object.fromEntries(words.map((w) => [w, [w]])); },
  };
  return provider;
}

test('misspelled word triggers confirmation to owner, confirms & saves correction, and continues game', async () => {
  let now = 1000;
  const store = new MemoryStore();
  const provider = makeProvider();
  const service = new RoomService(store, provider, () => now);
  const hostToken = token(), bToken = token(), cToken = token();

  const created = await service.command(cmd('create', { mode: 'online', name: 'เอ', token: hostToken, seconds: 30, randomStarter: false }));
  const host = { code: created.code, token: hostToken };
  const playerB = { code: created.code, token: bToken };
  const playerC = { code: created.code, token: cToken };
  await service.command(cmd('join', { ...playerB, name: 'บี' }));
  await service.command(cmd('join', { ...playerC, name: 'ซี' }));
  let state = await service.command(cmd('start', host));

  state = await service.command(cmd('submit', { ...host, text: 'ปลา', turn: state.turnNumber }));
  state = await service.command(cmd('submit', { ...playerB, text: 'กะบ', turn: state.turnNumber }));
  await service.check(created.code, hostToken);

  const viewB = await service.command({ action: 'read', ...playerB });
  assert.equal(viewB.status, 'playing');
  assert.equal(viewB.spellingPrompts.length, 1);
  assert.equal(viewB.uncertainWords.length, 0);
  assert.equal(viewB.spellingPrompts[0].text, 'กะบ');
  assert.deepEqual(viewB.spellingPrompts[0].suggestions, ['กระบะ']);

  const wordId = viewB.spellingPrompts[0].id;

  // Non-owner (including host and playerC in online mode) cannot confirm B's spelling
  await assert.rejects(
    () => service.command(cmd('confirmSpelling', { ...host, wordId, suggestedWord: 'กระบะ' })),
    /เจ้าของคำ/
  );
  await assert.rejects(
    () => service.command(cmd('confirmSpelling', { ...playerC, wordId, suggestedWord: 'กระบะ' })),
    /เจ้าของคำ/
  );

  // Owner B confirms "กระบะ"
  const confirmed = await service.command(cmd('confirmSpelling', { ...playerB, wordId, suggestedWord: 'กระบะ' }));
  assert.equal(confirmed.status, 'playing');
  assert.equal(confirmed.spellingPrompts.length, 0);
  assert.equal(confirmed.chain.at(-1)?.text, 'กระบะ');
  assert.equal(confirmed.chain.at(-1)?.check, 'valid');
  assert.equal(store.facts['กะบ']?.analysis.category, 'other');
  assert.equal(store.facts['กะบ']?.analysis.reason, 'แก้รูปสะกดเป็น “กระบะ”');
  assert.equal(store.facts['กะบ']?.source, 'players');
  assert.equal(store.facts['กระบะ']?.analysis.category, 'noun');

  // Next player C can continue playing normally
  now += 1000;
  const nextTurn = await service.command(cmd('submit', { ...playerC, text: 'เมฆ', turn: confirmed.turnNumber }));
  assert.equal(nextTurn.chain.at(-1)?.text, 'เมฆ');
  assert.equal(nextTurn.status, 'playing');
});

test('when owner declines suggestion and explains, model re-evaluates with explanation and allows game to continue', async () => {
  let now = 1000;
  const store = new MemoryStore();
  const provider = makeProvider();
  const service = new RoomService(store, provider, () => now);
  const hostToken = token(), bToken = token();

  const created = await service.command(cmd('create', { mode: 'online', name: 'เอ', token: hostToken, seconds: 30, randomStarter: false }));
  const host = { code: created.code, token: hostToken };
  const playerB = { code: created.code, token: bToken };
  await service.command(cmd('join', { ...playerB, name: 'บี' }));
  let state = await service.command(cmd('start', host));

  state = await service.command(cmd('submit', { ...host, text: 'รถ', turn: state.turnNumber }));
  state = await service.command(cmd('submit', { ...playerB, text: 'ทรงเชง', turn: state.turnNumber }));
  await service.check(created.code, hostToken);

  const viewB = await service.command({ action: 'read', ...playerB });
  assert.equal(viewB.spellingPrompts.length, 1);
  const wordId = viewB.spellingPrompts[0].id;

  const explained = await service.command(cmd('explainSpelling', {
    ...playerB,
    wordId,
    explanation: 'เป็นคำนามเรียกแนวแต่งรถมอเตอร์ไซค์ยอดนิยม',
  }));
  assert.equal(provider.reviewCalls.length, 1);
  assert.match(provider.reviewCalls[0].request, /แต่งรถ/);
  assert.equal(explained.status, 'playing');
  assert.equal(explained.spellingPrompts.length, 0);
  assert.equal(explained.chain.at(-1)?.text, 'ทรงเชง');
  assert.equal(explained.chain.at(-1)?.check, 'valid');
  assert.equal(store.facts['ทรงเชง']?.analysis.category, 'noun');
});

test('cached spelling correction entries in word_dictionary also prompt owner for confirmation instead of instant elimination', async () => {
  let now = 1000;
  const store = new MemoryStore();
  await store.saveAnalyses('players-editor', {
    'กะบ': { syllables: ['กะ', 'บ'], category: 'other', nounType: 'none', reason: 'แก้รูปสะกดเป็น “กระบะ”', suggestions: ['กระบะ'], titleContext: '' },
    'กระบะ': { syllables: ['กระ', 'บะ'], category: 'noun', nounType: 'common', reason: 'คำนาม', suggestions: ['กระบะ'], titleContext: '' },
  }, 'players');
  const provider = makeProvider();
  const service = new RoomService(store, provider, () => now);
  const hostToken = token();

  const created = await service.command(cmd('create', { mode: 'shared', names: ['เอ', 'บี'], token: hostToken, seconds: 30, randomStarter: false }));
  const host = { code: created.code, token: hostToken };
  let state = await service.command(cmd('start', host));
  state = await service.command(cmd('submit', { ...host, text: 'กะบ', turn: state.turnNumber }));

  assert.equal(state.status, 'playing');
  assert.equal(state.spellingPrompts.length, 1);
  assert.equal(state.spellingPrompts[0].suggestions[0], 'กระบะ');

  const confirmed = await service.command(cmd('confirmSpelling', { ...host, wordId: state.spellingPrompts[0].id, suggestedWord: 'กระบะ' }));
  assert.equal(confirmed.status, 'playing');
  assert.equal(confirmed.spellingPrompts.length, 0);
  assert.equal(confirmed.chain.at(-1)?.text, 'กระบะ');
  assert.equal(confirmed.chain.at(-1)?.check, 'valid');
});

test('gemini prompt and schema include misspelled flag instruction', async () => {
  const requests = [];
  const provider = createProvider('test-key', 'test-model', async (_url, options) => {
    requests.push(JSON.parse(options.body));
    return Response.json({
      candidates: [{
        content: {
          parts: [{
            text: JSON.stringify({
              items: [{
                word: 'กะบ',
                syllables: ['กะ', 'บ'],
                category: 'uncertain',
                nounType: 'none',
                reason: 'อาจสะกดผิดจาก กระบะ',
                suggestions: ['กระบะ'],
                titleContext: '',
                misspelled: true,
              }],
            }),
          }],
        },
      }],
    });
  });
  const res = await provider.analyze(['กะบ']);
  assert.equal(res['กะบ'].misspelled, true);
  assert.ok(requests[0].generationConfig.responseSchema.properties.items.items.properties.misspelled);
  assert.match(requests[0].systemInstruction.parts[0].text, /คุณหมายถึงคำนี้หรือไม่/);
});
