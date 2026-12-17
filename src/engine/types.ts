/**
 * Core model — single source of truth for all engine types.
 *
 * Rules:
 *  - Everything here must be JSON-serialisable: plain objects, arrays, strings,
 *    numbers, booleans, null. No classes, no Map/Set, no Date, no functions.
 *    Use `Record<Id, T>` for lookups.
 *  - Ids are strings. Hex ids are "col,row" (see HexId).
 *  - All tunable numbers live in data/rules.json (see RulesConfig), never here.
 */

// ---------------------------------------------------------------------------
// Ids & primitives
// ---------------------------------------------------------------------------

/**
 * Hex id in offset coords: `${col},${row}`, 0-based (pointy-top, odd-r: odd
 * 0-based rows shifted right — Joverseer's layout). Label XXYY = (col+1)(row+1).
 */
export type HexId = string;
export type NationId = string;
export type CharacterId = string;
export type ArmyId = string;
export type PopulationCenterId = string;
export type ArtifactId = string;
export type SpellId = string;
export type ScenarioId = string;

/** Integer 0..100 used for ranks, loyalty, health, morale, etc. */
export type Percent = number;

// ---------------------------------------------------------------------------
// Map
// ---------------------------------------------------------------------------

export const TERRAINS = [
  'sea',
  'coast',
  'plains',
  'forest',
  'hills',
  'mountains',
  'swamp',
  'desert',
  'wasteland',
] as const;
export type Terrain = (typeof TERRAINS)[number];

/**
 * Edge index of a pointy-top hex, clockwise starting at the upper-right side:
 *   0 = NE, 1 = E, 2 = SE, 3 = SW, 4 = W, 5 = NW  (= Joverseer hex side - 1).
 * The opposite edge of `e` is `(e + 3) % 6`. See hex.ts DIRECTIONS.
 */
export type HexEdge = 0 | 1 | 2 | 3 | 4 | 5;

/** Features that lie on a hex edge (between two hexes). */
export type EdgeFeature = 'river' | 'road' | 'bridge' | 'ford';

/** Features that apply to the whole hex. */
export type HexFlag = 'road' | 'ruins' | 'lair' | 'ford' | 'major_river';

export interface Hex {
  /** `${col},${row}` */
  id: HexId;
  col: number;
  row: number;
  terrain: Terrain;
  /**
   * Edge features keyed by edge index ("0".."5"). Both adjacent hexes should
   * carry the matching feature on their shared edge (data validation enforces).
   */
  edges: Partial<Record<HexEdge, EdgeFeature[]>>;
  /** Whole-hex flags. */
  flags: HexFlag[];
  /** Population center located in this hex, if any (max one per hex). */
  pcId?: PopulationCenterId;
  /** Optional display label (region name etc.). */
  label?: string;
}

// ---------------------------------------------------------------------------
// Population centers
// ---------------------------------------------------------------------------

export const PC_SIZES = ['camp', 'village', 'town', 'major_town', 'city'] as const;
export type PcSize = (typeof PC_SIZES)[number];

export const FORTIFICATIONS = ['none', 'tower', 'fort', 'castle', 'keep', 'citadel'] as const;
export type Fortification = (typeof FORTIFICATIONS)[number];

export interface PopulationCenter {
  id: PopulationCenterId;
  name: string;
  hex: HexId;
  /** Owner; null = independent/abandoned. */
  nationId: NationId | null;
  size: PcSize;
  fortification: Fortification;
  loyalty: Percent;
  /** 'none' | 'port' (can build/hold ships) | 'harbor' (larger). */
  docks: 'none' | 'port' | 'harbor';
  /** Hidden PCs are only visible to their owner (and successful scouts). */
  hidden: boolean;
  capital: boolean;
  /** Resource base production modifiers for this PC, keyed by resource. */
  production?: Partial<Record<ResourceKind, number>>;
}

// ---------------------------------------------------------------------------
// Nations & economy
// ---------------------------------------------------------------------------

export const ALLIANCES = ['free', 'dark', 'neutral'] as const;
/** 'free' and 'dark' are the two opposing alliances; neutrals must eventually commit to one. */
export type Alliance = (typeof ALLIANCES)[number];
/** The side a neutral nation can commit to. */
export type CommittedAlliance = Exclude<Alliance, 'neutral'>;

export const RESOURCE_KINDS = ['food', 'timber', 'ore', 'mounts', 'leather', 'rare'] as const;
/** `rare` is the precious/magical metal (generic placeholder name). */
export type ResourceKind = (typeof RESOURCE_KINDS)[number];
export type Resources = Record<ResourceKind, number>;

/** -2 hated, -1 disliked, 0 neutral, 1 friendly, 2 allied. */
export type Relation = -2 | -1 | 0 | 1 | 2;

export interface Nation {
  id: NationId;
  name: string;
  /** Short display code (2–4 chars) and map colour (CSS colour). */
  short: string;
  color: string;
  alliance: Alliance;
  isPlayer: boolean;
  gold: number;
  resources: Resources;
  /** Tax rate percent applied to PC production (0..100). */
  taxRate: Percent;
  relations: Record<NationId, Relation>;
  victoryPoints: number;
  eliminated: boolean;
  /**
   * Neutral nations only: the side they have finally committed to (unset while
   * still uncommitted). The commitment mechanic is implemented by a later feature.
   */
  committedAlliance?: CommittedAlliance;
  /**
   * Uncommitted neutrals only: accumulated pressure toward each side (emissary
   * diplomacy and relations). The nation commits when a side reaches
   * rules.emissary.diplomacy.commitThreshold (see orders/ranks.ts).
   */
  commitment?: Partial<Record<CommittedAlliance, number>>;
  /** Bot difficulty / personality hints (ignored for the player). */
  ai?: { personality: AiPersonality; difficulty: AiDifficulty };
}

