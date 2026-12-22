/**
 * Short, rule-driven summary of what an order can bring (UI only): the experience
 * range it may earn and simple effects such as loyalty, health or new troops.
 */
import type { Character, GameState, OrderInfo, RankKind, RulesConfig } from '../../engine/types';
import type { IconName } from '../icons';
import { taxLoyaltyDelta } from '../../engine/economy';

export interface Outcome {
  icon: IconName;
  text: string;
  title: string;
  /** Colour of the pill; without it the sign of the first number decides (+ green, − red). */
  tone?: 'gain' | 'loss' | 'mixed';
}

/** The rank an order's success trains (rules.characters.orderXp). */
export function experienceKind(rules: RulesConfig, info: OrderInfo): RankKind | null {
  return rules.characters.orderXp[info.code] ? info.requiredRank?.kind ?? null : null;
}

export function orderOutcomes(state: GameState, c: Character, info: OrderInfo, rules: RulesConfig): Outcome[] {
  const out: Outcome[] = [];
  const kind = experienceKind(rules, info);
  if (kind) {
    const room = rules.characters.maxRank - c.ranks[kind];
    const [lo, hi] = rules.characters.orderXp[info.code]!;
    if (room > 0) out.push({ icon: kind, text: `+${Math.min(room, lo)}–+${Math.min(room, hi)}`, title: `${kind} rank +${lo}-${hi} if the order succeeds` });
  }
  const e = rules.emissary;
  const add = (icon: IconName, text: string, title: string, tone?: Outcome['tone']) => out.push({ icon, text, title, ...(tone ? { tone } : {}) });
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
    case 'create_camp': add('camp', '+camp', `A new camp (loyalty ${e.camp.loyalty})`, 'gain'); break;
    case 'improve_pc': add('town', 'size +1', 'The PC grows one size'); break;
    case 'fortify_pc': add('tower', 'fort +1', 'One fortification level more'); break;
    case 'dismantle_fortification': case 'sabotage_fortification': add('tower', 'fort −1', 'One fortification level less'); break;
    case 'recruit': case 'create_army': add('army', '+troops', 'New troops', 'gain'); break;
    case 'disband_troops': add('army', '−troops', 'Troops leave the army', 'loss'); break;
    case 'disband_army': add('army', '−army', 'The army and its troops are gone', 'loss'); break;
    case 'transfer_troops': add('army', 'move', 'Troops pass from one army to another'); break;
    case 'build_ships': add('anchor', '+ships', 'New warships or transports', 'gain'); break;
    case 'pick_up_food': add('food', '+food', 'Food loaded into the army baggage', 'gain'); break;
    case 'stand_and_defend': add('shield', 'block', 'Bar enemy armies moving through this hex from one direction'); break;
    case 'threaten_pc': add('crown', 'capture', 'The PC may surrender to the army without battle', 'gain'); break;
    case 'siege_pc': {
      add('gold', '−tax', 'The besieged PC produces nothing and cannot trade', 'loss');
      add('loyalty', `−${rules.siege.starvationLoyaltyLoss}`, `Once its food runs out the PC loses ${rules.siege.starvationLoyaltyLoss} loyalty per turn`);
      break;
    }
    case 'build_bridge': add('boot', 'bridge +', 'A bridge across this river side', 'gain'); break;
    case 'destroy_bridge': case 'sabotage_bridge': add('boot', 'bridge −', 'The bridge is gone', 'loss'); break;
    case 'set_tax': {
      const ec = rules.economy;
      const best = taxLoyaltyDelta(ec.minTaxRate, rules);
      const worst = taxLoyaltyDelta(ec.maxTaxRate, rules);
      const base = rules.production.defaultTaxRate;
      add('loyalty', `+${best}`, `Below ${base}% tax every PC gains loyalty each turn: up to +${best} at ${ec.minTaxRate}%`, 'gain');
      add('loyalty', `−${-worst}`, `Above ${base}% tax every PC loses loyalty each turn: down to −${-worst} at ${ec.maxTaxRate}%`, 'loss');
      add('gold', '±', 'Higher tax brings more gold each turn, lower tax less');
      break;
    }
    case 'upgrade_relations': add('flag', '+1', 'Relations one level friendlier (hated … friendly)', 'gain'); break;
    case 'downgrade_relations': add('flag', '−1', 'Relations one level colder (friendly … hated)', 'loss'); break;
    case 'propose_allegiance': add('crown', 'side', 'Join an allegiance for good, for a price', 'gain'); break;
    case 'market_buy': add('gold', '−', 'Pay gold to the caravans', 'loss'); add('chest', '+goods', 'Receive the resources bought', 'gain'); break;
    case 'caravan_transport': case 'nation_transport':
      add('chest', 'move', 'Resources carried to another of your PCs');
      add('chest', `−${rules.economy.transport.feePercent}%`, `The caravans keep ${rules.economy.transport.feePercent}% as their fee`, 'loss');
      break;
    case 'spread_rumours': add('scroll', 'rumour', 'Plant a rumour, true or false, about another nation'); break;
    case 'uncover_secrets': add('eye', 'secrets', 'Learn secrets about a nation'); break;
    case 'retire_character': add('figure', '−1', 'The character leaves your service', 'loss'); break;
    case 'prentice_magery': add('mage', '+rank', 'Mage rank rises by a few points', 'gain'); break;
    case 'cast_spell': add('mage', 'spell', 'The spell takes effect'); add('mage', `skill +${rules.magic.castGain[0]}\u2013${rules.magic.castGain[1]}`, 'Proficiency in this spell rises; mage rank does not', 'gain'); break;
    case 'find_artifact': case 'pick_up_artifact': case 'steal_artifact': add('chest', '+1', 'An artifact gained', 'gain'); break;
    case 'transfer_artifact': add('chest', 'give', 'The artifact goes to another character'); break;
    case 'drop_artifact': add('chest', 'hide', 'The artifact is left hidden in this hex'); break;
    case 'use_scrying_artifact': add('eye', 'intel', 'See what the artifact reveals'); break;
    case 'use_hiding_artifact': add('stealth', 'hidden', 'The PC is hidden from other nations'); break;
    case 'interrogate_hostage': add('eye', 'intel', 'The hostage talks'); break;
    case 'demand_ransom': add('gold', '+', 'Gold paid for the hostage', 'gain'); break;
    case 'offer_ransom': add('gold', '−', 'Gold paid to free your character', 'loss'); break;
    case 'release_hostage': add('figure', 'free', 'The hostage goes free'); break;
    case 'imprison_hostage': case 'take_custody': case 'transfer_hostages': add('chains', 'hold', 'The hostage is kept'); break;
    case 'execute_hostage': add('skull', 'kill', 'The hostage dies', 'loss'); break;
    case 'train_troops': add('xp', 'training', 'Troop training rises'); break;
    case 'equip_troops': add('shield', 'arms', 'Better weapons or armour'); break;
    case 'steal_gold': add('gold', `+≤${rules.agent.steal.goldPercent}%`, 'Gold stolen from the PC owner', 'gain'); break;
    case 'assassinate': add('heart', 'kill', 'The target may die'); break;
    case 'kidnap': add('figure', 'capture', 'The target is taken prisoner'); break;
    case 'rescue': add('figure', 'free', 'A captive is freed'); break;
    case 'challenge': add('challenge', 'duel', 'Fight a duel to the death'); break;
    case 'attack_army': case 'attack_pc': case 'destroy_pc': add('swords', 'battle', 'Battle; morale and troops at stake'); add('command', `+${rules.combat.commandGainWinner[0]}–+${rules.combat.commandGainWinner[1]}`, 'Command rank for every commander in the army if it wins', 'gain'); break;
    case 'scout_area': case 'recon_area': case 'scout_hex': case 'scout_pc': case 'scout_character': add('eye', 'intel', 'New information'); break;
    case 'research_spell': add('mage', 'spell', 'Learn a new spell'); break;
    case 'name_character': case 'recruit_character': add('figure', '+1', 'A new character', 'gain'); break;
    case 'market_sell': add('gold', '+', 'Sell resources for gold', 'gain'); add('chest', '−goods', 'The resources sold leave the PC', 'loss'); break;
    case 'nation_sell': add('gold', '+', 'Every PC sells a share of one product', 'gain'); add('chest', '−goods', 'The resources sold leave your PCs', 'loss'); break;
    case 'defend': add('shield', 'defence', 'Stronger defence this turn'); break;
    case 'refuse_challenges': add('shield', 'no duels', 'No duel can be forced on this character this turn'); break;
    case 'guard_character': case 'guard': {
      const g = rules.agent.guard;
      add('agent', `+${g.xpMin}–+${g.xpMax}`, `Agent rank +${g.xpMin}-${g.xpMax} when ordered, again per thwarted attempt`);
      add('shield', 'guard', info.code === 'guard' ? 'Contests theft and sabotage at this PC and its bridges' : 'Contests assassination, kidnapping and artifact theft');
      break;
    }
  }
  return out;
}

