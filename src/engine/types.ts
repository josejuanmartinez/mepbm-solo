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

/** Hex id in offset coords: `${col},${row}` (odd-q, flat-top). */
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
 * Edge index of a flat-top hex, clockwise starting at the top edge:
 *   0 = N, 1 = NE, 2 = SE, 3 = S, 4 = SW, 5 = NW.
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

export type Alliance = 'light' | 'dark' | 'neutral';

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
  /** Bot difficulty / personality hints (ignored for the player). */
  ai?: { personality: 'aggressive' | 'balanced' | 'economic'; difficulty: 'easy' | 'normal' | 'hard' };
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
  /** If captive: the nation holding them. */
  captorNationId?: NationId;
  /** Army this character commands or travels with. */
  armyId?: ArmyId;
  /** Turn the character entered play. */
  createdTurn: number;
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
}

// ---------------------------------------------------------------------------
// Catalogs (artifacts & spells)
// ---------------------------------------------------------------------------

export interface Artifact {
  id: ArtifactId;
  name: string;
  /** Rank boosted by this artifact, and by how much. */
  bonus?: { rank: RankKind | 'challenge' | 'stealth' | 'combat'; amount: number };
  /** Spell granted while held. */
  grantsSpell?: SpellId;
  /** Where it is: held by a character, lying in a hex, or unknown. */
  location: { kind: 'character'; characterId: CharacterId } | { kind: 'hex'; hex: HexId } | { kind: 'unknown' };
  alignment: Alliance;
}

export type SpellSchool = 'lore' | 'scrying' | 'conjuring' | 'protection' | 'curse';

export interface Spell {
  id: SpellId;
  name: string;
  school: SpellSchool;
  /** Minimum mage rank required to learn/cast. */
  minRank: Percent;
  /** Free-form effect key resolved by the mage order executor. */
  effect: string;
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
  terrain?: Terrain;
  pc?: Pick<PopulationCenter, 'id' | 'name' | 'nationId' | 'size' | 'fortification'>;
  armies?: { id: ArmyId; nationId: NationId; approxTroops: number }[];
  characters?: { id: CharacterId; nationId: NationId; name: string }[];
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
  gameOver?: GameOver;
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
  /** Points per hex when moving by sea (navy). */
  navalPoints: number;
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

export interface CombatRules {
  /** Base attack/defence per unit type. */
  attack: Record<TroopType, number>;
  defense: Record<TroopType, number>;
  /** Terrain modifiers (percent) for the defender. */
  terrainDefense: Partial<Record<Terrain, number>>;
  /** Fortification defence value. */
  fortification: Record<Fortification, number>;
  /** Base percent casualties for the loser/winner. */
  loserCasualties: Percent;
  winnerCasualties: Percent;
  /** Percent chance a commander is wounded/killed when on the losing side. */
  commanderRisk: Percent;
  /** Percent of army strength contributed per morale point above/below 50. */
  moraleFactor: number;
}

export interface OrderLimits {
  maxCharactersPerNation: number;
  ordersPerCharacter: number;
  /** Max new characters named per nation per turn. */
  maxNewCharactersPerTurn: number;
}

export interface CharacterRules {
  /** Experience gained per successful order, by rank kind. */
  xpPerSuccess: Record<RankKind, number>;
  maxRank: Percent;
  /** Health regained per turn when not acting. */
  healPerTurn: number;
  /** Gold cost to name a new character. */
  nameCost: number;
}

export interface VisibilityRules {
  /** Scouting range in hexes. */
  characterSight: number;
  armySight: number;
  pcSight: Record<PcSize, number>;
}

export interface RulesConfig {
  version: string;
  movement: MovementRules;
  production: ProductionRules;
  troops: TroopRules;
  combat: CombatRules;
  limits: OrderLimits;
  characters: CharacterRules;
  visibility: VisibilityRules;
}
