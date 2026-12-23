/**
 * The Council's checklist past level 1: tasks get harder as the Council levels up.
 * Tier 2: one-turn tactics. 3: building. 4: intrigue. 5: war. 6: goals aimed at this nation's
 * victory conditions (individual VCs). Most tasks are "give this kind of order" and are done when
 * such an order is drafted this turn; "ask an ally" is done by a letter sent this turn.
 * Pure: the caller supplies `plan`.
 */
import type { GameState, HexId, Order } from '../../engine/types';
import { distanceIds } from '../../engine/hex';

export interface CouncilTask {
  id: string;
  tier: number;
  title: string;
  /** The order to walk the player through (null: nobody can do it this turn). */
  order: Order | null;
  done: boolean;
  /** Not an order: open the allied letter writer instead. */
  action?: 'letter';
}

/** What a suggestion proposes: "Beorn could study magic". */
const DEEDS: Record<string, string> = {
  prentice_magery: 'study magic', research_spell: 'research a spell', cast_spell: 'cast a spell',
  move_character: 'travel', move_army: 'move the army', force_march: 'force march the army', move_navy: 'sail the fleet', move_company: 'move the company',
  stand_and_defend: 'stand and defend', defend: 'defend here', attack_army: 'attack an army', attack_pc: 'attack a town', destroy_pc: 'destroy a town', siege_pc: 'besiege a town', threaten_pc: 'threaten a town',
  recruit: 'recruit troops', create_army: 'hire an army', train_troops: 'train the troops', equip_troops: 'upgrade the equipment', pick_up_food: 'load food for the army', build_ships: 'build ships', recon_area: 'scout the area',
  challenge: 'challenge an enemy', refuse_challenges: 'refuse challenges',
  influence_up: 'raise loyalty here', influence_down: 'lower a rival\'s loyalty', create_camp: 'found a camp', improve_pc: 'improve this settlement', fortify_pc: 'fortify this settlement',
  build_bridge: 'build a bridge', destroy_bridge: 'destroy a bridge', sabotage_bridge: 'destroy a bridge', sabotage_fortification: 'sabotage fortifications',
  market_buy: 'buy goods', market_sell: 'sell goods', nation_sell: 'sell goods across the realm', caravan_transport: 'send a caravan', nation_transport: 'send caravans', set_tax: 'change the taxes',
  scout_area: 'scout the area', scout_hex: 'inspect this place', scout_character: 'look for hidden characters', guard: 'guard this place', guard_character: 'guard a companion',
  steal_gold: 'steal gold', steal_artifact: 'steal an artifact', assassinate: 'assassinate an enemy', kidnap: 'kidnap an enemy', recruit_character: 'bribe a character', rescue: 'rescue a hostage',
  upgrade_relations: 'improve relations', downgrade_relations: 'worsen relations', name_character: 'recruit a new character', spread_rumours: 'spread rumours', uncover_secrets: 'uncover secrets',
  find_artifact: 'search for an artifact', pick_up_artifact: 'pick up an artifact', transfer_artifact: 'give an artifact away',
};
/** `name` = the order's own name, for orders without a phrase of their own. */
export const couldDo = (who: string, code: string, name: string): string => could(who, DEEDS[code] ?? 'use ' + name);
/** The Council suggests, it never commands: every line reads "someone could do something". */
export const could = (who: string, deed: string): string => `${who} could ${deed[0]!.toLowerCase()}${deed.slice(1)}`;

/** Highest tier with tasks; the Council's level picks the tier (capped here). */
export const TOP_TIER = 6;

/** `plan(codes, extra)`: an order one of the player's characters can give now, or null. `extra` presets params. */
export type Planner = (codes: string[], extra?: Record<string, string>) => Order | null;

