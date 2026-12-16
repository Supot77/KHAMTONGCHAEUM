import test from 'node:test';
import assert from 'node:assert/strict';
import {
  playSoundCue,
  primeSoundCues,
  readSoundEnabled,
  triggerHaptic,
  writeSoundEnabled,
} from '../lib/sound-cues.ts';

test('sound-cues guards safely when window/navigator are absent in Node SSR', () => {
  assert.equal(readSoundEnabled(), true);
  assert.doesNotThrow(() => {
    writeSoundEnabled(false);
    primeSoundCues();
    playSoundCue('your_turn', true);
    playSoundCue('elimination', false);
    triggerHaptic([30, 40]);
  });
});

test('readSoundEnabled and writeSoundEnabled round-trip preference via storage', () => {
  const store = new Map();
  const prevWindow = globalThis.window;
  const prevLocalStorage = globalThis.localStorage;
  const storageMock = {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, val) => store.set(key, String(val)),
  };

  Object.defineProperty(globalThis, 'window', {
    value: { localStorage: storageMock, addEventListener: () => {} },
    configurable: true,
  });
  Object.defineProperty(globalThis, 'localStorage', {
    value: storageMock,
    configurable: true,
  });

  try {
    assert.equal(readSoundEnabled(), true);
    writeSoundEnabled(false);
    assert.equal(readSoundEnabled(), false);
    writeSoundEnabled(true);
    assert.equal(readSoundEnabled(), true);
  } finally {
    if (prevWindow === undefined) delete globalThis.window;
    else Object.defineProperty(globalThis, 'window', { value: prevWindow, configurable: true });
    if (prevLocalStorage === undefined) delete globalThis.localStorage;
    else Object.defineProperty(globalThis, 'localStorage', { value: prevLocalStorage, configurable: true });
  }
});
