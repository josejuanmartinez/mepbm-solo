/**
 * Artifacts and spell knowledge (rulebook sections I-1 Artifacts, F Magic, M Spells).
 *
 *  - Artifact powers: imported artifacts carry their power text ("Combat 750", "Mage 30 /
 *    Access to Spirit Mastery", "Scrying -", ...); normalizeArtifactEffects turns every
 *    power into an engine effect (rank bonuses, combat points, lost-list access, scrying,
 *    storm-free open seas, hiding a PC, victory).
 *  - Starting placement (placeStartingArtifacts): an artifact a nation owns at start is
 *    carried by one of its characters (the one at the placement hex, else the best user
 *    of the artifact's bonus); every other artifact is secreted in a land hex (seeded,
 *    rules.magic.hide terrain weights) and guarded by a riddle or a spirit, or unguarded.
 *  - Lost spells (canResearchSpell): research needs access through a nation ability
 *    (lostSpell) or a carried artifact (spellAccess, mage rank > 0); some lists are
 *    restricted to one allegiance (Dark Summons, Conjure Hordes).
 *  - Proficiency: a learned spell gets a casting rank = natural mage rank +/- learnSpread.
 */
import { abilitiesOf } from './abilities';
import type { Rng } from './rng';
import { isCharacterFree } from './state';
import {
  isWater,
  type Artifact,
  type ArtifactDef,
  type Character,
  type Effect,
  type GameState,
  type HexId,
  type NationId,
  type RankKind,
  type RulesConfig,
  type Spell,
  type SpellId,
} from './types';

const RANK_WORDS: Record<string, RankKind> = { command: 'command', agent: 'agent', emissary: 'emissary', mage: 'mage' };

/** Effects for one power text of an imported artifact (null = informational). */
export function powerEffect(power: string, spells: Record<SpellId, Spell> | readonly Pick<Spell, 'id' | 'list'>[]): Effect | null {
  const t = power.trim();
  const num = Number(/(-?\d+)/.exec(t)?.[1] ?? NaN);
  const access = /^(?:access to|learn)\s+(.+?)(?:\s+spells?)?$/i.exec(t);
  if (access) {
    const want = access[1]!.trim().toLowerCase();
    const list = Object.values(spells).map((s) => s.list).find((l) => l && (l.toLowerCase() === want || l.toLowerCase() === `${want} mastery` || l.toLowerCase().startsWith(want)));
    return list ? { type: 'spellAccess', list } : null;
  }
  if (/^scry/i.test(t)) return { type: 'scrying', radius: 1 };
  if (/^open seas/i.test(t)) return { type: 'openSeas' };
  if (/^hide pop/i.test(t)) return { type: 'hidePc' };
  if (/^game victory/i.test(t)) return { type: 'victory' };
  const word = /^(command|agent|emissary|mage)\b/i.exec(t)?.[1]?.toLowerCase();
  if (word && Number.isFinite(num) && num > 0) return { type: 'rankBonus', rank: RANK_WORDS[word]!, amount: num };
  if (/^stealth/i.test(t) && Number.isFinite(num) && num > 0) return { type: 'stealthBonus', amount: num };
  if (/^combat/i.test(t) && Number.isFinite(num) && num > 0) return { type: 'combatBonus', amount: num };
  return null;
}

/** Effects of an artifact from its power text (falls back to the stored effects). */
export function normalizeArtifactEffects(def: Pick<ArtifactDef, 'effects' | 'description'>, spells: Record<SpellId, Spell> | readonly Pick<Spell, 'id' | 'list'>[]): Effect[] {
  const powers = (def.description ?? '').split('/').map((p) => p.trim()).filter(Boolean);
  const out: Effect[] = [];
  for (const p of powers) {
    const e = powerEffect(p, spells);
    if (e) out.push(e);
  }
  const parsed = out.length > 0;
  // keep stored effects the text does not cover (e.g. hand-made catalogs), minus no-op placeholders
  for (const e of def.effects) {
    if (e.type === 'rankBonus' && e.amount === 0) continue;
    if (!out.some((o) => o.type === e.type && JSON.stringify(o) === JSON.stringify(e))) {
      if (!parsed || (e.type !== 'rankBonus' && e.type !== 'combatBonus' && e.type !== 'stealthBonus')) out.push(e);
    }
  }
  return out;
}

