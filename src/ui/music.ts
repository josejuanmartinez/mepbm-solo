/**
 * Background music: plays the procedural score of `logic/musicScore.ts` with small
 * WebAudio synths (no audio files). One mood at a time (title / game / end), crossfaded.
 * On by default (localStorage `mepbm.music`); starts after the first user gesture.
 * Ducks under voice lines (`duckMusic`).
 */
import { composePhrase, midiToFreq, MOODS, PHRASE_BEATS, type MusicEvent, type MusicMood } from './logic/musicScore';
import { audioContext } from './sound';

const KEY = 'mepbm.music';
const VOLUME = 0.22;
let level = 100;
try {
  const saved = Number(localStorage.getItem('mepbm.musicLevel') ?? 100);
  if (Number.isFinite(saved) && saved>=0 && saved<=100) level=saved;
} catch { /* session only */ }
export function musicLevel() { return level; }
export function setMusicLevel(value:number) {
  level=Math.max(0,Math.min(100,value));
  try { localStorage.setItem('mepbm.musicLevel',String(level)); } catch { /* session only */ }
  session?.adjust();
}
const LOOKAHEAD = 2.5; // seconds scheduled ahead (background tabs tick about once a second)
const TICK_MS = 250;
const FADE = 1.6;

let enabled: boolean | null = null;
let wanted: MusicMood | null = null;
let session: Session | null = null;
let duckUntil = 0;
const listeners = new Set<(on: boolean) => void>();

export function musicEnabled(): boolean {
  if (enabled === null) {
    try {
      enabled = window.localStorage.getItem(KEY) !== 'off';
    } catch {
      enabled = true;
    }
  }
  return enabled;
}

export function setMusicEnabled(on: boolean): void {
  enabled = on;
  try {
    window.localStorage.setItem(KEY, on ? 'on' : 'off');
  } catch {
    /* ignore */
  }
  for (const l of listeners) l(on);
  refresh();
}