// ---------------------------------------------------------------------------
// Characters
// ---------------------------------------------------------------------------

export const RANK_KINDS = ['command', 'agent', 'emissary', 'mage'] as const;
export type RankKind = (typeof RANK_KINDS)[number];
export type Ranks = Record<RankKind, Percent>;

export type CharacterStatus = 'active' | 'dead' | 'captive' | 'hidden';

export interface Character {
  id: CharacterId;
  name: string;
  nationId: NationId;
  hex: HexId;
  ranks: Ranks;
  health: Percent;
  /** Bonus to agent concealment. */
  stealth: number;
  /** Personal combat value used in challenges/duels. */
  challenge: number;
  artifacts: ArtifactId[];
  spells: SpellId[];
  status: CharacterStatus;
  /** Champions issue limits.championOrdersPerCharacter orders/turn instead of ordersPerCharacter. */
  champion: boolean;
  /** If captive: the nation holding them. */
  captorNationId?: NationId;
  /** Army this character commands or travels with. */
  armyId?: ArmyId;
  /** Turn the character entered play. */
  createdTurn: number;
  /** Temporary effects from spells (active while state.turn <= untilTurn). */
  buffs?: CharacterBuff[];
}

/** A temporary set of effects on a character (e.g. from a spell). */
export interface CharacterBuff {
  effects: Effect[];
  /** Last turn the buff applies. */
  untilTurn: number;
  spellId?: SpellId;
}

// ---------------------------------------------------------------------------
// Armies
// ---------------------------------------------------------------------------

export const TROOP_TYPES = ['heavyCav', 'lightCav', 'heavyInf', 'lightInf', 'archers', 'levies'] as const;
export type TroopType = (typeof TROOP_TYPES)[number];

export interface TroopStack {
  count: number;
  /** Training/experience 0..100. */
  training: Percent;
  /** Weapons quality 0..100. */
  weapons: Percent;
  /** Armour quality 0..100. */
  armor: Percent;
}

export type Troops = Partial<Record<TroopType, TroopStack>>;

export interface Army {
  id: ArmyId;
  /** Display name (from names.json, falls back to the id). */
  name: string;
  nationId: NationId;
  /** Character commanding the army (must be in the same hex). */
  commanderId: CharacterId;
  hex: HexId;
  troops: Troops;
  morale: Percent;
  /** Food carried, in food units. */
  food: number;
  /** Ships (if any): army can move by sea. */
  navy?: { warships: number; transports: number };
  /** Standing battle tactic (set_tactic order); rules.combat.tactics.default when unset. */
  tactic?: Tactic;
}

// ---------------------------------------------------------------------------
// Catalogs (artifacts & spells)
// ---------------------------------------------------------------------------

/**
 * Generic, data-driven effects shared by spells and artifacts (tagged union on
 * `type`). Artifact effects are passive while held; spell effects apply when
 * cast. Execution is implemented by later features; data.ts only validates.
 * See docs/DATA_SCHEMA.md "Effects" for units and examples.
 */
export const EFFECT_TYPES = [
  'rankBonus',
  'combatBonus',
  'defenseBonus',
  'stealthBonus',
  'challengeBonus',
  'heal',
  'scry',
  'revealHidden',
  'teleport',
  'curse',
  'loyaltyChange',
  'moraleChange',
  'protection',
  'grantSpell',
  'locateArtifact',
] as const;
export type EffectType = (typeof EFFECT_TYPES)[number];

export const SCRY_TARGETS = ['hex', 'character', 'pc', 'nation'] as const;
export type ScryTarget = (typeof SCRY_TARGETS)[number];

export type Effect =
  /** +amount to a character rank (0..100 scale). */
  | { type: 'rankBonus'; rank: RankKind; amount: number }
  /** +amount percent attack strength for the army the holder/caster is with. */
  | { type: 'combatBonus'; amount: number }
  /** +amount percent defence for that army (or the PC it defends). */
  | { type: 'defenseBonus'; amount: number }
  /** +amount to the character's stealth. */
  | { type: 'stealthBonus'; amount: number }
  /** +amount to the character's challenge (duel) value. */
  | { type: 'challengeBonus'; amount: number }
  /** Restore `amount` health points to a character. */
  | { type: 'heal'; amount: number }
  /** Reveal information about a target within `range` hexes. */
  | { type: 'scry'; target: ScryTarget; range: number }
  /** Reveal hidden PCs/characters within `range` hexes. */
  | { type: 'revealHidden'; range: number }
  /** Move the caster up to `range` hexes ignoring terrain. */
  | { type: 'teleport'; range: number }
  /** Deal `damage` health points to a target character. */
  | { type: 'curse'; damage: number }
  /** Change a target PC's loyalty by `amount` (negative = reduce). */
  | { type: 'loyaltyChange'; amount: number }
  /** Change a target army's morale by `amount` (negative = reduce). */
  | { type: 'moraleChange'; amount: number }
  /** Reduce the success chance of hostile agent/curse actions on the holder by `amount` percent. */
  | { type: 'protection'; amount: number }
  /** Holder can cast this spell while holding the artifact. */
  | { type: 'grantSpell'; spellId: SpellId }
  /** Learn the location of an artifact (target chosen in the order). */
  | { type: 'locateArtifact' };

/** Minimum rank of a given kind needed to use/learn something. */
export interface RankRequirement {
  kind: RankKind;
  min: Percent;
}

