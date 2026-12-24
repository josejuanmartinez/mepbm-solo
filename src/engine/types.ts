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
  'coastalWaters',
  'coast', // Shore (land). Preserve the existing save key.
  'plains',
  'forest',
  'hills',
  'mountains',
  'swamp',
  'desert',
  'wasteland',
] as const;
export type Terrain = (typeof TERRAINS)[number];

export function isWater(terrain: Terrain | undefined): boolean {
  return terrain === 'sea' || terrain === 'coastalWaters';
}

/**
 * Edge index of a pointy-top hex, clockwise starting at the upper-right side:
 *   0 = NE, 1 = E, 2 = SE, 3 = SW, 4 = W, 5 = NW  (= Joverseer hex side - 1).
 * The opposite edge of `e` is `(e + 3) % 6`. See hex.ts DIRECTIONS.
 */
export type HexEdge = 0 | 1 | 2 | 3 | 4 | 5;

/** Features that lie on a hex edge (between two hexes). */
export type EdgeFeature = 'river' | 'major_river' | 'road' | 'bridge' | 'ford';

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
  /** Resources stored at this PC (owner's). Nation.resources is the sum over the nation's PCs. */
  /** Last turn a hostile army stood near (allegiance.ts; demanded PCs must be quiet). */
  lastThreatTurn?: number;
  stores?: Partial<Record<ResourceKind, number>>;
  /** Turn the PC was under siege (Siege order 260, or assaulted): no production, eats its food stores. */
  siegedTurn?: number;
  /** The nation that founded it during the game (absent for starting settlements). */
  foundedBy?: NationId;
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
/** Player-facing names (the `rare` key is shown as mithril). */
export const RESOURCE_NAMES: Record<string, string> = { food: 'food', timber: 'timber', ore: 'ore', mounts: 'mounts', leather: 'leather', rare: 'mithril', gold: 'gold' };
export const resourceName = (k: string): string => RESOURCE_NAMES[k] ?? k;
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
  /** Starting settlements (ids), less those given away as gifts: the ones no longer held may be replaced (founding.ts). */
  homePcs?: PopulationCenterId[];
  /** Settlements it founded and then gave away: they still count against the founding limit. */
  campsGiven?: number;
  /** Where this nation last located artifacts (Locate Artifact spells): hex, turn, exact or within 1 hex. */
  artifactLeads?: Record<ArtifactId, { hex: HexId; turn: number; exact: boolean }>;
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
  /** Commitment pressure at the end of each turn (for the diplomacy chart), oldest first. */
  commitmentHistory?: { turn: number; free: number; dark: number }[];
  /** Bot difficulty / personality hints (ignored for the player). */
  ai?: { personality: AiPersonality; difficulty: AiDifficulty };
  /** Individual nation goals from scenario data (victory points when met), see victory.ts. */
  goals?: NationGoal[];
  /** Indices into `goals` of one-time goals already achieved. */
  goalsDone?: number[];
  /** Victory point bookkeeping (victory.ts): last turn's awards and totals per category. */
  vp?: VictoryPointLog;
  /** Turn the nation was eliminated (set together with `eliminated`). */
  eliminatedTurn?: number;
  /**
   * Turn the nation went bankrupt (upkeep unpayable even at 100% tax). A collapsed nation gives
   * no more orders and pays/earns nothing; its armies lose morale and desert, its PCs lose
   * loyalty down to 0, when any emissary (allies too) takes them by influence.
   */
  collapsedTurn?: number;
  /** Why it fell (bankruptcy, no commander, no major town or city). */
  collapseReason?: string;
  /** Nations that attacked this one (an uncommitted neutral may strike back at them). */
  provokedBy?: NationId[];
  /** Set once the nation has had a commander / a major town or city (collapse checks only apply then). */
  hadCommander?: boolean;
  hadMajorPc?: boolean;
  /** Turn-map area always visible to the nation (from scenario data). */
  mapRange?: MapRange;
  /** Character who speaks for the nation (leaders.ts). */
  leaderId?: CharacterId;
  /** Starting nation abilities (data/nation-abilities.json, see abilities.ts). */
  abilities?: NationAbility[];
  /** Turn of the last allegiance offer this (neutral) nation made (allegiance.ts). */
  lastOfferTurn?: number;
  /** Hexes of foreign PCs this nation knows the location of (not their state), from map knowledge at setup. */
  knownSites?: HexId[];
  /** Display name of each troop type for this nation (names.json "troops"); armies are named after their largest troop type. */
  troopNames?: Partial<Record<TroopType, string>>;
  /** Individual victory conditions (randomised at setup, see ivc.ts); scored at game end. */
  ivcs?: IndividualVictoryCondition[];
  /** Foreign characters this nation killed by challenge or assassination (kill_characters IVC). */
  ivcKills?: number;
  /** Artifacts held at game start (gain_artifacts IVC baseline). */
  ivcArtifactsStart?: number;
}

/**
 * Starting nation abilities (data/nation-abilities.json; magnitudes in rules.abilities).
 * Informational only (no engine counterpart yet): freeArmies (armies are always free
 * here), uncoverSecrets, stormProof, lostSpell.
 */
export type NationAbility =
  | { kind: 'newStealth' }
  | { kind: 'newChallenge' }
  | { kind: 'scoutDouble' }
  | { kind: 'scoutBonus'; amount: number }
  | { kind: 'scoutMinRank'; rank: number }
  | { kind: 'agentStrikeBonus'; amount: number }
  | { kind: 'nameRank'; rank: RankKind; max: number }
  | { kind: 'marketTrade'; percent: number }
  | { kind: 'recruitTraining'; training: number; troop?: TroopType }
  | { kind: 'shipTimber'; percent: number }
  | { kind: 'fortTimber'; percent: number }
  | { kind: 'forceMarchNoLoss' }
  | { kind: 'forceMarchHardy' }
  | { kind: 'foodlessHardy' }
  | { kind: 'freeArmies' }
  | { kind: 'armyMorale'; morale: number }
  | { kind: 'uncoverSecrets'; rank: number }
  | { kind: 'stormProof' }
  | { kind: 'lostSpell'; spell: number };
export type NationAbilityKind = NationAbility['kind'];

/**
 * Individual victory conditions (rules.victory.individual). Each one still met when the
 * game ends is worth `points` VP.
 *  - kill_characters: the nation killed `count` foreign characters (challenge / assassination).
 *  - gain_artifacts: holds `count` artifacts more than at the start.
 *  - hold_pc: owns the PC on hex `target` (any PC rebuilt there counts).
 *  - hoard_rare: more rare goods in PC stores than any other nation.
 *  - hoard_artifacts: more artifacts than any other nation.
 *  - hold_artifact: one of its characters carries artifact `target`.
 *  - character_dead: character `target` is dead.
 */
export const IVC_KINDS = ['kill_characters', 'gain_artifacts', 'hold_pc', 'hoard_rare', 'hoard_artifacts', 'hold_artifact', 'character_dead'] as const;
export type IvcKind = (typeof IVC_KINDS)[number];
export interface IndividualVictoryCondition {
  kind: IvcKind;
  /** Hex (hold_pc), artifact id (hold_artifact) or character id (character_dead). */
  target?: string;
  /** Display name of the target when assigned. */
  targetName?: string;
  /** Threshold for kill_characters / gain_artifacts. */
  count?: number;
  /** Met at the end of the last turn (maintained by victory.ivc). */
  met?: boolean;
}

/** Victory point categories ranked every turn (rules.victory.categories), plus scenario goals. */
export const VP_CATEGORIES = ['pcs', 'economy', 'military', 'characters', 'artifacts'] as const;
export type VpCategory = (typeof VP_CATEGORIES)[number];
export type VpKey = VpCategory | 'goals' | 'ivc';

export interface VictoryPointLog {
  /** Turn of the last award. */
  turn: number;
  /** Points awarded last turn, per category. */
  last: Partial<Record<VpKey, number>>;
  /** Points accumulated over the game, per category. */
  total: Partial<Record<VpKey, number>>;
  /** Last turn's rank (1 = best) and measured value per ranked category. */
  rank: Partial<Record<VpCategory, number>>;
  value: Partial<Record<VpCategory, number>>;
}

/**
 * Individual nation goal (scenario.json nations[].goals). `points` are victory points.
 *  - hold_pcs: every listed PC owned by the nation -> points each turn (perTurn) or once.
 *  - eliminate_nation: that nation is eliminated -> points once.
 *  - own_pcs: the nation owns at least `count` PCs -> points once.
 */
