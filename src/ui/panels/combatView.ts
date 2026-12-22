import { motion } from '../logic/motion';
/**
 * Combat viewer: an animated account of a battle, assault or challenge (ReportEntry.combat).
 * Left and right: the two sides (commander portraits / host art / the settlement), their troops
 * counting down round by round, the balance of power, the outcome and what befell each character.
 */
import type { CombatSpoils, CombatView, CombatViewArmy, CombatViewFate, GameState, NationId, TroopType } from '../../engine/types';
import { TROOP_TYPES } from '../../engine/types';
import { TERRAIN_LABELS } from '../map/theme';
import { hexLabel } from '../../engine/hex';
import { battlefield } from './battlefield';
import { nationBadge } from '../heraldry';
import { icon, TROOP_ICONS } from '../icons';
import { TROOP_LABELS, troopTitle } from '../logic/nation';
import { h, button } from './dom';
import { portrait } from './portraits';

const reduced = () => motion.matches;
const fmt = (n: number) => Math.round(n).toLocaleString('en-GB');
const sum = (r: Partial<Record<TroopType, number>>) => TROOP_TYPES.reduce((s, t) => s + (r[t] ?? 0), 0);
const SIZE_LABEL: Record<string, string> = { camp: 'Camp', village: 'Village', town: 'Town', major_town: 'Major town', city: 'City' };

/** Combat rewards of one of the viewer's armies. */
function spoilsRow(s: CombatSpoils): HTMLElement {
  const row = h('div', 'cv-spoils', h('b', '', 'Spoils'));
  const pill = (glyph: Parameters<typeof icon>[0], text: string, title: string) => { const p = h('span', 'cv-spoil', icon(glyph, 'sm'), text); p.title = title; row.append(p); };
  if (s.food) pill('food', `+${fmt(s.food)}`, 'Food taken from the beaten army');
  if (s.morale) pill('banner', `+${s.morale}`, 'Army morale');
  for (const t of TROOP_TYPES) if (s.training[t]) pill(TROOP_ICONS[t], `+${s.training[t]}`, `${TROOP_LABELS[t]}: training`);
  for (const c of s.command) pill('command', `${c.name} +${c.gain}`, `${c.name}: command rank`);
  return row;
}

function shields(state: GameState, ids: readonly NationId[]): HTMLElement {
  const box = h('div', 'cv-shields');
  for (const id of ids) {
    const n = state.nations[id];
    if (!n) continue;
    const s = nationBadge(n.color, n.id, state.scenarioId);
    s.title = n.name;
    box.append(s);
  }
  return box;
}

function troopRows(army: CombatViewArmy): { el: HTMLElement; set: (t: number) => void } {
  const rows: { type: TroopType; el: HTMLElement; num: HTMLElement; bar: HTMLElement }[] = [];
  const el = h('div', 'cv-army');
  el.append(h('div', 'cv-army-head', h('b', '', army.name), army.commanderName ? h('small', '', ' / ' + army.commanderName) : null,
    army.tactic ? h('span', 'cv-tactic', army.tactic.replace(/_/g, ' ')) : null));
  for (const t of TROOP_TYPES) {
    const before = army.before[t] ?? 0;
    if (!before) continue;
    const num = h('b', 'cv-num', fmt(before));
    const bar = h('i', 'cv-bar-fill');
    const row = h('div', 'cv-troop', icon(TROOP_ICONS[t], 'sm'), h('span', '', TROOP_LABELS[t]), h('span', 'cv-bar', bar), h('span', 'cv-num-wrap', num, h('small', '', ' / ' + fmt(before))));
    row.title = `${troopTitle(t)}\n${fmt(before)} before, ${fmt(army.after[t] ?? 0)} after`;
    rows.push({ type: t, el: row, num, bar });
    el.append(row);
  }
  el.append(h('div', 'cv-army-stats', h('span', '', 'Strength ', h('b', '', fmt(army.strength))), h('span', '', 'Constitution ', h('b', '', fmt(army.constitution)))));
  const outcome = h('div', 'cv-outcome');
  el.append(outcome);
  return {
    el,
    set(t) {
      for (const r of rows) {
        const a = army.before[r.type] ?? 0, b = army.after[r.type] ?? 0;
        const v = a + (b - a) * t;
        r.num.textContent = fmt(v);
        r.bar.style.width = `${a ? (100 * v) / a : 0}%`;
      }
      if (t >= 1) {
        outcome.textContent = army.outcome === 'destroyed' ? 'Destroyed' : army.outcome === 'disbanded' ? 'Disbanded (under 100 troops)' : `${fmt(sum(army.after))} troops remain`;
        outcome.className = 'cv-outcome ' + army.outcome;
      }
    },
  };
}

