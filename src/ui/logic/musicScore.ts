/**
 * Procedural music score: composes 8-bar phrases of modal, vaguely medieval music
 * (drone/bass, string pad, harp arpeggios, recorder-like lead, frame drum) from a seed.
 * Pure (no DOM, no audio): `ui/music.ts` turns the events into WebAudio notes.
 * All melodies are generated here, none is taken from any existing piece.
 */
import { createRng, type Rng } from '../../engine/rng';

export type MusicMood = 'title' | 'game' | 'end';
export type MusicVoice = 'lead' | 'harp' | 'pad' | 'bass' | 'drum';

export interface MusicEvent {
  /** Start, in beats from the phrase start. */
  t: number;
  /** Length in beats. */
  dur: number;
  /** MIDI note number (drum: 0 = low thump, 1 = light tap). */
  midi: number;
  voice: MusicVoice;
  /** 0..1 loudness. */
  vel: number;
}

export interface MoodDef {
  bpm: number;
  /** MIDI note of the tonic. */
  root: number;
  /** Semitone offsets of the 7 scale degrees. */
  mode: readonly number[];
  /** Scale degree (0-based) of the chord for each 2-bar span, one list per phrase variant. */
  progressions: readonly (readonly number[])[];
  /** Chance (0..1) that a lead note sounds instead of resting. */
  density: number;
  drum: boolean;
  /** Harp notes per beat (1 = quarters, 2 = eighths). */
  harpRate: 1 | 2;
}

const DORIAN = [0, 2, 3, 5, 7, 9, 10];
const AEOLIAN = [0, 2, 3, 5, 7, 8, 10];
const MIXOLYDIAN = [0, 2, 4, 5, 7, 9, 10];

export const MOODS: Record<MusicMood, MoodDef> = {
  // Stately and a little heroic: D dorian with a marching frame drum.
  title: { bpm: 76, root: 62, mode: DORIAN, progressions: [[0, 6, 0, 4], [0, 2, 6, 0], [3, 0, 6, 4]], density: 0.85, drum: true, harpRate: 2 },
  // Quiet map-table music for long thinking: A aeolian, sparse lead, no drum.
  game: { bpm: 58, root: 57, mode: AEOLIAN, progressions: [[0, 5, 2, 6], [0, 3, 5, 4], [5, 6, 0, 0]], density: 0.55, drum: false, harpRate: 1 },
  // Proclamation: bright G mixolydian.
  end: { bpm: 70, root: 55, mode: MIXOLYDIAN, progressions: [[0, 6, 3, 0], [0, 4, 6, 0]], density: 0.8, drum: true, harpRate: 2 },
};

export const BEATS_PER_BAR = 4;
export const PHRASE_BARS = 8;
export const PHRASE_BEATS = BEATS_PER_BAR * PHRASE_BARS;

/** MIDI note of a scale degree (any integer; 7 = the tonic an octave up). */
export function degreeToMidi(mood: MoodDef, degree: number): number {
  const oct = Math.floor(degree / 7);
  const d = degree - oct * 7;
  return mood.root + mood.mode[d]! + 12 * oct;
}

/** Lead rhythms for one bar (note lengths in beats, summing to 4). */
const RHYTHMS: readonly (readonly number[])[] = [
  [1, 1, 2],
  [1.5, 0.5, 1, 1],
  [2, 1, 1],
  [1, 0.5, 0.5, 2],
  [0.5, 0.5, 1, 1, 1],
  [3, 1],
  [1, 1, 1, 1],
  [2, 2],
];

interface Motif { rhythm: number[]; steps: number[] }

function makeMotif(rng: Rng): Motif {
  const rhythm = [...rng.pick(RHYTHMS), ...rng.pick(RHYTHMS)];
  // mostly stepwise, with the odd leap
  const steps = rhythm.map(() => rng.pick([-1, -1, 1, 1, 1, -2, 2, 0, 3, -3]));
  return { rhythm, steps };
}

function chordTones(c: number): number[] {
  return [c, c + 2, c + 4];
}