export type NationGoal =
  | { kind: 'hold_pcs'; pcIds: PopulationCenterId[]; points: number; perTurn?: boolean }
  | { kind: 'eliminate_nation'; nationId: NationId; points: number }
  | { kind: 'own_pcs'; count: number; points: number };

// ---------------------------------------------------------------------------
// Characters
// ---------------------------------------------------------------------------

export const RANK_KINDS = ['command', 'agent', 'emissary', 'mage'] as const;
export type RankKind = (typeof RANK_KINDS)[number];
export type Ranks = Record<RankKind, Percent>;

export type CharacterStatus = 'active' | 'dead' | 'captive' | 'hidden';

export interface Character {
  gender?: 'm' | 'f';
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
  /** The combat artifact in use (only one weapon counts). Unset or no longer carried: the strongest usable one. */
  weaponId?: ArtifactId;
  spells: SpellId[];
  status: CharacterStatus;
  /** Champions issue limits.championOrdersPerCharacter orders/turn instead of ordersPerCharacter. */
  champion: boolean;
  /** If captive: the nation holding them. */
  captorNationId?: NationId;
  /** If captive: the character holding them (the hostage travels with them). */
  heldById?: CharacterId;
  /** If captive and imprisoned: the PC holding them (Imprison Hostage 645). */
  prisonPcId?: PopulationCenterId;
  /** Company commander this character travels with (its own id for the commander). */
  companyLeaderId?: CharacterId;
  armyId?: ArmyId;
  /** Turn the character entered play. */
  createdTurn: number;
  /** Temporary effects from spells (active while state.turn <= untilTurn). */
  buffs?: CharacterBuff[];
  /** Casting proficiency (1..100) per known spell, set when learned, +1-5 per successful cast. */
  spellRanks?: Record<SpellId, number>;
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
  dragon?: { name: string; throughTurn: number };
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
  'revealProduction',
  'revealHidden',
  'teleport',
  'curse',
  'loyaltyChange',
  'moraleChange',
  'protection',
  'grantSpell',
  'locateArtifact',
  'combatPoints',
  'battleMorale',
  'battleTactic',
  'conjure',
  'lore',
  'spellAccess',
  'scrying',
  'openSeas',
  'hidePc',
  'victory',
] as const;
export type EffectType = (typeof EFFECT_TYPES)[number];

export const SCRY_TARGETS = ['hex', 'character', 'pc', 'nation', 'area'] as const;
export type ScryTarget = (typeof SCRY_TARGETS)[number];

export type Effect =
  /** +amount to a character rank (0..100 scale). */
  | { type: 'rankBonus'; rank: RankKind; amount: number }
  /**
   * Combat artifact: +amount strength points for the army the holder is with (rulebook: added
   * to army strength; only the holder's best combat artifact counts) and +amount/challengeDivisor
   * to the holder's challenge value.
   */
  | { type: 'combatBonus'; amount: number }
  /** Defensive item: absorbs `amount` damage points inflicted on the holder's army. */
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
  | { type: 'revealProduction'; range: number }
  | { type: 'revealHidden'; range: number }
  /**
   * Move the caster (not an army/navy/company commander) to a land hex: within `range` hexes
   * (to 'any'), or to the nation's capital / a major town or city / any PC of the nation.
   */
  | { type: 'teleport'; range: number; to?: 'any' | 'capital' | 'majorTown' | 'ownPc' }
  /**
   * Health loss for another nation's character within `range` hexes (default 0 = same hex):
   * `damage`, or the caster's natural mage rank / `rankDivisor` (rounded down).
   */
  | { type: 'curse'; damage: number; rankDivisor?: number; range?: number }
  /** Change a target PC's loyalty by `amount` (negative = reduce). */
  | { type: 'loyaltyChange'; amount: number }
  /** Change a target army's morale by `amount` (negative = reduce). */
  | { type: 'moraleChange'; amount: number }
  /** Reduce the success chance of hostile agent/curse actions on the holder by `amount` percent. */
  | { type: 'protection'; amount: number }
  /** Holder can cast this spell while holding the artifact. */
  | { type: 'grantSpell'; spellId: SpellId }
  /** Learn the location of an artifact (target chosen in the order); within `radius` hexes (0/absent = exact). */
  | { type: 'locateArtifact'; radius?: number }
  /** Combat spell cast this turn: offensive (adds damage points) or defensive (absorbs damage) for the caster's army. */
  | { type: 'combatPoints'; side: 'offense' | 'defense'; min: number; max: number }
  /** Combat spell: morale of enemy armies in the hex -min..max (permanent) or own armies +min..max for this combat. */
  | { type: 'battleMorale'; target: 'enemy' | 'own'; min: number; max: number }
  /** Combat spell: enemy armies in the hex must use this tactic. */
  | { type: 'battleTactic'; tactic: Tactic }
  /** Conjure `perRank` x natural mage rank units of mounts (own PC), food (army or own PC) or troops (army). */
  | { type: 'conjure'; what: 'mounts' | 'food' | 'troops'; perRank: number }
  /** Lore spell (order 940); `lore` names the rulebook mechanic, see effects.ts castLore. */
  | { type: 'lore'; lore: LoreKind; range?: number; radius?: number }
  /** Artifact/ability: lets a mage research a lost spell list (or one lost spell). */
  | { type: 'spellAccess'; list?: string; spellId?: SpellId }
  /** Scrying artifact (order 935): reveal any hex and the hexes within `radius` of it. */
  | { type: 'scrying'; radius: number }
  /** A fleet with the holder aboard crosses open sea without storms (as the stormProof ability). */
  | { type: 'openSeas' }
  /** Order 945: hides one population centre at a time. */
  | { type: 'hidePc' }
  /** The One Ring: its fate can end the war (order one_ring). */
  | { type: 'victory' };

/** Lore spell mechanics (rulebook order 940 spells). */
export const LORE_KINDS = [
  'perceiveAllegiance', 'perceiveRelations', 'perceiveNationality', 'perceivePower', 'perceiveMission', 'perceiveSecrets',
  'divineArmy', 'divineAllegianceForces', 'divineCharacters', 'divineNationForces', 'researchArtifact',
  'revealCharacter', 'revealPc',
] as const;
export type LoreKind = (typeof LORE_KINDS)[number];

/** Minimum rank of a given kind needed to use/learn something. */
export interface RankRequirement {
  kind: RankKind;
  min: Percent;
}

export interface Artifact {
  /** Order 945 persists until this artifact hides another centre. */
  hiddenPcId?: PopulationCenterId;
  /** Lying in a hex but secreted: only Find Artifact (900) or its guardian encounter reveals it. */
  hidden?: boolean;
  /** What guards a secreted artifact: a riddle, or a spirit/wight that must be fought. */
  guard?: 'riddle' | 'spirit';
  /** Character who dropped (secreted) it here: finds it easily. */
  droppedBy?: CharacterId;
  /** Nations that learned its powers (Research Artifact, 412) or hold it. */
  researchedBy?: NationId[];
  id: ArtifactId;
  name: string;
  /** Lore alignment of the item. */
  alignment: Alliance;
  /** If set, only nations of these alliances benefit from its effects. */
  usableBy?: Alliance[];
  /** If set, the holder needs this rank for the effects to apply. */
  requiredRank?: RankRequirement;
  /** Artifacts of legend hide from scrying: locate chance is this percent per point of the mage's rank, overriding the power formula. */
  locatePercentPerMageRank?: number;
  /** Passive effects while held. */
  effects: Effect[];
  /** Where it is: held by a character, lying in a hex, or unknown. */
  location: { kind: 'character'; characterId: CharacterId } | { kind: 'hex'; hex: HexId } | { kind: 'unknown' };
}

/** Spell school; also the research category used when learning spells. */
export type SpellSchool = 'lore' | 'scrying' | 'conjuring' | 'protection' | 'curse';

/** Spell category = the casting order it uses (one cast per category per character and turn). */
export const SPELL_CATEGORIES = ['healing', 'combat', 'conjuring', 'movement', 'lore'] as const;
export type SpellCategory = (typeof SPELL_CATEGORIES)[number];
/** Research difficulty: easy needs nothing; average needs an easy/average spell of the same list; hard an average/hard one. */
export type SpellDifficulty = 'easy' | 'average' | 'hard';