export interface Artifact {
  id: ArtifactId;
  name: string;
  /** Lore alignment of the item. */
  alignment: Alliance;
  /** If set, only nations of these alliances benefit from its effects. */
  usableBy?: Alliance[];
  /** If set, the holder needs this rank for the effects to apply. */
  requiredRank?: RankRequirement;
  /** Passive effects while held. */
  effects: Effect[];
  /** Where it is: held by a character, lying in a hex, or unknown. */
  location: { kind: 'character'; characterId: CharacterId } | { kind: 'hex'; hex: HexId } | { kind: 'unknown' };
}

/** Spell school; also the research category used when learning spells. */
export type SpellSchool = 'lore' | 'scrying' | 'conjuring' | 'protection' | 'curse';

export interface Spell {
  id: SpellId;
  name: string;
  school: SpellSchool;
  /** Rank needed to learn/cast (usually mage). */
  requiredRank: RankRequirement;
  /** Cost paid per cast. */
  cost: { gold: number; health: number };
  /** Base success chance percent before rank modifiers. */
  successBase: Percent;
  /** Can be learned by research; false = only via artifacts or starting knowledge. */
  learnable: boolean;
  /** Effects applied on a successful cast. */
  effects: Effect[];
}

// ---------------------------------------------------------------------------
// Orders
// ---------------------------------------------------------------------------

/** Turn-resolution phases, in execution order. */
export const PHASES = [
  'admin',
  'emissary',
  'agent',
  'mage',
  'recruitment',
  'movement',
  'combat',
  'postCombat',
  'economy',
  'ranks',
] as const;
export type Phase = (typeof PHASES)[number];

/** Primitive parameter value types allowed in orders (JSON-safe). */
export type OrderParamValue = string | number | boolean | null | string[] | number[];

export interface Order {
  characterId: CharacterId;
  /** Order code, e.g. "move_character", "recruit". Defined by the order registry. */
  code: string;
  params: Record<string, OrderParamValue>;
}

/** Orders keyed by nation; each nation lists the orders of its characters. */
export type OrdersByNation = Record<NationId, Order[]>;

/** Parameter types an order can declare (drives validation and, later, UI pickers). */
export const ORDER_PARAM_TYPES = [
  'hexId',
  'characterId',
  'nationId',
  'pcId',
  'armyId',
  'artifactId',
  'spellId',
  /** Ordered list of hex ids (string[]), e.g. a movement route; each must exist. */
  'hexPath',
  'number',
  'enum',
  'string',
  'boolean',
] as const;
export type OrderParamType = (typeof ORDER_PARAM_TYPES)[number];

/** JSON-safe description of one order parameter. */
export interface OrderParamSpec {
  name: string;
  type: OrderParamType;
  /** Display label for the order editor (defaults to `name`). */
  label?: string;
  optional?: boolean;
  /** number: inclusive bounds and integer-only flag. */
  min?: number;
  max?: number;
  integer?: boolean;
  /** enum: allowed values. */
  values?: readonly string[];
  /**
   * Ownership filter for entity params (characterId/pcId/armyId/nationId):
   * 'own' = must belong to the ordering nation (nationId: must be it),
   * 'other' = must not. Default 'any'.
   */
  owner?: 'own' | 'other' | 'any';
}

/** Data-overridable order metadata (data/orders.json). */
export interface OrderOverride {
  /** Owner's own order number, e.g. from a printed order sheet. */
  numericCode?: number;
  name?: string;
  description?: string;
  cost?: { gold?: number };
  /** Replace the order's rank requirement (or `null` to remove it). */
  requiredRank?: RankRequirement | null;
  /** Disabled orders are rejected by validation. */
  disabled?: boolean;
}

/** data/orders.json */
export interface OrdersFile {
  orders: Record<string, OrderOverride>;
}

/** Resolved, JSON-safe metadata of a registered order (for UI lists). */
export interface OrderInfo {
  code: string;
  numericCode?: number;
  name: string;
  description: string;
  phase: Phase;
  requiredRank?: RankRequirement;
  costGold: number;
  params: OrderParamSpec[];
}

// ---------------------------------------------------------------------------
// Reports
// ---------------------------------------------------------------------------

export type ReportCategory = 'movement' | 'combat' | 'intel' | 'economy' | 'event' | 'order' | 'diplomacy' | 'magic';

export interface ReportEntry {
  category: ReportCategory;
  phase: Phase;
  /** Human-readable text. */
  text: string;
  /** Hexes the UI can link/centre on. */
  hexes?: HexId[];
  characterId?: CharacterId;
  armyId?: ArmyId;
  pcId?: PopulationCenterId;
  /** Order that produced this entry, if any. */
  orderCode?: string;
  /** Outcome flag for order results. */
  success?: boolean;
  /** Structured extra data for specialised rendering (JSON-safe). */
  data?: Record<string, OrderParamValue>;
}

export interface TurnReport {
  turn: number;
  nationId: NationId;
  entries: ReportEntry[];
}

// ---------------------------------------------------------------------------
// Intel (fog of war)
// ---------------------------------------------------------------------------

/** Last-known snapshot of something seen by a nation. */
export interface IntelSnapshot {
  turn: number;
  hex: HexId;
  /** How it was learned. */
  source?: 'scout' | 'magic' | 'sight';
  terrain?: Terrain;
  pc?: Pick<PopulationCenter, 'id' | 'name' | 'nationId' | 'size' | 'fortification'> &
    Partial<Pick<PopulationCenter, 'loyalty' | 'hidden' | 'capital' | 'docks'>>;
  armies?: { id: ArmyId; nationId: NationId; approxTroops: number }[];
  characters?: { id: CharacterId; nationId: NationId; name: string; hidden?: boolean }[];
}

/** Per-nation intel: hexId -> latest snapshot. */
export type IntelMap = Record<HexId, IntelSnapshot>;

// ---------------------------------------------------------------------------
// Scenario & victory
// ---------------------------------------------------------------------------