/** Nearest degree to `d` that is a tone of the chord on degree `c` (same octave region). */
function snapToChord(d: number, c: number): number {
  let best = d;
  let bestDist = Infinity;
  for (const tone of chordTones(c)) {
    for (const oct of [-7, 0, 7, 14]) {
      const cand = tone + oct;
      const dist = Math.abs(cand - d);
      if (dist < bestDist) { best = cand; bestDist = dist; }
    }
  }
  return best;
}

/**
 * One 8-bar phrase: chords change every 2 bars; the lead states a 2-bar motif,
 * varies it, restates it and ends on the tonic (A A' A B shape).
 */
export function composePhrase(mood: MoodDef, phraseIndex: number, seed: number): MusicEvent[] {
  const rng = createRng((seed ^ Math.imul(phraseIndex + 1, 0x9e3779b1)) >>> 0);
  const prog = mood.progressions[phraseIndex % mood.progressions.length]!;
  const ev: MusicEvent[] = [];
  const chordAt = (beat: number): number => prog[Math.floor(beat / (2 * BEATS_PER_BAR)) % prog.length]!;

  // pad and bass, one chord per 2 bars
  prog.forEach((c, i) => {
    const t = i * 2 * BEATS_PER_BAR;
    for (const tone of chordTones(c)) ev.push({ t, dur: 2 * BEATS_PER_BAR, midi: degreeToMidi(mood, tone) - 12, voice: 'pad', vel: 0.5 });
    const bass = degreeToMidi(mood, c) - 24;
    ev.push({ t, dur: BEATS_PER_BAR * 1.5, midi: bass, voice: 'bass', vel: 0.8 });
    ev.push({ t: t + BEATS_PER_BAR, dur: BEATS_PER_BAR, midi: bass + (rng.chance(50) ? 7 : 0), voice: 'bass', vel: 0.6 });
  });

  // harp arpeggios over the chord, up then down
  const step = 1 / mood.harpRate;
  const shape = [0, 1, 2, 3, 2, 1];
  for (let t = 0, k = 0; t < PHRASE_BEATS; t += step, k++) {
    if (rng.chance(12)) continue; // breathe
    const tones = chordTones(chordAt(t));
    const idx = shape[k % shape.length]!;
    const deg = idx === 3 ? tones[0]! + 7 : tones[idx]!;
    ev.push({ t, dur: step * 2.5, midi: degreeToMidi(mood, deg), voice: 'harp', vel: k % (mood.harpRate * 2) === 0 ? 0.7 : 0.45 });
  }

  // lead
  const motif = makeMotif(rng);
  const variant: Motif = { rhythm: motif.rhythm, steps: motif.steps.map((s) => (rng.chance(40) ? -s : s)) };
  const ending: Motif = makeMotif(rng);
  const sections: Motif[] = [motif, variant, motif, ending];
  let deg = rng.pick([2, 4, 7]);
  sections.forEach((m, si) => {
    let t = si * 2 * BEATS_PER_BAR;
    m.rhythm.forEach((len, ni) => {
      deg = Math.max(-1, Math.min(11, deg + m.steps[ni]!));
      const strong = t % 2 === 0;
      if (strong) deg = snapToChord(deg, chordAt(t));
      const last = si === sections.length - 1 && ni === m.rhythm.length - 1;
      if (last) deg = deg >= 4 ? 7 : 0; // close on the tonic
      if (last || strong || rng.next() < mood.density) {
        ev.push({ t, dur: len * 0.92, midi: degreeToMidi(mood, deg), voice: 'lead', vel: strong ? 0.8 : 0.6 });
      }
      t += len;
    });
  });

  // frame drum: low on 1 and 3, light tap on the off-beat before 1
  if (mood.drum) {
    for (let bar = 0; bar < PHRASE_BARS; bar++) {
      const b = bar * BEATS_PER_BAR;
      ev.push({ t: b, dur: 0.5, midi: 0, voice: 'drum', vel: 0.8 });
      ev.push({ t: b + 2, dur: 0.5, midi: 0, voice: 'drum', vel: 0.55 });
      ev.push({ t: b + 3.5, dur: 0.25, midi: 1, voice: 'drum', vel: 0.35 });
    }
  }
  return ev.sort((a, b) => a.t - b.t);
}

export function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}
