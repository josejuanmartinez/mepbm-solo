/**
 * Neutral diplomacy progress: one small chart per uncommitted neutral, two lines over the turns
 * (pressure toward our side, toward the rival side) against the commit threshold. A neutral joins
 * the side that reaches the threshold while leading by the margin.
 */
import { nationSide } from '../../engine/odds';
import type { CommittedAlliance, GameState, NationId, RulesConfig } from '../../engine/types';
import { nationShield } from '../heraldry';
import { h } from './dom';

const OURS = '#2f6fb0';
const RIVAL = '#b5412f';
const SVG = 'http://www.w3.org/2000/svg';

function el<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>): SVGElementTagNameMap[K] {
  const e = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  return e;
}

/** Neutrals still to be won, with the commitment history the player's side can chart. */
export function chartableNeutrals(state: GameState): NationId[] {
  return Object.values(state.nations)
    .filter((n) => n.alliance === 'neutral' && !n.committedAlliance && !n.eliminated)
    .map((n) => n.id)
    .sort();
}

function miniChart(state: GameState, id: NationId, ours: CommittedAlliance, rules: RulesConfig): HTMLElement {
  const n = state.nations[id]!;
  const d = rules.emissary.diplomacy;
  const rival: CommittedAlliance = ours === 'free' ? 'dark' : 'free';
  const now = { turn: state.turn, free: n.commitment?.free ?? 0, dark: n.commitment?.dark ?? 0 };
  const hist = [...(n.commitmentHistory ?? []).filter((x) => x.turn < now.turn), now];
  const W = 240, H = 110, L = 30, R = 44, T = 10, B = 20;
  const maxV = Math.max(d.commitThreshold * 1.15, ...hist.map((x) => Math.max(x.free, x.dark)));
  const t0 = hist[0]!.turn, t1 = Math.max(t0 + 1, hist.at(-1)!.turn);
  const x = (t: number) => L + ((t - t0) / (t1 - t0)) * (W - L - R);
  const y = (v: number) => T + (1 - v / maxV) * (H - T - B);
  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, class: 'nc-svg', role: 'img', 'aria-label': `${n.name}: pressure toward each side by turn` });
  // recessive frame: baseline and the threshold
  svg.append(el('line', { x1: L, x2: W - R, y1: y(0), y2: y(0), class: 'nc-axis' }));
  svg.append(el('line', { x1: L, x2: W - R, y1: y(d.commitThreshold), y2: y(d.commitThreshold), class: 'nc-threshold' }));
  const thr = el('text', { x: L - 4, y: y(d.commitThreshold) + 3, class: 'nc-tick', 'text-anchor': 'end' });
  thr.textContent = String(d.commitThreshold);
  svg.append(thr);
  for (const t of [t0, t1]) {
    const lab = el('text', { x: x(t), y: H - 6, class: 'nc-tick', 'text-anchor': 'middle' });
    lab.textContent = `T${t}`;
    svg.append(lab);
  }
  const ends: { v: number; text: string; color: string }[] = [];
  for (const [side, color, name] of [[rival, RIVAL, 'Rival'], [ours, OURS, 'Us']] as const) {
    const pts = hist.map((p) => `${x(p.turn).toFixed(1)},${y(p[side]).toFixed(1)}`).join(' ');
    svg.append(el('polyline', { points: pts, fill: 'none', stroke: color, 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
    const last = hist.at(-1)!;
    svg.append(el('circle', { cx: x(last.turn), cy: y(last[side]), r: 3.5, fill: color, stroke: '#f3e6c4', 'stroke-width': 2 }));
    ends.push({ v: last[side], text: `${name} ${last[side]}`, color });
  }
  // direct labels at the line ends, nudged apart when close
  ends.sort((a, b) => b.v - a.v);
  let prevY = -Infinity;
  for (const e of ends) {
    const ly = Math.max(y(e.v) + 3, prevY + 11);
    prevY = ly;
    const t = el('text', { x: W - R + 6, y: ly, class: 'nc-end' });
    t.textContent = e.text;
    svg.append(t);
  }
  // hover: one invisible column per turn with the exact values
  const step = (W - L - R) / Math.max(1, hist.length - 1);
  for (const p of hist) {
    const hit = el('rect', { x: x(p.turn) - step / 2, y: T, width: Math.max(6, step), height: H - T - B, class: 'nc-hit' });
    const tip = el('title', {});
    tip.textContent = `Turn ${p.turn}\nUs: ${p[ours]}\nRival: ${p[rival]}`;
    hit.append(tip);
    svg.append(hit);
  }
  const lead = now[ours] - now[rival];
  const status = now[ours] >= d.commitThreshold && lead >= d.commitMargin ? 'joining us'
    : lead >= 0 ? `we lead by ${lead}` : `rival leads by ${-lead}`;
  return h('figure', 'nc-card',
    h('figcaption', 'nc-head', nationShield(n.color, id, state.scenarioId), h('b', '', n.name), h('span', 'muted small', status)),
    svg);
}

/** The chart grid plus a legend and the rule; null when there is no neutral left to court. */
export function neutralProgressChart(state: GameState, rules: RulesConfig): HTMLElement | null {
  const ours = nationSide(state, state.playerNationId);
  const ids = chartableNeutrals(state);
  if (!ours || !ids.length) return null;
  const d = rules.emissary.diplomacy;
  const legend = h('div', 'nc-legend',
    h('span', '', h('i', 'nc-swatch', ''), ' Pressure toward our side'),
    h('span', '', h('i', 'nc-swatch rival', ''), ' Toward the rival side'),
    h('span', '', h('i', 'nc-swatch thr', ''), ` Joins at ${d.commitThreshold}, leading by ${d.commitMargin}`));
  (legend.children[0]!.firstChild as HTMLElement).style.background = OURS;
  (legend.children[1]!.firstChild as HTMLElement).style.background = RIVAL;
  return h('div', 'neutral-chart', legend, h('div', 'nc-grid', ...ids.map((id) => miniChart(state, id, ours, rules))));
}
