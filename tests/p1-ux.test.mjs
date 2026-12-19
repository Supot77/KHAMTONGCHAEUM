import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildInviteUrl, parseRoomFromSearch, sanitizeRoomCode } from '../lib/invite.ts';
import { cueUsesLowPass, jitterFactor } from '../lib/sound-cues.ts';

test('invite helpers sanitize codes, parse ?room=, and build safe invite URLs', () => {
  assert.equal(sanitizeRoomCode('ab-c 0o1i 23456'), 'ABC234');
  assert.equal(parseRoomFromSearch('?room=ab23cd'), 'AB23CD');
  assert.equal(parseRoomFromSearch('?room=0OI12'), null);
  assert.equal(parseRoomFromSearch('?foo=bar'), null);
  assert.equal(buildInviteUrl('https://game.example/', 'k2m9pq'), 'https://game.example/?room=K2M9PQ');
});

test('all Web Audio cues avoid raw saw/square waves and apply low-pass filtering + jitter', () => {
  for (const cue of ['your_turn', 'shared_turn', 'elimination', 'challenge', 'victory', 'urgent_tick', 'notice']) {
    assert.equal(cueUsesLowPass(cue), true, `${cue} must be low-pass filtered and rounded`);
  }
  assert.ok(jitterFactor(() => 0, 0.06) >= 0.939);
  assert.ok(jitterFactor(() => 1, 0.06) <= 1.061);
});

test('globals.css enforces >= 12px Thai font floor and 100vh fallback', () => {
  const css = readFileSync(new URL('../app/globals.css', import.meta.url), 'utf8');
  assert.equal(/font-size:\s*(?:[0-9]|10|11)px/.test(css), false, 'found sub-12px font-size');
  assert.match(css, /min-height:\s*100vh;/);
  assert.match(css, /var\(--app-vh,\s*100dvh\)/);
  assert.match(css, /transition-property:\s*opacity/);
});
