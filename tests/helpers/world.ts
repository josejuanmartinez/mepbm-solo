/**
 * Small synthetic worlds for movement/command tests: a 10x10 plains map with the
 * shipped scenario's nations (relations set explicitly by the tests), no PCs,
 * characters or armies.
 */
import { newGame } from '../helpers/fixtureData';
import { edgeBetween, hexId, parseHexId } from '../../src/engine/hex';
import type {
  Army,
  Character,
  EdgeFeature,
  Fortification,
  GameState,
  HexId,
  PcSize,
  PopulationCenter,
  Relation,
  ResourceKind,
  Terrain,
  Troops,
} from '../../src/engine/types';

export function smallWorld(seed = 3, size = 10): GameState {
  const s = newGame('scenario-a', 'n01', seed);
  s.scenario = { ...s.scenario, width: size, height: size };
  s.hexes = {};
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      const id = hexId(col, row);
      s.hexes[id] = { id, col, row, terrain: 'plains', edges: {}, flags: [] };
    }
  }
  s.pcs = {};
  s.characters = {};
  s.armies = {};
  for (const n of Object.values(s.nations)) {
    n.gold = 100000;
    n.resources = { food: 5000, timber: 1000, ore: 1000, mounts: 1000, leather: 1000, rare: 10 };
  }
  return s;
}

export function setTerrain(s: GameState, hex: HexId, t: Terrain): void {
  s.hexes[hex]!.terrain = t;
}

/** Put features on the shared edge of two adjacent hexes (both sides). */
export function setEdge(s: GameState, a: HexId, b: HexId, features: EdgeFeature[]): void {
  const e = edgeBetween(parseHexId(a), parseHexId(b));
  if (e === null) throw new Error(`${a} and ${b} are not adjacent`);
  s.hexes[a]!.edges[e] = [...features];
  s.hexes[b]!.edges[((e + 3) % 6) as 0 | 1 | 2 | 3 | 4 | 5] = [...features];
}

export function setRelation(s: GameState, a: string, b: string, r: Relation, both = true): void {
  s.nations[a]!.relations[b] = r;
  if (both) s.nations[b]!.relations[a] = r;
}

export function addCharacter(s: GameState, id: string, nationId: string, hex: HexId, command = 50): Character {
  const c: Character = {
    id, name: `Character ${id}`, nationId, hex,
    ranks: { command, agent: 0, emissary: 0, mage: 0 },
    health: 100, stealth: 0, challenge: 10, artifacts: [], spells: [], status: 'active', champion: false, createdTurn: 1,
  };
  s.characters[id] = c;
  return c;
}

export const stack = (count: number, q = 30) => ({ count, training: q, weapons: q, armor: q });

/** Army + its commander (created if missing). */
export function addArmy(s: GameState, id: string, nationId: string, hex: HexId, troops: Troops, extra: Partial<Army> = {}): Army {
  const cid = `cmd-${id}`;
  if (!s.characters[cid]) addCharacter(s, cid, nationId, hex);
  s.characters[cid]!.armyId = id;
  const a: Army = { id, name: `Army ${id}`, nationId, commanderId: cid, hex, troops, morale: 50, food: 1000, ...extra };
  s.armies[id] = a;
  return a;
}

export function addPc(
  s: GameState,
  hex: HexId,
  nationId: string | null,
  size: PcSize = 'town',
  fortification: Fortification = 'none',
  docks: PopulationCenter['docks'] = 'none',
): PopulationCenter {
  const id = `pc-${hex}`;
  const pc: PopulationCenter = { id, name: `Town ${hex}`, hex, nationId, size, fortification, loyalty: 60, docks, hidden: false, capital: false };
  // The nation's first PC holds its whole stock (resources are stored per PC).
  const owner = nationId ? s.nations[nationId] : undefined;
  if (owner && !Object.values(s.pcs).some((p) => p.nationId === nationId && p.stores)) pc.stores = { ...owner.resources };
  s.pcs[id] = pc;
  s.hexes[hex]!.pcId = id;
  return pc;
}

/** Set a nation's stock of one resource, stored at its first PC (which must exist). */
export function setStock(s: GameState, nationId: string, k: ResourceKind, v: number): void {
  const pc = Object.values(s.pcs).find((p) => p.nationId === nationId && p.stores) ?? Object.values(s.pcs).find((p) => p.nationId === nationId);
  if (!pc) throw new Error(`${nationId} has no PC to store ${k}`);
  const n = s.nations[nationId]!;
  n.resources[k] += v - (pc.stores?.[k] ?? 0);
  pc.stores = { ...pc.stores, [k]: v };
}
