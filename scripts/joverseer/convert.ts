/**
 * Convert parsed Joverseer game metadata into one of our scenario bundles.
 * Pure: text in, JSON-ready objects + human-readable reports out (the CLI in
 * scripts/import-joverseer.ts does all file I/O).
 *
 * Everything the source does not contain gets a default and an entry in
 * `needsInput` ("needs manual input" summary printed by the CLI).
 */
import { hexLabel, inBounds, neighborOffset, oppositeEdge, parseHexId } from '../../src/engine/hex';
import { characterLimitForTurn } from '../../src/engine/rules';
import type {
  Alliance,
  ArmyDef,
  ArtifactDef,
  CharacterDef,
  EdgeDef,
  EdgeFeature,
  Effect,
  Fortification,
  HexEdge,
  HexFlag,
  HexId,
  MapFile,
  NamesFile,
  NationDef,
  PcDef,
  PcSize,
  RankKind,
  Ranks,
  RulesConfig,
  ScenarioBundle,
  ScenarioFile,
  TroopType,
} from '../../src/engine/types';
import { buildTransform, sideToEdge, type HexTransform } from './coords';
import {
  parseArmies,
  parseArtifacts,
  parseChars,
  parseNationReaderJava,
  parsePcs,
  parseStartArmies,
  parseStartChars,
  parseTerrain,
  parseTraffic,
  type ArmyRecord,
  type CharRecord,
  type TroopCode,
} from './parse';

/** Game types known to Joverseer (GameTypeEnum.toString()); also the file-name prefix. */
export const GAME_TYPES = ['1650', '2950', 'BOFA', '1000', 'UW', 'KS', 'CME', 'CMF', 'OOE'] as const;

/** "game2950" / "2950" -> "2950", "ks" -> "KS", "FA" -> "1000". */
export function normalizeGameType(t: string): string {
  const s = t.trim().replace(/^game/i, '');
  if (/^fa$/i.test(s)) return '1000';
  return /^\d+$/.test(s) ? s : s.toUpperCase();
}

/** Raw file contents, keyed by Joverseer's resource name (without the "<type>." prefix). */
export interface JoverseerFiles {
  terrain: string;
  traffic?: string;
  pcs?: string;
  chars?: string;
  startchars?: string;
  arties?: string;
  armies?: string;
  startarmies?: string;
  /** Joverseer's NationReader.java (nation names are hard-coded there), if available. */
  nationReaderJava?: string;
}

export interface ImportOptions {
  gameType: string;
  scenarioId: string;
  rules: RulesConfig;
  /** Shared artifact ids (data/artifacts.json), so imported ids never clash. */
  sharedArtifactIds?: string[];
}

export interface ImportResult {
  bundle: ScenarioBundle & { artifacts: { artifacts: ArtifactDef[] } };
  /** Data the source lacked; defaults were used. */
  needsInput: string[];
  /** Source lines/records that were skipped or adjusted. */
  problems: string[];
  /** Format details the importer had to guess. */
  uncertain: string[];
  stats: Record<string, number>;
}

// ---------------------------------------------------------------------------
// Mapping tables (documented in docs/DATA_SCHEMA.md)
// ---------------------------------------------------------------------------

/** Joverseer HexTerrainEnum value -> our terrain legend char. */
export const TERRAIN_MAP: Readonly<Record<number, string>> = {
  1: '.', // plains
  2: 'c', // shore -> coast
  3: 'f', // forest
  4: 's', // swamp
  5: 'h', // hillsNrough -> hills
  6: 'M', // mountains
  7: 'd', // desert
  8: '~', // sea
  9: '~', // ocean -> sea
};

/** Joverseer HexSideElementEnum value -> our edge features (+ whole-hex flag). */
export const SIDE_ELEMENT_MAP: Readonly<Record<number, { features: EdgeFeature[]; flag?: HexFlag }>> = {
  1: { features: ['river', 'ford'] }, // Ford
  2: { features: ['river', 'bridge'] }, // Bridge
  3: { features: ['river'], flag: 'major_river' }, // MajorRiver
  4: { features: ['river'] }, // MinorRiver
  5: { features: ['road'] }, // Road
};