/** Sign of an outcome: its tone, else the first signed number in its text. */
function signOf(o: Outcome): 'gain' | 'loss' | '' {
  if (o.tone === 'gain' || o.tone === 'loss') return o.tone;
  return /(^|\s)\+/.test(o.text) ? 'gain' : /(^|\s)[-\u2212]/.test(o.text) ? 'loss' : '';
}

const RANGE = /^([+\u2212])(\d+)(?:\u2013[+\u2212]?(\d+))?$/;

/** One side (gains or losses) of a kind: numeric ranges merge ("+1–+5" ∪ "+3–+10" → "+1–+10"), else the first text. */
function side(list: Outcome[]): { text: string; lo?: number; hi?: number } | null {
  if (!list.length) return null;
  const nums = list.map((o) => RANGE.exec(o.text));
  if (nums.every(Boolean)) {
    const lo = Math.min(...nums.map((m) => Number(m![2])));
    const hi = Math.max(...nums.map((m) => Number(m![3] ?? m![2])));
    const sg = nums[0]![1]!;
    return { text: lo === hi ? `${sg}${lo}` : `${sg}${lo}\u2013${sg}${hi}`, lo, hi };
  }
  return { text: list[0]!.text };
}

/**
 * What a grouped order (an editor family) can bring: the union of its modes' outcomes, one pill per
 * kind (icon). Gains and losses of one kind share a pill: "−15 to +10" for numbers, "±troops" otherwise
 * (neutral tone). A kind with gains or losses drops its neutral entries ("move", "hold").
 */
