import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, startRound, pickRandomStarter, skipTurn } from '../lib/game.ts';
import { RoomService } from '../lib/rooms.ts';

class MemoryStore {
  rows = new Map(); words = {}; facts = {}; claims = new Map();
  async read(code) { const row = this.rows.get(code); return row ? structuredClone(row) : null; }
  async insert(game) { if (this.rows.has(game.code)) return false; this.rows.set(game.code, { game: structuredClone(game), revision: 0 }); return true; }
  async write(code, revision, game) { if (this.rows.get(code)?.revision !== revision) return false; this.rows.set(code, { game: structuredClone(game), revision: revision + 1 }); return true; }
  async touch(code) { return this.rows.has(code); }
  async remove(code, revision) { if (this.rows.get(code)?.revision !== revision) return false; this.rows.delete(code); return true; }
  async pruneExpired() { return 0; }
  async randomNoun() { return { text: 'ทะเล', analysis: { syllables: ['ทะ', 'เล'], category: 'noun', nounType: 'common', reason: 'คำนาม', suggestions: [], titleContext: '' } }; }
  async analyses(model, words) { return Object.fromEntries(words.filter(w => this.facts[w]).map(w => [w, this.facts[w].analysis])); }
  async saveAnalyses(model, entries) { for (const [w, analysis] of Object.entries(entries)) this.facts[w] = { analysis: structuredClone(analysis), source: 'model' }; }
  async claimAnalyses(words) { return words; }
  async releaseAnalyses() {}
  async cached() { return {}; }
  async cache() {}
}

const token = () => crypto.randomUUID() + crypto.randomUUID();
const cmd = (action, rest = {}) => ({ action, commandId: crypto.randomUUID(), ...rest });
const provider = { configured: true, model: 'test', reviewAnalysis: async ({ proposal }) => ({ verdict: 'agree', analysis: proposal, reason: 'ok' }), seed: async () => ({ text: 'ทะเล', syllables: ['ทะ', 'เล'] }), analyze: async () => ({}), segment: async () => ({}) };

test('createGame defaults randomStarter to false for deterministic compatibility', () => {
  const game = createGame('ABC234', 'shared', ['เอ', 'บี', 'ซี'], 'hash', 30, 1000, 5);
  assert.equal(game.randomStarter, false);
  startRound(game, { text: 'ทะเล', syllables: ['ทะ', 'เล'] }, 1000, () => 0.99);
  assert.equal(game.turnIndex, 0);
  assert.equal(game.notice, null);
});

test('startRound picks random active player when randomStarter is true and announces starter', () => {
  const game = createGame('ABC234', 'shared', ['เอ', 'บี', 'ซี'], 'hash', 30, 1000, 5, true);
  startRound(game, { text: 'ทะเล', syllables: ['ทะ', 'เล'] }, 1000, () => 0.7);
  assert.equal(game.turnIndex, 2);
  assert.equal(game.starterId, game.players[2].id);
  assert.match(game.notice ?? '', /ซี/);
});

test('pickRandomStarter excludes eliminated players mid-set and restores all players after set completes', () => {
  const game = createGame('ABC234', 'shared', ['เอ', 'บี', 'ซี'], 'hash', 30, 1000, 5, true);
  startRound(game, { text: 'ทะเล', syllables: ['ทะ', 'เล'] }, 1000, () => 0.0);
  // Eliminate player 0 ('เอ')
  skipTurn(game, game.hostId, 1100, game.turnNumber);
  const pickedMidSet = pickRandomStarter(game, null, () => 0.0);
  assert.notEqual(pickedMidSet, game.players[0].id);
  assert.equal(pickedMidSet, game.players[1].id);

  // Eliminate player 1 ('บี') -> set completes, only player 2 remains in activeIds until next set
  game.status = 'playing';
  game.turnIndex = 1;
  skipTurn(game, game.hostId, 1200, game.turnNumber);
  assert.equal(game.competition?.setComplete, true);
  // Next-set lobby roll includes all players again
  const pickedNextSet = pickRandomStarter(game, null, () => 0.0);
  assert.equal(pickedNextSet, game.players[0].id);
});

