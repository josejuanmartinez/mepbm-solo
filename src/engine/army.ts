/**
 * Pure army helpers: troop bookkeeping, movement allowance, food, naval capacity,
 * new army identities. All numbers come from rules.json.
 */
import { armyTroopCount } from './state';
import { TROOP_TYPES, type Army, type Character, type GameState, type NationId, type RulesConfig, type TroopStack, type TroopType } from './types';

/** Troop types with a positive count, in TROOP_TYPES order. */
export function troopTypesPresent(army: Army): TroopType[] {
  return TROOP_TYPES.filter((t) => (army.troops[t]?.count ?? 0) > 0);
}

/** Land movement points per turn: slow types cap it, cavalry-only armies are faster. */
export function armyLandPoints(army: Army, rules: RulesConfig): number {
  const m = rules.movement;
  const types = troopTypesPresent(army);
  if (types.some((t) => m.slowTroopTypes.includes(t))) return m.slowArmyPoints;
  if (types.length > 0 && types.every((t) => m.cavalryTroopTypes.includes(t))) return m.cavalryArmyPoints;
  return m.armyPoints;
}

/** Food one turn of rations costs this army (troops.upkeep[type].food per unit). */
export function armyFoodNeed(army: Army, rules: RulesConfig): number {
  let n = 0;
  for (const t of TROOP_TYPES) n += (army.troops[t]?.count ?? 0) * rules.troops.upkeep[t].food;
  return n;
}

/** Rations for a mountain climb: a full turn's food on hand (foragers still need some). */
export function fedToClimb(army: Army, rules: RulesConfig): boolean {
  return army.food > 0 && army.food >= armyFoodNeed(army, rules);
}

/**
 * While orders are being written: the army as it will march, after the commander's own orders to hire,
 * recruit and load or unload food (all run before movement). The real army is not changed.
 */
export function armyAtMarch(state: GameState, c: Character, army: Army): Army {
  const out: Army = { ...army, troops: { ...army.troops } };
  for (const o of state.pendingOrders) {
    if (o.characterId !== c.id) continue;
    const n = (k: string): number => Number(o.params[k] ?? 0) || 0;
    if (o.code === 'recruit' || o.code === 'create_army') {
      const t = o.params.troopType as TroopType;
      if (!TROOP_TYPES.includes(t)) continue;
      const was = out.troops[t] ?? { count: 0, training: 0, weapons: 0, armor: 0 };
      out.troops[t] = { ...was, count: was.count + n('count') };
      if (o.code === 'create_army') out.food += n('food');
    } else if (o.code === 'pick_up_food') out.food += n('amount');
    else if (o.code === 'drop_food') out.food = Math.max(0, out.food - n('amount'));
  }
  return out;
}

/** Max food the army can carry. */
export function armyFoodCapacity(army: Army, rules: RulesConfig): number {
  return armyTroopCount(army) * rules.command.foodCarryPerTroop;
}

/** Can the army travel by sea (transports enough for all troops)? */
export function isNavalCapable(army: Army, rules: RulesConfig): boolean {
  const transports = army.navy?.transports ?? 0;
  return transports > 0 && transports >= transportsNeeded(army, rules);
}

export function transportsNeeded(army: Army, rules: RulesConfig): number {
  const m = rules.movement;
  const cavalry = m.cavalryTroopTypes.reduce((sum,t) => sum + (army.troops[t]?.count ?? 0), 0);
  return Math.ceil((cavalry*m.transportCapacity + (armyTroopCount(army)-cavalry)*m.cavalryCapacity)
    / (m.transportCapacity*m.cavalryCapacity));
}

export function anchored(state: GameState, army: Army) {
  return state.anchoredShips?.[army.nationId]?.[army.hex] ?? { warships: 0, transports: 0 };
}

export function shiftShips(state: GameState, army: Army, warships: number, transports: number) {
  const ports = (state.anchoredShips ??= {})[army.nationId] ??= {};
  const shore = ports[army.hex] ??= {warships:0, transports:0};
  const fleet = army.navy ??= {warships:0, transports:0};
  shore.warships += warships;
  shore.transports += transports;
  fleet.warships -= warships;
  fleet.transports -= transports;
  if (!shore.warships && !shore.transports) delete ports[army.hex];
  if (!fleet.warships && !fleet.transports) delete army.navy;
}

