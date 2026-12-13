import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { createSqlStore } from '../lib/sql-store.ts';
import { RoomService } from '../lib/rooms.ts';

const noun = (syllables) => ({
  syllables,
  category: 'noun',
  nounType: 'common',
  reason: 'คำนาม',
  suggestions: [],
  titleContext: '',
});

async function fixture(n = 3, mode = 'online', seconds = 30) {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../database/schema.sql', import.meta.url), 'utf8'));
  let now = 1000;
  const store = createSqlStore(async (q, p) => db.prepare(q).all(...p), () => now);
  store.randomNoun = async () => ({ text: 'ทะเล', analysis: noun(['ทะ', 'เล']) });
  await store.saveAnalyses('old', {
    เหล็ก: noun(['เหล็ก']),
    แมว: noun(['แมว']),
    ปลา: noun(['ปลา']),
    ไม้: noun(['ไม้']),
  });
  const provider = {
    configured: true,
    model: 'test-model',
    analyze: async () => ({}),
    reviewAnalysis: async ({ word, proposal }) => ({
      verdict: 'agree',
      reason: 'ถูกต้อง',
      analysis: { ...proposal, syllables: proposal.syllables },
    }),
  };
  const service = new RoomService(store, provider, () => now);
  const tokens = Array.from({ length: 8 }, () => crypto.randomUUID() + crypto.randomUUID());
  let code;
  const cmd = (i, action, extra = {}, id = crypto.randomUUID()) =>
    service.command({ code, token: tokens[i], action, commandId: id, ...extra });
  const created = await cmd(0, 'create', {
    mode,
    name: 'คน0',
    names: Array.from({ length: n }, (_, i) => 'คน' + i),
    seconds,
    setsPerRound: 3,
    randomStarter: false,
  });
  code = created.code;
  if (mode === 'online') {
    for (let i = 1; i < n; i++) await cmd(i, 'join', { name: 'คน' + i });
  }
  return {
    db,
    store,
    service,
    cmd,
    code,
    tokens,
    time: (x) => {
      now = x;
    },
    start: () => cmd(0, 'start'),
  };
}

test('host can adjust turnSeconds in lobby; guests and playing state reject changes', async () => {
  const f = await fixture(3, 'online', 30);
  await assert.rejects(() => f.cmd(1, 'turnSeconds', { seconds: 15 }), /เจ้าของห้อง/);
  await assert.rejects(() => f.cmd(0, 'turnSeconds', { seconds: 25 }), /15, 30, 45, 60/);

  let r = await f.cmd(0, 'turnSeconds', { seconds: 15 });
  assert.equal(r.turnSeconds, 15);
  r = await f.cmd(0, 'turnSeconds', { seconds: 0 });
  assert.equal(r.turnSeconds, 0);

  r = await f.start();
  assert.equal(r.deadline, null);
  await assert.rejects(() => f.cmd(0, 'turnSeconds', { seconds: 45 }), /ห้องรอ/);
  f.db.close();
});

