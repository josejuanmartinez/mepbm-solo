/**
 * Tiny WebAudio sound effects (generated square/triangle blips, no assets).
 * Off by default; the choice is remembered in localStorage.
 */

export type Sfx = 'click' | 'select' | 'open' | 'seal' | 'error' | 'fanfare' | 'done';

const KEY = 'mepbm.sound';
let enabled: boolean | null = null;
let ac: AudioContext | null = null;
const listeners = new Set<(on: boolean) => void>();

export function soundEnabled(): boolean {
  if (enabled === null) {
    try {
      enabled = window.localStorage.getItem(KEY) !== 'off';
    } catch {
      enabled = true;
    }
  }
  return enabled;
}

export function setSoundEnabled(on: boolean): void {
  enabled = on;
  try {
    window.localStorage.setItem(KEY, on ? 'on' : 'off');
  } catch {
    /* ignore */
  }
  for (const l of listeners) l(on);
  if (on) sfx('select');
}

export function onSoundChange(cb: (on: boolean) => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

type Note = [freq: number, start: number, dur: number, type?: OscillatorType, gain?: number];

const SOUNDS: Record<Sfx, Note[]> = {
  click: [[660, 0, 0.04, 'square', 0.05]],
  select: [
    [523, 0, 0.05, 'square', 0.05],
    [784, 0.05, 0.07, 'square', 0.05],
  ],
  open: [
    [392, 0, 0.06, 'triangle', 0.09],
    [523, 0.06, 0.06, 'triangle', 0.09],
    [659, 0.12, 0.1, 'triangle', 0.09],
  ],
  seal: [
    [110, 0, 0.18, 'square', 0.08],
    [82, 0.02, 0.25, 'triangle', 0.12],
  ],
  error: [
    [220, 0, 0.08, 'square', 0.06],
    [165, 0.09, 0.12, 'square', 0.06],
  ],
  /** A council to-do item completed: a quick rising chime. */
  done: [
    [784, 0, 0.06, 'square', 0.045],
    [1175, 0.06, 0.06, 'square', 0.045],
    [1568, 0.12, 0.16, 'triangle', 0.06],
  ],
  fanfare: [
    [523, 0, 0.1, 'square', 0.05],
    [659, 0.1, 0.1, 'square', 0.05],
    [784, 0.2, 0.1, 'square', 0.05],
    [1047, 0.3, 0.25, 'square', 0.05],
  ],
};

/** The shared AudioContext (sound effects and music), created on first use; null without WebAudio. */
export function audioContext(): AudioContext | null {
  if (ac) return ac;
  if (typeof window === 'undefined') return null;
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  ac = new Ctor();
  // Browsers start audio suspended until a user gesture: resume on the first one.
  const wake = (): void => {
    if (ac?.state === 'suspended') void ac.resume();
  };
  window.addEventListener('pointerdown', wake, { capture: true });
  window.addEventListener('keydown', wake, { capture: true });
  return ac;
}

export const sfx = (kind: Sfx): void => play(SOUNDS[kind]);

const SCALE = [262, 330, 392, 440, 523, 659];
/** One bell of a six-note scale (rune stones). */
export const chime = (i: number): void => play([[SCALE[i % SCALE.length]!, 0, 0.32, 'triangle', 0.1]]);

function play(notes: Note[]): void {
  if (!soundEnabled()) return;
  try {
    const ac = audioContext();
    if (!ac) return;
    if (ac.state === 'suspended') void ac.resume();
    const t0 = ac.currentTime + 0.01;
    for (const [freq, start, dur, type = 'square', gain = 0.06] of notes) {
      const o = ac.createOscillator();
      const g = ac.createGain();
      o.type = type;
      o.frequency.setValueAtTime(freq, t0 + start);
      g.gain.setValueAtTime(gain, t0 + start);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + start + dur);
      o.connect(g).connect(ac.destination);
      o.start(t0 + start);
      o.stop(t0 + start + dur + 0.02);
    }
  } catch {
    /* audio is optional */
  }
}

/** Play a soft click for every button press (delegated, installed once). */
export function installClickSounds(root: HTMLElement | Document = document): void {
  root.addEventListener('click', (e) => {
    const t = e.target instanceof Element ? e.target.closest('button') : null;
    if (t && !(t as HTMLButtonElement).disabled && !t.classList.contains('no-sfx')) sfx('click');
  });
}
