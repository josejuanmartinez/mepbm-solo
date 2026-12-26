import { paint, survey, type LandTable, type Survey } from './landPaint';

/** Paints chunks of land off the main thread. A table of hexes comes first, then requests against it. */
export type LandRequest = { land: LandTable } | { id: string; x: number; y: number; R: number };
let land: LandTable | undefined, find: Survey | undefined;

self.onmessage = (e: MessageEvent<LandRequest>) => {
  const m = e.data;
  if ('land' in m) { land = m.land; find = survey(land); return; }
  const chunk = paint(land!, find!, m.x, m.y, m.R);
  self.postMessage({ id: m.id, chunk }, { transfer: [chunk.land, ...chunk.water, ...chunk.river] });
};
