import test from 'node:test';
import assert from 'node:assert/strict';
import { RoomService } from '../lib/rooms.ts';

class MemoryStore {
  rows = new Map();
  words = {};
  facts = {};
  claims = new Map();
  async read(code) { const row = this.rows.get(code); return row ? structuredClone(row) : null; }
  async insert(game) { if (this.rows.has(game.code)) return false; this.rows.set(game.code, { game: structuredClone(game), revision: 0 }); return true; }
  async write(code, revision, game) { if (this.rows.get(code)?.revision !== revision) return false; this.rows.set(game.code, { game: structuredClone(game), revision: revision + 1 }); return true; }
  async touch(code) { return this.rows.has(code); }
  async remove(code, revision) { if (this.rows.get(code)?.revision !== revision) return false; this.rows.delete(code); return true; }
  async pruneExpired() { return 0; }
  async randomNoun() { return { text: 'ทะเล', analysis: { syllables: ['ทะ', 'เล'], category: 'noun', nounType: 'common', reason: 'คำนามจากฐานทดสอบ', suggestions: [], titleContext: '' } }; }
  async analyses(model, words) { return Object.fromEntries(words.filter(w => this.facts[w]).map(w => [w, this.facts[w].analysis])); }
  async saveAnalyses(model, entries) { for (const [w, analysis] of Object.entries(entries)) this.facts[w] = { analysis: structuredClone(analysis), source: 'model' }; }
  async claimAnalyses(words) { return words; }
  async releaseAnalyses() {}
  async cached() { return {}; }
  async cache() {}
}

const token = () => crypto.randomUUID() + crypto.randomUUID();
const cmd = (action, rest = {}) => ({ action, commandId: crypto.randomUUID(), ...rest });

const provider = {
  configured: true,
  model: 'test',
  reviewAnalysis: async ({ proposal }) => ({ verdict: 'agree', analysis: proposal, reason: 'ok' }),
  seed: async () => ({ text: 'ทะเล', syllables: ['ทะ', 'เล'] }),
  analyze: async (words) =>
    Object.fromEntries(
      words.map((w) =>
        w === 'ไม่ชัด'
          ? [
              w,
              {
                syllables: ['ไม่', 'ชัด'],
                category: 'uncertain',
                nounType: 'none',
                reason: 'โมเดลยังไม่แน่ใจว่าเป็นคำนามหรือไม่',
                suggestions: ['ความชัด'],
                titleContext: '',
              },
            ]
          : [
              w,
              {
                syllables: w === 'ความชัด' ? ['ความ', 'ชัด'] : [w],
                category: 'noun',
                nounType: 'common',
                reason: 'คำนาม',
                suggestions: [],
                titleContext: '',
              },
            ]
      )
    ),
  segment: async (words) => Object.fromEntries(words.map((w) => [w, [w]])),
};

test('players can edit their earlier uncertain word during play and non-owners cannot', async () => {
  let now = 1000;
  const store = new MemoryStore();
  const service = new RoomService(store, provider, () => now);
  const hostToken = token(), bToken = token(), cToken = token();

  const created = await service.command(cmd('create', { mode: 'online', name: 'เอ', token: hostToken, seconds: 30, randomStarter: false }));
  const host = { code: created.code, token: hostToken };
  const playerB = { code: created.code, token: bToken };
  const playerC = { code: created.code, token: cToken };
  await service.command(cmd('join', { ...playerB, name: 'บี' }));
  await service.command(cmd('join', { ...playerC, name: 'ซี' }));
  let state = await service.command(cmd('start', host));

  // Player A submits 'ปลา' (valid), Player B submits 'ไม่ชัด' (uncertain), Player C submits 'เมฆ' (valid)
  state = await service.command(cmd('submit', { ...host, text: 'ปลา', turn: state.turnNumber }));
  state = await service.command(cmd('submit', { ...playerB, text: 'ไม่ชัด', turn: state.turnNumber }));
  state = await service.command(cmd('submit', { ...playerC, text: 'เมฆ', turn: state.turnNumber }));
  await service.check(created.code, hostToken);

  const viewB = await service.command({ action: 'read', ...playerB });
  assert.equal(viewB.chain.at(-1)?.text, 'เมฆ');
  assert.equal(viewB.uncertainWords.length, 1);
  assert.equal(viewB.uncertainWords[0].text, 'ไม่ชัด');

  const uncertainId = viewB.uncertainWords[0].id;
  const validId = viewB.chain.at(-1).id;

  // Player C cannot edit Player B's uncertain word
  await assert.rejects(
    () => service.command(cmd('editWord', { ...playerC, wordId: uncertainId, text: 'ความชัด' })),
    /เจ้าของห้อง/
  );

  // Host cannot edit a valid word
  await assert.rejects(
    () => service.command(cmd('editWord', { ...host, wordId: validId, text: 'ฝน' })),
    /ยังไม่แน่ใจ/
  );

  // Player B edits 'ไม่ชัด' -> 'ความชัด'
  const edited = await service.command(cmd('editWord', { ...playerB, wordId: uncertainId, text: 'ความชัด' }));
  assert.equal(edited.uncertainWords.length, 0);
  assert.match(edited.notice ?? '', /ความชัด/);

  // Re-analysis runs and validates 'ความชัด'
  now += 5000;
  await service.check(created.code, hostToken);
  const after = await service.command({ action: 'read', ...playerB });
  assert.equal(after.status, 'playing');
  assert.equal(after.uncertainWords.length, 0);
});
