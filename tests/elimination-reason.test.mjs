import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyAnalyses,
  createGame,
  publicGame,
  rollback,
  skipTurn,
  startRound,
  submitWord,
  advanceTimeout,
} from '../lib/game.ts';
import { describeElimination } from '../lib/elimination-reason.ts';

function setup3Players() {
  const g = createGame('ABC234', 'shared', ['เอ', 'บี', 'ซี'], 'hash', 30, 1000, 5, false);
  startRound(g, { text: 'ทะเล', syllables: ['ทะ', 'เล'] }, 1000);
  return g;
}

test('describeElimination explains timeout, surrender, and human rejection clearly', () => {
  const g1 = setup3Players();
  advanceTimeout(g1, 35000);
  const d1 = describeElimination(publicGame(g1, 1, g1.hostId, 35000));
  assert.match(d1?.title ?? '', /หมดเวลา/);

  const g2 = setup3Players();
  skipTurn(g2, g2.hostId, 2000, g2.turnNumber);
  const d2 = describeElimination(publicGame(g2, 1, g2.hostId, 2000));
  assert.match(d2?.title ?? '', /ยอมแพ้/);

  const g3 = setup3Players();
  const w = submitWord(g3, g3.hostId, 'ปลา', 2000, g3.turnNumber);
  rollback(g3, w.id, 'human', [], 3000);
  const d3 = describeElimination(publicGame(g3, 1, g3.hostId, 3000));
  assert.match(d3?.title ?? '', /เจ้าของห้องตัดสิน/);
  assert.match(d3?.title ?? '', /ปลา/);
});

test('describeElimination explains not_noun and duplicate with details', () => {
  const g1 = setup3Players();
  const w1 = submitWord(g1, g1.hostId, 'วิ่ง', 2000, g1.turnNumber);
  applyAnalyses(
    g1,
    g1.roundId,
    [
      {
        id: w1.id,
        analysis: {
          syllables: ['วิ่ง'],
          category: 'verb',
          nounType: 'none',
          reason: 'เป็นคำกริยา ไม่ใช่คำนาม',
          suggestions: ['การวิ่ง'],
          titleContext: '',
        },
      },
    ],
    3000
  );
  const d1 = describeElimination(publicGame(g1, 1, g1.hostId, 3000));
  assert.match(d1?.title ?? '', /ไม่ผ่านกติกาคำนาม/);
  assert.match(d1?.detail ?? '', /คำกริยา/);

  const g2 = setup3Players();
  const w2 = submitWord(g2, g2.hostId, 'ทะเลสาบ', 2000, g2.turnNumber);
  applyAnalyses(
    g2,
    g2.roundId,
    [
      {
        id: w2.id,
        analysis: {
          syllables: ['ทะ', 'เล', 'สาบ'],
          category: 'noun',
          nounType: 'common',
          reason: 'คำนาม',
          suggestions: [],
          titleContext: '',
        },
      },
    ],
    3000
  );
  const d2 = describeElimination(publicGame(g2, 1, g2.hostId, 3000));
  assert.match(d2?.title ?? '', /พยางค์ซ้ำกับ/);
  assert.match(d2?.detail ?? '', /ทะ \/ เล/);
});
