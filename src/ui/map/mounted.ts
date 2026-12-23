/** Any character in the saddle: their own figure from the belt up, on a galloping horse. */
import { figure, FIGURE } from './figures';
import { riderAnchor, riderFigure } from './riders';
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
  const body = figure(color, coat === 'rider' ? 'northman' : coat, { kind: 'still', beat: 0 }, 1, hero ? { color: hero.color, art: hero.art } : null);
  const [canvas, ctx] = newCanvas(horse.width, horse.height + lift);
  ctx.drawImage(horse, 0, lift);
  // Belt height differs with the figure's build; the saddle does not.
  const belt = coat === 'dwarf' ? 14 : 19, bob = Math.round(Math.sin(step / 8 * Math.PI * 2) * 1.4), cut = FIGURE.oy - belt;
  ctx.drawImage(body, 0, 0, FIGURE.w, cut, 24 - FIGURE.ox, lift + 36 + bob - cut, FIGURE.w, cut);
  sprite = { canvas, ox: riderAnchor.ox, oy: riderAnchor.oy + lift, r: 46 };
  cache.set(key, sprite);
  return sprite;
}
