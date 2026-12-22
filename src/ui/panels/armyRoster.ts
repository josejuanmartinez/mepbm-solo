/** An army's troop types as regiments: drawn ranks of its own people, the count, and how well trained and equipped they are. */
import { TROOP_TYPES, type Army, type GameState, type RulesConfig, type TroopType } from '../../engine/types';
import { icon, TROOP_ICONS, type IconName } from '../icons';
import { motion } from '../logic/motion';
import { TROOP_LABELS, troopTitle } from '../logic/nation';
import { FIGURE, figure, type Motion, type Trait } from '../map/figures';
import { riderAnchor, riderFigure } from '../map/riders';
import { heroCrest, shade, unitLook } from '../map/sprites';
import { h } from './dom';

/** Wider than any card: the card shows the middle at true size, so heads are never cut off. */
const W = 260, H = 54, FRAME_MS = 130;
/** What sets each kind of foot soldier apart; the people (helmet, hair, build) come from the nation. */
export const KIT: Record<Exclude<TroopType, 'heavyCav' | 'lightCav'>, Trait> = {
  heavyInf: { key: 'heavyInf', arm: 'sword', plate: true, shield: true }, lightInf: { key: 'lightInf', arm: 'spear', shield: true, plate: false },
  archers: { key: 'archers', arm: 'bow', shield: false, plate: false }, levies: { key: 'levies', arm: 'axe', shield: false, plate: false, head: 'bare' },
};
/** More men, more figures, as many as the card has room for (fewer troop types, wider cards). */
const figuresFor = (count: number, mounted: boolean, kinds: number) => {
  const room = Math.min(240, 500 / kinds), most = Math.max(mounted ? 3 : 5, Math.floor((room / (mounted ? 30 : 18)) * 1.7));
  return Math.max(1, Math.min(most, Math.round((Math.log2(Math.max(2, count) / 25) + 1) * (kinds < 3 ? 1.7 : 1))));
};

function parade(state: GameState, a: Pick<Army, 'nationId'>, type: TroopType, count: number, kinds: number): (ctx: CanvasRenderingContext2D, beat: number) => void {
  const color = state.nations[a.nationId]?.color ?? '#956139', mounted = type === 'heavyCav' || type === 'lightCav';
  const own = unitLook(a.nationId, state.scenarioId), look = heroCrest(own)?.coat ?? own, n = figuresFor(count, mounted, kinds);
  const back = Math.floor(n / 2), front = n - back, gap = (mounted ? 31 : 18) * (kinds < 3 ? 1.4 : 1);
  const spots = [...Array.from({ length: back }, (_, i) => [W / 2 + (i - (back - 1) / 2) * gap, H - 8] as const), ...Array.from({ length: front }, (_, i) => [W / 2 + (i - (front - 1) / 2) * gap - (n > 1 ? 4 : 0), H - 2] as const)];
  return (ctx, beat) => {
    ctx.clearRect(0, 0, W, H);
    // Evening light in the nation's colour over trampled ground.
    [-.84, -.76, -.66, -.55].forEach((k, i) => { ctx.fillStyle = shade(color, k); ctx.fillRect(0, i * 11, W, 12); });
    ctx.fillStyle = '#2a2016'; ctx.fillRect(0, 42, W, 12); ctx.fillStyle = '#4a3a22'; for (let i = 0; i < 60; i++) ctx.fillRect((i * 37) % W, 43 + (i * 7) % 10, 3, 1);
    spots.forEach(([x, y], i) => {
      const m: Motion = { kind: 'idle', beat: (beat + i * 5) % 16 };
      const art = mounted ? riderFigure(type === 'heavyCav' ? color : shade(color, .22), m) : figure(color, look === 'rider' ? 'northman' : look, m, .62, null, false, KIT[type as keyof typeof KIT]);
      const k = mounted ? .8 : 1, ox = mounted ? riderAnchor.ox * k : FIGURE.ox * .62, oy = mounted ? riderAnchor.oy * k : FIGURE.oy * .62;
      ctx.fillStyle = '#0008'; ctx.fillRect(Math.round(x - (mounted ? 11 : 6)), y - 1, mounted ? 24 : 13, 2);
      ctx.drawImage(art, Math.round(x - ox), Math.round(y - oy), art.width * k, art.height * k);
    });
  };
}

/** One troop type of a nation on parade, moving while it is on the page. */
export function troopParade(state: GameState, nationId: string, type: TroopType, count: number): HTMLCanvasElement {
  const canvas = h('canvas', 'ar-parade');
  canvas.width = W; canvas.height = H; canvas.setAttribute('aria-hidden', 'true');
  const ctx = canvas.getContext('2d')!, paint = parade(state, { nationId }, type, count, 1);
  ctx.imageSmoothingEnabled = false;
  paint(ctx, 0);
  let last = 0;
  const tick = (now: number) => {
    if (!canvas.isConnected) return;
    if (!motion.matches && now - last >= FRAME_MS) { last = now; paint(ctx, Math.floor(now / FRAME_MS)); }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  return canvas;
}

const gauge = (glyph: IconName, label: string, value: number) => {
  const el = h('span', 'ar-gauge ' + (value >= 60 ? 'high' : value >= 30 ? 'mid' : 'low'), icon(glyph, 'sm'), h('i', ''));
  el.style.setProperty('--v', `${Math.max(0, Math.min(100, value))}%`);
  el.setAttribute('aria-label', `${label} ${value}`);
  return el;
};

export function armyRoster(state: GameState, a: Army, rules: RulesConfig): HTMLElement {
  const types = TROOP_TYPES.filter((t) => a.troops[t]?.count), total = types.reduce((n, t) => n + a.troops[t]!.count, 0);
  const painters: ((beat: number) => void)[] = [];
  const cards = types.map((t) => {
    const s = a.troops[t]!, canvas = h('canvas', 'ar-parade'), paint = parade(state, a, t, s.count, types.length);
    canvas.width = W; canvas.height = H; canvas.setAttribute('aria-hidden', 'true');
    const ctx = canvas.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;
    painters.push((beat) => paint(ctx, beat));
    const card = h('div', 'ar-card', h('div', 'ar-scene', canvas),
      h('div', 'ar-name', icon(TROOP_ICONS[t], 'sm'), h('b', '', s.count.toLocaleString('en-US')), h('span', '', TROOP_LABELS[t])),
      h('div', 'ar-gauges', gauge('xp', 'Training', s.training), gauge('swords', 'Weapons', s.weapons), gauge('shield', 'Armour', s.armor)));
    card.title = `${s.count.toLocaleString('en-US')} ${TROOP_LABELS[t].toLowerCase()} (${Math.round((s.count / total) * 100)}% of the army)\n{:xp} Training ${s.training}\n{:swords} Weapons ${s.weapons}\n{:shield} Armour ${s.armor}\n${troopTitle(t, rules)}`;
    return card;
  });
  const el = h('div', 'army-roster', ...cards);
  el.dataset.kinds = String(types.length);
  const at = (beat: number) => painters.forEach((p) => p(beat));
  at(0);
  let last = 0, joined = false;
  const born = performance.now();
  const tick = (now: number) => {
    if (!el.isConnected) { if (joined || now - born > 4000) return; } else joined = true;
    if (joined && !motion.matches && now - last >= FRAME_MS && !document.hidden && el.offsetParent) { last = now; at(Math.floor(now / FRAME_MS)); }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  return el;
}