export type VictoryCondition =
  | { kind: 'eliminate_alliance'; alliance: Alliance }
  | { kind: 'victory_points'; points: number }
  | { kind: 'hold_pcs'; pcIds: PopulationCenterId[]; turns: number }
  | { kind: 'turn_limit'; turn: number };

export interface ScenarioMeta {
  id: ScenarioId;
  name: string;
  description: string;
  startTurn: number;
  width: number;
  height: number;
  victory: VictoryCondition[];
}

export interface GameOver {
  turn: number;
  winner: Alliance | NationId | 'draw';
  reason: string;
}

// ---------------------------------------------------------------------------
// Game state
// ---------------------------------------------------------------------------

export interface GameState {
  /** Schema version for save migration. */
  version: number;
  scenarioId: ScenarioId;
  scenario: ScenarioMeta;
  turn: number;
  /** Original seed (for reference) and current RNG state (see rng.ts). */
  seed: number;
  rngState: number;
  hexes: Record<HexId, Hex>;
  pcs: Record<PopulationCenterId, PopulationCenter>;
  nations: Record<NationId, Nation>;
  characters: Record<CharacterId, Character>;
  armies: Record<ArmyId, Army>;
  artifacts: Record<ArtifactId, Artifact>;
  spells: Record<SpellId, Spell>;
  playerNationId: NationId;
  /** Player's orders being edited for the current turn. */
  pendingOrders: Order[];
  /** Per-nation intel snapshots (fog of war memory). */
  intel: Record<NationId, IntelMap>;
  /** Past reports, oldest first. Usually only player reports are kept. */
  history: TurnReport[];
  /** Counter for generating new unique ids (characters, armies...). */
  nextId: number;
  /**
   * Highest character number (KK in cNNKK) ever issued per nation, so ids of
   * retired/dead characters are never reused. Optional for older saves.
   */
  characterSeq?: Record<NationId, number>;
  /** Shared resource market (all nations trade with it). */
  market: MarketState;
  gameOver?: GameOver;
}

/** Shared market: posted prices (gold per unit, valid for the coming turn) and stock. */
export interface MarketState {
  prices: Resources;
  stock: Resources;
}

// ---------------------------------------------------------------------------
// Rules config (data/rules.json)
// ---------------------------------------------------------------------------

/** Movement point cost to enter a hex of given terrain. `null` = impassable. */
export type TerrainCostTable = Record<Terrain, number | null>;

export interface MovementRules {
  /** Movement points per turn. */
  characterPoints: number;
  armyPoints: number;
  /** Cavalry-only armies move faster. */
  cavalryArmyPoints: number;
  characterCost: TerrainCostTable;
  armyCost: TerrainCostTable;
  /** Cost multiplier when moving along a road edge (e.g. 0.5). */
  roadMultiplier: number;
  /** Extra cost for crossing a river edge without bridge/ford. */
  riverCrossingCost: number;
  /** Points per hex when moving by sea (navy), also the cost of embarking. */
  navalPoints: number;
  /** Troop types that count as cavalry (an army of only these uses cavalryArmyPoints). */
  cavalryTroopTypes: TroopType[];
  /** Slow troop types: any of them in an army limits it to slowArmyPoints. */
  slowTroopTypes: TroopType[];
  slowArmyPoints: number;
  /** Forced march: +percent movement points, morale loss, extra food (percent of one turn's ration). */
  forcedMarchPercent: Percent;
  forcedMarchMoraleLoss: number;
  forcedMarchFoodPercent: Percent;
  /**
   * Armies are hostile when either nation's relation toward the other is <= this
   * (e.g. -1 = disliked or hated). Moving armies stop on entering a hex with a hostile army.
   */
  hostileRelationMax: number;
  /** A fortified PC lets a foreign army pass only if its owner's relation toward the mover is >= this; otherwise the army stops there. */
  fortPassageMinRelation: number;
  /** Docks of a foreign PC can be used to embark/disembark if its owner's relation toward the mover is >= this. */
  dockAccessMinRelation: number;
  /** Movement points per turn for an army that moves by sea (starts at sea or its route enters sea). */
  navyPoints: number;
  /** Troops one transport ship carries. */
  transportCapacity: number;
  /** Allow disembarking onto any `coast` terrain hex (not just PCs with docks). */
  coastLanding: boolean;
}

/** Army administration (phase "recruitment") and army supply (phase "economy"). */
export interface CommandRules {
  /** Command rank needed to create/lead an army or take over command. */
  minCommandRank: Percent;
  /** Smallest own PC size where a new army can be formed. */
  createArmyMinPcSize: PcSize;
  /** Training/weapons/armor of freshly recruited troops, per type. */
  recruitStats: Record<TroopType, { training: Percent; weapons: Percent; armor: Percent }>;
  /** train_troops: training gained per order, cap, gold per unit trained. */
  trainGain: number;
  trainMax: Percent;
  trainCostGold: number;
  /** equip_troops: quality gained per order, cap, per-unit cost by item. */
  equipGain: number;
  equipMax: Percent;
  equipCost: Record<'weapons' | 'armor', { gold: number } & Partial<Resources>>;
  /** build_ships: per-ship cost and max ships per PC per turn by docks. */
  shipCost: Record<'warships' | 'transports', { gold: number } & Partial<Resources>>;
  maxShipsByDocks: Record<PopulationCenter['docks'], number>;
  /** Food an army can carry per troop. */
  foodCarryPerTroop: number;
  /** Morale gained per turn by a fully fed army, up to fedMoraleCap. */
  fedMoraleGain: number;
  fedMoraleCap: Percent;
}