const FATE_ICON: Record<CombatViewFate['kind'], string> = { unhurt: 'check', escaped: 'boot', wounded: 'heart', killed: 'fail', captured: 'agent' };
const FATE_TEXT: Record<CombatViewFate['kind'], string> = { unhurt: 'Unhurt', escaped: 'Escaped', wounded: 'Wounded', killed: 'Slain', captured: 'Taken hostage' };

function fateRow(state: GameState, f: CombatViewFate, role?: string, spells?: string): HTMLElement {
  const c = state.characters[f.characterId];
  const healthBefore = Math.min(100, f.health + (f.damage ?? 0));
  const hp = h('span', 'cv-hp', h('i', '', ''));
  (hp.firstChild as HTMLElement).style.width = `${healthBefore}%`;
  hp.dataset.to = String(f.kind === 'killed' ? 0 : f.health);
  const detail: (string | Node)[] = [];
  if (f.kind === 'wounded') detail.push(`-${f.damage} health (${f.health} left)`);
  if (f.kind === 'captured') detail.push(f.captorName ? `held by ${f.captorName}` : 'held as a hostage');
  if (f.artifacts?.length) detail.push(h('span', 'cv-arts', icon('chest', 'sm'), ` ${f.artifacts.join(', ')} ${f.artifactsTo === 'captor' ? 'taken by the captor' : 'fell to the ground here'}`));
  return h('div', `cv-fate ${f.kind}`, c ? portrait(c, state.scenarioId, false) : null,
    h('div', 'cv-fate-text', h('b', '', f.name), f.kind !== 'unhurt' ? h('span', 'cv-fate-kind', icon(FATE_ICON[f.kind] as never, 'sm'), ' ', FATE_TEXT[f.kind]) : null,
      role ? h('small', 'cv-role', role) : null,
      spells ? h('span', 'cv-magic', icon('mage', 'sm'), ' Cast ' + spells) : null,
      h('div', 'cv-fate-detail', ...detail)), hp);
}