const TACTICS: [string, string, string[]][] = [
  ['recruit', 'Recruit troops at a town', ['recruit']],
  ['train', 'Train an army', ['train_troops']],
  ['loyalty', 'Raise a town\'s loyalty', ['influence_up']],
  ['patrol', 'Scout the area around an agent', ['scout_area', 'scout_hex']],
  ['sell', 'Sell goods to the caravans', ['market_sell', 'nation_sell']],
  ['food', 'Load food for an army', ['pick_up_food']],
  ['spell', 'Cast a spell', ['cast_spell']],
];
const INTRIGUE: [string, string, string[]][] = [
  ['steal', 'Steal gold', ['steal_gold']],
  ['sabotage', 'Sabotage fortifications', ['sabotage_fortification']],
  ['influenceDown', 'Lower a rival town\'s loyalty', ['influence_down']],
  ['challenge', 'Issue a challenge', ['challenge']],
  ['bridge', 'Destroy a bridge', ['sabotage_bridge', 'destroy_bridge']],
];
const WAR: [string, string, string[]][] = [
  ['takePc', 'Capture or destroy an enemy town', ['attack_pc', 'threaten_pc', 'siege_pc', 'destroy_pc']],
  ['attackArmy', 'Attack an enemy army', ['attack_army']],
  ['assassinate', 'Assassinate an enemy character', ['assassinate']],
];
const BUILDING: [string, string, string[]][] = [
  ['improve', 'Improve a settlement', ['improve_pc']],
  ['fortify', 'Fortify a settlement', ['fortify_pc']],
  ['research', 'Research a new spell', ['research_spell']],
  ['camp', 'Found a new camp', ['create_camp']],
  ['hire', 'Hire a new army', ['create_army']],
  ['recruitChar', 'Recruit a new character', ['name_character']],
  ['artifact', 'Search for an artifact', ['find_artifact', 'pick_up_artifact']],
];

function drafted(state: GameState, codes: string[], test: (o: Order) => boolean = () => true): boolean {
  return state.pendingOrders.some((o) => codes.includes(o.code) && state.characters[o.characterId]?.nationId === state.playerNationId && test(o));
}

function simple(state: GameState, plan: Planner, tier: number, list: [string, string, string[]][]): CouncilTask[] {
  return list.map(([id, title, codes]) => ({ id: 't' + tier + ':' + id, tier, title, codes }))
    .map((t) => {
      const done = drafted(state, t.codes);
      return { id: t.id, tier, title: t.title, done, order: done ? null : plan(t.codes) };
    });
}

/** Long-term tasks from the nation's individual victory conditions (and a march toward a PC to hold). */
function goals(state: GameState, plan: Planner): CouncilTask[] {
  const me = state.playerNationId;
  const out: CouncilTask[] = [];
  for (const vc of state.nations[me]?.ivcs ?? []) {
    if (vc.met) continue;
    const name = vc.targetName ?? vc.target ?? '';
    if (vc.kind === 'hold_pc' && vc.target) {
      const target = vc.target as HexId;
      const owned = state.pcs[state.hexes[target]?.pcId ?? '']?.nationId === me;
      if (owned) continue;
      const armies = Object.values(state.armies).filter((a) => a.nationId === me);
      const near = armies.some((a) => distanceIds(a.hex, target) <= 1);
      if (near) {
        const done = drafted(state, ['attack_pc', 'siege_pc', 'threaten_pc']);
        out.push({ id: 'goal:take:' + target, tier: TOP_TIER, title: 'Take ' + name + ' for victory points', done, order: done ? null : plan(['attack_pc', 'threaten_pc', 'siege_pc']) });
      } else if (armies.length) {
        // Done when an army is ordered to end its move closer to the target than it stands now.
        const closer = (o: Order) => {
          const army = armies.find((a) => a.commanderId === o.characterId);
          const dest = o.params.destination;
          return !!army && typeof dest === 'string' && !!state.hexes[dest] && distanceIds(dest, target) < distanceIds(army.hex, target);
        };
        const done = drafted(state, ['move_army', 'force_march'], closer);
        out.push({ id: 'goal:march:' + target, tier: TOP_TIER, title: 'March an army toward ' + name, done, order: done ? null : plan(['move_army'], { destination: target }) });
      }
    } else if (vc.kind === 'character_dead' && vc.target) {
      const done = drafted(state, ['assassinate', 'kidnap', 'challenge', 'scout_character']);
      out.push({ id: 'goal:hunt:' + vc.target, tier: TOP_TIER, title: 'Hunt down ' + name, done, order: done ? null : plan(['assassinate', 'challenge', 'scout_character']) });
    } else if (vc.kind === 'gain_artifacts' || vc.kind === 'hoard_artifacts' || vc.kind === 'hold_artifact') {
      const done = drafted(state, ['find_artifact', 'pick_up_artifact', 'steal_artifact']);
      out.push({ id: 'goal:artifacts', tier: TOP_TIER, title: vc.kind === 'hold_artifact' ? 'Seek ' + name : 'Gather artifacts for victory points', done, order: done ? null : plan(['pick_up_artifact', 'find_artifact', 'steal_artifact']) });
    } else if (vc.kind === 'kill_characters') {
      const done = drafted(state, ['challenge', 'assassinate']);
      out.push({ id: 'goal:duel', tier: TOP_TIER, title: 'Defeat enemy characters for victory points', done, order: done ? null : plan(['challenge', 'assassinate']) });
    }
  }
  // Duplicate kinds (two artifact goals) collapse to one task.
  return out.filter((t, i) => out.findIndex((x) => x.id === t.id) === i);
}