export interface ProductionRules {
  /** Base gold tax income per PC size (before tax rate scaling). */
  goldBySize: Record<PcSize, number>;
  /** Base resource output per PC size. */
  resourcesBySize: Record<PcSize, Partial<Resources>>;
  /** Terrain multipliers on resource output. */
  terrainModifiers: Partial<Record<Terrain, Partial<Record<ResourceKind, number>>>>;
  /** Default tax rate (percent). */
  defaultTaxRate: Percent;
  /** Loyalty change per turn per 10% tax above/below default. */
  loyaltyPerTaxStep: number;
}

export interface TroopRules {
  /** Recruitment cost per unit. */
  cost: Record<TroopType, { gold: number } & Partial<Resources>>;
  /** Per-turn upkeep per unit. */
  upkeep: Record<TroopType, { gold: number; food: number }>;
  /** Max recruits per order per PC size. */
  maxRecruitBySize: Record<PcSize, number>;
}

/** Duel (character challenge) tuning, rules.combat.challenge. */
export interface ChallengeRules {
  /** Duel value = challenge + challengeBonus effects + combatBonus effects * combatBonusWeight + command * commandWeight + agent * agentWeight. */
  commandWeight: number;
  agentWeight: number;
  combatBonusWeight: number;
  /** Health scaling: value *= (1 - healthWeight) + healthWeight * health / 100. */
  healthWeight: number;
  /** Random factor range (percent) applied to each duellist's value. */
  randomMinPercent: Percent;
  randomMaxPercent: Percent;
  /** Loser dies if the winner's value >= loser's * killRatio; otherwise dies with killPercent chance, else is wounded. */
  killRatio: number;
  killPercent: Percent;
  /** Health lost by the wounded loser / by the winner (random in [min, max]). */
  woundMin: number;
  woundMax: number;
  winnerWoundMin: number;
  winnerWoundMax: number;
}

export interface CombatRules {
  /** Base attack/defence per unit type. */
  attack: Record<TroopType, number>;
  defense: Record<TroopType, number>;
  /** Quality weights: factor = 1 + weight * (value - 50) / 100 (training for both; weapons for attack, armor for defence). */
  trainingWeight: number;
  weaponsWeight: number;
  armorWeight: number;
  /** Percent strength modifier by troop type and terrain of the battle hex (all roles). */
  terrainModifiers: Partial<Record<TroopType, Partial<Record<Terrain, number>>>>;
  /** Terrain modifiers (percent) for defending armies. */
  terrainDefense: Partial<Record<Terrain, number>>;
  /** Fortification defence value of a PC (added to its size value). */
  fortification: Record<Fortification, number>;
  /** Percent defence bonus for defending armies at a PC of their own (or a mutually allied) nation. */
  fortificationDefensePercent: Record<Fortification, number>;
  /** Base defence value of a PC by size. */
  pcSizeDefense: Record<PcSize, number>;
  /** PC defence multiplier per loyalty point above/below 50: 1 + pcLoyaltyFactor * (loyalty - 50) / 100. */
  pcLoyaltyFactor: number;
  /** Tactic the PC itself "uses" in the tactics matrix. */
  pcTactic: Tactic;
  /** Percent of army strength per morale point above/below 50. */
  moraleFactor: number;
  /** Percent strength per point of the commander's command rank. */
  commandFactor: number;
  /** Percent defence bonus for armies with a `defend` order. */
  defendBonusPercent: number;
  /** Random factor range (percent) applied to each army's strength. */
  randomMinPercent: Percent;
  randomMaxPercent: Percent;
  tactics: {
    default: Tactic;
    /** matrix[own][enemy] = percent strength modifier. */
    matrix: Record<Tactic, Record<Tactic, number>>;
    /** Percent change to the user's own casualties. */
    casualtyModifier: Record<Tactic, number>;
    /** Tactics that only work in these terrains (else the army fights with `default`). */
    terrain: Partial<Record<Tactic, Terrain[]>>;
  };
  /** Base percent casualties: loser = loserCasualties * ratio, winner = winnerCasualties / ratio (ratio = winner/loser strength), clamped. */
  loserCasualties: Percent;
  winnerCasualties: Percent;
  minCasualties: Percent;
  maxCasualties: Percent;
  /** At or above this strength ratio the losing side is wiped out. */
  annihilationRatio: number;
  moraleLossLoser: number;
  moraleGainWinner: number;
  /** Losing armies whose morale falls below this rout (retreat to an adjacent hex or are destroyed). */
  routMorale: Percent;
  /** Percent chance that a character with a losing army is hit (wounded/killed/captured). */
  commanderRisk: Percent;
  /** Same for characters with a winning army, and with an army that is destroyed. */
  winnerCharacterRisk: Percent;
  destroyedCharacterRisk: Percent;
  /** When hit: percent killed, percent captured (losers only), the rest wounded. */
  characterKillPercent: Percent;
  characterCapturePercent: Percent;
  woundMin: number;
  woundMax: number;
  /** attack_* / challenge need the ordering nation's relation toward the target to be <= this. */
  attackMaxRelation: number;
  /** Nations join a battle on the side of a nation they and it both rate >= this. */
  allyMinRelation: number;
  /** A PC falls when the assault beats its defence by this ratio and no garrison is left. */
  pcCaptureRatio: number;
  /** Fortification levels knocked down by a successful assault. */
  pcFortDamage: number;
  /** Loyalty of a captured PC. */
  capturedLoyalty: Percent;
  /** Raze: loyalty lost by the PC (its size also drops one level; a razed camp is destroyed). */
  razeLoyaltyLoss: number;
  /** When a capital falls: percent of the treasury lost and loyalty lost in every other PC of the nation. */
  capitalLossGoldPercent: Percent;
  capitalLossLoyalty: number;
  challenge: ChallengeRules;
}

/** Army battle tactics (rules.combat.tactics). */
export const TACTICS = ['charge', 'standard', 'hold', 'ambush', 'surround', 'hit_and_run'] as const;
export type Tactic = (typeof TACTICS)[number];

