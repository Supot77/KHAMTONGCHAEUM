import assert from 'node:assert/strict';
import {
  createGame,
  startRound,
  submitWord,
  skipTurn,
  advanceTimeout,
  advanceContinuation,
  advanceStartCountdown,
  applyAnalyses,
} from '../lib/game.ts';
import { openChallenge, debate, readyToVote, castVote } from '../lib/challenge.ts';
import { playingIds } from '../lib/competition.ts';

function createMulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const NOUN_POOL = [
  ['ปลา', ['ปลา']],
  ['แมว', ['แมว']],
  ['นก', ['นก']],
  ['ช้าง', ['ช้าง']],
  ['ม้า', ['ม้า']],
  ['หมา', ['หมา']],
  ['ดิน', ['ดิน']],
  ['ลม', ['ลม']],
  ['ไฟ', ['ไฟ']],
  ['ฟ้า', ['ฟ้า']],
  ['ดาว', ['ดาว']],
  ['เมฆ', ['เมฆ']],
  ['ฝน', ['ฝน']],
  ['หิน', ['หิน']],
  ['ทราย', ['ทราย']],
  ['ไม้', ['ไม้']],
  ['ใบ', ['ใบ']],
  ['ดอก', ['ดอก']],
  ['รถ', ['รถ']],
  ['เรือ', ['เรือ']],
  ['บ้าน', ['บ้าน']],
  ['ตึก', ['ตึก']],
  ['โต๊ะ', ['โต๊ะ']],
  ['แก้ว', ['แก้ว']],
  ['ช้อน', ['ช้อน']],
  ['หม้อ', ['หม้อ']],
  ['สมุด', ['สมุด']],
  ['ปากกา', ['ปาก', 'กา']],
  ['ภูเขา', ['ภู', 'เขา']],
  ['แม่น้ำ', ['แม่', 'น้ำ']],
  ['ดวงจันทร์', ['ดวง', 'จันทร์']],
  ['สายรุ้ง', ['สาย', 'รุ้ง']],
];

const SEEDS = [
  ['ทะเล', ['ทะ', 'เล']],
  ['ท้องฟ้า', ['ท้อง', 'ฟ้า']],
  ['ป่าไม้', ['ป่า', 'ไม้']],
];

