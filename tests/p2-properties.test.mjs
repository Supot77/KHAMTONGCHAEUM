import test from 'node:test';
import assert from 'node:assert/strict';
import * as fc from 'fast-check';
import {
  createGame,
  startRound,
  submitWord,
  skipTurn,
  advanceTimeout,
  advanceContinuation,
  advanceStartCountdown,
  voteAbandonRound,
  publicGame,
  normalize,
  duplicateKey,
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

const VOCAB = [
  ['ปลา', ['ปลา']],
  ['แมว', ['แมว']],
  ['นก', ['นก']],
  ['ช้าง', ['ช้าง']],
  ['ดิน', ['ดิน']],
  ['ลม', ['ลม']],
  ['ไฟ', ['ไฟ']],
  ['ฟ้า', ['ฟ้า']],
  ['ดาว', ['ดาว']],
  ['เมฆ', ['เมฆ']],
  ['รถ', ['รถ']],
  ['เรือ', ['เรือ']],
  ['บ้าน', ['บ้าน']],
  ['ต้น', ['ต้น']],
  ['ใบ', ['ใบ']],
  ['ดอก', ['ดอก']],
  ['ฝน', ['ฝน']],
  ['ทราย', ['ทราย']],
  ['หิน', ['หิน']],
  ['ไม้', ['ไม้']],
];

function checkInvariants(state, expectedPlayerIds) {
  const ids = state.players.map((p) => p.id).sort();
  assert.deepEqual(ids, expectedPlayerIds);
  assert.ok(state.turnIndex >= 0 && state.turnIndex < state.players.length);
  const c = state.competition;
  if (c) {
    for (const p of state.players) {
      const total = c.totals[p.id] ?? 0;
      const round = c.roundPoints[p.id] ?? 0;
      const setPts = c.setPoints[p.id] ?? 0;
      assert.ok(Number.isInteger(total) && total >= 0);
      assert.ok(Number.isInteger(round) && round >= 0);
      assert.ok(Number.isInteger(setPts) && setPts >= 0);
      assert.ok(total >= round && round >= setPts);
    }
    const union = [...c.activeIds, ...c.eliminated].sort();
    assert.deepEqual(union, expectedPlayerIds);
    assert.equal(new Set(union).size, expectedPlayerIds.length);
  }
  if (state.status === 'playing' && !state.startCountdown) {
    const curr = state.players[state.turnIndex];
    assert.ok(playingIds(state).includes(curr.id), 'current player must be active and unpaused');
  }
}

function checkAntiLeak(state, secretTokens, viewerId) {
  const view = publicGame(state, 1, viewerId, 5000);
  const serialized = JSON.stringify(view);
  for (const tok of secretTokens) {
    assert.equal(serialized.includes(tok), false, 'leaked tokenHash');
  }
  assert.equal('processed' in view, false);
  assert.equal('lease' in view, false);
  assert.equal('archiveWords' in view, false);
  assert.equal('carriedWords' in view, false);
  if (state.submission) {
    assert.equal('text' in (view.submission ?? {}), false, 'leaked pending submission text');
  }
  if (state.challenge) {
    assert.equal('votes' in view.challenge, false, 'leaked raw votes map');
  }
  for (const ev of view.events) {
    assert.equal('removed' in ev, false, 'leaked archived removed array');
  }
}

test('property: conservation, score monotonicity, anti-leak, and rollback safety across random sequences', async () => {
  await fc.assert(
    fc.property(
      fc.integer({ min: 1, max: 1_000_000 }),
      fc.integer({ min: 2, max: 5 }),
      fc.array(fc.integer({ min: 0, max: 11 }), { minLength: 10, maxLength: 60 }),
      (seed, playerCount, ops) => {
        const rng = createMulberry32(seed);
        const names = Array.from({ length: playerCount }, (_, i) => `ผู้เล่น${i}`);
        const hostToken = `secret_host_hash_${seed}`;
        const game = createGame('ABC234', 'online', [names[0]], hostToken, 30, 1000, 3, true);
        const tokens = [hostToken];
        for (let i = 1; i < playerCount; i++) {
          const tok = `secret_guest_hash_${seed}_${i}`;
          tokens.push(tok);
          game.players.push({ id: `p-${seed}-${i}`, name: names[i], tokenHash: tok });
        }
        const expectedIds = game.players.map((p) => p.id).sort();
        let now = 1000;
        startRound(game, { text: 'ทะเล', syllables: ['ทะ', 'เล'] }, now, rng, true);

        for (const op of ops) {
          now += 2000;
          const before = structuredClone(game);
          const actorIdx = Math.floor(rng() * game.players.length);
          const actorId = game.players[actorIdx].id;
          try {
            if (op <= 3) {
              const [word, syls] = VOCAB[Math.floor(rng() * VOCAB.length)];
              const added = submitWord(game, actorId, word, now, game.turnNumber);
              applyAnalyses(
                game,
                game.roundId,
                [{ id: added.id, analysis: { syllables: syls, category: 'noun', nounType: 'common', reason: 'คำนาม', suggestions: [], titleContext: '' } }],
                now
              );
            } else if (op === 4) {
              skipTurn(game, actorId, now, game.turnNumber);
            } else if (op === 5) {
              advanceStartCountdown(game, now);
              advanceContinuation(game, now);
              advanceTimeout(game, now + 35_000);
            } else if (op === 6 && game.chain.at(-1)) {
              openChallenge(game, actorId, game.chain.at(-1).id, game.turnNumber, 'สงสัยความเชื่อมโยง', now);
            } else if (op === 7 && game.challenge) {
              debate(game, actorId, 'อธิบายเพิ่ม', true, now);
            } else if (op === 8 && game.challenge) {
              readyToVote(game, actorId, actorId === game.hostId);
            } else if (op === 9 && game.challenge) {
              castVote(game, actorId, rng() > 0.5, now);
            } else if (op === 10) {
              voteAbandonRound(game, actorId, rng() > 0.3, game.players.map((p) => p.id));
            } else if (game.status === 'ended' && game.competition?.setComplete && game.competition.set < 3) {
              startRound(game, { text: 'ภูเขา', syllables: ['ภู', 'เขา'] }, now, rng, false);
            }
          } catch {
            assert.deepEqual(game, before, 'rejected command must not mutate state');
          }
          checkInvariants(game, expectedIds);
          checkAntiLeak(game, tokens, actorId);
        }
        return true;
      }
    ),
    { numRuns: 200 }
  );
});

test('property: Thai normalization and duplicateKey are idempotent and unify split sara am + ZWSP', () => {
  fc.assert(
    fc.property(
      fc.string({ minLength: 1, maxLength: 24 }),
      (raw) => {
        const cleaned = normalize(raw);
        assert.equal(normalize(cleaned), cleaned);
        assert.equal(duplicateKey(cleaned), duplicateKey(raw));
        const withZwsp = `\u200B${cleaned}\uFEFF`;
        assert.equal(normalize(withZwsp), cleaned);
        assert.equal(duplicateKey(withZwsp), duplicateKey(raw));
        return true;
      }
    ),
    { numRuns: 250 }
  );
  // Explicit split sara am (ํ + tone + า) equivalence
  assert.equal(duplicateKey('น\u0E4D\u0E49\u0E32'), duplicateKey('น้ำ'));
});