export interface Spell {
  id: SpellId;
  name: string;
  school: SpellSchool;
  /** Casting category (from the scenario's spell reference); derived from effects when absent. */
  category?: SpellCategory;
  /** Spell list (research prerequisites are per list). */
  list?: string;
  difficulty?: SpellDifficulty;
  /** Rulebook spell number (e.g. 506). */
  number?: number;
  /** Lost spell: research needs access (nation ability, artifact or encounter). */
  lost?: boolean;
  /** Only nations of this allegiance may learn it (e.g. Dark Summons). */
  alignment?: Alliance;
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

/**
 * Turn-resolution phases, in execution order (rulebook X-10 sequence of events): challenges and
 * combat happen first, where armies stand at the start of the turn; character orders follow; movement
 * is near the end, then scouting / lore ('postCombat', rulebook step 23).
 */
export const PHASES = [
  'admin',
  'combat',
  'emissary',
  'agent',
  'mage',
  'recruitment',
  'movement',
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
  /** AI only: why the bot gave this order (shown in allied plan hints). */
  why?: OrderPurpose;
}

/** What an AI character travels for. */
export type OrderPurpose = 'scout' | 'home' | 'emissary' | 'agent' | 'curse' | 'artifact' | 'company';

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
/**
 * Order type: a character may issue at most one order of each type per turn,
 * except `misc` (miscellaneous orders). Spell casts take the type of the spell's category.
 */
export const ORDER_TYPES = ['command', 'agent', 'emissary', 'mage', 'movement', 'healing', 'combat', 'conjuring', 'lore', 'misc'] as const;
export type OrderType = (typeof ORDER_TYPES)[number];

export interface OrderOverride {
  /** Owner's own order number, e.g. from a printed order sheet. */
  numericCode?: number;
  /** Order type (default misc). */
  type?: OrderType;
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
  /** Order type (one per type and character per turn, misc excepted). */
  type: OrderType;
  /** Sort key: numeric order number (execution order within a phase). */
  sequence: number;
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

export type ReportCategory = 'movement' | 'combat' | 'intel' | 'economy' | 'event' | 'order' | 'diplomacy' | 'magic' | 'rumour';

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
  /** Full account of a battle, assault or challenge for the combat viewer. */
  combat?: CombatView;
}

/** One army as seen in the combat viewer. */
export interface CombatViewArmy {
  armyId: ArmyId;
  nationId: NationId;
  name: string;
  commanderId?: CharacterId;
  commanderName?: string;
  tactic: Tactic | null;
  before: Partial<Record<TroopType, number>>;
  after: Partial<Record<TroopType, number>>;
  /** First-round strength and constitution (rulebook equation, after modifiers). */
  strength: number;
  constitution: number;
  outcome: 'held' | 'destroyed' | 'disbanded';
  /** Combat rewards of a victorious army. */
  spoils?: CombatSpoils;
}

export interface CombatSpoils { morale: number; training: Partial<Record<TroopType, number>>; food: number; command: { name: string; gain: number }[] }

/** What happened to a character in a battle, assault or challenge. */
export interface CombatViewFate {
  armyId?: ArmyId;
  battleSpells?: string[];
  characterId: CharacterId;
  name: string;
  nationId: NationId;
  side: 0 | 1;
  kind: 'unhurt' | 'escaped' | 'wounded' | 'killed' | 'captured';
  damage?: number;
  health: number;
  /** Captured: who holds them now. */
  captorName?: string;
  /** Artifacts that changed hands or fell to the hex. */
  artifacts?: string[];
  artifactsTo?: 'captor' | 'hex';
}

export interface CombatView {
  kind: 'battle' | 'assault' | 'challenge';
  hex: HexId;
  terrain: Terrain;
  sides: [{ nations: NationId[]; armies: CombatViewArmy[] }, { nations: NationId[]; armies: CombatViewArmy[] }];
  /** Per round: total strength dealt and constitution standing at the start of the round. */
  rounds: { strength: [number, number]; constitution: [number, number] }[];
  winner: 0 | 1;
  fates: CombatViewFate[];
  pc?: { id: PopulationCenterId; name: string; size: PcSize; fortification: Fortification; loyalty: number; ownerId: NationId | null; defense: number; success: boolean; falls: boolean; mode: 'capture' | 'raze' };
  /** Challenges: the two duellists' values. */
  duel?: { values: [number, number]; health: [[number, number], [number, number]] };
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
    Partial<Pick<PopulationCenter, 'loyalty' | 'hidden' | 'capital' | 'docks'>> & {
      surveyedTurn?: number;
      output?: { turn: number; resources: Resources };
    };
  /** approxTroops is absent when the size was not learned (passive sight of another alignment's army). */
  armies?: { id: ArmyId; nationId: NationId; approxTroops?: number }[];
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
  /** Turn that was resolved when the game ended. */
  turn: number;
  /** Winning alliance, or a nation id (victory_points), or 'draw'. */
  winner: Alliance | NationId | 'draw';
  reason: string;
  /** What ended the game. */
  condition?: VictoryCondition['kind'] | 'alliance_collapse' | 'player_eliminated' | 'one_ring';
  /** Winning side ('draw' when tied / undecided). */
  alliance?: CommittedAlliance | 'draw';
  /** Nation with the most victory points. */
  topNationId?: NationId;
  /** Result from the player's point of view. */
  playerOutcome?: 'victory' | 'defeat' | 'draw';
  /** All nations, best first (by VP, eliminated nations last). */
  rankings?: NationRanking[];
}

export interface NationRanking {
  nationId: NationId;
  victoryPoints: number;
  side: CommittedAlliance | null;
  eliminated: boolean;
  pcs: number;
  troops: number;
  characters: number;
}

// ---------------------------------------------------------------------------
// Game state
// ---------------------------------------------------------------------------

export interface Encounter {
  hex: HexId;
  characterId: CharacterId;
  /** riddle / guardian: the vault of a secreted artifact (artifactId), see rules.magic.hide. */
  stage: 'trail' | 'site' | 'riddle' | 'dragon' | 'guardian';
  index: number;
  artifactId?: ArtifactId;
  /** recruit = act meek before the dragon; offer = offer it rules.encounters.dragonOfferGold gold. */
  response?: 'investigate' | 'fight' | 'look' | 'answer' | 'recruit' | 'offer' | 'flee' | 'choose' | 'say';
  answer?: string;
  /** site: the chosen option (index into its options), or the word said (response 'say'). */
  option?: number;
  word?: string;
  armyId?: ArmyId;
}

export type Fleet = { warships: number; transports: number };
export interface GameState {
  anchoredShips?: Record<NationId, Record<HexId, Fleet>>;
  balancedDarkServants?: boolean;
  /**
   * Army economy chosen at the start. simplified: troops cost gold + resources to raise and no
   * upkeep. Otherwise (and when absent) the rulebook: resources to raise, gold upkeep each turn,
   * discounted by difficulty (rules.troops.upkeepDiscountPercent).
   */
  armyEconomy?: { simplified: boolean; difficulty: AiDifficulty };
  /** Torn-down bridges ("hexA|hexB", ids sorted) that can be rebuilt with Build Bridge. */
  bridgeRuins?: string[];
  encounters?: Record<NationId, Encounter>;
  /** Results (0-1) of the minigames played this turn, by featKey (minigames.ts); cleared when the turn ends. */
  feats?: Record<string, number>;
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
  /** Opening map entries still valid for this player. Missing means unknown, null means independent. */
  mapOwners?: Partial<Record<PopulationCenterId, NationId | null>>;
  nations: Record<NationId, Nation>;
  characters: Record<CharacterId, Character>;
  armies: Record<ArmyId, Army>;
  artifacts: Record<ArtifactId, Artifact>;
  spells: Record<SpellId, Spell>;
  playerNationId: NationId;
  /** Player's orders being edited for the current turn. */
  pendingOrders: Order[];
  /** The player's orders of the turn before (to issue them again). */
  lastOrders?: Order[];
  /** Optional player instructions, reapplied as editable drafts after resolution. */
  routines?: Record<CharacterId, { role: string; orders: Order[] }>;
  interruptedOrders?: Record<CharacterId, string[]>;
  /** Per-nation intel snapshots (fog of war memory). */
  intel: Record<NationId, IntelMap>;
  /** Last confirmed observation per viewer and foreign character, independent of terrain memory. */
  characterSightings?: Record<NationId, Record<CharacterId, {
    id: CharacterId; name: string; nationId: NationId; hex: HexId; turn: number;
    source: 'scout' | 'settlement' | 'magic';
    /** Only somewhere within this many hexes of `hex` (Reveal Character). */
    near?: number;
  }>>;
  /** Per nation, the last learned (approximate) size of foreign armies: from battle, scouting or magic. */
  armySizes?: Record<NationId, Record<ArmyId, { troops: number; turn: number }>>;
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
  /** Neutral allegiance offers (allegiance.ts), newest last. */
  allegianceOffers?: AllegianceOffer[];
  /** Ransom demands (Demand Ransom 655) by hostage id; they stay until changed or paid. */
  ransoms?: Record<CharacterId, RansomDemand>;
  /** Letters the player sent to allies this game and the answers (ai/requests.ts). */
  letters?: AllyLetter[];
  /** Allies asked to stop stealing gold from them (steal_gold): thief may not rob victim through turn `until`. */
  theftBans?: TheftBan[];
  /** Progress of multi-turn victory conditions (hold_pcs), keyed "hold_pcs:<index>". */
  victoryProgress?: Record<string, { side: CommittedAlliance; turns: number }>;
  gameOver?: GameOver;
  /** Set when a character disposed of the One Ring (order 990); the victory check ends the game. */
  ringDisposed?: { side: CommittedAlliance; nationId: NationId; characterId: CharacterId; turn: number };
}

/** A ransom demand: the holding nation asks `amount` gold for the hostage. */
export interface RansomDemand {
  nationId: NationId;
  amount: number;
  turn: number;
}

/** What the player asks an ally in a letter. */
export const LETTER_KINDS = ['move_army', 'move_company', 'join_company', 'send_gold', 'send_curse', 'send_agent', 'send_emissary', 'court', 'stop_theft'] as const;
/** Gifts sent to a neutral with a court letter (gold, resources, a non-capital PC), handed over at once. */
export interface CourtOffer { gold: number; resources: Partial<Record<ResourceKind, number>>; pcId?: PopulationCenterId }
export type LetterKind = (typeof LETTER_KINDS)[number];
/** Class of character asked to join a company. */
export const COMPANY_CLASSES = ['agent', 'emissary', 'mage', 'command'] as const;
export type CompanyClass = (typeof COMPANY_CLASSES)[number];

/** An ally asked a thief nation to stop stealing its gold. */
export interface TheftBan { thief: NationId; victim: NationId; until: number }

/** A letter from the player to an allied nation and its reply (answered at once, applied to that turn's ally orders). */
export interface AllyLetter {
  id: number;
  turn: number;
  to: NationId;
  kind: LetterKind;
  /** Where the player wants them. */
  hex: HexId;
  /** join_company: the player's company commander and the class wanted. */
  leaderId?: CharacterId;
  charClass?: CompanyClass;
  /** send_gold: gold asked for. */
  amount?: number;
  /** Court letter to a neutral: the gifts sent and the neutral's conviction (percent toward our side) after it. */
  offer?: CourtOffer;
  convinced?: number;
  /** The ally's answer. */
  accepted: boolean;
  reply: string;
  /** The ally character (army commander or envoy) who acts on it. */
  characterId?: CharacterId;
  /** Orders that replace that character's planned orders this turn. */
  orders?: Order[];
  /** Planned route before / after the letter (map display). */
  previousPath?: HexId[];
  path?: HexId[];
  /** The ally keeps acting on the letter (travel, then join) through this turn. */
  activeUntil?: number;
}

/** Shared market: posted prices (gold per unit, valid for the coming turn) and stock. */
export interface MarketState {
  prices: Resources;
  stock: Resources;
  /** Prices of the turn before (for price movement in the UI). */
  previous?: Resources;
  /** Goods the caravans ran out of last turn (a buyout): their price is multiplied by market.buyoutFactor. */
  buyout?: Partial<Record<ResourceKind, true>>;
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
  /** Forced march: total movement points, maximum morale loss, extra food (percent of one turn's ration). */
  forcedMarchPoints: number;
  forcedMarchMoraleLoss: number;
  forcedMarchFoodPercent: Percent;
  /**
   * Armies are hostile when either nation's relation toward the other is <= this
   * (e.g. -1 = disliked or hated). Moving armies stop on entering a hex with a hostile army.
   */
  hostileRelationMax: number;
  /**
   * Rulebook E (army movement): an army is stopped on entering a hex holding an army of a nation that is
   * not tolerant or friendly toward it, or toward which it is neither (relation <= this, either way).
   */
  blockRelationMax: number;
  /** A blocked army with at least this many times the blockers' troops forces its way past and moves on. */
  forcePastRatio: number;
  /** With at least this many times the blockers' troops it overruns them: their troops and characters are killed. */
  overrunRatio: number;
  /** A fortified PC lets a foreign army pass only if its owner's relation toward the mover is >= this; otherwise the army stops there. */
  fortPassageMinRelation: number;
  /** Docks of a foreign PC can be used to embark/disembark if its owner's relation toward the mover is >= this. */
  dockAccessMinRelation: number;
  /** Movement points per turn for an army that moves by sea (starts at sea or its route enters sea). */
  navyPoints: number;
  /** Troops one transport ship carries. */
  transportCapacity: number;
  cavalryCapacity: number;
  seaRiskPercent: number;
  warshipPower: Record<string,number[]>;
  shipConstitution: number;
  /** Allow disembarking onto any `coast` terrain hex (not just PCs with docks). */
  coastLanding: boolean;
}

/** Army administration (phase "recruitment") and army supply (phase "economy"). */
export interface CommandRules {
  /** Command rank needed to create/lead an army or take over command. */
  minCommandRank: Percent;
  /** 180/185 Upgrade / Downgrade Relations (easy; success by command rank). */
  relations: { minRank: Percent; base: Percent; rankFactor: number; minChance: Percent; maxChance: Percent };
  /** Smallest own PC size where a new army can be formed. */
  createArmyMinPcSize: PcSize;
  /** Hire Army (770): smallest new army and the hiring fee in gold (paid on top of the troops' recruit cost). */
  hireArmy: { minTroops: number; gold: number };
  /** Training/weapons/armor of freshly recruited troops, per type. */
  recruitStats: Record<TroopType, { training: Percent; weapons: Percent; armor: Percent }>;
  /** Training cap (rulebook E-5: 100). */
  trainMax: Percent;
  /** Manoeuvres (430 one troop type / 435 whole army): free training gain and command rank gain ranges. */
  manoeuvres: { troops: [number, number]; army: [number, number]; rankTroops: [number, number]; rankArmy: [number, number] };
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
  /** 490 Build Bridge costs (timber + gold) by river kind; a major-river bridge needs a road on the edge. */
  bridges: { minorTimber: number; minorGold: number; majorTimber: number; majorGold: number; majorNeedsRoad: boolean };
}

export interface ProductionRules {
  /** Base gold tax income per PC size (before tax rate scaling). */
  goldBySize: Record<PcSize, number>;
  /** Gold every PC on this terrain mines per turn (rulebook H-1 Mining): only the season changes it, never tax or size. */
  goldMine: Partial<Record<Terrain, number>>;
  /** Goods a hex can yield per turn before terrain and climate. */
  resources: Partial<Resources>;
  /** Share of those goods a PC of each size makes available (rulebook D-1: the bigger, the less). */
  percentBySize: Record<PcSize, Percent>;
  /** Terrain multipliers on resource output. */
  terrainModifiers: Partial<Record<Terrain, Partial<Record<ResourceKind, number>>>>;
  /** Default tax rate (percent). */
  defaultTaxRate: Percent;
  /** Loyalty change per turn per 10% tax above/below default. */
  loyaltyPerTaxStep: number;
}

export interface TroopRules {
  /** Recruitment cost per unit. */
  /** Rulebook recruiting: resources only (gold 0); troops are paid for by upkeep. */
  cost: Record<TroopType, { gold: number } & Partial<Resources>>;
  /** Simplified army economy: troops are bought with gold and resources and cost no upkeep. */
  simplifiedCost: Record<TroopType, { gold: number } & Partial<Resources>>;
  /** Traditional army economy: troop upkeep discount by difficulty, for the player and for everybody else. */
  upkeepDiscountPercent: Record<AiDifficulty, { player: Percent; others: Percent }>;
  /** Per-turn upkeep per unit. */
  upkeep: Record<TroopType, { gold: number; food: number }>;
  /** Troops of any type a PC supplies per turn (all recruit and hire orders there together). */
  recruitsBySize: Record<PcSize, number>;
}

/** Duel (character challenge) tuning, rules.combat.challenge. */
export interface ChallengeRules {
  /** Duel value = challenge + challengeBonus effects + best combat artifact / magic.challengeDivisor + command * commandWeight + agent * agentWeight. */
  commandWeight: number;
  agentWeight: number;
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
  /** Morale an army commander's army loses (duel lost or refused) and the other's army gains. */
  moraleMin: number;
  moraleMax: number;
  /** Rank points the winner gains in the best fighting skill. */
  rankGainMin: number;
  rankGainMax: number;
}

export interface CombatRules {
  /** Rulebook E-7 Basic Troop Combat Values: strength and constitution per troop. */
  troops: Record<TroopType, { strength: number; constitution: number }>;
  /** Troop Terrain Performance -> modifier figure (rulebook: 60..100). */
  terrainPerformance: { good: number; average: number; poor: number };
  troopTerrain: Record<TroopType, Partial<Record<Terrain, 'good' | 'average' | 'poor'>>>;
  /** Troop Preferred Tactics -> modifier figure (rulebook: 90..115). */
  tacticPerformance: { best: number; worst: number; other: number };
  troopTactics: Record<TroopType, { best: Tactic; worst: Tactic }>;
  /** Nation climate and terrain modifiers (rulebook module tables); used until per-nation tables exist. */
  nationModifierDefault: number;
  /** Effect of Relations on Combat, keyed by the army's relation toward the enemy (-2 hated .. 2 friendly). */
  relationEffect: Record<string, number>;
  /** Constitution added per fortification level for armies at their own nation's PC. */
  fortificationConstitutionPerLevel: number;
  /** Fortification defensive value (Fortification Costs table). */
  fortification: Record<Fortification, number>;
  /** Population Centre Size Factors: defensive value. */
  pcSizeDefense: Record<PcSize, number>;
  /** PC defence = (size + fortification) * (1 + pcLoyaltyFactor * loyalty / 100). */
  pcLoyaltyFactor: number;
  /** Tactic assumed for a PC (tactics do not affect PC combat). */
  pcTactic: Tactic;
  /** Random factor range (percent) applied to each army's strength (100/100 = none). */
  randomMinPercent: Percent;
  randomMaxPercent: Percent;
  /** Safety cap on combat rounds (rulebook: until one side is gone). */
  maxRounds: number;
  tactics: {
    default: Tactic;
    /** Tactic vs Tactic: matrix[own][enemy] = percent strength modifier. */
    matrix: Record<Tactic, Record<Tactic, number>>;
    /** Unused (kept for config compatibility). */
    casualtyModifier: Record<Tactic, number>;
    /** Tactics that only work in these terrains (else the army fights with `default`). */
    terrain: Partial<Record<Tactic, Terrain[]>>;
  };
  /** Combat rewards (rulebook G-5) for each surviving army of the winning side, random in [min, max]. */
  moraleGainWinner: [number, number];
  /** Training of each troop type. */
  trainingGainWinner: [number, number];
  /** Share of the food of destroyed armies that the winners carry off (as much as they can carry). */
  spoilsFoodPercent: [number, number];
  /** Extra morale for an army that survives a Destroy Population Centre assault, won or lost. */
  razeMoraleGain: number;
  /** Command rank [min, max] each commander in a victorious army gains. */
  commandGainWinner: [number, number];
  /** An army left with fewer troops than this after a combat disbands (rulebook: 100). */
  minArmyTroops: number;
  /** Shields (defensive spells/items) never cut the damage of the other side below this percent of it. */
  shieldFloorPercent: Percent;
  /** Characters of a destroyed army: chance to be captured, killed, wounded (else they escape unscathed). */
  loserFate: { capturePercent: Percent; killPercent: Percent; woundPercent: Percent };
  /** Chance that each character with a repulsed assault is killed (else wounded by the losses). */
  assaultFailKillPercent: Percent;
  /** Percent chance that a character with a winning army is wounded (woundMin..woundMax); the victorious commander always survives. */
  winnerCharacterRisk: Percent;
  woundMin: number;
  woundMax: number;
  /** attack_* / challenge need the ordering nation's relation toward the target to be <= this. */
  attackMaxRelation: number;
  /** Nations join a battle on the side of a nation they and it both rate >= this. */
  allyMinRelation: number;
  /** An assault succeeds when strength >= defence * pcCaptureRatio (rulebook: 1). */
  pcCaptureRatio: number;
  /** Fortification levels knocked down by a successful assault (rulebook: only war machines do; 0). */
  pcFortDamage: number;
  /** Loyalty of a captured PC. */
  capturedLoyalty: Percent;
  /** Unused since Destroy PC (250) reduces a PC to ruins outright; kept for config compatibility. */
  razeLoyaltyLoss: number;
  /** When a capital falls: percent of the treasury lost and loyalty lost in every other PC of the nation. */
  capitalLossGoldPercent: Percent;
  capitalLossLoyalty: number;
  challenge: ChallengeRules;
}

/** Army battle tactics (rules.combat.tactics). */
export const TACTICS = ['charge', 'standard', 'flank', 'ambush', 'surround', 'hit_and_run'] as const;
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
  /** Rank points [min, max] a successful order gives in the skill it needs, by order code; an order not listed trains nothing. */
  orderXp: Record<string, [number, number]>;
  maxRank: Percent;
  /** Health a free, injured character regains each turn: random in [min, max]. */
  healRange: [number, number];
  /** Gold cost to name a new character. */
  nameCost: number;
  /** Gold to name a character of a class the issuing character has (any own population centre). */
  nameOwnClassCost: number;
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
  /** Gold per turn per skill point of each character (rulebook H-2: 20 per point of command/agent/emissary/mage). */
  characterUpkeepPerSkillPoint: number;
  /** Gold per turn per owned PC by docks (rulebook: harbour 250, port 500). */
  docksUpkeep: Record<'none' | 'port' | 'harbor', number>;
  /** Rulebook H-2: an upkeep shortfall forces the tax rate up (above 100% = eliminated); off = old loyalty/desertion penalty. */
  forcedTaxRise: boolean;
  /** Orders may spend the gold expected from next turn's net income; a shortfall is met by the forced tax rise. */
  spendExpectedIncome: boolean;
  /** A bankrupt nation's decay per turn (see Nation.collapsedTurn). */
  collapse: { pcLoyaltyLoss: number; armyMoraleLoss: number; desertionPercent: Percent };
  /** One-off PC loyalty loss of a forced rise, as a multiple of the per-step tax loyalty drift. */
  forcedTaxLoyaltyFactor: number;
  /** Balanced Dark Servants: their PCs lose only this percent of the loyalty that taxes cost. */
  balancedDarkTaxLoyaltyFactorPercent: number;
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
  /** Balanced Dark Servants option: their starving armies lose only this % of the usual desertion. */
  balancedDarkStarvationFactorPercent: Percent;
  starvationMoraleLoss: number;
  /** Resources are spent only from the stores of the PC where the action happens (false: other own PCs make up a shortfall). */
  localStores: boolean;
  /** 947/948 transports: fee percent (taken extra if available, else out of the amount); minimum gold to a hidden foreign PC. */
  transport: { feePercent: Percent; hiddenGoldMin: number };
}

