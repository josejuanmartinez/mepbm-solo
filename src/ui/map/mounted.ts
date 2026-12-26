/** Any character in the saddle: their seated figure, on a galloping horse. */
import { riderAnchor, riderFigure, saddleBob, seatedRider } from './riders';
import { characterSprite, heroCrest, newCanvas, walkFrames, type Sprite, type unitLook } from './sprites';

const cache = new Map<string, Sprite>();
const COATS: Record<string, string> = { shade: '#16131f', orc: '#2c2622', elf: '#e2ddd0', wizard: '#f0ede4', desert: '#6f3d20', dwarf: '#6a5238' };

export function mountedSprite(color: string, look: ReturnType<typeof unitLook>, step: number): Sprite {
  if (look === 'rider') return characterSprite(color, look, walkFrames[step % 8]!);
  const key = `${color}|${look}|${step % 8}`;
  let sprite = cache.get(key);
  if (sprite) return sprite;
  const hero = heroCrest(look), coat = hero?.coat ?? look, lift = 16;
  const horse = riderFigure(color, { kind: 'walk', beat: step % 8 }, false, COATS[coat] ?? '#8a5a34');
  const body = seatedRider(color, coat === 'rider' ? 'northman' : coat, hero);
  const [canvas, ctx] = newCanvas(horse.width, horse.height + lift);
  ctx.drawImage(horse, 0, lift);
  ctx.drawImage(body, 8, lift + Math.round(saddleBob(step)));
  sprite = { canvas, ox: riderAnchor.ox, oy: riderAnchor.oy + lift, r: 46 };
  cache.set(key, sprite);
  return sprite;
}
