/**
 * Short, rule-driven summary of what an order can bring (UI only): the experience
 * range it may earn and simple effects such as loyalty, health or new troops.
 */
import type { OrderRegistry } from '../../engine/orders/registry';
import type { Character, GameState, OrderInfo, RankKind, RulesConfig } from '../../engine/types';
import type { IconName } from '../icons';

export interface Outcome {
  icon: IconName;
  text: string;
  title: string;
}

/** The rank an order's success trains (definition override, else its required rank). */
export function experienceKind(registry: OrderRegistry, info: OrderInfo): RankKind | null {
  const def = registry.get(info.code);
  if (def && def.experience !== undefined) return def.experience;
  if (info.code === 'cast_spell' || info.code === 'research_spell') return 'mage';
  return info.requiredRank?.kind ?? null;
}

export function orderOutcomes(state: GameState, c: Character, info: OrderInfo, rules: RulesConfig, registry: OrderRegistry): Outcome[] {
  const out: Outcome[] = [];
  const kind = experienceKind(registry, info);
  if (kind) {
    const room = rules.characters.maxRank - c.ranks[kind];
    const gain = Math.min(room, rules.characters.xpPerSuccess[kind]);
    if (gain > 0) out.push({ icon: kind, text: `+0–+${gain}`, title: `${kind} rank +${gain} if the order succeeds` });
  }
  const e = rules.emissary;
  const add = (icon: IconName, text: string, title: string) => out.push({ icon, text, title });
  switch (info.code) {
    case 'influence_pc': case 'influence_up': case 'influence_down': {
      const i = e.influence;
      const here = state.hexes[c.hex]?.pcId ? state.pcs[state.hexes[c.hex]!.pcId!] : undefined;
      const own = info.code === 'influence_up' || (info.code === 'influence_pc' && here?.nationId === c.nationId);
      const [l, x] = own ? [i.ownLoyalty, i.ownXp] : [i.otherLoyalty, i.otherXp];
      if (c.ranks.emissary < rules.characters.maxRank) out.push({ icon: 'emissary', text: `+${x[0]}–+${x[1]}`, title: `Emissary rank +${x[0]}-${x[1]}${own ? '' : ' on success'}` });
      add('loyalty', `${own ? '+' : '−'}${l[0]}–${l[1]}`, own ? `Loyalty +${l[0]}-${l[1]} (automatic)` : `Loyalty −${l[0]}-${l[1]}; at ${i.takeoverLoyalty} or less the PC may come over to us`);
      if (!own) add('crown', `≤${i.takeoverLoyalty}`, 'Possible takeover at low loyalty');
      break;
    }
    case 'create_camp': add('camp', `loyalty ${e.camp.loyalty}`, 'A new camp'); break;
    case 'improve_pc': add('town', 'size +1', 'The PC grows one size'); break;
    case 'fortify_pc': add('tower', 'fort +1', 'One fortification level more'); break;
    case 'dismantle_fortification': case 'sabotage_fortification': add('tower', 'fort −1', 'One fortification level less'); break;
    case 'recruit': case 'create_army': add('army', 'troops', 'New troops'); break;
    case 'train_troops': add('xp', 'training', 'Troop training rises'); break;
    case 'equip_troops': add('shield', 'arms', 'Better weapons or armour'); break;
    case 'steal_gold': add('gold', `≤${rules.agent.steal.goldPercent}%`, 'Gold stolen from the PC owner'); break;
    case 'assassinate': add('heart', 'kill', 'The target may die'); break;
    case 'kidnap': add('figure', 'capture', 'The target is taken prisoner'); break;
    case 'rescue': add('figure', 'free', 'A captive is freed'); break;
    case 'challenge': add('challenge', 'duel', 'Fight a duel; health at stake'); break;
    case 'attack_army': case 'attack_pc': case 'destroy_pc': add('swords', 'battle', 'Battle; morale and troops at stake'); break;
    case 'scout_area': case 'scout_hex': case 'scout_pc': case 'scout_character': add('eye', 'intel', 'New information'); break;
    case 'research_spell': add('mage', 'spell', 'Learn a new spell'); break;
    case 'name_character': case 'recruit_character': add('figure', 'character', 'A new character'); break;
    case 'market_sell': add('gold', 'gold', 'Sell resources for gold'); break;
    case 'nation_sell': add('gold', 'gold', 'Every PC sells a share of one product'); break;
    case 'defend': add('shield', 'defence', 'Stronger defence this turn'); break;
    case 'guard': {
      const g = rules.agent.guard;
      add('agent', `+${g.xpMin}–+${g.xpMax}`, `Agent rank +${g.xpMin}-${g.xpMax} when ordered, again per thwarted theft or sabotage`);
      add('shield', 'guard', 'Contests theft and sabotage at this PC and its bridges');
      break;
    }
  }
  return out;
}