export interface MarketRules {
  /** Price (gold/unit) when stock equals targetStock. */
  basePrice: Resources;
  /** Stock the market drifts toward; price = base * (target/stock)^elasticity. */
  targetStock: Resources;
  /** Price multiplier for goods whose caravan stock hit 0 (a buyout); the price caps rise by the same factor. */
  buyoutFactor: number;
  /** Starting stock as percent of targetStock. */
  initialStockPercent: Percent;
  elasticity: number;
  /** Percent of the gap to targetStock closed each turn. */
  stockReversionPercent: Percent;
  /** Selling gets price * (100 - sellSpreadPercent) / 100. */
  sellSpreadPercent: Percent;
  /** Caravan prices are whole gold in [minPrice, maxPrice]. */
  minPrice: number;
  maxPrice: number;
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
  /** Committed allies share their sight and turn maps (default visibility scope 'allegiance'). */
  sharedByAlliance: boolean;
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
  /** Armies without a set food start with this many turns of rations for their troops (capped by what they can carry). */
  armyFoodTurns: number;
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
  /** 520/525 Influence PC: [min, max] ranges rolled per success; takeover possible at loyalty <= takeoverLoyalty. */
  influence: ActionOdds & {
    loyaltyFactor: number; relationFactor: number; maxLoyalty: Percent;
    ownLoyalty: [number, number]; ownXp: [number, number]; otherLoyalty: [number, number]; otherXp: [number, number];
    takeoverLoyalty: Percent; takeoverPercent: Percent;
  };
  /** Take a foreign/independent PC with loyalty <= maxLoyalty. */
  /** Found a camp on an empty land hex. */
  camp: ActionOdds & { cost: number; terrains: Terrain[]; loyalty: Percent; minPcDistance: number;
    /** Settlements a nation may found, besides one for each of its own it has lost (founding.ts). */
    maxNew: number };
  /** Grow an own PC one size; cost[size] = gold to grow from that size. */
  improve: ActionOdds & { minLoyalty: Percent; cost: Record<PcSize, number> };
  /** Raise fortification one level; cost[level] = gold to build that level; maxBySize caps it. */
  fortify: ActionOdds & {
    minLoyalty: Percent; cost: Record<Fortification, number>; maxBySize: Record<PcSize, Fortification>;
    /** Simplified army economy: resources paid (with the gold) to build each level; forts then cost no upkeep. */
    simplifiedResources: Record<Fortification, Partial<Record<ResourceKind, number>>>;
  };
  dismantle: ActionOdds;
  /** Recruit a foreign character: -targetRankFactor * target's highest rank, reduced by protection. */
  recruit: ActionOdds & { targetRankFactor: number };
  /** Diplomacy toward an uncommitted neutral nation. */
  diplomacy: ActionOdds & { gainBase: number; gainPerRank: number; relationWeight: number; commitThreshold: number; commitMargin: number; historyTurns: number };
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
  /** A caught agent is killed with this chance, else taken captive (killed if there is no captor). */
  caughtKillPercent: Percent;
  /** Chance the victim notices an uncaught failed attempt. */
  detectPercent: Percent;
  /** Captives taken by agents are moved to the captor's capital. */
  captivesToCapital: boolean;
  scoutHex: AgentAction & { range: number };
  scoutArea: AgentAction & { range: number };
  /** 925 Recon Area: rolled with command rank. */
  reconArea: AgentAction & { range: number };
  scoutCharacter: AgentAction & { range: number };
  scoutPc: AgentAction & { range: number };
  /**
   * Steal gold. From a nation of our own side the agent risks only alliedCaughtPercent and
   * learns alliedXp instead of characters.orderXp.steal_gold.
   */
  steal: AgentAction & { goldPercent: Percent; maxGoldBySize: Record<PcSize, number>; alliedCaughtPercent: Percent; alliedXp: [number, number];
    /** Turns an ally that asks a thief to stop (a letter, or an AI victim at once) is safe from its steal_gold. */
    allyStopTurns: number };
  /** 685 Steal Artifact (hard). */
  stealArtifact: AgentAction;
  sabotageFortification: AgentAction;
  sabotageBridge: AgentAction;
  assassinate: AgentAction;
  kidnap: AgentAction;
  rescue: AgentAction;
  /**
   * 605 Guard Location: agent rank +xpMin..xpMax when ordered. Each theft/sabotage at the
   * guarded PC (or its bridges) is first contested: thwart chance = 100 * m*g / (m*g + t)
   * + thwartBonus (g = guard's, t = thief's agent rank, m = rankMultiplier), clamped to
   * agent min/maxChance. Thwarted: the thief is killed (thiefKillPercent), captured
   * (thiefCapturePercent) or else injured (injury health) and the guard gains xpMin..xpMax
   * again. Not thwarted: the guard is killed (guardKillPercent) or injured (guardInjurePercent).
   */
  guard: {
    minRank: Percent; xpMin: number; xpMax: number; rankMultiplier: number; thwartBonus: Percent;
    thiefKillPercent: Percent; thiefCapturePercent: Percent; injury: Percent; guardKillPercent: Percent; guardInjurePercent: Percent;
  };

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
  /**
   * Research (705): chance = base + (effective mage rank - difficultyRank[difficulty]) * rankFactor, clamped.
   * Costs costGold from the nation's reserves even on failure; needs an own PC in the hex.
   */
  research: ActionOdds & { rankFactor: number; costGold: number; difficultyRank: Record<SpellDifficulty, number> };
  /** Locating an artifact: base + mage rank x rankFactor - artifact power x powerPenalty, in [minChance, maxChance]. */
  locate: ActionOdds & { rankFactor: number; powerPenalty: number; minChance: Percent; maxChance: Percent };
  /** Cast chance = spell proficiency + artifact mage bonus + castEase[difficulty], clamped to min/maxChance. */
  castEase: Record<SpellDifficulty, number>;
  /** Proficiency gained per successful cast [min, max]. */
  castGain: [number, number];
  /** Proficiency gained per failed cast [min, max] (practice: the more a spell is used, the better). */
  castGainFailure: [number, number];
  /** Spell level shown to players = floor(proficiency / levelStep) + 1. */
  levelStep: number;
  /** New spell proficiency = natural mage rank +/- learnSpread (1..100). */
  learnSpread: number;
  /** Health lost when casting a second spell in a turn: random in [min, max]. */
  secondSpellHealth: [number, number];
  /** Combat artifacts add combat/challengeDivisor to their holder's challenge value. */
  challengeDivisor: number;
  /** Conjure Hordes (512): troop type and quality of the conjured men-at-arms. */
  conjuredTroops: { type: TroopType; training: Percent; weapons: Percent; armor: Percent };
  /** Research Artifact (412): artifacts per cast = mage rank / perRank, clamped to [min, max]. */
  researchArtifact: { perRank: number; min: number; max: number };
  /**
   * Find Artifact (900): chance = base + mage rank * rankFactor + namedBonus (artifact id given and there)
   * + droppedBonus (own drop) - terrainPenalty[terrain] - primary power / powerDivisor, clamped.
   */
  find: { base: number; rankFactor: number; namedBonus: number; droppedBonus: number; terrainPenalty: Partial<Record<Terrain, number>>; powerDivisor: number };
  /** Secreting unowned artifacts at setup: terrain weights for the hex; percent riddle / spirit guarded (rest unguarded). */
  hide: { terrainWeight: Partial<Record<Terrain, number>>; riddlePercent: number; spiritPercent: number };
  /** 935 Use Scrying Artifact: hexes around the target hex reported. */
  scrying: { radius: number };
  maxArtifactsPerCharacter: number;
  /** revealHidden also strips hidden status from revealed foreign characters. */
  revealExposes: boolean;
  /** New/starting mages know one easy spell per this many mage rank points, each of a different category. */
  startingSpellRankStep: number;
  /** Most spells a character can know. */
  maxKnownSpells: number;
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
  /** Bots challenge when their duel value is challengeRatio times the foe's, and refuse when a foe's times refuseRatio beats theirs. */
  duels: { challengeRatio: number; refuseRatio: number };
  difficulty: Record<AiDifficulty, AiDifficultyRules>;
  /** attackRatio multiplier and share of spare gold spent on troops, by personality. */
  personality: Record<AiPersonality, { attackRatioFactor: number; recruitSharePercent: Percent }>;
  /** Gold kept back: max(0, upkeep - income) * reserveTurns + minReserveGold. */
  reserveTurns: number;
  minReserveGold: number;
  /** Tax management: rate kept in [min, max], changed by step; raised when loyalty >= highLoyalty and money is short, lowered below lowLoyalty. */
  tax: { min: Percent; max: Percent; /** Highest rate the AI sets to cover an upkeep shortfall. */ emergencyMax: Percent; step: number; lowLoyalty: Percent; highLoyalty: Percent };
  /** Recruiting keeps net gold income >= this percent of income. */
  minNetIncomePercent: Percent;
  /** Bankrupt nations retire characters down to this many, never fewer. */
  minCharactersKept: number;
  /** Gold sent to allies near bankruptcy: smallest gift, share of spare gold given at most, turns of deficit covered, and gold added on top. The whole side together sends no more than that. */
  aid: { minGift: number; maxSharePercent: Percent; coverTurns: number; cushion: number };
  /** Rich nations back poorer allies at war: troops within enemyRange hexes of an enemy count as war effort, the ally holds at most maxWealthPercent of our gold, and gets sharePercent of our spare gold, at most maxGift. One such gift per side and turn. */
  support: { minTroops: number; enemyRange: number; maxWealthPercent: Percent; sharePercent: Percent; maxGift: number };
  /** Allied buyouts: every N turns a side buys a cheap good's whole caravan stock to sell it dear next turn. */
  buyout: { everyTurns: number; budgetPercent: Percent; minParticipants: number };
  /** Retreat when own strength < enemy * retreatRatio. */
  retreatRatio: number;
  /** Below this strength ratio a commander also orders Move Character, to get away if the army is wiped out. */
  fleeRatio: number;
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
  /**
   * true: bots read the whole state (no fog of war). false: bots only target
   * enemy armies/characters in hexes they currently see and PCs they see or know
   * from intel (sightings are then recorded for every nation, not only the player).
   */
  omniscient: boolean;
  /** Bot scouting (fog of war): where idle characters go to reveal the map. */
  scouting: AiScoutingRules;
  /** Fog of war: troops assumed for an enemy army whose size was never learned. */
  unknownArmyTroops: number;
  /** Never attack unless own strength >= enemy strength * safetyRatio (covers the battle dice). */
  safetyRatio: number;
  /** Unseen enemy PC with no army intel: assume this percent of unknownArmyTroops garrisons it, by size. */
  unseenGarrisonPercent: Record<PcSize, Percent>;
  /** Enemy armies within this many hexes beyond a bridge make a threatened PC tear it down. */
  bridgeThreatRadius: number;
  /** Smallest emissary rank to work on a foreign PC of each size (small emissaries start small). */
  influenceRankBySize: Record<PcSize, Percent>;
  /** Emissaries sent together to wear down one PC; mages sent together to curse one target. */
  emissaryCompany: number;
  /** Turns of travel an emissary may spend reaching a safe rally PC to form a company. */
  companyRallyTurns: number;
  curseCompany: number;
  /** Located artifacts are followed up for this many turns. */
  artifactLeadTurns: number;
  /** Armies threaten an enemy PC (498) instead of assaulting it when the chance is at least this. */
  threatenMinChance: number;
}

