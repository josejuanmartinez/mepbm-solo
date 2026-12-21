import type { Character } from '../../engine/types';
import { artUrl, characterArt } from '../art';
import { wraiths } from '../pixelArt/portrait';

let timer: number | undefined;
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
  if (timer === undefined) timer = window.setTimeout(tick, 0);
}

/** Mouths move only while a voice line plays (talk() .. hush()); otherwise every face rests closed. */
function tick() {
  timer = undefined;
  const now = performance.now();
  for (const [id, v] of talking) if (v.until <= now) talking.delete(id);
  for (const img of document.querySelectorAll<HTMLImageElement>('img[data-speaker]')) {
    const id = img.dataset.speaker!;
    const voiced = talking.get(id);
    const pose = voiced && !document.hidden ? speech[Math.floor((now - voiced.from) / 95) % speech.length]! : '0';
    if ((img.dataset.mouth ?? '0') === pose) continue;
    const bounds = img.getBoundingClientRect();
    if (pose !== '0' && (!bounds.width || bounds.bottom < 0 || bounds.top > innerHeight)) continue;
    img.src = artUrl('faces', pose === '0' ? id : id + '|' + pose);
    img.dataset.mouth = pose;
  }
  // Keep ticking while anyone talks, plus one last pass to close the mouths.
  if (talking.size) timer = window.setTimeout(tick, 70);
}

export function portraitImage(c: Character, scenario: string) {
  const img = document.createElement('img');
  const id = characterArt(c, scenario);
  img.src = artUrl('faces', id);
  img.alt = c.name;
  if (c.status !== 'dead' && !wraiths.includes(id.split('|')[0]!)) {
    img.dataset.speaker = id;
    if (talking.has(id) && timer === undefined) timer = window.setTimeout(tick, 0);
  }
  return img;
}