/** Add troops to a stack; quality values become the count-weighted average. */
export function addTroops(army: Army, type: TroopType, count: number, stats: Omit<TroopStack, 'count'>): void {
  if (count <= 0) return;
  const cur = army.troops[type];
  if (!cur || cur.count <= 0) {
    army.troops[type] = { count, training: stats.training, weapons: stats.weapons, armor: stats.armor };
    return;
  }
  const total = cur.count + count;
  const avg = (a: number, b: number): number => Math.round((a * cur.count + b * count) / total);
  army.troops[type] = {
    count: total,
    training: avg(cur.training, stats.training),
    weapons: avg(cur.weapons, stats.weapons),
    armor: avg(cur.armor, stats.armor),
  };
}

/** Remove up to `count` troops of a type; returns the removed stack (count may be lower). */
export function removeTroops(army: Army, type: TroopType, count: number): TroopStack {
  const cur = army.troops[type];
  const n = Math.max(0, Math.min(count, cur?.count ?? 0));
  const out: TroopStack = { count: n, training: cur?.training ?? 0, weapons: cur?.weapons ?? 0, armor: cur?.armor ?? 0 };
  if (cur) {
    cur.count -= n;
    if (cur.count <= 0) delete army.troops[type];
  }
  return out;
}

/** The army a character commands, if any. */
export function commandedArmy(state: GameState, c: Character): Army | undefined {
  const a = c.armyId ? state.armies[c.armyId] : undefined;
  return a && a.commanderId === c.id ? a : undefined;
}

/**
 * The army a character will command when the movement phase comes, judging by
 * the player's pending orders (army administration runs before movement):
 * their current army unless they transfer command away; an army whose
 * commander transfers command to them in the same hex; or, if they hire an
 * army this turn, a provisional empty army at their hex (id "new").
 * Only meaningful for planning (UI validation); resolution uses commandedArmy.
 */
/** Turn scratch: commanders whose army was disbanded or dissolved this turn (they then move alone). */
export const SCRATCH_DISBANDED = 'command.disbanded';

/**
 * Planning: do this commander's pending orders leave the army with no troops and no ships?
 * It is then dissolved in the recruitment phase, before movement, so the commander moves alone.
 */
export function disbandsArmy(state: GameState, c: Character): boolean {
  const army = commandedArmy(state, c);
  // 775 Disband Army by anyone travelling with it
  if (army && state.pendingOrders.some((o) => o.code === 'disband_army' && state.characters[o.characterId]?.armyId === army.id)) return true;
  if (!army || (army.navy && army.navy.warships + army.navy.transports > 0)) return false;
  const left: Partial<Record<string, number>> = {};
  for (const [t, st] of Object.entries(army.troops)) left[t] = st?.count ?? 0;
  for (const o of state.pendingOrders) {
    // troops sent in by another army keep it alive
    if (o.code === 'transfer_troops' && o.params.armyId === army.id) return false;
    if (o.characterId !== c.id) continue;
    const t = String(o.params.troopType ?? '');
    const n = typeof o.params.count === 'number' ? o.params.count : 0;
    if (o.code === 'disband_troops' || o.code === 'transfer_troops') left[t] = Math.max(0, (left[t] ?? 0) - n);
    // recruiting or conjuring refills it
    else if (o.code === 'recruit' || (o.code === 'cast_spell' && state.spells[String(o.params.spellId ?? '')]?.effects.some((e) => e.type === 'conjure'))) return false;
  }
  return Object.values(left).every((n) => !n);
}

export function prospectiveArmy(state: GameState, c: Character): Army | undefined {
  const mine = state.pendingOrders.filter((o) => o.characterId === c.id);
  const own = commandedArmy(state, c);
  if (own) return mine.some((o) => o.code === 'transfer_command') || disbandsArmy(state, c) ? undefined : own;
  for (const o of state.pendingOrders) {
    if (o.code !== 'transfer_command' || o.params.characterId !== c.id) continue;
    const giver = state.characters[o.characterId];
    const army = giver ? commandedArmy(state, giver) : undefined;
    if (army && army.hex === c.hex) return army;
  }
  if (mine.some((o) => o.code === 'create_army')) {
    return { id: 'new', name: 'New army', nationId: c.nationId, commanderId: c.id, hex: c.hex, troops: {}, morale: 0, food: 0 };
  }
  return undefined;
}

