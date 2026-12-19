import { hasWarships } from './nation';
import { nationSide } from '../../engine/odds';
import { visibleHexes } from '../../engine/state';
import type { GameState, HexId, ReportEntry, TurnReport } from '../../engine/types';
import type { ResultCard } from './turnResults';

export interface Scene {
  title: string;
  text: string;
  entries?: ReportEntry[];
  tone?: 'good' | 'bad' | 'info';
  path: string[];
  army?: string;
  moverId?: string;
  warship?: boolean;
  /** The turn-result card for this hex, shown instead of the plain text. */
  card?: ResultCard;
  /** A foreign army seen on the march: no text, just whose it is (null = unknown nation, only its allegiance). */
  sighted?: { nationId: string | null; side: 'free' | 'dark' | 'neutral' };
  /** Encounters and finds: one quick sweep over these hexes, each highlighted briefly (no pause, no text). */
  flash?: HexId[];
}

function cardTitle(c: ResultCard): string {
  switch (c.kind) {
    case 'battle': case 'scout': case 'event': return c.title;
    case 'duel': return 'Challenge';
    case 'order': return c.order;
    default: return 'Report';
  }
}

export function replayScenes(before: GameState, after: GameState, reports: Record<string, TurnReport>, cards: readonly ResultCard[] = []) {
  const unused = [...cards];
  const takeCard = (hex: HexId): ResultCard | undefined => {
    const i = unused.findIndex((c) => 'hex' in c && c.hex === hex);
    return i >= 0 ? unused.splice(i, 1)[0] : undefined;
  };
  const me = before.playerNationId;
  const seen = { ...visibleHexes(before, me), ...visibleHexes(after, me) };
  const scenes: Scene[] = [];
  const add = (title: string, text: string, hex: string) => {
    if (seen[hex]) scenes.push({ title, text, path: [hex] });
  };
  const entries = reports[me]?.entries ?? [];
  for (const [id, report] of Object.entries(reports)) {
    for (const e of report.entries) {
      if (!Array.isArray(e.data?.path) || (!e.armyId && id !== me)) continue;
      const nation = after.nations[id]!.name;
      let path: string[] = [];
      const flush = () => {
        if (path.length) {
          const scene: Scene = { title: e.armyId ? 'Army movement' : 'Journey',
            text: id === me ? e.text : '', path };
          if (id === me) scene.entries = [e];
          else {
            // Whose army: known for our own allegiance or when one of our sightings named it; else only its allegiance.
            const side = nationSide(after, id) ?? 'neutral';
            const named = side === nationSide(after, me) || entries.some((x) => x.data?.otherNationId === id && path.some((p) => x.hexes?.includes(p)));
            scene.sighted = { nationId: named ? id : null, side };
            scene.title = named ? nation : side === 'free' ? 'Free army' : side === 'dark' ? 'Dark army' : 'Neutral army';
          }
          if (e.armyId) {
            scene.army = id;
            scene.warship = hasWarships(before.armies[e.armyId] ?? after.armies[e.armyId]);
          }
          const mover = e.characterId ?? (e.armyId && (before.armies[e.armyId]?.commanderId ?? after.armies[e.armyId]?.commanderId));
          if (mover) scene.moverId = mover;
          scenes.push(scene);
        }
        path = [];
      };
      for (const hex of e.data.path) {
        if (typeof hex === "string" && before.hexes[hex] && (id === me || seen[hex])) path.push(hex);
        else flush();
      }
      flush();
    }
  }
  // Encounters and allied finds: one quick sweep, the details are in the turn report.
  const flashes: HexId[] = [];
  for (const e of entries) {
    const hex = e.hexes?.[0];
    if (hex && before.hexes[hex] && (e.data?.encounter || e.data?.allyFind) && !e.combat && !flashes.includes(hex)) flashes.push(hex);
  }
  if (flashes.length) scenes.push({ title: 'Encounters', text: '', path: [flashes[0]!], flash: flashes });
  // Every other result of ours, one step per hex: all of that hex's lines in one label.
  const byHex = new Map<HexId, Scene>();
  for (const e of entries) {
    const hex = e.hexes?.[0];
    if (!hex || e.data?.path || e.data?.sighting || e.category === 'rumour' || !before.hexes[hex]) continue;
    if ((e.data?.encounter || e.data?.allyFind) && !e.combat) continue;
    let scene = byHex.get(hex);
    if (!scene) {
      const card = takeCard(hex);
      const title = e.data?.allyFind ? (e.data.allyFind === 'artifact' ? 'Allied find: artifact' : 'Allied find: encounter') : card ? cardTitle(card) : e.category === 'combat' ? 'Battle' : e.data?.encounter ? 'Encounter' : e.data?.duel ? 'Challenge' : e.category === 'intel' ? 'Intelligence' : e.category === 'economy' ? 'Economy' : e.category === 'diplomacy' ? 'Diplomacy' : 'Results';
      scene = { title, text: e.text, entries: [], path: [hex], ...(card ? { card } : {}) };
      byHex.set(hex, scene);
      scenes.push(scene);
    }
    scene.entries!.push(e);
    if (e.success === false || /killed|destroyed|lost|captured|failed/i.test(e.text)) scene.tone = 'bad';
    else if (!scene.tone && e.success === true) scene.tone = 'good';
  }
  for (const s of byHex.values()) s.text = s.entries!.map(e => e.text).join('\n');
  // The viewer may have gained or lost sight between combat and the final snapshot.
  // Never reuse another nation's private battle text or combat details.
  const reported = new Set(entries.filter(e => e.data?.battle || e.data?.assault).map(e => e.hexes?.[0]));
  for (const report of Object.values(reports)) for (const e of report.entries) {
    const hex = e.hexes?.[0];
    if (!hex || reported.has(hex) || !(e.data?.battle || e.data?.assault)) continue;
    reported.add(hex);
    add('Battle', e.data.assault ? 'A settlement came under attack.' : 'Armies clashed here.', hex);
  }
  for (const pc of Object.values(before.pcs)) {
    const now = after.pcs[pc.id];
    if ((pc.hidden && pc.nationId !== me) || (now?.hidden && now.nationId !== me)) continue;
    if (!now) add('Settlement lost', pc.name + ' was destroyed.', pc.hex);
    else if (pc.nationId !== now.nationId) {
      // Our side's captures and losses are known; strangers' remain a mystery.
      const known = (id: string | null, snap: GameState) => id !== null && (id === me || snap.mapOwners?.[pc.id] === id);
      const taker = known(now.nationId, after) ? after.nations[now.nationId!]!.name : null;
      const loser = pc.nationId !== null && known(pc.nationId, before) ? before.nations[pc.nationId]!.name : null;
      const size = pc.size !== now.size ? ' (' + pc.size.replace('_',' ') + ' to ' + now.size.replace('_',' ') + ')' : '';
      add(pc.name, (taker ? 'Captured by ' + taker : 'Control changed. Unknown owner') + (loser ? ' from ' + loser : '') + size + '.', pc.hex);
    }
    else if (pc.size !== now.size) add(pc.name, pc.size.replace('_',' ') + ' to ' + now.size.replace('_',' '), pc.hex);
  }
  for (const pc of Object.values(after.pcs)) if (!before.pcs[pc.id] && (!pc.hidden || pc.nationId === me))
    add('New settlement', pc.name + ' was founded.', pc.hex);
  for (const a of Object.values(before.armies)) if (!after.armies[a.id]) {
    const path = reports[a.nationId]?.entries.find(e => e.armyId === a.id && Array.isArray(e.data?.path))?.data?.path;
    const hex = Array.isArray(path) ? path.at(-1) : a.hex;
    if (typeof hex !== 'string') continue;
    add('Army disbanded or destroyed', (a.nationId === me ? a.name : 'An army of ' + before.nations[a.nationId]!.name) + ' is gone.', hex);
  }
  return scenes;
}