export interface OrderLimits {
  /** Absolute cap on characters per nation (the schedule's highest value). */
  maxCharactersPerNation: number;
  /**
   * Character limit by game turn: the entry with the greatest `fromTurn` <= turn
   * applies. Characters held hostage (captive) by other nations still count.
   */
  characterLimitByTurn: { fromTurn: number; max: number }[];
  /** Orders per turn for a standard character. */
  ordersPerCharacter: number;
  /** Orders per turn for a character flagged `champion`. */
  championOrdersPerCharacter: number;
  /** Max new characters named per nation per turn. */
  maxNewCharactersPerTurn: number;
}

export interface CharacterRules {
  /** Experience gained per successful order, by rank kind. */
  xpPerSuccess: Record<RankKind, number>;
  maxRank: Percent;
  /** Health regained per turn when not acting (issued no order). */
  healPerTurn: number;
  /** Health regained per turn by a character who issued orders. */
  healPerTurnActive: number;
  /** Extra health per turn for a character resting at a PC of its own nation. */
  healAtOwnPcBonus: number;
  /** Gold cost to name a new character. */
  nameCost: number;
  /** Rank (in the chosen class) a newly named character starts with. */
  newCharacterRank: Percent;
  /** Smallest own PC size where a new character can be named. */
  nameMinPcSize: PcSize;
}

export interface EconomyRules {
  /** Allowed tax rate range (percent). */
  minTaxRate: Percent;
  maxTaxRate: Percent;
  /** Tax percent per loyalty step (loyalty changes by production.loyaltyPerTaxStep per step away from the default). */
  taxLoyaltyStep: number;
  /** Gold per turn per character (active or hidden). */
  characterUpkeep: number;
  /** Gold per turn per owned PC by fortification. */
  fortificationUpkeep: Record<Fortification, number>;
  /** Gold per turn per ship. */
  navyUpkeep: { warships: number; transports: number };
  /** Applied when the treasury cannot pay upkeep. */
  insolvencyLoyaltyLoss: number;
  insolvencyDesertionPercent: Percent;
  insolvencyMoraleLoss: number;
  /** Applied when the food stock cannot feed the armies. */
  starvationLoyaltyLoss: number;
  starvationDesertionPercent: Percent;
  starvationMoraleLoss: number;
}

export interface MarketRules {
  /** Price (gold/unit) when stock equals targetStock. */
  basePrice: Resources;
  /** Stock the market drifts toward; price = base * (target/stock)^elasticity. */
  targetStock: Resources;
  /** Starting stock as percent of targetStock. */
  initialStockPercent: Percent;
  elasticity: number;
  /** Percent of the gap to targetStock closed each turn. */
  stockReversionPercent: Percent;
  /** Selling gets price * (100 - sellSpreadPercent) / 100. */
  sellSpreadPercent: Percent;
  /** Price bounds as factors of basePrice. */
  minPriceFactor: number;
  maxPriceFactor: number;
}

export interface VisibilityRules {
  /** Scouting range in hexes. */
  characterSight: number;
  armySight: number;
  pcSight: Record<PcSize, number>;
  /** Foreign army sizes in sighting reports are rounded to a multiple of this. */
  armyEstimateRounding: number;
}

/** Defaults applied by newGame() when scenario data leaves a field out. */
export interface SetupRules {
  /** Default relation between nations, by alliance pairing (overridable per nation). */
  relations: { sameAlliance: Relation; opposingAlliance: Relation; withNeutral: Relation; neutralToNeutral: Relation };
  /** Defaults for omitted character fields. */
  characterHealth: Percent;
  characterStealth: number;
  characterChallenge: number;
  /** Default PC loyalty when omitted. */
  pcLoyalty: Percent;
  /** Default army morale / food when omitted. */
  armyMorale: Percent;
  armyFood: number;
  /** Starting victory points for every nation. */
  victoryPoints: number;
  /** Default spell successBase (percent) when spells.json omits it. */
  spellSuccessBase: Percent;
}

/** Success odds of a character action: chance = base + rank * rankFactor - difficulty (clamped). */
export interface ActionOdds {
  /** Minimum (base) rank needed to issue the order. */
  minRank: Percent;
  /** Base success chance in percent. */
  base: number;
}

/** Emissary orders (phase "emissary"), see orders/emissary.ts. */
export interface EmissaryRules {
  /** Percent chance per point of effective emissary rank. */
  rankFactor: number;
  minChance: Percent;
  maxChance: Percent;
  /** Chance that the owner of a foreign PC notices a failed attempt. */
  detectPercent: Percent;
  /** Difficulty (percent) by PC size / fortification. */
  sizeDifficulty: Record<PcSize, number>;
  fortificationDifficulty: Record<Fortification, number>;
  /** Own PC: +ownBonus; foreign: -loyalty*loyaltyFactor - size - fortification. Change = gainBase + rank*gainPerRank. */
  influence: ActionOdds & { ownBonus: number; loyaltyFactor: number; gainBase: number; gainPerRank: number; maxLoyalty: Percent };
  /** Take a foreign/independent PC with loyalty <= maxLoyalty. */
  take: ActionOdds & { maxLoyalty: Percent; loyaltyFactor: number; newLoyalty: Percent; allowCapital: boolean; garrisonBlocks: boolean };
  /** Found a camp on an empty land hex. */
  camp: ActionOdds & { cost: number; terrains: Terrain[]; loyalty: Percent; minPcDistance: number };
  /** Grow an own PC one size; cost[size] = gold to grow from that size. */
  improve: ActionOdds & { minLoyalty: Percent; cost: Record<PcSize, number> };
  /** Raise fortification one level; cost[level] = gold to build that level; maxBySize caps it. */
  fortify: ActionOdds & { minLoyalty: Percent; cost: Record<Fortification, number>; maxBySize: Record<PcSize, Fortification> };
  dismantle: ActionOdds;
  /** Recruit a foreign character: -targetRankFactor * target's highest rank, reduced by protection. */
  recruit: ActionOdds & { targetRankFactor: number };
  /** Diplomacy toward an uncommitted neutral nation. */
  diplomacy: ActionOdds & { gainBase: number; gainPerRank: number; relationWeight: number; commitThreshold: number; commitMargin: number };
}

