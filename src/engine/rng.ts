/**
 * Seeded deterministic PRNG (mulberry32).
 *
 * Design: the RNG state is a single uint32 stored in `GameState.rngState`.
 * Two APIs over the same algorithm:
 *
 *  1. Pure:  `nextFloat(state) -> [value in [0,1), newState]`.
 *  2. Wrapper (convenient inside a turn): `const rng = createRng(state.rngState)`,
 *     call `rng.int(1, 6)`, `rng.chance(40)` etc., then write the state back with
 *     `state.rngState = rng.state`. The wrapper is a plain object holding a number;
 *     it is never stored in GameState itself.
 *
 * Never use Math.random() in engine code.
 */

/** Normalise any number into a valid uint32 seed. */
export function seedFrom(seed: number): number {
  return (Math.floor(seed) >>> 0) || 0x9e3779b9;
}

/** Hash a string into a uint32 seed (FNV-1a). */
export function seedFromString(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return seedFrom(h >>> 0);
}

/** Pure step: returns a float in [0,1) and the next state. */
export function nextFloat(state: number): [number, number] {
  const newState = (state + 0x6d2b79f5) >>> 0;
  let t = newState;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  const value = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  return [value, newState];
}

/** Pure: integer in [min, max] inclusive. */
export function nextInt(state: number, min: number, max: number): [number, number] {
  const [f, s] = nextFloat(state);
  return [min + Math.floor(f * (max - min + 1)), s];
}

export interface Rng {
  /** Current state; write back to GameState.rngState when done. */
  state: number;
  /** Float in [0,1). */
  next(): number;
  /** Integer in [min, max] inclusive. */
  int(min: number, max: number): number;
  /** True with probability pct/100 (pct clamped to 0..100). */
  chance(pct: number): boolean;
  /** Roll 1..100 (percentile die). */
  d100(): number;
  /** Uniformly pick an element. Throws on empty array. */
  pick<T>(items: readonly T[]): T;
  /** Returns a new shuffled array (Fisher–Yates); input is not mutated. */
  shuffle<T>(items: readonly T[]): T[];
}

export function createRng(state: number): Rng {
  const rng: Rng = {
    state: state >>> 0,
    next() {
      const [v, s] = nextFloat(rng.state);
      rng.state = s;
      return v;
    },
    int(min, max) {
      if (max < min) throw new Error(`rng.int: max (${max}) < min (${min})`);
      return min + Math.floor(rng.next() * (max - min + 1));
    },
    chance(pct) {
      const p = Math.max(0, Math.min(100, pct));
      return rng.next() * 100 < p;
    },
    d100() {
      return rng.int(1, 100);
    },
    pick(items) {
      if (items.length === 0) throw new Error('rng.pick: empty array');
      return items[rng.int(0, items.length - 1)] as (typeof items)[number];
    },
    shuffle(items) {
      const a = items.slice();
      for (let i = a.length - 1; i > 0; i--) {
        const j = rng.int(0, i);
        const tmp = a[i] as (typeof a)[number];
        a[i] = a[j] as (typeof a)[number];
        a[j] = tmp;
      }
      return a;
    },
  };
  return rng;
}

/**
 * Run `fn` with an Rng seeded from `holder.rngState` and write the advanced
 * state back. Works with GameState or any object carrying `rngState`.
 */
export function withRng<T>(holder: { rngState: number }, fn: (rng: Rng) => T): T {
  const rng = createRng(holder.rngState);
  const result = fn(rng);
  holder.rngState = rng.state;
  return result;
}
