/**
 * Rumours (rulebook: Nations, Rumours; orders 580 Spread Rumours, 585 Uncover Secrets).
 * Numbers: rules.rumours.
 *
 * Public rumours: every turn each nation hears 1..publicMax rumours with publicChance,
 * drawn from what happened this turn elsewhere (battles, sieges, fallen settlements,
 * assassinations, kidnappings, duels...). Never about itself.
 * Private rumours: an emissary's Uncover Secrets (average) learns 1 + rank/secretsPerRank
 * secrets about other nations: capitals and large settlements (their locations become
 * known sites), treasuries, armies and characters on the move, plus this turn's events.
 * At a settlement of another nation the emissary may focus on that nation.
 * Spread Rumours (automatic): rumours about the spreader's nation heard this turn are false
 * with falsePercent (moved location, wrong settlement name) — for everyone, allies included.
 *
 * All rumours are resolved at the end of the turn (ranks phase), so they can tell of this
 * turn's events. Report entries: category 'rumour', data.rumour = 'public' | 'secret', data.about.
 */
import { hexLabel, hexesInRange, hexId, parseHexId } from './hex';
import { actionChance, nationSide } from './odds';
import type { EngineModule, OrderDefinition, TurnContext } from './orders/registry';
import { RULES } from './rules';
import { armyTroopCount, capitalOf, nationName } from './state';
import { effectiveRank } from './effects';
import { abilitySecretsRank } from './abilities';
import type { HexId, NationId, PopulationCenter, ReportEntry, TurnReport } from './types';

/** turn.ts stores every nation's report here so end-of-turn handlers can read the turn's events. */
export const SCRATCH_REPORTS = 'turn.reports';
const SCRATCH_SPREAD = 'rumours.spread';
const SCRATCH_UNCOVER = 'rumours.uncover';

interface Rumour {
  about: NationId;
  text: (where: string) => string;
  hex: HexId;
  /** A settlement named in the rumour (may be swapped when false). */
  pc?: PopulationCenter;
  key: string;
}

interface UncoverRequest {
  nationId: NationId;
  characterId: string;
}

const NEWS: [string, (n: string, e: ReportEntry) => string | null][] = [
  ['battle', (n) => `the armies of ${n} fought a battle`],
  ['assault', (n) => `an army of ${n} stormed walls`],
  ['pcFall', (n) => `a settlement of ${n} changed hands`],
  ['assassinated', (n) => `a servant of ${n} was murdered`],
  ['kidnapped', (n) => `a servant of ${n} was carried off`],
  ['duel', (n) => `a champion of ${n} fought a duel`],
  ['sieged', (n) => `a town of ${n} is under siege`],
  ['threatened', (n) => `the people of ${n} were threatened by an army`],
  ['executed', (n) => `a captive of ${n} was put to death`],
  ['agentCaught', (n) => `a spy was caught by ${n}`],
  ['artifactStolen', (n) => `a treasure of ${n} was stolen`],
];

/** This turn's newsworthy events, from the nations' reports (each told from the reporting nation's side). */
export function turnEvents(reports: Record<NationId, TurnReport>): Rumour[] {
  const out: Rumour[] = [];
  const seen = new Set<string>();
  for (const id of Object.keys(reports).sort()) {
    for (const e of reports[id]!.entries) {
      const hex = e.hexes?.[0];
      if (!hex || !e.data || e.data.observed) continue;
      for (const [flag, say] of NEWS) {
        if (!e.data[flag]) continue;
        const key = `${flag}|${id}|${hex}`;
        if (seen.has(key)) break;
        seen.add(key);
        const line = say('%N', e);
        if (line) out.push({ about: id, hex, key, text: (where) => line + ' ' + where });
        break;
      }
    }
  }
  return out;
}

