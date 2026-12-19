/** Spell and artifact pills for a character (hover: level, proficiency, effects, why an artifact is inert). */
import { artifactUsable, spellLevel, spellRank } from '../../engine/arcana';
import { weaponPower, wieldedWeapon } from '../../engine/effects';
import type { Character, GameState, RulesConfig } from '../../engine/types';
import { effectText } from '../logic/effectText';
import { icon } from '../icons';
import { h } from './dom';

/**
 * `onWield` (own characters): weapons get a tick; clicking one makes it the weapon in use.
 * Only one combat artifact counts at a time, so the others are shown asleep.
 */
export function magicPills(state: GameState, c: Character, rules: RulesConfig, onWield?: (artifactId: string) => void): HTMLElement | null {
  if (!c.spells.length && !c.artifacts.length) return null;
  const weapon = wieldedWeapon(state, c);
  const weapons = c.artifacts.filter((id) => weaponPower(state, id) > 0);
  return h('div', 'oe-spells', ...c.spells.map((id) => {
          const sp = state.spells[id];
          const chip = h('span', 'spell-chip', icon('mage', 'sm'), sp?.name ?? id, h('small', '', `Lv${spellLevel(c, id, rules)} ${spellRank(c, id)}%`));
          chip.title = `${sp?.name ?? id}: level ${spellLevel(c, id, rules)}, ${spellRank(c, id)}% proficiency`
            + (sp?.effects.length ? '\n' + sp.effects.map((e) => effectText(state, e)).join('; ') : '');
          return chip;
        }), ...c.artifacts.map((id) => {
          const a = state.artifacts[id];
          if (!a) return null;
          // Aligned artifacts only work for their side, and rank bonuses need the base rank.
          const usable = artifactUsable(state, a, c.nationId);
          const rankOk = !a.requiredRank || (c.ranks[a.requiredRank.kind] ?? 0) >= a.requiredRank.min;
          const zero = a.effects.filter((e) => e.type === 'rankBonus' && !(c.ranks[e.rank] > 0)).map((e) => (e as { rank: string }).rank);
          const wasted = zero.length > 0 && zero.length === a.effects.length;
          const isWeapon = weaponPower(state, id) > 0;
          const spare = isWeapon && weapons.length > 1 && id !== weapon;
          const tick = isWeapon && weapons.length > 1 ? h('span', 'wield-tick' + (id === weapon ? ' on' : ''), id === weapon ? '\u2714' : '') : null;
          const chip = h('span', 'spell-chip artifact-chip' + (usable && rankOk && !wasted && !spare ? '' : ' inert') + (tick && onWield ? ' pickable' : ''),
            tick, icon(isWeapon ? 'swords' : 'chest', 'sm'), a.name);
          if (tick && onWield && id !== weapon) chip.addEventListener('click', (ev) => { ev.stopPropagation(); onWield(id); });
          const why = !usable ? `\nNo effect: only ${a.alignment === 'free' ? 'Free People' : a.alignment === 'dark' ? 'Dark Servant' : ''} nations can use it.`
            : !rankOk ? `\nNo effect: needs ${a.requiredRank!.kind} ${a.requiredRank!.min}.` : '';
          chip.title = `${a.name} (artifact, ${a.alignment === 'neutral' ? 'no alignment' : a.alignment})\n`
            + (a.effects.map((e) => effectText(state, e)).join('; ') || 'no known power') + why
            + (isWeapon && weapons.length > 1 ? (id === weapon
              ? `\nIn use: only one weapon counts at a time.`
              : `\nNot in use: only one weapon counts at a time.${onWield ? ' Click to fight with this one instead.' : ''}`) : '')
            + (zero.length ? `\nNo effect for ${c.name}: a ${zero.join('/')} rank of 0 cannot be raised by an artifact. Give it to a character with that skill (Transfer Artifact) to use it.` : '');
          return chip;
        }));
}
