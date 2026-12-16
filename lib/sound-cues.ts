export type SoundCue =
  | 'your_turn'
  | 'shared_turn'
  | 'elimination'
  | 'challenge'
  | 'victory'
  | 'urgent_tick'
  | 'notice';

const SOUND_PREF_KEY = 'khamtongchaeum-sound-v1';

let sharedAudioCtx: AudioContext | null = null;
let audioUnlocked = false;
let unlockBound = false;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedAudioCtx) {
    try {
      sharedAudioCtx = new Ctor();
    } catch {
      return null;
    }
  }
  return sharedAudioCtx;
}

/**
 * Binds once to early user interactions so Web Audio playback is permitted by browser autoplay policy.
 */
export function primeSoundCues(): void {
  if (typeof window === 'undefined' || unlockBound) return;
  unlockBound = true;
  const unlock = () => {
    audioUnlocked = true;
    const ctx = getAudioContext();
    if (ctx && ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
  };
  window.addEventListener('pointerdown', unlock, { passive: true });
  window.addEventListener('keydown', unlock, { passive: true });
}

export function readSoundEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    return localStorage.getItem(SOUND_PREF_KEY) !== 'off';
  } catch {
    return true;
  }
}

export function writeSoundEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(SOUND_PREF_KEY, enabled ? 'on' : 'off');
  } catch {
    /* ignore blocked storage */
  }
}

export function triggerHaptic(pattern: number | number[]): void {
  if (typeof navigator === 'undefined' || !('vibrate' in navigator)) return;
  try {
    navigator.vibrate(pattern);
  } catch {
    /* ignore unsupported vibration */
  }
}

type ToneStep = {
  freq: number;
  start: number;
  duration: number;
  type?: OscillatorType;
  gain?: number;
};

const CUE_SEQUENCES: Record<SoundCue, ToneStep[]> = {
  your_turn: [
    { freq: 523.25, start: 0, duration: 0.11, type: 'triangle', gain: 0.12 },
    { freq: 659.25, start: 0.08, duration: 0.16, type: 'triangle', gain: 0.13 },
  ],
  shared_turn: [
    { freq: 587.33, start: 0, duration: 0.08, type: 'sine', gain: 0.07 },
  ],
  elimination: [
    { freq: 329.63, start: 0, duration: 0.13, type: 'sawtooth', gain: 0.07 },
    { freq: 233.08, start: 0.11, duration: 0.24, type: 'triangle', gain: 0.11 },
  ],
  challenge: [
    { freq: 698.46, start: 0, duration: 0.09, type: 'triangle', gain: 0.1 },
    { freq: 698.46, start: 0.13, duration: 0.12, type: 'triangle', gain: 0.11 },
  ],
  victory: [
    { freq: 523.25, start: 0, duration: 0.1, type: 'triangle', gain: 0.11 },
    { freq: 659.25, start: 0.09, duration: 0.1, type: 'triangle', gain: 0.11 },
    { freq: 783.99, start: 0.18, duration: 0.22, type: 'triangle', gain: 0.13 },
  ],
  urgent_tick: [
    { freq: 880, start: 0, duration: 0.045, type: 'sine', gain: 0.06 },
  ],
  notice: [
    { freq: 493.88, start: 0, duration: 0.09, type: 'sine', gain: 0.08 },
  ],
};

/**
 * Plays a lightweight synthesized cue via Web Audio when sound is enabled and unlocked.
 */
export function playSoundCue(cue: SoundCue, enabled: boolean): void {
  if (!enabled || !audioUnlocked) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }
  if (ctx.state !== 'running') return;

  const base = ctx.currentTime;
  for (const step of CUE_SEQUENCES[cue]) {
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();
    osc.type = step.type ?? 'sine';
    osc.frequency.setValueAtTime(step.freq, base + step.start);
    const peak = step.gain ?? 0.09;
    amp.gain.setValueAtTime(0.0001, base + step.start);
    amp.gain.linearRampToValueAtTime(peak, base + step.start + 0.015);
    amp.gain.exponentialRampToValueAtTime(0.0001, base + step.start + step.duration);
    osc.connect(amp);
    amp.connect(ctx.destination);
    osc.start(base + step.start);
    osc.stop(base + step.start + step.duration + 0.02);
  }
}
