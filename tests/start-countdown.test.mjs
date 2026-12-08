import test from 'node:test';
import assert from 'node:assert/strict';
import {
  START_COUNTDOWN_MS,
  advanceStartCountdown,
  advanceTimeout,
  createGame,
  publicGame,
  startRound,
  submitWord,
} from '../lib/game.ts';
import { RoomService } from '../lib/rooms.ts';

class MemoryStore {
  rows = new Map();
  words = {};
  facts = {};
  claims = new Map();
  async read(code) { const row = this.rows.get(code); return row ? structuredClone(row) : null; }
  async insert(game) { if (this.rows.has(game.code)) return false; this.rows.set(game.code, { game: structuredClone(game), revision: 0 }); return true; }
  async write(code, revision, game) { if (this.rows.get(code)?.revision !== revision) return false; this.rows.set(code, { game: structuredClone(game), revision: revision + 1 }); return true; }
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
  analyze: async () => ({}),
  segment: async () => ({}),
};

test('startRound with countdown holds turn clock and hides opening word until countdown completes', () => {
  const game = createGame('ABC234', 'shared', ['เอ', 'บี'], 'hash', 30, 1000, 5, false);
  startRound(game, { text: 'ทะเล', syllables: ['ทะ', 'เล'] }, 1000, undefined, true);

  assert.equal(game.status, 'playing');
  assert.equal(game.deadline, null);
  assert.deepEqual(game.startCountdown, { at: 1000 + START_COUNTDOWN_MS, starterId: game.players[0].id });

  const during = publicGame(game, 1, game.hostId, 2500);
  assert.deepEqual(during.chain, []);
  assert.ok(during.startCountdown);

  // Cannot submit or time out before countdown finishes
  assert.throws(() => submitWord(game, game.hostId, 'ปลา', 3999, game.turnNumber), /นับถอยหลัง/);
  assert.equal(advanceTimeout(game, 3999), false);

  // At countdown completion, clock starts from startCountdown.at and opening word is revealed
  assert.equal(advanceStartCountdown(game, 4000), true);
  assert.equal(game.startCountdown, null);
  assert.equal(game.deadline, 4000 + 30000);

  const after = publicGame(game, 2, game.hostId, 4000);
  assert.equal(after.chain.length, 1);
  assert.equal(after.chain[0].text, 'ทะเล');

  const word = submitWord(game, game.hostId, 'ปลา', 4500, game.turnNumber);
  assert.equal(word.text, 'ปลา');
});

test('RoomService start with countdown: true auto-advances on read and handles starter leaving', async () => {
  let now = 1000;
  const store = new MemoryStore();
  const service = new RoomService(store, provider, () => now);
  const hostToken = token(), guestToken = token(), thirdToken = token();

  const created = await service.command(cmd('create', { mode: 'online', name: 'เอ', token: hostToken, seconds: 30, randomStarter: false }));
  const host = { code: created.code, token: hostToken };
  const guest = { code: created.code, token: guestToken };
  const third = { code: created.code, token: thirdToken };
  await service.command(cmd('join', { ...guest, name: 'บี' }));
  await service.command(cmd('join', { ...third, name: 'ซี' }));

  const started = await service.command(cmd('start', { ...host, countdown: true }));
  assert.equal(started.startCountdown?.at, 4000);
  assert.equal(started.chain.length, 0);

  // Countdown finishes at now = 4000 on read
  now = 4000;
  const activeView = await service.command({ action: 'read', ...guest });
  assert.equal(activeView.startCountdown, null);
  assert.equal(activeView.deadline, 34000);
  assert.equal(activeView.chain.length, 1);
  assert.equal(activeView.chain[0].text, 'ทะเล');

  // New round: host leaves during startCountdown -> host is eliminated and continuation transfers to guest
  await service.command(cmd('end', host));
  await service.command(cmd('lobby', host));
  now = 5000;
  await service.command(cmd('start', { ...host, countdown: true }));
  await service.command(cmd('leave', host));
  const guestView = await service.command({ action: 'read', ...guest });
  assert.equal(guestView.isHost, true);
  assert.equal(guestView.startCountdown, null);
  assert.equal(guestView.continuation?.starterId, guestView.youId);
});