export const PC_SIZE_MAP: Readonly<Record<string, PcSize>> = { '1': 'camp', '2': 'village', '3': 'town', '4': 'major_town', '5': 'city' };
export const FORT_MAP: Readonly<Record<string, Fortification>> = { '1': 'tower', '2': 'fort', '3': 'castle', '4': 'keep', '5': 'citadel' };

/** Joverseer swaps the harbor codes for 2950 and KS (see PopulationCenterReader). */
export function docksFor(gameType: string, code: string): PcDef['docks'] {
  const swapped = gameType === '2950' || gameType === 'KS';
  if (code === '2') return swapped ? 'port' : 'harbor';
  if (code === '1') return swapped ? 'harbor' : 'port';
  return 'none';
}

export const TROOP_MAP: Readonly<Partial<Record<TroopCode, TroopType>>> = {
  HC: 'heavyCav', LC: 'lightCav', HI: 'heavyInf', LI: 'lightInf', AR: 'archers', MA: 'levies',
};

/** Nation allegiance as Joverseer's NationReader assigns it, by game type and nation number. */
export function defaultAllegiance(gameType: string, no: number): Alliance {
  switch (gameType) {
    case 'BOFA':
      return no === 1 || no === 2 ? 'dark' : no >= 3 && no <= 5 ? 'free' : 'neutral';
    case 'CME':
      return no === 1 ? 'free' : no === 2 ? 'dark' : 'neutral';
    case 'CMF':
      return no === 1 || no === 2 ? 'free' : no === 11 || no === 12 ? 'dark' : 'neutral';
    case 'UW':
      if (no === 24) return 'dark';
      return no <= 10 ? 'free' : no <= 20 ? 'dark' : 'neutral';
    default:
      return no <= 10 ? 'free' : no <= 20 ? 'dark' : 'neutral';
  }
}

const PALETTE: Record<Alliance, string[]> = {
  free: ['#3b6fd4', '#4fa3e0', '#2e9e6a', '#7cc35a', '#d9b43a', '#f0d878', '#5fc9b8', '#8a9ef0', '#b7d7f5', '#e8e8e0'],
  dark: ['#b3261e', '#e0533a', '#7a1f4f', '#a645b5', '#5a2a82', '#3a3a3a', '#8c5a2b', '#d1408a', '#6e0e0e', '#c97a2b'],
  neutral: ['#9c8f6e', '#6f7f6a', '#b0a090', '#5f8f9f', '#a8784f', '#8f8f5a', '#7d6b8f', '#c0b080'],
};

/** Defaults for data the Joverseer metadata does not contain. */
export const DEFAULTS = {
  startTurn: 1,
  gold: 10000,
  resources: { food: 2000, timber: 500, ore: 400, mounts: 200, leather: 300, rare: 0 },
  ranks: { command: 30, agent: 0, emissary: 0, mage: 0 } as Ranks,
  troop: { training: 50, weapons: 10, armor: 0 },
  victory: [
    { kind: 'eliminate_alliance', alliance: 'dark' },
    { kind: 'eliminate_alliance', alliance: 'free' },
    { kind: 'turn_limit', turn: 60 },
  ] as ScenarioFile['victory'],
};

/** Best-effort artifact power text -> effects. Keyword + first number. */
const POWER_PATTERNS: { re: RegExp; make: (n: number) => Effect }[] = [
  { re: /command/i, make: (n) => ({ type: 'rankBonus', rank: 'command', amount: n }) },
  { re: /agent/i, make: (n) => ({ type: 'rankBonus', rank: 'agent', amount: n }) },
  { re: /emm?iss?ary/i, make: (n) => ({ type: 'rankBonus', rank: 'emissary', amount: n }) },
  { re: /mage|magic/i, make: (n) => ({ type: 'rankBonus', rank: 'mage', amount: n }) },
  { re: /stealth/i, make: (n) => ({ type: 'stealthBonus', amount: n }) },
  { re: /combat|attack/i, make: (n) => ({ type: 'combatBonus', amount: n }) },
  { re: /defen[cs]e/i, make: (n) => ({ type: 'defenseBonus', amount: n }) },
  { re: /challenge/i, make: (n) => ({ type: 'challengeBonus', amount: n }) },
];