export interface AiScoutingRules {
  /** Characters sent exploring per nation and turn. */
  maxScouts: number;
  /** Plain exploration goals lie this many hexes from the origin PC. */
  minRange: number;
  maxRange: number;
  /** Score bonus for an unseen hex on the edge of what the nation sees. */
  borderWeight: number;
  /** Extra bonus when that edge is near a known enemy PC or army. */
  enemyBorderWeight: number;
  /** Score bonus for a known site whose last look is missing or stale. */
  siteWeight: number;
  /** A known site is stale when not seen for this many turns. */
  siteStaleTurns: number;
  /** Known sites are scouting goals within this many turns of character movement. */
  siteRangeTurns: number;
  /** Map knowledge at setup: nations of these alliances know the hex of every capital and PC of these sizes (hidden ones too). */
  knownSites: { alliances: Alliance[]; capitals: boolean; sizes: PcSize[] };
}

/** Elimination, victory points and alliance collapse (rules.victory, see victory.ts). */
export interface VictoryRules {
  /**
   * Order 990 (rulebook I-6, L-990): a character of a Free or Dark nation, alone (no army or company),
   * holding `artifactId` at hex label `hex` and giving 990 in every order slot, disposes of the Ring.
   * The game ends at once with victory for that character's alliance. Only in the listed scenarios.
   */
  oneRing: { artifactId: ArtifactId; hex: string; scenarios: string[] };
  /** A nation is eliminated when every enabled condition holds (at least one must be enabled). */
  elimination: { whenNoPcs: boolean; whenNoArmies: boolean; whenNoCharacters: boolean };
  /** End the game (defeat) when the player's nation is eliminated. */
  endOnPlayerElimination: boolean;
  /**
   * For eliminate_alliance conditions: the alliance also counts as defeated when its
   * share of nation-owned PCs falls below pcsPercent, or the capitals it holds fall
   * below capitalsPercent of its nations. 0 disables a check.
   */
  allianceCollapse: { pcsPercent: Percent; capitalsPercent: Percent };
  /** VP for rank 1, 2, 3... in each category every turn (nations past the list get 0). */
  rankPoints: number[];
  /** Weight per category (0 = not ranked); awarded VP = rankPoints[rank] * weight, rounded. */
  categories: Record<VpCategory, number>;
  /** Value of a PC by size for the `pcs` category; capitals add capitalValue. */
  pcValue: Record<PcSize, number>;
  capitalValue: number;
  /** Individual victory conditions (count 0 disables). */
  individual: IvcRules;
}