/** Standing secrets of a nation: capital, large settlements, treasury, armies and characters. */
export function nationSecrets(ctx: TurnContext, nationId: NationId): Rumour[] {
  const { state, rules } = ctx;
  const out: Rumour[] = [];
  const cap = capitalOf(state, nationId);
  if (cap) out.push({ about: nationId, hex: cap.hex, pc: cap, key: `cap|${nationId}`, text: (where) => `the seat of %N, %P, lies ${where}` });
  for (const pc of Object.values(state.pcs).filter((p) => p.nationId === nationId && !p.capital && rules.rumours.secretPcSizes.includes(p.size)).sort((a, b) => a.id.localeCompare(b.id))) {
    out.push({ about: nationId, hex: pc.hex, pc, key: `pc|${pc.id}`, text: (where) => `%N holds the ${pc.size.replace('_', ' ')} %P ${where}` });
  }
  const gold = state.nations[nationId]?.gold ?? 0;
  if (cap) out.push({ about: nationId, hex: cap.hex, key: `gold|${nationId}`, text: () => `the treasury of %N holds about ${Math.round(gold / 1000) * 1000} gold` });
  for (const a of Object.values(state.armies).filter((x) => x.nationId === nationId && armyTroopCount(x) > 0).sort((x, y) => armyTroopCount(y) - armyTroopCount(x)).slice(0, 2)) {
    const n = Math.round(armyTroopCount(a) / 100) * 100;
    out.push({ about: nationId, hex: a.hex, key: `army|${a.id}`, text: (where) => `an army of %N, some ${n} strong, camps ${where}` });
  }
  for (const c of Object.values(state.characters).filter((x) => x.nationId === nationId && x.status === 'active' && !x.armyId).sort((x, y) => x.id.localeCompare(y.id)).slice(0, 3)) {
    out.push({ about: nationId, hex: c.hex, key: `char|${c.id}`, text: (where) => `${c.name} of %N was seen ${where}` });
  }
  return out;
}

/** Tell a rumour (possibly falsified when its nation spreads rumours this turn). */
function tell(ctx: TurnContext, to: NationId, r: Rumour, kind: 'public' | 'secret', spread: ReadonlySet<NationId>): void {
  const { state, rules } = ctx;
  let hex = r.hex;
  let pc = r.pc;
  if (spread.has(r.about) && ctx.rng.chance(rules.rumours.falsePercent)) {
    const o = parseHexId(r.hex);
    const near = hexesInRange(o, rules.rumours.falseShift).map((x) => hexId(x.col, x.row)).filter((h) => h !== r.hex && state.hexes[h]).sort();
    if (near.length) hex = ctx.rng.pick(near);
    if (pc) {
      const others = Object.values(state.pcs).filter((p) => p.nationId === r.about && p.id !== pc!.id).sort((a, b) => a.id.localeCompare(b.id));
      if (others.length) pc = ctx.rng.pick(others);
    }
  }
  const body = r.text(`near ${hexLabel(hex)}`).replace(/%N/g, nationName(state, r.about)).replace(/%P/g, pc?.name ?? 'a settlement');
  const lead = kind === 'public' ? 'Rumour has it that ' : 'A secret whispered to our emissary: ';
  ctx.report(to, { category: 'rumour', text: lead + body + '.', hexes: [hex], data: { rumour: kind, about: r.about } });
  if (kind === 'secret' && pc && pc.nationId === r.about) {
    const n = state.nations[to]!;
    const sites = (n.knownSites ??= []);
    if (!sites.includes(hex)) sites.push(hex);
  }
}

/** Ranks phase (after): public rumours for every nation, then the emissaries' uncovered secrets. */
export function resolveRumours(ctx: TurnContext): void {
  const { state, rules } = ctx;
  const reports = (ctx.scratch[SCRATCH_REPORTS] as Record<NationId, TurnReport> | undefined) ?? {};
  const spread = new Set((ctx.scratch[SCRATCH_SPREAD] as NationId[] | undefined) ?? []);
  const events = turnEvents(reports);
  const live = Object.keys(state.nations).filter((id) => !state.nations[id]!.eliminated).sort();
  for (const id of live) {
    const pool = events.filter((e) => e.about !== id);
    if (!pool.length || !ctx.rng.chance(rules.rumours.publicChance)) continue;
    const n = ctx.rng.int(1, Math.min(rules.rumours.publicMax, pool.length));
    for (const r of ctx.rng.shuffle(pool).slice(0, n)) tell(ctx, id, r, 'public', spread);
  }
  const u = rules.rumours.uncover;
  for (const req of (ctx.scratch[SCRATCH_UNCOVER] as UncoverRequest[] | undefined) ?? []) {
    const c = state.characters[req.characterId];
    if (!c || (c.status !== 'active' && c.status !== 'hidden')) continue;
    const rank = abilitySecretsRank(state, req.nationId, effectiveRank(state, c, 'emissary'));
    const p = actionChance(u.base, rank, u.rankFactor, 0, rules.emissary.minChance, rules.emissary.maxChance);
    if (!ctx.rng.chance(p)) {
      ctx.report(req.nationId, { category: 'rumour', characterId: c.id, hexes: [c.hex], text: `${c.name} listened in the taverns but learned no secrets (chance ${p}%).`, data: { rumour: 'none' } });
      continue;
    }
    c.ranks.emissary = Math.min(rules.characters.maxRank, c.ranks.emissary + rules.characters.xpPerSuccess.emissary);
    const count = 1 + Math.floor(rank / u.secretsPerRank);
    const here = Object.values(state.pcs).find((pc) => pc.hex === c.hex);
    const focusOn = here?.nationId && here.nationId !== req.nationId && ctx.rng.chance(Math.min(100, u.focusBase + rank * u.focusRankFactor)) ? here.nationId : null;
    const targets = focusOn ? [focusOn] : live.filter((x) => x !== req.nationId);
    const pool = [...targets.flatMap((t) => nationSecrets(ctx, t)), ...events.filter((e) => targets.includes(e.about))];
    const picked = ctx.rng.shuffle(pool).slice(0, count);
    ctx.report(req.nationId, { category: 'rumour', characterId: c.id, hexes: [c.hex], text: `${c.name} uncovered ${picked.length} secret${picked.length === 1 ? '' : 's'}${focusOn ? ` about ${nationName(state, focusOn)}` : ''} (chance ${p}%).`, data: { rumour: 'uncovered', count: picked.length } });
    for (const r of picked) tell(ctx, req.nationId, r, 'secret', spread);
  }
}