export function powerToEffect(power: string): Effect | null {
  const num = /(\d+)/.exec(power);
  if (!num) return null;
  const n = Number(num[1]);
  for (const p of POWER_PATTERNS) if (p.re.test(power)) return p.make(n);
  return null;
}

export function alignmentOf(s: string): Alliance {
  const t = s.trim().toLowerCase();
  if (t.startsWith('free') || t === 'fp' || t.startsWith('good')) return 'free';
  if (t.startsWith('dark') || t === 'ds' || t.startsWith('evil')) return 'dark';
  return 'neutral';
}

const pad = (n: number, w = 2): string => String(n).padStart(w, '0');
const clampPct = (n: number): number => Math.max(0, Math.min(100, Math.round(n)));
const nationIdOf = (no: number): string => `n${pad(no)}`;
const keyOf = (name: string): string => name.trim().toLowerCase();

/** The uncertainties that apply to every import (listed in the CLI output and docs). */
export const FORMAT_UNCERTAINTIES = [
  'Hex orientation: Joverseer hexes are pointy-top; the map is rotated 90 degrees clockwise to fit our flat-top grid (source north = our east). Hex labels therefore differ from Joverseer numbers; map.json "source" records the transform.',
  'startchars column 2 and chars.csv column 8 are not read by Joverseer either; their meaning is unknown and they are ignored.',
  'Rank, stealth, challenge, training, weapons and armor values are copied as numbers and clamped to 0..100; Joverseer may use a different scale.',
  'Artifact powers are free text; effects are guessed from keywords (command/agent/emissary/mage/stealth/combat/defense/challenge + first number).',
  'Comment lines: only lines starting with "#" are skipped (as Joverseer does).',
];

// ---------------------------------------------------------------------------
// Main conversion
// ---------------------------------------------------------------------------

