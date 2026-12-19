// Phone features: keeping the screen awake, and short beeps for cues.
// Both are best effort: if the phone says no, the workout still runs.

let lock: WakeLockSentinel | null = null;
let wanted = false;
let onChange: (awake: boolean) => void = () => {};

export function onWakeChange(fn: (awake: boolean) => void) {
  onChange = fn;
}

export async function keepAwake(on: boolean) {
  wanted = on;
  if (!on) {
    try { await lock?.release(); } catch { /* already released */ }
    lock = null;
    return;
  }
  if (lock || document.visibilityState !== 'visible') return;
  try {
    if (!('wakeLock' in navigator)) throw new Error('not supported');
    lock = await navigator.wakeLock.request('screen');
    onChange(true);
    lock.addEventListener('release', () => {
      lock = null;
      if (wanted) onChange(false);
    });
  } catch {
    onChange(false);
  }
}

// The lock is dropped whenever the app is hidden; ask again when it comes back.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && wanted) void keepAwake(true);
});

// ---------------------------------------------------------------- sound

let ctx: AudioContext | null = null;

/** Must be called from a tap: phones only allow sound after the user touches something. */
export function unlockAudio() {
  try {
    ctx ??= new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume();
  } catch {
    ctx = null;
  }
}

function tone(freq: number, startIn: number, ms: number, gain = 0.25) {
  if (!ctx) return;
  try {
    const t = ctx.currentTime + startIn;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + ms / 1000);
    osc.connect(g).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + ms / 1000 + 0.05);
  } catch { /* no sound is fine */ }
}

export const cue = {
  tick: () => tone(880, 0, 120, 0.18),
  phase: () => { tone(988, 0, 160); tone(1319, 0.18, 220); },
  finish: () => { tone(784, 0, 180); tone(988, 0.2, 180); tone(1319, 0.4, 360); },
};