const spreadRumours: OrderDefinition = {
  code: 'spread_rumours',
  phase: 'emissary',
  requiredRank: { kind: 'emissary', min: 1 },
  experience: null,
  name: 'Spread Rumours',
  description: 'Automatic. Mix false tales into the rumours about our nation this turn. Some that others hear, public or uncovered, name wrong places or settlements. Our allies may be fooled too.',
  params: [],
  execute(ctx) {
    const list = (ctx.scratch[SCRATCH_SPREAD] as NationId[] | undefined) ?? [];
    ctx.scratch[SCRATCH_SPREAD] = list;
    if (!list.includes(ctx.nationId)) list.push(ctx.nationId);
    return { success: true, text: 'spreads false tales about our affairs in the taverns.' };
  },
};

const uncoverSecrets: OrderDefinition = {
  code: 'uncover_secrets',
  phase: 'emissary',
  requiredRank: { kind: 'emissary', min: RULES.rumours.uncover.minRank },
  experience: null,
  name: 'Uncover Secrets',
  description: 'Average. Listen for the rumours and secrets of other nations: capitals and large settlements (their locations become known), treasuries, armies, characters and this turn\'s events. 1 secret, plus 1 per 25 emissary rank. At another nation\'s settlement, only that nation\'s secrets. Some may be false.',
  params: [],
  execute(ctx) {
    const list = (ctx.scratch[SCRATCH_UNCOVER] as UncoverRequest[] | undefined) ?? [];
    ctx.scratch[SCRATCH_UNCOVER] = list;
    list.push({ nationId: ctx.nationId, characterId: ctx.character.id });
    return { success: true, text: 'listens for secrets (see the rumours at the end of the report).' };
  },
};

/**
 * Ranks phase (after): artifacts found and encounters met by a nation are told to every
 * other nation of its allegiance (committed neutrals count): data.allyFind = 'artifact' |
 * 'encounter', data.from = the finder's nation. The UI highlights these.
 */
export function shareAllyFinds(ctx: TurnContext): void {
  const { state } = ctx;
  const reports = (ctx.scratch[SCRATCH_REPORTS] as Record<NationId, TurnReport> | undefined) ?? {};
  const live = Object.keys(state.nations).filter((id) => !state.nations[id]!.eliminated).sort();
  for (const from of Object.keys(reports).sort()) {
    const side = nationSide(state, from);
    if (!side) continue;
    const finds = reports[from]!.entries.filter((e) => e.data?.find || ((e.orderCode === 'find_artifact' || e.orderCode === 'pick_up_artifact') && e.success && e.data?.artifactId));
    for (const e of finds) {
      const kind = e.data?.find === 'encounter' ? 'encounter' : 'artifact';
      for (const to of live) {
        if (to === from || nationSide(state, to) !== side) continue;
        ctx.report(to, { category: 'event', text: `Allied news from ${nationName(state, from)}: ${e.text}`, ...(e.hexes ? { hexes: e.hexes } : {}), data: { allyFind: kind, from } });
      }
    }
  }
}

export const rumourModule: EngineModule = {
  id: 'rumours',
  orders: [spreadRumours, uncoverSecrets],
  phaseHandlers: [
    { id: 'rumours.resolve', phase: 'ranks', stage: 'after', priority: 90, run: resolveRumours },
    { id: 'rumours.allyFinds', phase: 'ranks', stage: 'after', priority: 95, run: shareAllyFinds },
  ],
};