export function convertJoverseer(files: JoverseerFiles, opts: ImportOptions): ImportResult {
  const { gameType, scenarioId, rules } = opts;
  const needsInput: string[] = [];
  const problems: string[] = [];
  const uncertain = [...FORMAT_UNCERTAINTIES];
  const stats: Record<string, number> = {};

  // --- terrain -------------------------------------------------------------
  const terrainParsed = parseTerrain(files.terrain);
  problems.push(...terrainParsed.problems);
  const tf: HexTransform = buildTransform(terrainParsed.records.map((r) => r.hexNo));
  const grid: string[][] = Array.from({ length: tf.height }, () => Array.from({ length: tf.width }, () => '~'));
  const known = new Set<HexId>();
  for (const r of terrainParsed.records) {
    const id = tf.toId(r.hexNo);
    if (!id) continue;
    const ch = TERRAIN_MAP[r.terrain];
    if (ch === undefined) problems.push(`terrain: hex ${pad(r.hexNo, 4)} has unknown terrain code ${r.terrain}; using sea`);
    const { col, row } = parseHexId(id);
    grid[row]![col] = ch ?? '~';
    known.add(id);
  }
  const missing = tf.width * tf.height - known.size;
  if (missing > 0) needsInput.push(`map: ${missing} grid cell(s) have no terrain in the source (padding/unlisted hexes) and were set to sea`);
  stats.hexes = known.size;
  const terrainAt = (id: HexId): string | undefined => {
    const { col, row } = parseHexId(id);
    return grid[row]?.[col];
  };
  const isLand = (id: HexId | null): id is HexId => id !== null && terrainAt(id) !== undefined && terrainAt(id) !== '~';
  const inMap = (o: { col: number; row: number }): boolean => inBounds(o, tf.width, tf.height);
  const hexNoLabel = (no: number): string => pad(no, 4);

  // --- traffic (edges) -----------------------------------------------------
  const edgeFeatures = new Map<string, Set<EdgeFeature>>();
  const flags = new Map<HexId, Set<HexFlag>>();
  const addFlag = (id: HexId, f: HexFlag): void => {
    const s = flags.get(id) ?? new Set<HexFlag>();
    s.add(f);
    flags.set(id, s);
  };
  if (files.traffic !== undefined) {
    const tr = parseTraffic(files.traffic);
    problems.push(...tr.problems);
    for (const r of tr.records) {
      const id = tf.toId(r.hexNo);
      const edge = sideToEdge(r.side);
      const el = SIDE_ELEMENT_MAP[r.element];
      if (!id || !known.has(id)) { problems.push(`traffic: hex ${hexNoLabel(r.hexNo)} is not in the terrain file; skipped`); continue; }
      if (edge === null) { problems.push(`traffic: hex ${hexNoLabel(r.hexNo)} has unknown side ${r.side}; skipped`); continue; }
      if (!el) { problems.push(`traffic: hex ${hexNoLabel(r.hexNo)} has unknown element ${r.element}; skipped`); continue; }
      const o = parseHexId(id);
      const nb = neighborOffset(o, edge);
      if (!inMap(nb)) { problems.push(`traffic: hex ${hexNoLabel(r.hexNo)} side ${r.side} leads off the map; skipped`); continue; }
      // canonical side: edges 0..2 of the hex, or 3..5 of the neighbour
      const key = edge <= 2 ? `${id}|${edge}` : `${nb.col},${nb.row}|${oppositeEdge(edge)}`;
      const set = edgeFeatures.get(key) ?? new Set<EdgeFeature>();
      for (const f of el.features) set.add(f);
      edgeFeatures.set(key, set);
      if (el.flag) {
        addFlag(id, el.flag);
        addFlag(`${nb.col},${nb.row}`, el.flag);
      }
    }
  } else needsInput.push('map: no traffic file found; the map has no rivers, roads, bridges or fords');
  const FEATURE_ORDER: EdgeFeature[] = ['river', 'road', 'bridge', 'ford'];
  const edges: EdgeDef[] = [...edgeFeatures.entries()]
    .map(([key, set]) => {
      const [hex, e] = key.split('|') as [string, string];
      return { hex, edge: Number(e) as HexEdge, features: FEATURE_ORDER.filter((f) => set.has(f)) };
    })
    .sort(compareEdges);
  stats.edges = edges.length;

  // --- population centers ----------------------------------------------------
  const pcs: PcDef[] = [];
  const pcNames: Record<string, string> = {};
  const pcsByNation = new Map<number, PcDef[]>();
  let ruins = 0;
  if (files.pcs !== undefined) {
    const pp = parsePcs(files.pcs);
    problems.push(...pp.problems);
    const usedHex = new Set<HexId>();
    for (const r of pp.records) {
      const id = tf.toId(r.hexNo);
      const label = hexNoLabel(r.hexNo);
      if (!isLand(id)) { problems.push(`pcs: "${r.name}" at ${label} is off the map or on sea; skipped`); continue; }
      const size = PC_SIZE_MAP[r.sizeCode];
      if (!size) { addFlag(id, 'ruins'); ruins++; continue; }
      if (usedHex.has(id)) { problems.push(`pcs: second population center at ${label} ("${r.name}"); skipped`); continue; }
      usedHex.add(id);
      const pc: PcDef = {
        id: `pc${hexLabel(id)}`,
        hex: id,
        nationId: r.nationNo > 0 ? nationIdOf(r.nationNo) : null,
        size,
        fortification: FORT_MAP[r.fortCode] ?? 'none',
      };
      let docks = docksFor(gameType, r.harborCode);
      if (docks !== 'none' && !hasSeaNeighbour(id)) {
        problems.push(`pcs: "${r.name}" at ${label} has docks but no adjacent sea hex in the converted map; docks removed`);
        docks = 'none';
      }
      if (docks !== 'none') pc.docks = docks;
      if (r.hidden) pc.hidden = true;
      if (r.capital && r.nationNo > 0) pc.capital = true;
      pcs.push(pc);
      if (r.name) pcNames[pc.id] = r.name;
      if (r.nationNo > 0) pcsByNation.set(r.nationNo, [...(pcsByNation.get(r.nationNo) ?? []), pc]);
    }
  } else needsInput.push('pcs: no pcs file found; there are no population centers (every nation needs a capital)');
  stats.pcs = pcs.length;
  stats.ruins = ruins;
  if (ruins > 0) problems.push(`pcs: ${ruins} entr(y/ies) with a non-settlement size code were imported as "ruins" hex flags`);

  function hasSeaNeighbour(id: HexId): boolean {
    const o = parseHexId(id);
    return ([0, 1, 2, 3, 4, 5] as HexEdge[]).some((e) => {
      const n = neighborOffset(o, e);
      return inMap(n) && terrainAt(`${n.col},${n.row}`) === '~';
    });
  }

  // --- nations -----------------------------------------------------------------
  const nationNames = new Map<number, { name: string; short: string }>();
  if (files.nationReaderJava !== undefined) {
    for (const r of parseNationReaderJava(files.nationReaderJava, gameType)) nationNames.set(r.no, { name: r.name, short: r.short });
    if (nationNames.size === 0) needsInput.push(`nations: NationReader.java has no "nations_${gameType}" table; nation names and short codes are placeholders`);
  } else needsInput.push('nations: NationReader.java not found under --source (nation names are hard-coded in Joverseer\'s Java source); nation names and short codes are placeholders');

  const nationNos = [...pcsByNation.keys()].sort((a, b) => a - b);
  const nationSet = new Set(nationNos);
  const allianceCount: Record<Alliance, number> = { free: 0, dark: 0, neutral: 0 };
  const nations: NationDef[] = nationNos.map((no) => {
    const alliance = defaultAllegiance(gameType, no);
    const color = PALETTE[alliance][allianceCount[alliance]++ % PALETTE[alliance].length] as string;
    const nn = nationNames.get(no);
    const short = (nn?.short || `N${pad(no)}`).slice(0, 4);
    return { id: nationIdOf(no), short, color, alliance, playable: true, gold: DEFAULTS.gold, resources: { ...DEFAULTS.resources } };
  });
  if (nations.length > 0) {
    needsInput.push(`nations: gold, resources, map colours, AI settings and relations are not in Joverseer metadata; defaults used for all ${nations.length} nations (scenario.json)`);
    needsInput.push('nations: alliances follow Joverseer\'s per-game-type numbering rule (NationReader); neutrals have no committedAlliance');
  }
  // capitals: exactly one per nation
  for (const no of nationNos) {
    const list = pcsByNation.get(no) ?? [];
    const caps = list.filter((p) => p.capital);
    if (caps.length === 1) continue;
    if (caps.length > 1) {
      for (const p of caps.slice(1)) delete p.capital;
      needsInput.push(`nations: ${nationIdOf(no)} has ${caps.length} capitals in the source; kept ${caps[0]!.id}`);
    } else {
      const best = [...list].sort((a, b) => pcRank(b) - pcRank(a))[0]!;
      best.capital = true;
      needsInput.push(`nations: ${nationIdOf(no)} has no capital in the source; chose its largest PC ${best.id}`);
    }
  }
  const capitalOf = (no: number): HexId | undefined => (pcsByNation.get(no) ?? []).find((p) => p.capital)?.hex;

  // --- characters ----------------------------------------------------------------
  const charInfo = new Map<string, CharRecord>();
  if (files.chars !== undefined) {
    const cp = parseChars(files.chars);
    problems.push(...cp.problems);
    for (const r of cp.records) if (!charInfo.has(keyOf(r.name))) charInfo.set(keyOf(r.name), r);
  } else needsInput.push('characters: no chars.csv found; all character ranks are defaults');

  const armyParsed: ArmyRecord[] = [];
  let armySource = '';
  if (files.startarmies !== undefined) {
    const ap = parseStartArmies(files.startarmies);
    problems.push(...ap.problems);
    armyParsed.push(...ap.records);
    armySource = 'startarmies';
  } else if (files.armies !== undefined) {
    const ap = parseArmies(files.armies);
    problems.push(...ap.problems);
    armyParsed.push(...ap.records);
    armySource = 'armies';
    needsInput.push('armies: no startarmies file; used the "armies" file (troop counts only: training/weapons/armor/morale are defaults)');
  } else needsInput.push('armies: no startarmies/armies file found; armies.json is empty');

  const limit = characterLimitForTurn(rules, DEFAULTS.startTurn);
  const characters: CharacterDef[] = [];
  const charNames: Record<string, string> = {};
  const charByKey = new Map<string, CharacterDef>(); // nation|name
  const perNation = new Map<number, number>();
  const droppedNations = new Set<number>();
  let defaultRanked = 0;
  let overLimit = 0;

  const addCharacter = (nationNo: number, name: string, hexNo: number | null): CharacterDef | null => {
    if (!nationSet.has(nationNo)) { droppedNations.add(nationNo); return null; }
    const k = `${nationNo}|${keyOf(name)}`;
    const existing = charByKey.get(k);
    if (existing) return existing;
    const count = perNation.get(nationNo) ?? 0;
    if (count >= limit) { overLimit++; problems.push(`characters: "${name}" (${nationIdOf(nationNo)}) exceeds the character limit of ${limit}; skipped`); return null; }
    let hex = hexNo === null ? null : tf.toId(hexNo);
    if (!isLand(hex)) {
      hex = capitalOf(nationNo) ?? null;
      if (hexNo !== null) problems.push(`characters: "${name}" starts off-map or at sea (${hexNoLabel(hexNo)}); placed at the capital`);
    }
    if (!hex) return null;
    const info = charInfo.get(keyOf(name));
    let ranks: Ranks;
    const c: CharacterDef = { id: `c${pad(nationNo)}${pad(count + 1)}`, nationId: nationIdOf(nationNo), hex, ranks: { ...DEFAULTS.ranks } };
    if (info) {
      ranks = { command: clampPct(info.command), agent: clampPct(info.agent), emissary: clampPct(info.emissary), mage: clampPct(info.mage) };
      if ((['command', 'agent', 'emissary', 'mage'] as RankKind[]).every((r) => ranks[r] === 0)) ranks = { ...DEFAULTS.ranks };
      c.ranks = ranks;
      c.stealth = info.stealth;
      c.challenge = info.challenge;
      if (info.orders >= 3) c.champion = true;
    } else defaultRanked++;
    perNation.set(nationNo, count + 1);
    characters.push(c);
    charByKey.set(k, c);
    if (name) charNames[c.id] = name;
    return c;
  };

  if (files.startchars !== undefined) {
    const sp = parseStartChars(files.startchars);
    problems.push(...sp.problems);
    for (const r of sp.records) addCharacter(r.nationNo, r.name, r.hexNo);
  }
  if (characters.length === 0 && armyParsed.length > 0) {
    for (const a of armyParsed) {
      if (a.commander) addCharacter(a.nationNo, a.commander, a.hexNo);
      for (const n of a.characters) addCharacter(a.nationNo, n, a.hexNo);
    }
    needsInput.push(`characters: no startchars file; starting characters were taken from army commanders in "${armySource}" (other starting characters are missing)`);
  }
  for (const no of nationNos) {
    if ((perNation.get(no) ?? 0) > 0) continue;
    addCharacter(no, '', null);
    needsInput.push(`characters: ${nationIdOf(no)} has no starting character in the source; added a placeholder at its capital`);
  }
  if (defaultRanked > 0) needsInput.push(`characters: ${defaultRanked} character(s) not found in chars.csv got default ranks (command ${DEFAULTS.ranks.command})`);
  stats.characters = characters.length;
  stats.overLimit = overLimit;

  // --- armies --------------------------------------------------------------------
  const armies: ArmyDef[] = [];
  const armyCount = new Map<number, number>();
  const commanding = new Set<string>();
  let warMachines = 0;
  for (const a of armyParsed) {
    if (!nationSet.has(a.nationNo)) { droppedNations.add(a.nationNo); continue; }
    const hex = tf.toId(a.hexNo);
    const where = `armies: army of ${nationIdOf(a.nationNo)} at ${hexNoLabel(a.hexNo)}`;
    if (!hex || terrainAt(hex) === undefined) { problems.push(`${where} is off the map; skipped`); continue; }
    const troops: ArmyDef['troops'] = {};
    let total = 0;
    const navy = { warships: 0, transports: 0 };
    for (const e of a.elements) {
      if (e.code === 'WM') { warMachines += e.count; continue; }
      if (e.code === 'WA') { navy.warships += e.count; continue; }
      if (e.code === 'TR') { navy.transports += e.count; continue; }
      const t = TROOP_MAP[e.code];
      if (!t) continue;
      const prev = troops[t];
      const stack = {
        count: (prev?.count ?? 0) + e.count,
        training: clampPct(e.training ?? DEFAULTS.troop.training),
        weapons: clampPct(e.weapons ?? DEFAULTS.troop.weapons),
        armor: clampPct(e.armor ?? DEFAULTS.troop.armor),
      };
      troops[t] = stack;
      total += e.count;
    }
    if (total === 0) { problems.push(`${where} has no land troops (fleets without troops are not supported); skipped`); continue; }
    if (a.navy && navy.transports === 0 && navy.warships === 0) {
      navy.transports = 1;
      needsInput.push(`${where} is a navy without ship counts; set 1 transport`);
    }
    const isSea = terrainAt(hex) === '~';
    if (isSea && navy.transports === 0) { problems.push(`${where} is at sea without transports; skipped`); continue; }
    const cmd = addCharacter(a.nationNo, a.commander || '', a.hexNo);
    if (!cmd) { problems.push(`${where}: commander "${a.commander}" could not be added; skipped`); continue; }
    if (cmd.hex !== hex) { problems.push(`${where}: commander "${a.commander}" starts at ${hexLabel(cmd.hex)} (our label), not with the army; skipped`); continue; }
    if (commanding.has(cmd.id)) { problems.push(`${where}: commander "${a.commander}" already commands another army; skipped`); continue; }
    if (cmd.ranks.command === 0) {
      cmd.ranks.command = 10;
      needsInput.push(`characters: ${cmd.id} commands an army but has command rank 0; set to 10`);
    }
    commanding.add(cmd.id);
    const k = (armyCount.get(a.nationNo) ?? 0) + 1;
    armyCount.set(a.nationNo, k);
    const def: ArmyDef = { id: `army${pad(a.nationNo)}${k}`, nationId: nationIdOf(a.nationNo), commanderId: cmd.id, hex, troops };
    if (a.morale !== undefined) def.morale = clampPct(a.morale);
    if (navy.warships > 0 || navy.transports > 0) def.navy = navy;
    armies.push(def);
  }
  if (warMachines > 0) needsInput.push(`armies: ${warMachines} war machine(s) have no troop type in our rules and were dropped`);
  stats.armies = armies.length;
  stats.characters = characters.length;

  // --- artifacts -------------------------------------------------------------------
  const artifacts: ArtifactDef[] = [];
  const artifactNames: Record<string, string> = {};
  const shared = new Set(opts.sharedArtifactIds ?? []);
  let unmappedPowers = 0;
  let unplaced = 0;
  if (files.arties !== undefined) {
    const ap = parseArtifacts(files.arties);
    problems.push(...ap.problems);
    const charsByName = new Map<string, CharacterDef>();
    for (const c of characters) {
      const name = charNames[c.id];
      if (name && !charsByName.has(keyOf(name))) charsByName.set(keyOf(name), c);
    }
    for (const r of ap.records) {
      let id = `ja${pad(r.no, 3)}`;
      while (shared.has(id) || artifacts.some((a) => a.id === id)) id += 'x';
      const effects = r.powers.map(powerToEffect).filter((e): e is Effect => e !== null);
      if (effects.length === 0) {
        unmappedPowers++;
        effects.push({ type: 'rankBonus', rank: 'mage', amount: 0 });
      }
      const def: ArtifactDef = { id, alignment: alignmentOf(r.alignment), effects };
      if (r.powers.length > 0) def.description = r.powers.join(' / ');
      artifacts.push(def);
      if (r.name) artifactNames[id] = r.name;
      const holder = r.owner ? charsByName.get(keyOf(r.owner)) : undefined;
      if (holder) holder.artifacts = [...(holder.artifacts ?? []), id];
      else unplaced++;
    }
    if (unmappedPowers > 0) needsInput.push(`artifacts: ${unmappedPowers} artifact(s) have powers that could not be mapped to effects; given a no-op effect (edit artifacts.json)`);
    if (unplaced > 0) needsInput.push(`artifacts: ${unplaced} artifact(s) are not held by a starting character; their location is unknown (use scenario.json artifactPlacements to place them)`);
    needsInput.push('artifacts: effects are guessed from the power text; review artifacts.json');
  } else needsInput.push('artifacts: no arties.csv found; the scenario has no artifacts of its own');
  stats.artifacts = artifacts.length;

  if (droppedNations.size > 0) {
    const list = [...droppedNations].sort((a, b) => a - b).map(nationIdOf).join(', ');
    needsInput.push(`nations: ${list}: listed in character/army data but owning no population center (no capital possible); their characters and armies were dropped`);
  }

  // --- assemble ------------------------------------------------------------------
  const flagList = [...flags.entries()]
    .map(([hex, s]) => ({ hex, flags: [...s].sort() }))
    .sort((a, b) => compareHex(a.hex, b.hex));
  const map: MapFile = {
    width: tf.width,
    height: tf.height,
    terrain: grid.map((r) => r.join('')),
    edges,
    flags: flagList,
    pcs: pcs.sort((a, b) => compareHex(a.hex, b.hex)),
    source: {
      format: 'joverseer',
      gameType,
      transform: 'rotate90cw: ourCol = k - (row - rowBase), ourRow = col - minCol',
      minCol: tf.minCol,
      rowBase: tf.rowBase,
      k: tf.k,
    },
  };
  const scenario: ScenarioFile = {
    id: scenarioId,
    description: `Imported from Joverseer game type ${gameType}.`,
    startTurn: DEFAULTS.startTurn,
    victory: DEFAULTS.victory,
    nations,
  };
  needsInput.push('scenario: description, startTurn and victory conditions are defaults');
  const names: NamesFile = { scenario: `Joverseer ${gameType}` };
  const nationNameMap: Record<string, string> = {};
  for (const no of nationNos) {
    const nn = nationNames.get(no);
    if (nn?.name) nationNameMap[nationIdOf(no)] = nn.name;
  }
  if (Object.keys(nationNameMap).length > 0) names.nations = nationNameMap;
  if (Object.keys(charNames).length > 0) names.characters = charNames;
  if (Object.keys(pcNames).length > 0) names.pcs = pcNames;
  if (Object.keys(artifactNames).length > 0) names.artifacts = artifactNames;

  stats.nations = nations.length;
  return {
    bundle: { scenario, map, characters: { characters }, armies: { armies }, names, artifacts: { artifacts } },
    needsInput: [...new Set(needsInput)],
    problems,
    uncertain,
    stats,
  };
}

const SIZE_ORDER: PcSize[] = ['camp', 'village', 'town', 'major_town', 'city'];
const FORT_ORDER: Fortification[] = ['none', 'tower', 'fort', 'castle', 'keep', 'citadel'];
function pcRank(p: PcDef): number {
  return SIZE_ORDER.indexOf(p.size) * 10 + FORT_ORDER.indexOf(p.fortification);
}

function compareHex(a: HexId, b: HexId): number {
  const pa = parseHexId(a), pb = parseHexId(b);
  return pa.row - pb.row || pa.col - pb.col;
}

function compareEdges(a: EdgeDef, b: EdgeDef): number {
  return compareHex(a.hex, b.hex) || a.edge - b.edge;
}