test('RoomService supports lobby pickStarter, starterMode, honoring preset starter, and clearing on next lobby', async () => {
  const store = new MemoryStore();
  const service = new RoomService(store, provider, () => 1000);
  const hostToken = token(), guestToken = token();

  const created = await service.command(cmd('create', { mode: 'online', name: 'เอ', token: hostToken, randomStarter: true }));
  const host = { code: created.code, token: hostToken };
  const guest = { code: created.code, token: guestToken };
  assert.equal(created.randomStarter, true);
  assert.equal(created.starterId, null);

  await service.command(cmd('join', { ...guest, name: 'บี' }));
  // Non-host cannot roll starter
  await assert.rejects(() => service.command(cmd('pickStarter', guest)), /เจ้าของห้อง/);

  // Host rolls starter in lobby
  const rolled1 = await service.command(cmd('pickStarter', host));
  assert.ok(rolled1.starterId);
  // Second roll switches to the other player when 2 players exist
  const rolled2 = await service.command(cmd('pickStarter', host));
  assert.ok(rolled2.starterId);
  assert.notEqual(rolled2.starterId, rolled1.starterId);

  // Start honors pre-rolled starter
  const started = await service.command(cmd('start', host));
  assert.equal(started.players[started.turnIndex].id, rolled2.starterId);
  assert.match(started.notice ?? '', new RegExp(started.players[started.turnIndex].name));

  // Returning to lobby clears previous starterId
  await service.command(cmd('end', host));
  const backLobby = await service.command(cmd('lobby', host));
  assert.equal(backLobby.starterId, null);

  // Switching to sequential mode clears randomStarter
  const seq = await service.command(cmd('starterMode', { ...host, randomStarter: false }));
  assert.equal(seq.randomStarter, false);
  const seqStarted = await service.command(cmd('start', host));
  assert.equal(seqStarted.turnIndex, 0);
  assert.equal(seqStarted.notice, null);
});

test('leaving pre-picked starter in online lobby clears stale starterId', async () => {
  const store = new MemoryStore();
  const service = new RoomService(store, provider, () => 1000);
  const hostToken = token(), guestToken = token(), thirdToken = token();
  const created = await service.command(cmd('create', { mode: 'online', name: 'เอ', token: hostToken, randomStarter: true }));
  const host = { code: created.code, token: hostToken };
  const guest = { code: created.code, token: guestToken };
  const third = { code: created.code, token: thirdToken };
  await service.command(cmd('join', { ...guest, name: 'บี' }));
  await service.command(cmd('join', { ...third, name: 'ซี' }));

  // Roll until guest is selected
  let state = await service.command(cmd('pickStarter', host));
  const guestId = state.players.find(p => p.name === 'บี').id;
  for (let i = 0; i < 20 && state.starterId !== guestId; i++) {
    state = await service.command(cmd('pickStarter', host));
  }
  assert.equal(state.starterId, guestId);

  await service.command(cmd('leave', guest));
  const afterLeave = await service.command({ action: 'read', ...host });
  assert.equal(afterLeave.starterId, null);
  const started = await service.command(cmd('start', host));
  assert.ok(started.players[started.turnIndex]);
  assert.notEqual(started.players[started.turnIndex].id, guestId);
});

test('invalid randomStarter value is rejected on create', async () => {
  const store = new MemoryStore();
  const service = new RoomService(store, provider, () => 1000);
  await assert.rejects(
    () => service.command(cmd('create', { mode: 'shared', names: ['เอ', 'บี'], token: token(), randomStarter: 'yes' })),
    /ผู้เล่นเริ่มต้น/
  );
});

test('starting next set directly from ended state advances set without returning to lobby', async () => {
  const store = new MemoryStore();
  const service = new RoomService(store, provider, () => 1000);
  const hostToken = token();
  const created = await service.command(cmd('create', { mode: 'shared', names: ['เอ', 'บี'], token: hostToken, setsPerRound: 3, randomStarter: true }));
  const host = { code: created.code, token: hostToken };

  let state = await service.command(cmd('start', host));
  assert.equal(state.competition?.set, 1);

  // Player in turn passes -> set 1 completes
  state = await service.command(cmd('pass', { ...host, turn: state.turnNumber }));
  assert.equal(state.status, 'ended');
  assert.equal(state.competition?.setComplete, true);
  assert.equal(state.competition?.completedSets?.length, 1);

  // Start Set 2 directly from 'ended' without calling 'lobby'
  state = await service.command(cmd('start', { ...host, randomStarter: true, countdown: true }));
  assert.equal(state.status, 'playing');
  assert.equal(state.competition?.set, 2);
  assert.equal(state.competition?.setComplete, false);
  assert.equal(state.competition?.completedSets?.length, 1);
  assert.ok(state.startCountdown);
});
