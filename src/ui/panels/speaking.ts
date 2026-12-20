import type { Character } from '../../engine/types';
import { artUrl, characterArt } from '../art';
import { motion } from '../logic/motion';
import { hash } from '../pixelArt/brush';
import { wraiths } from '../pixelArt/portrait';

// One clock for the visible roster. Repeated views of a character share a cadence.
const phrases = [
  '1221033101210',
  '331012210',
  '12103101223310',
];
let timer: number | undefined;
const starts = new Map<string, number>();
/** Faces voicing a line right now (art id -> until, performance.now() ms): they talk without pause. */
const talking = new Map<string, { from: number; until: number }>();
const speech = '1210321012332101';

/** Make every portrait with this face talk until `until` (performance.now() ms), e.g. while its voice line plays. */
export function talk(id: string, until: number): void {
  const now = performance.now();
  talking.set(id, { from: talking.get(id)?.from ?? now, until });
  if (timer === undefined) timer = window.setTimeout(tick, 0);
}

/** Stop talk() early (line ended or was cut off). */
export function hush(id: string): void {
  talking.delete(id);
}

function tick() {
  timer = undefined;
  const portraits = document.querySelectorAll<HTMLImageElement>('img[data-speaker]');
  if (!portraits.length) {
    starts.clear();
    return;
  }
  const now = performance.now();
  if (!document.hidden) for (const img of portraits) {
    const id = img.dataset.speaker!;
    const seed = hash(id);
    const start = starts.get(id) ?? now + 900 + seed % 2100;
    starts.set(id, start);
    const elapsed = now - start;
    const period = 6300 + seed % 4600;
    const phrase = phrases[(seed + Math.floor(elapsed / period)) % phrases.length];
    const voiced = talking.get(id);
    if (voiced && voiced.until <= now) talking.delete(id);
    const pose = voiced && voiced.until > now
      ? speech[Math.floor((now - voiced.from) / 95) % speech.length]!
      : !motion.matches && elapsed >= 0
        ? phrase?.[Math.floor((elapsed % period) / 115)] ?? '0' : '0';
    if ((img.dataset.mouth ?? '0') === pose) continue;
    const bounds = img.getBoundingClientRect();
    if (pose !== '0' && (!bounds.width || bounds.bottom < 0 || bounds.top > innerHeight)) continue;
    img.src = artUrl('faces', pose === '0' ? id : id + '|' + pose);
    img.dataset.mouth = pose;
  }
  timer = window.setTimeout(tick, motion.matches || document.hidden ? 400 : 70);
}

export function portraitImage(c: Character, scenario: string) {
  const img = document.createElement('img');
  const id = characterArt(c, scenario);
  img.src = artUrl('faces', id);
  img.alt = c.name;
  if (c.status !== 'dead' && !wraiths.includes(id.split('|')[0]!)) {
    img.dataset.speaker = id;
    if (timer === undefined) timer = window.setTimeout(tick, 100);
  }
  return img;
}