export function onMusicChange(cb: (on: boolean) => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

/** Switch to a mood's music (or silence with null); the same mood keeps playing. */
export function playMusic(mood: MusicMood | null): void {
  wanted = mood;
  refresh();
}

/** Lower the music for `seconds` (a voice line is playing). */
export function duckMusic(seconds: number): void {
  if (!session) return;
  duckUntil = Math.max(duckUntil, session.ac.currentTime + seconds);
  session.applyDuck();
}

function refresh(): void {
  const mood = musicEnabled() ? wanted : null;
  if (session?.mood === mood) return;
  session?.stop();
  session = null;
  if (!mood) return;
  try {
    const ac = audioContext();
    if (ac) session = new Session(ac, mood);
  } catch {
    /* music is optional */
  }
}

let reverbBuffer: AudioBuffer | null = null;

/** A synthetic hall: decaying stereo noise. */
function reverbImpulse(ac: AudioContext): AudioBuffer {
  if (reverbBuffer && reverbBuffer.sampleRate === ac.sampleRate) return reverbBuffer;
  const len = Math.floor(ac.sampleRate * 2.8);
  const buf = ac.createBuffer(2, len, ac.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
  }
  reverbBuffer = buf;
  return buf;
}

let noiseBuffer: AudioBuffer | null = null;
function noise(ac: AudioContext): AudioBuffer {
  if (noiseBuffer && noiseBuffer.sampleRate === ac.sampleRate) return noiseBuffer;
  const buf = ac.createBuffer(1, Math.floor(ac.sampleRate * 0.5), ac.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  noiseBuffer = buf;
  return buf;
}

class Session {
  private readonly out: GainNode;
  private readonly duck: GainNode;
  private readonly dry: GainNode;
  private readonly wet: GainNode;
  private readonly timer: ReturnType<typeof setInterval>;
  private readonly seed = (Math.random() * 0xffffffff) >>> 0;
  private phrase = 0;
  private nextPhraseAt: number;

  constructor(readonly ac: AudioContext, readonly mood: MusicMood) {
    this.out = ac.createGain();
    this.out.gain.setValueAtTime(0.0001, ac.currentTime);
    this.out.gain.linearRampToValueAtTime(VOLUME*level/100, ac.currentTime + FADE);
    this.duck = ac.createGain();
    this.dry = ac.createGain();
    this.wet = ac.createGain();
    this.wet.gain.value = 0.35;
    const verb = ac.createConvolver();
    verb.buffer = reverbImpulse(ac);
    this.dry.connect(this.duck);
    this.wet.connect(verb).connect(this.duck);
    this.duck.connect(this.out).connect(ac.destination);
    this.applyDuck();
    this.nextPhraseAt = ac.currentTime + 0.3;
    this.timer = setInterval(() => this.tick(), TICK_MS);
    this.tick();
  }

  applyDuck(): void {
    const now = this.ac.currentTime;
    const g = this.duck.gain;
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    if (duckUntil > now) {
      g.linearRampToValueAtTime(0.35, now + 0.25);
      g.setValueAtTime(0.35, duckUntil);
      g.linearRampToValueAtTime(1, duckUntil + 0.8);
    } else {
      g.linearRampToValueAtTime(1, now + 0.25);
    }
  }

  adjust(): void {
    const now=this.ac.currentTime;
    this.out.gain.cancelScheduledValues(now);
    this.out.gain.setTargetAtTime(VOLUME*level/100,now,.04);
  }

  stop(): void {
    clearInterval(this.timer);
    const now = this.ac.currentTime;
    this.out.gain.cancelScheduledValues(now);
    this.out.gain.setValueAtTime(Math.max(0.0001, this.out.gain.value), now);
    this.out.gain.exponentialRampToValueAtTime(0.0001, now + FADE);
    const out = this.out;
    setTimeout(() => out.disconnect(), (FADE + 0.2) * 1000);
  }

  private tick(): void {
    // A suspended context (no gesture yet) does not advance: wait, then start in time.
    if (this.ac.state !== 'running') {
      this.nextPhraseAt = this.ac.currentTime + 0.3;
      return;
    }
    // After a long stall (tab asleep), restart from now instead of rushing to catch up.
    if (this.nextPhraseAt < this.ac.currentTime) this.nextPhraseAt = this.ac.currentTime + 0.1;
    while (this.nextPhraseAt < this.ac.currentTime + LOOKAHEAD) {
      const def = MOODS[this.mood];
      const spb = 60 / def.bpm;
      for (const e of composePhrase(def, this.phrase, this.seed)) this.note(e, this.nextPhraseAt + e.t * spb, e.dur * spb);
      this.nextPhraseAt += PHRASE_BEATS * spb;
      this.phrase++;
    }
  }

  private send(node: AudioNode, wet: number): void {
    node.connect(this.dry);
    if (wet > 0) {
      const g = this.ac.createGain();
      g.gain.value = wet;
      node.connect(g).connect(this.wet);
    }
  }

  private env(t: number, dur: number, peak: number, attack: number, release: number): GainNode {
    const g = this.ac.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + attack);
    g.gain.setValueAtTime(peak, t + Math.max(attack, dur - release * 0.3));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur + release);
    return g;
  }

  private osc(type: OscillatorType, freq: number, t: number, end: number, detune = 0): OscillatorNode {
    const o = this.ac.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    o.detune.value = detune;
    o.start(t);
    o.stop(end);
    return o;
  }

  private note(e: MusicEvent, t: number, dur: number): void {
    const ac = this.ac;
    const f = midiToFreq(e.midi);
    switch (e.voice) {
      case 'lead': {
        // recorder-ish: soft square + triangle, low-passed, with delayed vibrato
        const g = this.env(t, dur, 0.11 * e.vel, 0.04, 0.18);
        const lp = ac.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 2200;
        const end = t + dur + 0.25;
        const a = this.osc('triangle', f, t, end);
        const b = this.osc('square', f, t, end, 4);
        const bg = ac.createGain();
        bg.gain.value = 0.25;
        if (dur > 0.5) {
          const lfo = this.osc('sine', 5.2, t, end);
          const depth = ac.createGain();
          depth.gain.setValueAtTime(0, t);
          depth.gain.linearRampToValueAtTime(f * 0.006, t + Math.min(dur, 0.6));
          lfo.connect(depth);
          depth.connect(a.frequency);
          depth.connect(b.frequency);
        }
        a.connect(lp);
        b.connect(bg).connect(lp);
        lp.connect(g);
        this.send(g, 0.6);
        break;
      }
      case 'harp': {
        // plucked: bright attack, fast exponential decay
        const g = ac.createGain();
        const peak = 0.07 * e.vel;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(peak, t + 0.005);
        g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(0.6, dur));
        const lp = ac.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(3500, t);
        lp.frequency.exponentialRampToValueAtTime(700, t + 0.4);
        const end = t + Math.max(0.6, dur) + 0.05;
        this.osc('triangle', f, t, end).connect(lp);
        const h = ac.createGain();
        h.gain.value = 0.3;
        this.osc('sine', f * 2, t, end).connect(h).connect(lp);
        lp.connect(g);
        this.send(g, 0.5);
        break;
      }
      case 'pad': {
        // strings: two detuned saws, dark low-pass, slow swell
        const g = this.env(t, dur, 0.022 * e.vel, Math.min(1.2, dur * 0.4), 1.2);
        const lp = ac.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 900;
        const end = t + dur + 1.3;
        this.osc('sawtooth', f, t, end, -7).connect(lp);
        this.osc('sawtooth', f, t, end, 7).connect(lp);
        lp.connect(g);
        this.send(g, 0.7);
        break;
      }
      case 'bass': {
        const g = this.env(t, dur, 0.12 * e.vel, 0.03, 0.4);
        const lp = ac.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 500;
        this.osc('triangle', f, t, t + dur + 0.45).connect(lp);
        lp.connect(g);
        this.send(g, 0.2);
        break;
      }
      case 'drum': {
        // frame drum: pitch-dropping thump + a breath of filtered noise
        const low = e.midi === 0;
        const g = ac.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime((low ? 0.22 : 0.06) * e.vel, t + 0.004);
        g.gain.exponentialRampToValueAtTime(0.0001, t + (low ? 0.35 : 0.08));
        if (low) {
          const o = this.osc('sine', 110, t, t + 0.4);
          o.frequency.exponentialRampToValueAtTime(48, t + 0.3);
          o.connect(g);
        }
        const n = ac.createBufferSource();
        n.buffer = noise(ac);
        const bp = ac.createBiquadFilter();
        bp.type = low ? 'lowpass' : 'bandpass';
        bp.frequency.value = low ? 300 : 2500;
        const ng = ac.createGain();
        ng.gain.value = low ? 0.5 : 1;
        n.connect(bp).connect(ng).connect(g);
        n.start(t);
        n.stop(t + 0.4);
        this.send(g, 0.25);
        break;
      }
    }
  }
}