/** One agent action: odds plus the chance of being caught on failure. */
export type AgentAction = ActionOdds & { caughtPercent: Percent };

/** Agent orders (phase "agent"), see orders/agent.ts. */
export interface AgentRules {
  rankFactor: number;
  /** Percent per point of effective stealth. */
  stealthFactor: number;
  /** Bonus for agents acting while hidden. */
  hiddenBonus: number;
  minChance: Percent;
  maxChance: Percent;
  /** Hostile actions need the issuer's relation toward the victim nation <= this. */
  maxTargetRelation: number;
  /** Difficulty per point of the target character's effective agent rank. */
  targetAgentFactor: number;
  /** Difficulty per point of PC loyalty. */
  pcLoyaltyFactor: number;
  fortificationDifficulty: Record<Fortification, number>;
  /** Difficulty per point of agent rank of each enemy guard in the hex; extra caught chance if guarded. */
  guardFactor: number;
  guardCaughtBonus: Percent;
  /** A caught agent is killed with this chance, else taken captive (killed if there is no captor). */
  caughtKillPercent: Percent;
  /** Chance the victim notices an uncaught failed attempt. */
  detectPercent: Percent;
  /** Captives taken by agents are moved to the captor's capital. */
  captivesToCapital: boolean;
  scoutHex: AgentAction & { range: number };
  scoutArea: AgentAction & { range: number };
  scoutCharacter: AgentAction & { range: number };
  scoutPc: AgentAction & { range: number };
  steal: AgentAction & { goldPercent: Percent; maxGoldBySize: Record<PcSize, number> };
  sabotageFortification: AgentAction;
  sabotageBridge: AgentAction;
  assassinate: AgentAction;
  kidnap: AgentAction;
  rescue: AgentAction;
  guard: { minRank: Percent };
  hide: AgentAction;
}

/** Mage orders (phase "mage"), see orders/magic.ts. */
export interface MagicRules {
  /** Cast chance = successBase + (effective rank - required) * rankFactor. */
  rankFactor: number;
  minChance: Percent;
  maxChance: Percent;
  /** Max distance (hexes) to a spell's character/PC/army target. */
  targetRange: number;
  /** Turns a spell buff lasts (1 = only the casting turn). */
  buffDuration: number;
  research: ActionOdds & { rankFactor: number; sameSchoolBonus: number; costGold: number };
  locate: ActionOdds & { rankFactor: number };
  maxArtifactsPerCharacter: number;
  /** revealHidden also strips hidden status from revealed foreign characters. */
  revealExposes: boolean;
}

export const AI_DIFFICULTIES = ['easy', 'normal', 'hard'] as const;
export type AiDifficulty = (typeof AI_DIFFICULTIES)[number];
export const AI_PERSONALITIES = ['aggressive', 'balanced', 'economic'] as const;
export type AiPersonality = (typeof AI_PERSONALITIES)[number];

/** Per-difficulty knobs of the bot AI (rules.ai.difficulty). */
export interface AiDifficultyRules {
  /** Percent bonus on a bot nation's gold income (economy phase; never for the player). */
  incomeBonusPercent: number;
  /** Attack when own estimated strength >= enemy strength * attackRatio. */
  attackRatio: number;
  /** Percent chance that each optional order (scouting, research, improvements, ...) is issued. */
  optionalOrderPercent: Percent;
  /** Max armies on the offensive at once. */
  maxStrikeArmies: number;
  /** Pick tactics against the enemy army's standing tactic (else assume the default tactic). */
  readEnemyTactics: boolean;
}

/** Bot AI tuning (src/engine/ai). */
export interface AiRules {
  difficulty: Record<AiDifficulty, AiDifficultyRules>;
  /** attackRatio multiplier and share of spare gold spent on troops, by personality. */
  personality: Record<AiPersonality, { attackRatioFactor: number; recruitSharePercent: Percent }>;
  /** Gold kept back: max(0, upkeep - income) * reserveTurns + minReserveGold. */
  reserveTurns: number;
  minReserveGold: number;
  /** Tax management: rate kept in [min, max], changed by step; raised when loyalty >= highLoyalty and money is short, lowered below lowLoyalty. */
  tax: { min: Percent; max: Percent; step: number; lowLoyalty: Percent; highLoyalty: Percent };
  /** Recruiting keeps net gold income >= this percent of income. */
  minNetIncomePercent: Percent;
  /** Retreat when own strength < enemy * retreatRatio. */
  retreatRatio: number;
  /** Offensive targets must be reachable within this many turns of army movement. */
  strikeRangeTurns: number;
  /** Characters look for work within this many turns of movement. */
  characterRangeTurns: number;
  /** Armies below this troop count do not go on the offensive. */
  minStrikeTroops: number;
  /** Troop target per army (recruiting stops above it). */
  armyTargetTroops: number;
  /** Food stock kept for this many turns of army rations (market buys below it). */
  foodReserveTurns: number;
  /** Units of each non-food resource kept; the surplus may be sold when gold is short. */
  resourceKeep: number;
  /** Emissaries raise own PCs below this loyalty. */
  lowLoyalty: Percent;
  /** Minimum estimated success chance for agent / emissary actions and spells. */
  agentMinChance: Percent;
  emissaryMinChance: Percent;
  spellMinChance: Percent;
  /** Wanted character mix (percent per class) when naming new characters. */
  roleMix: Record<RankKind, number>;
}

