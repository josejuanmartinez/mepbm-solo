/**
 * Character sheet: everything the viewer knows about a character, opened by clicking
 * a character portrait. Own and allied characters show ranks, health and gear; other
 * characters only what is visible on the map.
 */
import { visibleHexes } from '../../engine/state';
import { knownPcAt } from '../map/renderer';
import { commandedArmy } from '../../engine/army';
import { hexLabel } from '../../engine/hex';
import { knownArmySize } from '../../engine/intel';
import { nationSide } from '../../engine/odds';
import type { Character, GameState, NationId, RulesConfig } from '../../engine/types';
import { portraitImage } from './speaking';
import { icon } from '../icons';
import { h } from './dom';
import { healthBar, rankChips, statChips } from './widgets';
import { characterScene } from './scenery';
import { magicPills } from './magicPills';

export function characterSheet(state: GameState, c: Character, viewer: NationId, rules: RulesConfig): HTMLElement {
  const nation = state.nations[c.nationId];
  const own = c.nationId === viewer;
  const side = nationSide(state, viewer);
  const friendly = own || (side !== null && side === nationSide(state, c.nationId));
  const art = portraitImage(c, state.scenarioId);
  art.className = 'sheet-art';

  const facts = h('div', 'sheet-facts');
  const line = (label: string, ...value: (string | Node)[]) => facts.append(h('div', 'sheet-row', h('span', 'sheet-label', label), h('span', 'sheet-value', ...value)));
  const swatch = h('span', 'loc-swatch');
  swatch.style.background = nation?.color ?? '#888';
  line('Nation', swatch, nation?.name ?? c.nationId);
  const badges = [c.champion ? 'Champion' : '', nation?.leaderId === c.id ? 'Leader' : '', c.status !== 'active' ? c.status : ''].filter(Boolean);
  if (badges.length) line('Status', badges.join(' · '));
  const hex = state.hexes[c.hex];
  const pc = hex && !c.captorNationId ? knownPcAt({state,viewer,visible:visibleHexes(state,viewer,rules)},hex) : null;
  line('Location', icon('flag', 'sm'), ` ${hexLabel(c.hex)}${pc && (!pc.hidden || pc.nationId === viewer) ? ' · ' + pc.name : ''}`);
  if (c.captorNationId) {
    // Rulebook: where your hostages are held is unknown until they escape; captors know.
    const holder = c.heldById ? state.characters[c.heldById] : undefined;
    const where = c.captorNationId === viewer ? (holder ? ` · held by ${holder.name}` : c.prisonPcId ? ` · imprisoned in ${state.pcs[c.prisonPcId]?.name ?? '?'}` : '') : ' · held in an unknown place';
    const ransom = state.ransoms?.[c.id];
    line('Captive of', (state.nations[c.captorNationId]?.name ?? c.captorNationId) + where + (ransom ? ` · ransom ${ransom.amount} gold` : ''));
  }
  const held = Object.values(state.characters).filter((x) => x.status === 'captive' && x.heldById === c.id);
  if (held.length && (own || friendly)) line('Hostages', held.map((x) => x.name).join(', '));

  if (friendly) {
    facts.append(h('div', 'sheet-block sheet-line', rankChips(c), h('span', 'sheet-sep', '|'), statChips(c)));
  } else {
    facts.append(h('div', 'sheet-block muted small', 'Skills, health and gear unknown. Scout the character to learn more.'));
  }

  const army = commandedArmy(state, c) ?? (c.armyId ? state.armies[c.armyId] : undefined);
  if (army) {
    const size = knownArmySize(state, viewer, army, rules);
    const role = army.commanderId === c.id ? 'Commands' : 'Travels with';
    line(role, icon('army', 'sm'), ` ${army.name} · ${size ? (size.exact ? '' : '~') + size.troops + ' troops' : 'size unknown'}`);
  }
  if (c.companyLeaderId) {
    const lead = state.characters[c.companyLeaderId];
    line('Company', lead?.id === c.id ? 'Leads a company' : `With ${lead?.name ?? '?'}`);
  }
  if (own || friendly) {
    // Spells (level grows with use) and artifacts as the usual hoverable pills.
    const pills = magicPills(state, c, rules);
    if (pills) facts.append(h('div', 'sheet-block', pills));
    const buffs = (c.buffs ?? []).filter((b) => b.untilTurn >= state.turn);
    if (buffs.length) line('Effects', buffs.map((b) => `${b.spellId ? state.spells[b.spellId]?.name ?? b.spellId : 'Effect'} (to turn ${b.untilTurn})`).join(', '));
  }
  if (own) {
    const orders = state.pendingOrders.filter((o) => o.characterId === c.id).length;
    line('Orders', `${orders} issued this turn`);
  }
  line('In play since', `turn ${c.createdTurn}`);
  const sheet = h('div', 'char-sheet', h('div','sheet-picture',art,friendly ? healthBar(c.health) : null), facts);
  return friendly ? h('div','living-inspection',characterScene(state,c,pc),sheet) : sheet;
}