export function renderCombatView(state: GameState, view: CombatView, viewer: NationId, onClose: () => void): HTMLElement {
  const mine: 0 | 1 = view.sides[1].nations.includes(viewer) || view.fates.some((f) => f.side === 1 && f.nationId === viewer) ? 1 : 0;
  const won = view.winner === mine;
  const title = view.kind === 'challenge' ? 'Challenge' : view.kind === 'assault' ? `Assault on ${view.pc?.name ?? 'a settlement'}` : 'Battle';
  const root = h('div', `combat-view ${view.kind}`);
  root.append(h('header', 'cv-head', h('span', 'cv-hex', 'HEX ' + hexLabel(view.hex)), h('h2', '', title), h('span', 'cv-terrain', TERRAIN_LABELS[view.terrain])));

  // power balance (first-round strength; a PC's defence for assaults; duel values for challenges)
  const power: [number, number] = view.duel ? view.duel.values
    : view.kind === 'assault' && view.pc ? [view.rounds.at(-1)?.strength[0] ?? 0, view.pc.defense]
      : [view.rounds[0]?.strength[0] ?? 0, view.rounds[0]?.strength[1] ?? 0];
  const total = Math.max(1, power[0] + power[1]);
  const balL = h('i', 'cv-bal-l'), balR = h('i', 'cv-bal-r');
  const balance = h('div', 'cv-balance', balL, balR, h('span', 'cv-bal-mid', ''));
  balance.title = `Balance of power\n${fmt(power[0])} against ${fmt(power[1])}`;

  const cols: HTMLElement[] = [];
  const setters: ((t: number) => void)[] = [];
  for (const side of [0, 1] as const) {
    const col = h('section', `cv-side side-${side}${view.winner === side ? ' winner' : ' loser'}`);
    col.append(shields(state, view.sides[side].nations.length ? view.sides[side].nations : view.fates.filter((f) => f.side === side).map((f) => f.nationId)));
    col.append(h('div', 'cv-power', fmt(power[side]), h('small', '', view.duel ? ' duel value' : view.kind === 'assault' && side === 1 ? ' defensive value' : ' strength')));
    if (view.kind === 'assault' && side === 1 && view.pc) {
      col.append(h('div', 'cv-pc', h('b', '', view.pc.name), ` ${SIZE_LABEL[view.pc.size] ?? view.pc.size}, ${view.pc.fortification === 'none' ? 'no walls' : view.pc.fortification}, loyalty ${view.pc.loyalty}`));
    }
    for (const a of view.sides[side].armies) {
      const r = troopRows(a);
      col.append(r.el);
      if (a.spoils && a.nationId === viewer) col.append(spoilsRow(a.spoils));
      setters.push(r.set);
    }
    const roster = h('div', 'cv-roster');
    for (const f of view.fates.filter(f => f.side === side)) {
      const unit = view.sides[side].armies.find(a => a.armyId === f.armyId || a.commanderId === f.characterId);
      const role = unit ? (unit.commanderId === f.characterId ? 'Commands ' : 'With ') + unit.name : '';
      // One card per character: who they are in the fight, and (once settled) what befell them.
      roster.append(fateRow(state, f, role, f.battleSpells?.join(', ')));
    }
    if (roster.childElementCount) col.append(roster);
    if (view.duel) {
      const [from, to] = view.duel.health[side];
      const hp = h('div', 'cv-duel-hp', h('i', ''));
      const fill = hp.firstChild as HTMLElement;
      fill.style.width = `${from}%`;
      col.append(h('div', 'cv-duel-name', view.fates[side]?.name ?? ''), hp);
      setters.push((t) => { fill.style.width = `${from + (to - from) * t}%`; });
    }
    cols.push(col);
  }
  const rounds = h('div', 'cv-rounds');
  const versus = h('div', 'cv-versus', h('span', 'cv-vs', 'VS'), balance, rounds);
  const field = battlefield(state, view);
  field.paint(0,0,0);
  root.append(field.canvas);
  root.append(h('div', 'cv-field', cols[0]!, versus, cols[1]!));
  const verdict = h('div', 'cv-verdict');
  const fates = h('div', 'cv-fates');
  let rate = 1;
  const speed = button('2x speed', 'btn', () => {
    rate = rate === 1 ? 2 : 1;
    speed.textContent = rate === 1 ? '2x speed' : '1x speed';
  });
  const skip = button('Skip', 'btn', () => finish());
  const close = button('Continue', 'btn primary', () => onClose());
  const again = button('Replay', 'btn', () => {
    root.replaceWith(renderCombatView(state, view, viewer, onClose));
  });
  again.hidden = true;
  root.append(fates, h('footer', 'cv-foot', verdict, speed, skip, again, close));

  // animation: balance swings in, then each round shaves the troops, then the verdict lands
  const steps = Math.max(1, view.rounds.length);
  let raf = 0, done = false;
  // Share of the losses dealt by the end of round r: each round's damage, from the constitution
  // standing at the start of the next round (the last round finishes the account).
  const consumed = (r: number) => {
    const c = view.rounds.map((x) => x.constitution[0] + x.constitution[1]);
    if (r + 1 >= c.length) return 1;
    const lostByNext = c[0]! - c[r + 1]!;
    const lostAll = c[0]! - c[c.length - 1]! + c[c.length - 1]! * 0.6;
    return lostAll > 0 ? Math.min(0.95, lostByNext / lostAll) : (r + 1) / steps;
  };
  function finish() {
    if (done) return;
    done = true;
    cancelAnimationFrame(raf);
    field.paint(0,1,1,true);
    again.hidden = reduced();
    balL.style.width = `${(100 * power[0]) / total}%`;
    balR.style.width = `${(100 * power[1]) / total}%`;
    for (const s of setters) s(1);
    rounds.textContent = view.kind === 'challenge' ? '' : `${view.rounds.length} round${view.rounds.length === 1 ? '' : 's'}`;
    const outcome = view.kind === 'assault' && view.pc
      ? (view.pc.success ? (view.pc.falls ? `${view.pc.name} ${view.pc.mode === 'raze' ? 'is put to the torch' : 'falls'}` : 'The walls are breached') : 'The assault is thrown back')
      : '';
    verdict.replaceChildren(h('strong', won ? 'win' : 'lose', won ? 'VICTORY' : 'DEFEAT'), outcome ? h('span', '', outcome) : '');
    root.classList.add('settled');
    speed.hidden = skip.hidden = true;
    for (const hp of root.querySelectorAll<HTMLElement>('.cv-hp')) (hp.firstChild as HTMLElement).style.width = `${hp.dataset.to}%`;
    close.focus();
  }
  if (reduced()) queueMicrotask(finish);
  else {
    let previous = performance.now(), t = 0;
    const idle = 1250, intro = idle + 1750, per = Math.min(2100, 6200 / steps);
    let last = -Infinity;
    const tick = (now: number) => {
      if (!root.isConnected || done) return;
      if (reduced()) return finish();
      if (now-last < 32) { raf = requestAnimationFrame(tick); return; }
      last = now;
      t += (now - previous) * rate;
      previous = now;
      if (t <= intro) {
        field.paint(t, Math.max(0,(t-idle)/(intro-idle)), 0);
        rounds.textContent = t < idle ? 'In formation' : 'Advance';
      }
      const k = Math.min(1, t / intro);
      balL.style.width = `${(50 + (100 * power[0] / total - 50) * k)}%`;
      balR.style.width = `${(50 + (100 * power[1] / total - 50) * k)}%`;
      if (t > intro) {
        const r = Math.min(steps - 1, Math.floor((t - intro) / per));
        const within = Math.min(1, (t - intro) / per - r);
        const prev = r === 0 ? 0 : consumed(r - 1);
        const p = view.kind === 'challenge' ? Math.min(1, (t - intro) / 1200) : prev + (consumed(r) - prev) * within;
        field.paint(t, 1, p);
        for (const s of setters) s(Math.min(1, p));
        rounds.textContent = view.kind === 'challenge' ? 'Steel rings...' : `Round ${r + 1}`;
        if (t > intro + per * steps + 200) return finish();
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  }
  return root;
}

/** Open the combat viewer as a full-screen overlay; resolves when closed. */
export function showCombatView(state: GameState, view: CombatView, viewer: NationId = state.playerNationId): Promise<void> {
  return new Promise((resolve) => {
    const overlay = h('div', 'combat-overlay');
    const close = () => {
      overlay.remove();
      window.removeEventListener('keydown', key, true);
      resolve();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Enter') { e.preventDefault(); e.stopImmediatePropagation(); close(); }
    };
    overlay.append(renderCombatView(state, view, viewer, close));
    overlay.addEventListener('pointerdown', (e) => { if (e.target === overlay) close(); });
    window.addEventListener('keydown', key, true);
    // Inside the playback dialog (top layer) when one is open, so it shows above it.
    (document.querySelector('dialog[open]') ?? document.body).append(overlay);
  });
}