export interface IvcRules {
  /** Conditions per nation. */
  count: number;
  /** VP per condition still met at game end. */
  points: number;
  /** kill_characters threshold. */
  kills: number;
  /** gain_artifacts threshold (artifacts beyond the starting count). */
  artifactGain: number;
  /** Candidates considered for hold_pc (nearest foreign PCs of at least town size). */
  pcCandidates: number;
  /** Candidates considered for character_dead (highest-ranked enemy characters). */
  characterCandidates: number;
  /** Relative odds of each kind, per original alliance (alignment-sensitive). */
  weights: Record<Alliance, Record<IvcKind, number>>;
  /** Kinds that may appear more than once (with different targets). */
  repeatable: IvcKind[];
}

/** Magnitudes for nation abilities (rules.abilities, see abilities.ts). */
export interface AbilityRules {
  /** Orders that scouting abilities affect. */
  scoutOrders: string[];
  /** Orders agentStrikeBonus affects. */
  secretOrders: string[];
  strikeOrders: string[];
  /** newStealth: chance (percent) a new character gets `stealthBonus`. */
  stealthChance: Percent;
  stealthBonus: number;
  /** newChallenge: chance (percent) a new character gets `challengeBonus`. */
  challengeChance: Percent;
  challengeBonus: number;
  /** Hardy armies: force-march morale loss range with / without food. */
  hardyLoss: { supplied: [number, number]; unsupplied: [number, number] };
}