/** Characters attached to an army (commander included), sorted by id. */
export function armyCharacters(state: GameState, armyId: string): Character[] {
  return Object.keys(state.characters)
    .sort()
    .map((id) => state.characters[id]!)
    .filter((c) => c.armyId === armyId && c.status !== 'dead');
}

/**
 * Next free army id + placeholder name for a nation, following the data
 * convention `army<NN><K>` / "Army NN-K" (NN = nation number from "nNN").
 */
export function nextArmyIdentity(state: GameState, nationId: NationId): { id: string; name: string } {
  const m = /^n(\d+)$/.exec(nationId);
  const nn = m ? m[1]! : nationId;
  const prefix = m ? `army${nn}` : `army${nationId}-`;
  for (let k = 1; ; k++) {
    const id = `${prefix}${k}`;
    if (!(id in state.armies)) return { id, name: `Army ${nn}-${k}` };
  }
}

/** Troop count rounded for foreign eyes (at least one rounding step). */
export function estimateTroops(army: Army, rules: RulesConfig): number {
  const r = rules.visibility.armyEstimateRounding;
  return Math.max(r, Math.round(armyTroopCount(army) / r) * r);
}

const TROOP_SHORT: Record<TroopType, string> = { heavyCav: 'heavy cavalry', lightCav: 'light cavalry', heavyInf: 'heavy infantry', lightInf: 'light infantry', archers: 'archers', levies: 'levies' };

/**
 * The army's name from its make-up: the nation's name for its largest troop type (ties: heavier
 * type first), then the other types present by the nation's troop names, largest first
 * ("Woodman horsemen with maces. Woodman archers with long bows & ...").
 * A type the nation has no name for reads "<nation> levies". Null without troops
 * or when the nation has no troop names at all.
 */
export function troopArmyName(state: GameState, army: Army): string | null {
  const nation = state.nations[army.nationId];
  if (!nation?.troopNames) return null;
  const names = nation.troopNames;
  const present = TROOP_TYPES.map((t, i) => ({ t, i, n: army.troops[t]?.count ?? 0 }))
    .filter((x) => x.n > 0).sort((a, b) => b.n - a.n || a.i - b.i);
  const best = present[0];
  if (!best) return null;
  const clean = (t: TroopType): string | undefined => names[t]?.replace(/\bw\//g, 'with ').replace(/\s+/g, ' ').trim();
  const main = clean(best.t) ?? `${nation.name} ${TROOP_SHORT[best.t]}`;
  // The other types by the nation's own troop names (Joverseer troop descriptions); generic only if it has none.
  const rest = present.slice(1).map((x) => clean(x.t) ?? TROOP_SHORT[x.t]);
  if (!rest.length) return main;
  const tail = rest.length === 1 ? rest[0] : rest.length === 2 ? `${rest[0]} & ${rest[1]}` : `${rest[0]}, ${rest[1]} & more`;
  return `${main}. ${tail}`;
}

/** Name every army after its largest troop type; one without troops never shows its raw data id. */
export function refreshArmyNames(state: GameState): void {
  for (const a of Object.values(state.armies)) {
    const n = troopArmyName(state, a);
    if (n) a.name = n;
    else if (a.name === a.id) a.name = `Army of ${state.nations[a.nationId]?.name ?? a.nationId}`;
  }
}

/** Company orders are planned before movement, after changes of command. */
export function willLeadCompany(state: GameState, c: Character): boolean {
  const leads = c.companyLeaderId === c.id;
  return state.pendingOrders.some(o =>
    (o.code === 'create_company' && o.characterId === c.id) ||
    (o.code === 'transfer_command' && o.params.characterId === c.id &&
      state.characters[o.characterId]?.companyLeaderId === o.characterId)) ||
    (leads && !state.pendingOrders.some(o => o.characterId === c.id &&
      (o.code === 'transfer_command' || o.code === 'disband_company')));
}