export interface RulesConfig {
  version: string;
  ai: AiRules;
  movement: MovementRules;
  production: ProductionRules;
  troops: TroopRules;
  command: CommandRules;
  combat: CombatRules;
  limits: OrderLimits;
  characters: CharacterRules;
  visibility: VisibilityRules;
  setup: SetupRules;
  economy: EconomyRules;
  market: MarketRules;
  emissary: EmissaryRules;
  agent: AgentRules;
  magic: MagicRules;
}

// ---------------------------------------------------------------------------
// Data files (data/*.json) — raw, hand-authorable formats read by data.ts.
// See docs/DATA_SCHEMA.md for field-by-field documentation.
// ---------------------------------------------------------------------------

/** data/scenarios/<id>/scenario.json -> nations[] */
export interface NationDef {
  id: NationId;
  short: string;
  color: string;
  alliance: Alliance;
  /** May the player pick this nation on the new-game screen? */
  playable: boolean;
  description?: string;
  gold: number;
  resources: Resources;
  /** Defaults to rules.production.defaultTaxRate. */
  taxRate?: Percent;
  /** Overrides of the alliance-derived default relations. */
  relations?: Record<NationId, Relation>;
  /** Neutral nations only: already committed to a side at game start. */
  committedAlliance?: CommittedAlliance;
  ai?: Nation['ai'];
}

/** data/scenarios/<id>/scenario.json */
export interface ScenarioFile {
  id: ScenarioId;
  description: string;
  startTurn: number;
  victory: VictoryCondition[];
  nations: NationDef[];
  /** Artifacts lying in hexes at game start: artifactId -> hexId. */
  artifactPlacements?: Record<ArtifactId, HexId>;
}

/** One edge entry in map.json. Listing either side is enough; the loader mirrors it. */
export interface EdgeDef {
  hex: HexId;
  edge: HexEdge;
  features: EdgeFeature[];
}

/** data/scenarios/<id>/map.json -> pcs[] */
export interface PcDef {
  id: PopulationCenterId;
  hex: HexId;
  nationId: NationId | null;
  size: PcSize;
  fortification: Fortification;
  loyalty?: Percent;
  docks?: PopulationCenter['docks'];
  hidden?: boolean;
  capital?: boolean;
  production?: Partial<Record<ResourceKind, number>>;
}

/** data/scenarios/<id>/map.json */
export interface MapFile {
  width: number;
  height: number;
  /** Optional override of the one-character terrain legend (char -> terrain). */
  legend?: Record<string, Terrain>;
  /** `height` strings of `width` chars; terrain[row][col]. */
  terrain: string[];
  edges: EdgeDef[];
  flags?: { hex: HexId; flags: HexFlag[] }[];
  pcs: PcDef[];
  /** Provenance info written by importers (e.g. `{format: 'joverseer', gameType}`). Ignored by the engine. */
  source?: Record<string, string | number>;
}

/** data/scenarios/<id>/characters.json -> characters[] */
export interface CharacterDef {
  id: CharacterId;
  nationId: NationId;
  hex: HexId;
  ranks: Ranks;
  health?: Percent;
  stealth?: number;
  challenge?: number;
  artifacts?: ArtifactId[];
  spells?: SpellId[];
  status?: CharacterStatus;
  /** Defaults to false. */
  champion?: boolean;
  /** For status "captive": the nation holding them. */
  captorNationId?: NationId;
}

export interface CharactersFile {
  characters: CharacterDef[];
}

/** data/scenarios/<id>/armies.json -> armies[] */
export interface ArmyDef {
  id: ArmyId;
  nationId: NationId;
  commanderId: CharacterId;
  hex: HexId;
  troops: Troops;
  morale?: Percent;
  food?: number;
  navy?: { warships: number; transports: number };
}

export interface ArmiesFile {
  armies: ArmyDef[];
}

/** data/artifacts.json -> artifacts[] (location is decided per scenario). */
export type ArtifactDef = Omit<Artifact, 'location' | 'name'> & { description?: string };

/** data/spells.json -> spells[] (cost/successBase/learnable have defaults). */
export type SpellDef = Omit<Spell, 'name' | 'cost' | 'successBase' | 'learnable'> & {
  cost?: { gold?: number; health?: number };
  successBase?: Percent;
  learnable?: boolean;
  description?: string;
};

/**
 * Display names, kept apart from rules data so the owner can drop in real names.
 * data/names.json (shared: artifacts, spells) and data/scenarios/<id>/names.json
 * (everything; its artifact/spell entries override the shared ones).
 * Missing names fall back to the entity id.
 */
export interface NamesFile {
  scenario?: string;
  nations?: Record<NationId, string>;
  characters?: Record<CharacterId, string>;
  pcs?: Record<PopulationCenterId, string>;
  armies?: Record<ArmyId, string>;
  artifacts?: Record<ArtifactId, string>;
  spells?: Record<SpellId, string>;
  /** Region/landmark labels: hexId -> label (shown as Hex.label). */
  hexes?: Record<HexId, string>;
}

/** Everything needed to build a game for one scenario. */
export interface ScenarioBundle {
  scenario: ScenarioFile;
  map: MapFile;
  characters: CharactersFile;
  armies: ArmiesFile;
  names: NamesFile;
  /** Optional scenario-specific artifacts (data/scenarios/<id>/artifacts.json), appended to the shared catalog. */
  artifacts?: { artifacts: ArtifactDef[] };
}

export interface Catalogs {
  artifacts: { artifacts: ArtifactDef[] };
  spells: { spells: SpellDef[] };
  names: NamesFile;
}