/** Size of an artifact's primary benefit (for find odds and AI value). */
export function artifactPower(a: Pick<Artifact, 'effects'>): number {
  let best = 0;
  for (const e of a.effects) {
    if (e.type === 'combatBonus' || e.type === 'defenseBonus') best = Math.max(best, e.amount / 50);
    else if ((e.type === 'rankBonus' || e.type === 'stealthBonus') && e.amount > best) best = e.amount;
  }
  return best;
}

/** Can a character of `nationId` use this artifact (alignment matches the nation's allegiance)? */
export function artifactUsable(state: GameState, a: Pick<Artifact, 'alignment' | 'usableBy'>, nationId: NationId): boolean {
  const n = state.nations[nationId];
  if (!n) return false;
  const side = n.committedAlliance ?? n.alliance;
  if (a.usableBy) return a.usableBy.includes(n.alliance) || a.usableBy.includes(side);
  return a.alignment === 'neutral' || a.alignment === side;
}

/** Which rank kind the artifact boosts most (for handing it to the right character). */
function favouredRank(a: Artifact): RankKind | 'combat' | 'stealth' | null {
  let best: { k: RankKind | 'combat' | 'stealth'; v: number } | null = null;
  for (const e of a.effects) {
    const k = e.type === 'rankBonus' ? e.rank : e.type === 'combatBonus' ? 'combat' : e.type === 'stealthBonus' ? 'stealth' : e.type === 'spellAccess' || e.type === 'scrying' ? 'mage' : null;
    const v = 'amount' in e ? e.amount : 1;
    if (k && (!best || v > best.v)) best = { k, v };
  }
  return best?.k ?? null;
}

function suitability(c: Character, k: RankKind | 'combat' | 'stealth' | null): number {
  if (k === 'combat') return c.ranks.command + c.challenge;
  if (k === 'stealth') return c.ranks.agent;
  if (k) return c.ranks[k];
  return c.ranks.command + c.ranks.agent + c.ranks.emissary + c.ranks.mage;
}

/** Best character of `nationId` to carry `a` (prefers characters standing at `hex`). */
export function artifactKeeper(state: GameState, a: Artifact, nationId: NationId, rules: RulesConfig, hex?: HexId): Character | undefined {
  const k = favouredRank(a);
  const cands = Object.values(state.characters)
    .filter((c) => c.nationId === nationId && isCharacterFree(c) && c.artifacts.length < rules.magic.maxArtifactsPerCharacter)
    .sort((x, y) => (hex ? Number(y.hex === hex) - Number(x.hex === hex) : 0) || suitability(y, k) - suitability(x, k) || (x.id < y.id ? -1 : 1));
  // a rank bonus only helps a character who already has that skill
  return cands.find((c) => k === null || k === 'combat' || k === 'stealth' || c.ranks[k] > 0) ?? cands[0];
}

/** Land hex for a secreted artifact, weighted by rules.magic.hide.terrainWeight (no PCs, no taken hexes). */
export function hidingHex(state: GameState, rng: Rng, rules: RulesConfig, taken: ReadonlySet<HexId>): HexId | null {
  const w = rules.magic.hide.terrainWeight;
  const pool: { hex: HexId; w: number }[] = [];
  let total = 0;
  for (const h of Object.values(state.hexes).sort((a, b) => (a.id < b.id ? -1 : 1))) {
    if (isWater(h.terrain) || h.pcId || taken.has(h.id)) continue;
    const weight = w[h.terrain] ?? 0;
    if (weight <= 0) continue;
    pool.push({ hex: h.id, w: weight });
    total += weight;
  }
  if (total <= 0) return null;
  let roll = rng.next() * total;
  for (const p of pool) {
    roll -= p.w;
    if (roll < 0) return p.hex;
  }
  return pool[pool.length - 1]!.hex;
}

/** Secrete one artifact in a hex with a random guard. */
export function secreteArtifact(a: Artifact, hex: HexId, rng: Rng, rules: RulesConfig): void {
  const roll = rng.int(1, 100);
  const h = rules.magic.hide;
  a.location = { kind: 'hex', hex };
  a.hidden = true;
  delete a.droppedBy;
  if (roll <= h.riddlePercent) a.guard = 'riddle';
  else if (roll <= h.riddlePercent + h.spiritPercent) a.guard = 'spirit';
  else delete a.guard;
}

/**
 * Starting artifacts: those placed at a PC of a nation (the importer puts a nation's
 * artifacts at its capital) go to a character of that nation; those with an unknown
 * location are secreted somewhere on the map. Characters already carrying an artifact
 * keep it.
 */