/** Neutral allegiance offers (rules.allegiance, see allegiance.ts). */
export interface AllegianceRules {
  /** Percent chance per turn that an uncommitted AI neutral sends an offer. */
  offerChance: Percent;
  /** No offers before startTurn + minTurns; at most one per nation every cooldown turns. */
  minTurns: number;
  cooldown: number;
  /** At most this many new neutral offers across the whole map in one turn. */
  maxOffersPerTurn: number;
  /** PC sizes that can be demanded (never capitals); the owner must hold another such PC. */
  pcSizes: PcSize[];
  /** The PC must have seen no hostile army within threatRadius for quietTurns turns. */
  quietTurns: number;
  threatRadius: number;
  /** Chance of each extra demand (gold, resource, artifact), at most maxExtras. */
  extraChance: Percent;
  maxExtras: number;
  /** Gold demand: percent of the payer's treasury, never leaving less than reserve; at least min. */
  gold: { minPercent: Percent; maxPercent: Percent; reserve: number; min: number };
  /** Resource demand: percent of the payer's stock of one kind; at least min. */
  resource: { kinds: ResourceKind[]; minPercent: Percent; maxPercent: Percent; min: number };
  /** AI approval chance: base + powerWeight * (neutral power / approver power, max 1) - costWeight * share, clamped. */
  ai: { base: number; powerWeight: number; costWeight: number; minChance: Percent; maxChance: Percent; artifactShare: number };
}

/** Something a neutral asks for to join a side; `from` is the nation that must give it (and approve). */
export type OfferDemand =
  | { kind: 'pc'; pcId: PopulationCenterId; from: NationId }
  | { kind: 'gold'; amount: number; from: NationId }
  | { kind: 'resource'; resource: ResourceKind; amount: number; from: NationId }
  | { kind: 'artifact'; artifactId: ArtifactId; from: NationId };

export interface AllegianceOffer {
  id: string;
  neutralId: NationId;
  side: CommittedAlliance;
  /** Turn it was made and the turn whose ranks phase resolves it. */
  turn: number;
  resolveTurn: number;
  /** Proposed by the (player) neutral itself with an order, rather than asked by an AI neutral. */
  proposed?: boolean;
  demands: OfferDemand[];
  /** Every giving nation must approve (null = not answered yet; unanswered counts as no). */
  approvals: Record<NationId, boolean | null>;
  status: 'pending' | 'accepted' | 'rejected';
  reason?: string;
}