export function familyOutcomes(state: GameState, c: Character, infos: readonly OrderInfo[], rules: RulesConfig): Outcome[] {
  const byIcon = new Map<IconName, Outcome[]>();
  for (const info of infos) {
    for (const o of orderOutcomes(state, c, info, rules)) {
      const list = byIcon.get(o.icon) ?? [];
      list.push(o);
      byIcon.set(o.icon, list);
    }
  }
  const out: Outcome[] = [];
  for (const [icon, list] of byIcon) {
    const gains = list.filter((o) => signOf(o) === 'gain');
    const losses = list.filter((o) => signOf(o) === 'loss');
    const used = gains.length || losses.length ? [...gains, ...losses] : list.slice(0, 1);
    const title = [...new Set(used.map((o) => o.title))].join('; ');
    const g = side(gains);
    const l = side(losses);
    if (g && l) {
      let text: string;
      if (g.hi !== undefined && l.hi !== undefined) text = l.hi === g.hi && l.lo === l.hi && g.lo === g.hi ? `\u00b1${g.hi}` : `\u2212${l.hi} to +${g.hi}`;
      else {
        const bare = (t: string) => t.replace(/[+\u2212-]/, '');
        text = bare(g.text) === bare(l.text) ? g.text.replace(/[+\u2212-]/, '\u00b1') : '\u00b1';
      }
      out.push({ icon, text, title, tone: 'mixed' });
    } else if (g || l) out.push({ icon, text: (g ?? l)!.text, title, tone: g ? 'gain' : 'loss' });
    else out.push({ ...list[0]!, title });
  }
  return out;
}