export function placeStartingArtifacts(state: GameState, rng: Rng, rules: RulesConfig): void {
  const taken = new Set<HexId>();
  for (const a of Object.values(state.artifacts).sort((x, y) => (x.id < y.id ? -1 : 1))) {
    const loc = a.location;
    if (loc.kind === 'hex' && !a.hidden) {
      const pc = Object.values(state.pcs).find((p) => p.hex === loc.hex);
      const owner = pc?.nationId;
      const keeper = owner ? artifactKeeper(state, a, owner, rules, loc.hex) : undefined;
      if (keeper) {
        keeper.artifacts.push(a.id);
        a.location = { kind: 'character', characterId: keeper.id };
        continue;
      }
    }
    if (a.location.kind === 'unknown') {
      const hex = hidingHex(state, rng, rules, taken);
      if (hex) {
        secreteArtifact(a, hex, rng, rules);
        taken.add(hex);
      }
    }
  }
}

/** Effects of the usable artifacts a character carries (alignment checked). */
function carriedEffects(state: GameState, c: Character): Effect[] {
  const out: Effect[] = [];
  for (const id of c.artifacts) {
    const a = state.artifacts[id];
    if (a && artifactUsable(state, a, c.nationId)) out.push(...a.effects);
  }
  return out;
}

/** Does the character have access to research this lost spell? One lost spell never opens its list (rulebook F-4); only an artifact may. */
export function hasSpellAccess(state: GameState, c: Character, spell: Spell): boolean {
  if (!spell.lost) return true;
  if (spell.number !== undefined && abilitiesOf(state, c.nationId).some((a) => a.kind === 'lostSpell' && a.spell === spell.number)) return true;
  if (c.ranks.mage <= 0) return false;
  return carriedEffects(state, c).some((e) => e.type === 'spellAccess' && ((e.list && e.list === spell.list) || e.spellId === spell.id));
}

/** Reasons the character cannot research this spell (empty = allowed), besides rank/prerequisites. */
export function researchBlocks(state: GameState, c: Character, spell: Spell): string[] {
  const out: string[] = [];
  const n = state.nations[c.nationId];
  const side = n ? n.committedAlliance ?? n.alliance : undefined;
  if (spell.alignment && side !== spell.alignment) out.push(`only ${spell.alignment} nations may learn ${spell.name}`);
  if (spell.lost && !hasSpellAccess(state, c, spell)) {
    const keys = Object.values(state.artifacts)
      .filter((a) => a.effects.some((e) => e.type === 'spellAccess' && ((e.list && e.list === spell.list) || e.spellId === spell.id)))
      .map((a) => a.name);
    const via = keys.length ? `carry ${keys.slice(0, 3).join(', ')}${keys.length > 3 ? ` (or ${keys.length - 3} more)` : ''}` : 'a nation ability';
    out.push(`${spell.name} is a lost spell of ${spell.list ?? 'its list'}: the mage needs access first (${via}; or a nation ability)`);
  }
  return out;
}

/** Learn a spell with a fresh casting proficiency. */
export function learnSpell(c: Character, spellId: SpellId, rng: Rng, rules: RulesConfig): number {
  if (!c.spells.includes(spellId)) c.spells.push(spellId);
  const spread = rules.magic.learnSpread;
  const rank = Math.max(1, Math.min(100, c.ranks.mage + rng.int(-spread, spread)));
  (c.spellRanks ??= {})[spellId] = rank;
  return rank;
}

/** Casting proficiency of a known spell (characters from old saves fall back to their mage rank). */
export function spellRank(c: Character, spellId: SpellId): number {
  return c.spellRanks?.[spellId] ?? Math.max(1, c.ranks.mage);
}

/** Spell level shown to players: rises with casting proficiency (rules.magic.levelStep per level). */
export function spellLevel(c: Character, spellId: SpellId, rules: RulesConfig): number {
  return Math.floor(spellRank(c, spellId) / rules.magic.levelStep) + 1;
}

/** Give every known spell without a proficiency one (setup and save migration). */
export function ensureSpellRanks(state: GameState, rng: Rng, rules: RulesConfig): void {
  for (const c of Object.values(state.characters).sort((a, b) => (a.id < b.id ? -1 : 1))) {
    for (const s of c.spells) if (c.spellRanks?.[s] === undefined) learnSpell(c, s, rng, rules);
  }
}

/** Lost spells a nation can research through its abilities (spell numbers). */
export function abilityLostSpells(state: GameState, nationId: NationId): number[] {
  return abilitiesOf(state, nationId).flatMap((a) => (a.kind === 'lostSpell' ? [a.spell] : []));
}

