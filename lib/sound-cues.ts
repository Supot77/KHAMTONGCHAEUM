export type SoundCue =
  | 'your_turn'
  | 'shared_turn'
  | 'elimination'
  | 'challenge'
  | 'victory'
  | 'urgent_tick'
  | 'notice';

const SOUND_PREF_KEY = 'khamtongchaeum-sound-v1';
const MAX_CONCURRENT_VOICES = 6;

let sharedAudioCtx: AudioContext | null = null;
let audioUnlocked = false;
let unlockBound = false;
let activeVoices = 0;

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
  cutoff?: number;
  jitter?: boolean;
};

// Warm, low-pass filtered timbres prevent harsh fatigue over long party sessions.
const CUE_SEQUENCES: Record<SoundCue, ToneStep[]> = {
  your_turn: [
    { freq: 523.25, start: 0, duration: 0.11, type: 'triangle', gain: 0.11, cutoff: 1500, jitter: true },
    { freq: 659.25, start: 0.08, duration: 0.16, type: 'triangle', gain: 0.12, cutoff: 1500, jitter: true },
  ],
  shared_turn: [
    { freq: 587.33, start: 0, duration: 0.08, type: 'sine', gain: 0.07, cutoff: 1300, jitter: true },
  ],
  elimination: [
    { freq: 311.13, start: 0, duration: 0.14, type: 'triangle', gain: 0.1, cutoff: 780 },
    { freq: 233.08, start: 0.12, duration: 0.25, type: 'triangle', gain: 0.12, cutoff: 680 },
  ],
  challenge: [
    { freq: 698.46, start: 0, duration: 0.09, type: 'triangle', gain: 0.09, cutoff: 1400, jitter: true },
    { freq: 698.46, start: 0.13, duration: 0.12, type: 'triangle', gain: 0.1, cutoff: 1400, jitter: true },
  ],
  victory: [
    { freq: 523.25, start: 0, duration: 0.1, type: 'triangle', gain: 0.1, cutoff: 1800 },
    { freq: 659.25, start: 0.09, duration: 0.1, type: 'triangle', gain: 0.1, cutoff: 1800 },
    { freq: 783.99, start: 0.18, duration: 0.22, type: 'triangle', gain: 0.12, cutoff: 2000 },
  ],
  urgent_tick: [
    { freq: 840, start: 0, duration: 0.045, type: 'sine', gain: 0.055, cutoff: 1400, jitter: true },
  ],
  notice: [
    { freq: 493.88, start: 0, duration: 0.09, type: 'sine', gain: 0.075, cutoff: 1400, jitter: true },
  ],
};

export function jitterFactor(rng: () => number = Math.random, spread = 0.06): number {
  return 1 + (rng() * 2 - 1) * spread;
}

export function cueUsesLowPass(cue: SoundCue): boolean {
  return CUE_SEQUENCES[cue].every((s) => (s.cutoff ?? 0) > 0 && s.type !== 'sawtooth' && s.type !== 'square');
}

/**
 * Plays a lightweight synthesized cue via Web Audio when sound is enabled, unlocked, and tab is visible.
 */
export function playSoundCue(cue: SoundCue, enabled: boolean): void {
  if (!enabled || !audioUnlocked) return;
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
  const ctx = getAudioContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }
  if (ctx.state !== 'running') return;

  const base = ctx.currentTime;
  for (const step of CUE_SEQUENCES[cue]) {
    if (activeVoices >= MAX_CONCURRENT_VOICES) break;
    activeVoices++;
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const amp = ctx.createGain();
    const freqMul = step.jitter ? jitterFactor(Math.random, 0.06) : 1;
    const gainMul = step.jitter ? jitterFactor(Math.random, 0.08) : 1;

    osc.type = step.type ?? 'triangle';
    osc.frequency.setValueAtTime(step.freq * freqMul, base + step.start);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(step.cutoff ?? 1400, base + step.start);

    const peak = (step.gain ?? 0.09) * gainMul;
    amp.gain.setValueAtTime(0.0001, base + step.start);
    amp.gain.linearRampToValueAtTime(peak, base + step.start + 0.014);
    amp.gain.exponentialRampToValueAtTime(0.0001, base + step.start + step.duration);

    osc.connect(filter);
    filter.connect(amp);
    amp.connect(ctx.destination);
    osc.onended = () => {
      activeVoices = Math.max(0, activeVoices - 1);
    };
    osc.start(base + step.start);
    osc.stop(base + step.start + step.duration + 0.02);
  }
}