test('online host pausing on own turn skips turn immediately, exposes review only to host, and resumes cleanly', async () => {
  const f = await fixture(3, 'online', 30);
  let r = await f.start();
  assert.equal(r.players[r.turnIndex].name, 'คน0');
  const firstWordId = r.chain[0].id;

  // Host pauses on their own turn at t=2500 -> คน1 immediately gets fresh 30s deadline
  f.time(2500);
  r = await f.cmd(0, 'pauseReview');
  assert.equal(r.status, 'playing');
  assert.equal(r.players[r.turnIndex].name, 'คน1');
  assert.equal(r.deadline, 32500);
  assert.equal(r.players[0].paused, true);
  assert.equal(r.players[0].active, false);
  assert.equal(r.reviewWords.some((w) => w.id === firstWordId), true);

  // Guest still plays normally and cannot see reviewWords
  const guestView = await f.cmd(1, 'read');
  assert.equal(guestView.status, 'playing');
  assert.equal(guestView.reviewWords.length, 0);

  // Guest submits valid word while host is paused; turn advances to คน2 skipping คน0
  f.time(5000);
  r = await f.cmd(1, 'submit', { text: 'ปลา', turn: guestView.turnNumber });
  assert.equal(r.players[r.turnIndex].name, 'คน2');

  // Paused host can submit and confirm a review while game continues
  r = await f.cmd(0, 'review', { wordId: firstWordId, analysis: noun(['ทะ', 'เล']) });
  await f.service.review(f.code, f.tokens[0], firstWordId, r.reviews[firstWordId].id);
  r = await f.cmd(0, 'confirmReview', { wordId: firstWordId, proposalId: r.reviews[firstWordId].id, useModel: true });
  assert.equal(r.reviews[firstWordId].status, 'approved');

  // Host resumes play mid-game without interrupting คน2
  f.time(6000);
  const currentDeadline = r.deadline;
  r = await f.cmd(0, 'resumeReview');
  assert.equal(r.players[0].paused, false);
  assert.equal(r.players[0].active, true);
  assert.equal(r.players[r.turnIndex].name, 'คน2');
  assert.equal(r.deadline, currentDeadline);

  // When คน2 submits, turn returns to คน0!
  r = await f.cmd(2, 'submit', { text: 'แมว', turn: r.turnNumber });
  assert.equal(r.players[r.turnIndex].name, 'คน0');
  f.db.close();
});

test('when only one playing player remains while host is paused, that player wins the set immediately', async () => {
  const f = await fixture(3, 'online', 30);
  let r = await f.start();

  // Host pauses (leaving คน1 and คน2 playing)
  f.time(2000);
  r = await f.cmd(0, 'pauseReview');
  assert.equal(r.players.filter((p) => p.active).length, 2);

  // คน1 submits, then คน2 surrenders -> only คน1 remains playing while คน0 is paused
  r = await f.cmd(1, 'submit', { text: 'ปลา', turn: r.turnNumber });
  r = await f.cmd(2, 'pass', { turn: r.turnNumber });

  assert.equal(r.status, 'ended');
  assert.equal(r.competition.setComplete, true);
  assert.equal(r.continuation, null);
  assert.equal(r.competition.winnerId, r.players[1].id);
  assert.deepEqual(r.pausedIds, []);
  await assert.rejects(() => f.cmd(0, 'resumeReview'), /จบแล้ว|ไม่ได้อยู่ในสถานะ/);
  f.db.close();
});

test('host pausing when only two active players remain ends the set immediately for the remaining player', async () => {
  const f = await fixture(2, 'online', 30);
  await f.start();
  const r = await f.cmd(0, 'pauseReview');
  assert.equal(r.status, 'ended');
  assert.equal(r.competition.setComplete, true);
  assert.equal(r.competition.winnerId, r.players[1].id);
  assert.equal(r.result.reason, 'pause');
  f.db.close();
});

test('shared mode pauseReview stops the whole clock and resumeReview continues the same chain', async () => {
  const f = await fixture(3, 'shared', 30);
  let r = await f.start();
  r = await f.cmd(0, 'submit', { text: 'ปลา', turn: r.turnNumber });
  const turnBeforePause = r.turnIndex;

  f.time(4000);
  r = await f.cmd(0, 'pauseReview');
  assert.equal(r.status, 'ended');
  assert.equal(r.deadline, null);
  assert.equal(r.chain[0].text, 'ปลา');

  f.time(15000);
  r = await f.cmd(0, 'resumeReview');
  assert.equal(r.status, 'playing');
  assert.equal(r.turnIndex, turnBeforePause);
  assert.equal(r.chain[0].text, 'ปลา');
  assert.equal(r.deadline, 45000);
  f.db.close();
});

test('only host can close the room; closing removes the room for all players and is retry-safe', async () => {
  const f = await fixture(3, 'online', 30);
  await assert.rejects(() => f.cmd(1, 'close'), /เจ้าของห้อง/);
  const closed = await f.cmd(0, 'close');
  assert.deepEqual(closed, { closed: true });
  await assert.rejects(() => f.cmd(1, 'read'), /ไม่พบห้องนี้แล้ว|เจ้าของห้อง/);
  const retry = await f.cmd(0, 'close');
  assert.deepEqual(retry, { closed: true });
  f.db.close();
});