/** Uncommitted neutral nations (none when the player is one of them). */
function swayable(state: GameState): string[] {
  const me = state.nations[state.playerNationId];
  if (!me || (me.alliance === 'neutral' && !me.committedAlliance)) return [];
  return Object.values(state.nations).filter((n) => n.alliance === 'neutral' && !n.committedAlliance && !n.eliminated).map((n) => n.id);
}

/** Intrigue, plus "sway a neutral" (better relations, or a court letter, this turn). */
function intrigue(state: GameState, plan: Planner): CouncilTask[] {
  const out = simple(state, plan, 4, INTRIGUE);
  const neutrals = swayable(state);
  if (neutrals.length) {
    const done = drafted(state, ['upgrade_relations'], (o) => neutrals.includes(String(o.params.nationId))) ||
      (state.letters ?? []).some((l) => l.turn === state.turn && l.kind === 'court');
    out.splice(2, 0, { id: 't4:sway', tier: 4, title: 'Sway a neutral nation', done, order: done ? null : plan(['upgrade_relations'], { nationId: neutrals[0]! }) });
  }
  return out;
}

/** War, plus "ask an ally for help" (any letter to an ally this turn). */
function war(state: GameState, plan: Planner): CouncilTask[] {
  const out = simple(state, plan, 5, WAR);
  const me = state.nations[state.playerNationId];
  const side = me?.alliance === 'neutral' ? me.committedAlliance : me?.alliance;
  const allies = Object.values(state.nations).some((n) => n.id !== me?.id && !n.eliminated && (n.alliance === side || n.committedAlliance === side));
  if (side && allies) {
    const done = (state.letters ?? []).some((l) => l.turn === state.turn && l.kind !== 'court');
    // No order to plan: a placeholder order keeps it showable; the button opens the letter writer.
    const anyone = Object.values(state.characters).find((c) => c.nationId === state.playerNationId);
    out.splice(2, 0, { id: 't5:ally', tier: 5, title: 'Ask an ally for help', done, action: 'letter',
      order: done || !anyone ? null : { characterId: anyone.id, code: 'letter', params: {} } });
  }
  return out;
}

export function tierTasks(state: GameState, tier: number, plan: Planner): CouncilTask[] {
  if (tier <= 2) return simple(state, plan, 2, TACTICS);
  if (tier === 3) return simple(state, plan, 3, BUILDING);
  if (tier === 4) return intrigue(state, plan);
  if (tier === 5) return war(state, plan);
  const vp = goals(state, plan);
  return vp.length ? vp : war(state, plan);
}

/**
 * The task to show for a Council of `level` (2+): the first open task of its tier that someone can do;
 * if none, the tiers below; null when nothing fits (the caller then shows "Finish all turn orders").
 * `finished`: every task done this turn at that tier or below (for the completion animation).
 */
export function nextTask(state: GameState, level: number, plan: Planner): { task: CouncilTask | null; finished: string[] } {
  const finished: string[] = [];
  let task: CouncilTask | null = null;
  for (let tier = Math.min(TOP_TIER, Math.max(2, level)); tier >= 2; tier--) {
    const list = tierTasks(state, tier, plan);
    finished.push(...list.filter((t) => t.done).map((t) => t.id));
    task ??= list.find((t) => !t.done && t.order) ?? null;
  }
  return { task, finished };
}
