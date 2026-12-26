import { FRAMES, SIZE, type Chunk, type LandHex } from './landPaint';
import type { LandRequest } from './landWorker';
import type { Sample } from './rivers';

/**
 * Keeps the painted land (landPaint.ts) on screen without ever waiting for it. Chunks are
 * painted by workers, nearest first, with a ring beyond the view ready for the next drag.
 * Until one arrives, the hex tiles or an older painting of the same ground stand in.
 */
export interface Land { id: string; season: string; hexes(): LandHex[]; rivers: Sample[][] }
interface Entry { chunk: Chunk; land: string; R: number; x: number; y: number }
interface Job { id: string; x: number; y: number; R: number; far: number }

const cache = new Map<string, Entry>();
const listeners = new Set<() => void>();
const pending = new Map<string, Job>();
let crew: { worker: Worker; busy: boolean }[] | undefined;
let queue: Job[] = [], current = '';

/** Called whenever a new piece of land is ready to draw. */
export function onLandPainted(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function drop(id: string) {
  const old = cache.get(id);
  if (!old) return;
  cache.delete(id);
  old.chunk.land.close();
  for (const w of [...old.chunk.water, ...old.chunk.river]) w.close();
}

function hire() {
  if (crew) return crew;
  crew = [];
  // Leave cores for the game itself.
  const count = Math.max(1, Math.min(3, (navigator.hardwareConcurrency || 4) - 2));
  for (let i = 0; i < count; i++) {
    const worker = new Worker(new URL('./landWorker.ts', import.meta.url), { type: 'module' });
    const hand = { worker, busy: false };
    worker.onmessage = (e: MessageEvent<{ id: string; chunk: Chunk }>) => {
      hand.busy = false;
      const { id, chunk } = e.data, job = pending.get(id);
      pending.delete(id);
      if (job) {
        drop(id);
        cache.set(id, { chunk, land: id.slice(0, id.lastIndexOf('#')), R: job.R, x: job.x, y: job.y });
      }
      dispatch();
      for (const l of listeners) l();
    };
    worker.onerror = e => {
      // The hex tiles stay up; a broken painter must not stop the game.
      console.warn('Land painter stopped:', e.message);
      crew = crew!.filter(c => c !== hand);
      worker.terminate();
    };
    crew.push(hand);
  }
  return crew;
}

function dispatch() {
  for (const hand of crew ?? []) {
    if (hand.busy) continue;
    const job = queue.shift();
    if (!job) return;
    hand.busy = true;
    pending.set(job.id, job);
    hand.worker.postMessage({ id: job.id, x: job.x, y: job.y, R: job.R } satisfies LandRequest);
  }
}

/** The river pieces of the chunks `drawLand` last laid down. A layer of their own: the grid runs beneath them. */
let laid: Entry[] = [], complete = false;
export function drawRiverWater(ctx: CanvasRenderingContext2D, tick: number): boolean {
  let moves = false;
  for (const e of laid) {
    if (!e.chunk.river.length) continue;
    const s = SIZE / e.R;
    moves = true;
    ctx.drawImage(e.chunk.river[Math.floor(tick) % FRAMES]!, e.x * s, e.y * s, s * 1.0015, s * 1.0015);
  }
  return moves;
}
/** False while part of the view still waits for its paint. */
export const landReady = (): boolean => complete;

/** Draw the land under a world rectangle. `under` paints a stand-in for what is not ready. Returns true if any of it moves. */
export function drawLand(ctx: CanvasRenderingContext2D, land: Land, box: { left: number; top: number; right: number; bottom: number }, R: number, tick: number, under: () => void): boolean {
  const hands = hire();
  if (current !== land.id) {
    current = land.id;
    const table: LandRequest = { land: { id: land.id, season: land.season, hexes: land.hexes(), rivers: land.rivers } };
    for (const hand of hands) hand.worker.postMessage(table);
  }
  const size = SIZE / R, x0 = Math.floor(box.left / size), x1 = Math.ceil(box.right / size), y0 = Math.floor(box.top / size), y1 = Math.ceil(box.bottom / size);
  const midX = (box.left + box.right) / 2 / size - .5, midY = (box.top + box.bottom) / 2 / size - .5;
  const ready: Entry[] = [];
  let gaps = false, wanted = 0;
  queue = [];
  for (let y = y0 - 1; y <= y1; y++) for (let x = x0 - 1; x <= x1; x++) {
    const id = `${land.id}#${R},${x},${y}`, seen = x >= x0 && x < x1 && y >= y0 && y < y1, entry = cache.get(id);
    wanted++;
    if (entry) {
      cache.delete(id); cache.set(id, entry);
      if (seen) ready.push(entry);
      continue;
    }
    if (seen) gaps = true;
    if (!pending.has(id)) queue.push({ id, x, y, R, far: Math.hypot(x - midX, y - midY) + (seen ? 0 : 100) });
  }
  queue.sort((a, b) => a.far - b.far);
  dispatch();
  let moves = false;
  const place = (e: Entry) => {
    const s = SIZE / e.R;
    if (e.chunk.water.length) { moves = true; ctx.drawImage(e.chunk.water[Math.floor(tick) % FRAMES]!, e.x * s, e.y * s, s * 1.0015, s * 1.0015); }
    ctx.drawImage(e.chunk.land, e.x * s, e.y * s, s * 1.0015, s * 1.0015);
  };
  if (gaps) {
    under();
    const ground = land.id.split('|', 2).join('|') + '|';
    for (const e of cache.values()) {
      const s = SIZE / e.R;
      if ((e.R !== R || e.land !== land.id) && e.land.startsWith(ground) && e.x * s < box.right && (e.x + 1) * s > box.left && e.y * s < box.bottom && (e.y + 1) * s > box.top) place(e);
    }
  }
  for (const e of ready) place(e);
  laid = ready; complete = !gaps;
  for (const id of cache.keys()) { if (cache.size <= wanted + 30) break; drop(id); }
  return moves;
}