function simulateBatch({ runs, playerCount, randomStarter, setsPerRound = 3, maxSteps = 400 }) {
  const winsBySeat = Array(playerCount).fill(0);
  const reasons = {};
  let deadlocks = 0;
  let truncated = 0;
  let totalSteps = 0;
  let challengesResolved = 0;

  for (let seed = 1; seed <= runs; seed++) {
    const rng = createMulberry32(seed * 2654435761 + playerCount * 97 + (randomStarter ? 13 : 0));
    const names = Array.from({ length: playerCount }, (_, i) => `บอท${i + 1}`);
    const game = createGame('SIM234', 'online', [names[0]], 'hash-0', 30, 1000, setsPerRound, randomStarter);
    for (let i = 1; i < playerCount; i++) {
      game.players.push({ id: `p${i}`, name: names[i], tokenHash: `hash-${i}` });
    }

    let now = 1000;
    let steps = 0;
    const opening = SEEDS[Math.floor(rng() * SEEDS.length)];
    startRound(game, { text: opening[0], syllables: opening[1] }, now, rng, false);

    while (steps < maxSteps) {
      steps++;
      now += 1000;

      if (game.status === 'ended') {
        if (game.result?.reason) {
          reasons[game.result.reason] = (reasons[game.result.reason] ?? 0) + 1;
        }
        if (game.competition?.setComplete) {
          if (game.competition.set >= setsPerRound) break;
          const nextSeed = SEEDS[Math.floor(rng() * SEEDS.length)];
          startRound(game, { text: nextSeed[0], syllables: nextSeed[1] }, now, rng, false);
          continue;
        }
        if (game.continuation) {
          now = game.continuation.at + 10;
          if (!advanceContinuation(game, now)) {
            deadlocks++;
            break;
          }
          continue;
        }
        deadlocks++;
        break;
      }

      if (game.startCountdown) {
        now = game.startCountdown.at + 10;
        advanceStartCountdown(game, now);
        continue;
      }

      if (game.challenge && !['resolved', 'cancelled'].includes(game.challenge.phase)) {
        const c = game.challenge;
        if (c.phase === 'owner') {
          debate(game, c.ownerId, 'เชื่อมกันด้านความหมาย', true, now);
        } else if (c.phase === 'challenger') {
          debate(game, c.challengerId, 'ยังเห็นว่าไม่เชื่อม', true, now);
        } else if (c.phase === 'vote') {
          for (const vid of c.voterIds) {
            if (!Object.hasOwn(c.votes, vid)) {
              castVote(game, vid, rng() > 0.5, now);
              break;
            }
          }
          if (c.phase === 'resolved') challengesResolved++;
        } else {
          readyToVote(game, game.hostId, true);
        }
        continue;
      }

      const active = playingIds(game);
      if (active.length < 2) {
        deadlocks++;
        break;
      }
      const last = game.chain.at(-1);
      const currId = game.players[game.turnIndex].id;

      // Occasionally trigger challenge when >= 3 players remain and last word belongs to a player
      if (active.length >= 3 && last?.playerId && (!last.phaseId || last.phaseId === game.roundId) && rng() < 0.14) {
        const challengers = active.filter((id) => id !== currId && id !== last.playerId);
        if (challengers.length > 0) {
          const cid = challengers[Math.floor(rng() * challengers.length)];
          openChallenge(game, cid, last.id, game.turnNumber, 'ขอลองชาเลนจ์ความเชื่อมโยง', now);
          continue;
        }
      }

      const roll = rng();
      if (roll < 0.08) {
        skipTurn(game, currId, now, game.turnNumber);
      } else if (roll < 0.14) {
        now = (game.deadline ?? now) + 3500;
        advanceTimeout(game, now);
      } else {
        const [word, syls] = NOUN_POOL[Math.floor(rng() * NOUN_POOL.length)];
        const added = submitWord(game, currId, word, now, game.turnNumber);
        applyAnalyses(
          game,
          game.roundId,
          [{ id: added.id, analysis: { syllables: syls, category: 'noun', nounType: 'common', reason: 'คำนาม', suggestions: [], titleContext: '' } }],
          now
        );
      }
    }

    totalSteps += steps;
    const finished = Boolean(game.competition?.setComplete && game.competition.set >= setsPerRound);
    if (!finished) {
      truncated++;
    } else {
      const maxPts = Math.max(...game.players.map((p) => game.competition.roundPoints[p.id] ?? 0));
      const winners = game.players
        .map((p, idx) => ({ idx, pts: game.competition.roundPoints[p.id] ?? 0 }))
        .filter((x) => x.pts === maxPts);
      for (const w of winners) winsBySeat[w.idx] += 1 / winners.length;
    }
  }

  const winRatesPct = winsBySeat.map((w) => Number(((w / runs) * 100).toFixed(1)));
  return {
    playerCount,
    randomStarter,
    runs,
    deadlocks,
    truncated,
    avgSteps: Number((totalSteps / runs).toFixed(1)),
    challengesResolved,
    winRatesPct,
    reasons,
  };
}

const configs = [
  { runs: 300, playerCount: 2, randomStarter: false },
  { runs: 300, playerCount: 2, randomStarter: true },
  { runs: 300, playerCount: 3, randomStarter: false },
  { runs: 300, playerCount: 3, randomStarter: true },
  { runs: 300, playerCount: 4, randomStarter: true },
];

const results = configs.map(simulateBatch);
console.log(JSON.stringify(results, null, 2));
for (const r of results) {
  assert.equal(r.deadlocks, 0, `Deadlock detected in ${JSON.stringify(r)}`);
  assert.equal(r.truncated, 0, `Truncated match detected in ${JSON.stringify(r)}`);
}
const totalMatches = results.reduce((sum, r) => sum + r.runs, 0);
console.log(`PASS: ${totalMatches} simulated matches, 0 deadlocks, 0 truncated.`);