export interface RulesConfig {
  allegiance: AllegianceRules;
  abilities: AbilityRules;
  encounters: {
    characterChance: number; armyChance: number; dragonChance: number; riddleChance: number;
    /** dragonStrength: points a dragon adds to its army (rulebook: ~20,000). */
    dragonTurns: number; dragonStrength: number; injury: number; treasure: number;
    morale: number; food: number; sight: number; guardChance: number; botSolveChance: number;
    /** Dragon recruitment: chance when acting meek / when offering dragonOfferGold gold (side must be eligible). */
    dragonMeekChance: number; dragonOfferChance: number; dragonOfferGold: number;
    /** Fighting a dragon: chance to drive it off = command + agent / 2 + combat artifacts / challenge divisor, capped. */
    dragonFightChance: number;
    /** Spirit guardian of a secreted artifact: win chance = guardianBase + (challenge value) * guardianFactor / 100. */
    guardianBase: number; guardianFactor: number;
    /** Site outcomes: chance a deadly outcome kills (else a double wound); rank gained from a boon. */
    killChance: number; bonusRank: number;
  };
  /**
   * Most a won minigame adds. battle, duel: % of strength; research, find, guardian, dragon: points of chance.
   * hints: wrong answers a perfect riddle or site game reveals.
   */
  minigames: { battle: number; duel: number; research: number; find: number; guardian: number; dragon: number; hints: number };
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
  victory: VictoryRules;
  companies: CompanyRules;
  hostages: HostageRules;
  rumours: RumourRules;
  siege: SiegeRules;
  threaten: ThreatenRules;
  letters: LetterRules;
}

/** Companies (745-820). */
export interface CompanyRules {
  /** Characters of another nation may join only if both nations are of the same allegiance and their relations toward each other are >= this (2 = friendly). */
  minRelation: number;
  /** Most characters in one company, the commander included. */
  maxMembers: number;
}

/** Hostages (363, 625-660) and escapes. */
export interface HostageRules {
  /** Hostages one character can hold. */
  maxPerCharacter: number;
  /** Hostages in the whole game at most (kidnapping fails beyond). */
  maxTotal: number;
  /** Escape each turn: base + agent rank * rankFactor + stealth * stealthFactor - holder's agent rank * holderFactor, clamped. */
  escape: { base: number; rankFactor: number; stealthFactor: number; holderFactor: number; minChance: number; maxChance: number };
  /** Interrogate (635, average): base + agent rank * rankFactor - hostage agent rank * targetFactor, clamped to agent min/max. */
  interrogate: { minRank: number; base: number; rankFactor: number; targetFactor: number };
  /** Bots: demand = demandBase + sum of the hostage's ranks * demandPerRank; they pay if the treasury keeps payReserve gold. */
  ai: { demandBase: number; demandPerRank: number; payReserve: number };
}

/** Rumours: public ones every turn, private ones from Uncover Secrets (585); Spread Rumours (580) falsifies. */
export interface RumourRules {
  /** Chance (percent) that a nation hears public rumours in a turn, and how many at most. */
  publicChance: number;
  publicMax: number;
  /** Uncover Secrets (585, average). Number of secrets = 1 + floor(emissary rank / secretsPerRank). */
  uncover: { minRank: number; base: number; rankFactor: number; secretsPerRank: number; focusBase: number; focusRankFactor: number };
  /** PC sizes whose locations count as secrets. */
  secretPcSizes: PcSize[];
  /** A rumour about a nation that spreads rumours this turn is false with this chance. */
  falsePercent: number;
  /** False locations are moved up to this many hexes. */
  falseShift: number;
}

/** Siege Population Centre (260, average). */
export interface SiegeRules {
  minRank: number;
  /** chance = base + command * rankFactor + troopFactor * min(troopCap, troops / threaten.force[size]) - fortification[fort] - defenderFactor * defender troops / our troops, clamped. */
  base: number;
  rankFactor: number;
  troopFactor: number;
  troopCap: number;
  fortification: Record<Fortification, number>;
  defenderFactor: number;
  minChance: number;
  maxChance: number;
  /** Command rank gained by every commander with the army [min, max]. */
  xp: [number, number];
  /** Food a sieged PC eats from its stores per turn, by size. */
  food: Record<PcSize, number>;
  /** Loyalty lost per turn by a sieged PC without food. */
  starvationLoyaltyLoss: number;
}

/** Threaten Population Centre (498, hard). */
export interface ThreatenRules {
  minRank: number;
  /** Approximate force needed to threaten, by PC size (rulebook table). */
  force: Record<PcSize, number>;
  /** chance = base + command * rankFactor + troopFactor * (troops / force[size] - 1) - loyalty * loyaltyFactor - fortification[fort], clamped. */
  base: number;
  rankFactor: number;
  troopFactor: number;
  loyaltyFactor: number;
  fortification: Record<Fortification, number>;
  minChance: number;
  maxChance: number;
  /** Command rank gained on success [min, max]. */
  xp: [number, number];
}

/** Letters the player sends to allies (ai/requests.ts). */
export interface LetterRules {
  /** Letters per ally per turn. */
  perAllyPerTurn: number;
  /** An army moves to help only if its strength >= enemy strength at the hex * safetyRatio. */
  safetyRatio: number;
  /** Turns of travel an ally accepts for a company request (1 = must arrive this turn). */
  maxTravelTurns: number;
  /** Base willingness (percent) and penalty per point of the character's current task value. */
  willingness: number;
  busyPenalty: number;
  /** Allies ask the player for gold or goods: chance per ally and turn when they are short, smallest gift asked, share of our spare stock. */
  aid: { chance: Percent; minGold: number; minGoods: number; maxSharePercent: Percent };
  /** Courting an uncommitted neutral with gifts (diplomacy.ts). */
  court: {
    /** Court letters per neutral per turn. */
    perNeutralPerTurn: number;
    /** Gifts worth less than this (gold value) are scorned: no effect, returned. */
    minOffer: number;
    /** Gold value per point of commitment pressure toward the player's side. */
    goldPerPoint: number;
    /** Most pressure one letter can add. */
    maxGainPerLetter: number;
    /** Percent of the gain lost per point the neutral already leans to the other side over ours (diminished by 1 per point). */
    leanPenaltyPercent: number;
    /** Gold value of a gifted population center, by size. */
    pcValueBySize: Record<PcSize, number>;
  };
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
  /** Individual goals worth victory points (optional). */
  goals?: NationGoal[];
  /** The nation's turn-map area (always visible to it), see MapRange. */
  mapRange?: MapRange;
}

/**
 * A nation's turn-map area in hex-label coordinates (XX columns, YY rows, 1-based,
 * inclusive), as in Joverseer's `<game>.maps.csv`. In the last column only odd
 * YY rows belong to it (the half-shifted even rows stick out). `extra` lists
 * additional [XX, YY] hexes.
 */
export interface MapRange {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  extra?: [number, number][];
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
  /** data/names.json only: game-wide texts, e.g. `{ "title": "..." }` shown on the title screen and top bar. */
  game?: { title?: string };
  scenario?: string;
  nations?: Record<NationId, string>;
  characters?: Record<CharacterId, string>;
  pcs?: Record<PopulationCenterId, string>;
  armies?: Record<ArmyId, string>;
  artifacts?: Record<ArtifactId, string>;
  spells?: Record<SpellId, string>;
  /** Region/landmark labels: hexId -> label (shown as Hex.label). */
  hexes?: Record<HexId, string>;
  /** Per nation, the name of each troop type (armies are named after their largest one). */
  troops?: Record<NationId, Partial<Record<TroopType, string>>>;
}

/** Everything needed to build a game for one scenario. */
export interface SpellReference {
  id: string;
  name: string;
  difficulty: string;
  order: string;
  target: string;
  range: string;
  description: string;
  list: string;
}

export interface ScenarioBundle {
  /** Standalone scenarios replace both shared template catalogs. */
  magic?: { spells: SpellDef[]; reference: SpellReference[] };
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

/** Odds of an order as given now (order editor): every chance roll's branches, weighted. */
export interface OrderEstimate {
  /** Chance of success in % (null when the order rolls no dice). */
  chance: number | null;
  /** Chance in % that the acting character is killed, taken captive or wounded. */
  death: number;
  capture: number;
  wound: number;
}
