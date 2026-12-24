import catalog from '../../data/encounters.json';
import { distanceIds, hexLabel } from './hex';
import { recordArea } from './intel';
import { featBonus, moodBonus } from './minigames';
import { killCharacter } from './combat';
import { capitalOf, isCharacterFree } from './state';
import { isWater, type Artifact, type Character, type Encounter, type GameState, type NationId, type Order, type RulesConfig } from './types';
import type { EngineModule, OrderDefinition, TurnContext } from './orders/registry';

export const ENCOUNTERS = catalog;
const campaigns: Record<string, number> = catalog.campaigns;
const normalize = (s: string) => s.trim().toLowerCase().replace(/^(the|an?) +/, '').replace(/[.!?]+$/, '');

export function dragonEligible(state: GameState, id: NationId, index: number): boolean {
  const d = catalog.dragons[index], year = campaigns[state.scenarioId], nation = state.nations[id];
  return !!(d && nation && year && d.years.includes(year) && !d.noRecruit?.includes(year) &&
    d.sides.includes(nation.committedAlliance ?? nation.alliance));
}

export function responders(state: GameState, id: NationId, e: Encounter) {
  return Object.values(state.characters).filter(c => c.nationId === id && c.hex === e.hex && isCharacterFree(c));
}

export function encounterTitle(e: Encounter): string {
  switch (e.stage) {
    case 'trail': return 'A hidden trail';
    case 'site': return SITES[e.index]?.title ?? 'A strange place';
    case 'dragon': return catalog.dragons[e.index]!.name;
    case 'riddle': return 'The sealed vault';
    case 'guardian': return 'The haunted hoard';
  }
}

/** A reply to an encounter in plain words: what was chosen, what it costs and which army it concerns. */
export function encounterReplyText(state: GameState, e: Encounter | undefined, p: Order['params'], rules: RulesConfig): string {
  const host = typeof p.armyId === 'string' ? state.armies[p.armyId] : undefined;
  const leader = host && state.characters[host.commanderId]?.name;
  const who = e ? encounterTitle(e) : 'the encounter';
  const flies = host ? `, to fly with ${leader ? `the army of ${leader}` : host.name}` : '';
  switch (p.response) {
    case 'investigate': return 'Follow the trail';
    case 'choose': {
      const label = e?.stage === 'site' ? SITES[e.index]?.options[Number(p.option)]?.label : undefined;
      return label ? label[0]!.toUpperCase() + label.slice(1) : 'No choice made yet';
    }
    case 'say': return `Say "${String(p.word ?? '')}"`;
    case 'answer': return `Answer "${String(p.answer ?? '')}"`;
    case 'fight': return e?.stage === 'dragon' ? `Fight ${who} for its treasure` : 'Face the spirit';
    case 'recruit': return `Bow and flatter ${who}${flies}`;
    case 'offer': return `Offer ${rules.encounters.dragonOfferGold} gold to ${who}${flies}`;
    default: return `Withdraw from ${who}`;
  }
}

/** Chance to drive off an artifact's guardian spirit. */
export function guardianChance(c: Character, rules: RulesConfig, state?: GameState): number {
  const r = rules.encounters;
  const best = Math.max(c.ranks.command, c.ranks.agent, c.ranks.mage, c.ranks.emissary);
  return Math.max(0, Math.min(100, Math.round(r.guardianBase + (best * r.guardianFactor) / 100) + (state ? featBonus(state, rules, 'guardian', c.id) : 0)));
}

/** Chance of a reply to a dragon. A reply that suits its mood does better (the player's own encounters only). */
export function dragonChance(state: GameState, c: Character, e: Encounter, response: 'recruit' | 'offer' | 'fight', rules: RulesConfig, withMood = true): number {
  const r = rules.encounters;
  const base = response === 'fight' ? r.dragonFightChance + Math.floor(c.ranks.command / 4) : response === 'offer' ? r.dragonOfferChance : r.dragonMeekChance;
  return Math.min(100, base + (withMood && c.nationId === state.playerNationId ? moodBonus(e, response, rules) : 0));
}

/**
 * A guarded secreted artifact was found: open its riddle or guardian encounter for the
 * finder's nation (resolved next turn). Returns report text.
 */
export function openArtifactVault(ctx: TurnContext, c: Character, a: Artifact): string {
  const pending = (ctx.state.encounters ??= {});
  const nation = ctx.state.nations[c.nationId];
  if (nation) (nation.artifactLeads ??= {})[a.id] = { hex: c.hex, turn: ctx.turn, exact: true };
  const where = hexLabel(c.hex);
  if (pending[c.nationId]) return `found the hiding place of ${a.name} at ${where}, but must first finish another encounter; it remains guarded there`;
  const stage = a.guard === 'spirit' ? 'guardian' : 'riddle';
  const index = stage === 'riddle' ? ctx.rng.int(0, catalog.riddles.length - 1) : 0;
  pending[c.nationId] = { hex: c.hex, characterId: c.id, stage, index, artifactId: a.id };
  return stage === 'riddle'
    ? `found a sealed vault at ${where} holding ${a.name}: answer its riddle next turn to claim it`
    : `found ${a.name} at ${where}, guarded by a restless spirit: face it next turn to claim it`;
}

function scout(ctx: TurnContext, c: Character) {
  recordArea(ctx.state, c.nationId, c.hex, ctx.rules.encounters.sight, ctx.rules, { source: 'scout', details: false, includeHidden: false });
}

function claimArtifact(ctx: TurnContext, c: Character, e: Encounter): string {
  const a = e.artifactId ? ctx.state.artifacts[e.artifactId] : undefined;
  if (!a || a.location.kind !== 'hex' || a.location.hex !== e.hex) return 'but the hoard is empty.';
  delete a.hidden;
  delete a.guard;
  delete a.droppedBy;
  const carry = c.artifacts.length < ctx.rules.magic.maxArtifactsPerCharacter;
  if (carry) {
    c.artifacts.push(a.id);
    a.location = { kind: 'character', characterId: c.id };
  }
  return a.name + (carry ? ' is now yours.' : ' lies here because your pack is full.');
}

export type SiteOutcome = 'escape' | 'nothing' | 'injure' | 'kill' | 'combat' | 'heal' | 'gold' | 'artifact' | 'locate' | 'perceive'
  | 'curse' | 'spell' | 'bonus' | 'scout' | 'steal' | 'stealitem' | 'spirits';
type Side = 'free' | 'neutral' | 'dark';
export interface SiteOption { label: string; free: string; neutral: string; dark: string }
export interface SiteDef { id: string; title: string; years: number[]; hexes?: string[]; terrains?: string[]; art: string; story: string; options: SiteOption[];
  word?: { choices: string[]; answer: string; outcome: string } }
export const SITES = catalog.sites as SiteDef[];

/** What can happen at a site, whatever the answer: shown to the player without saying which reply leads where. */
export function siteStakes(site: SiteDef): SiteOutcome[] {
  const all = new Set<SiteOutcome>();
  for (const o of site.options) for (const k of [o.free, o.neutral, o.dark]) all.add(k as SiteOutcome);
  if (site.word) all.add(site.word.outcome as SiteOutcome);
  all.delete('escape');
  all.delete('nothing');
  return [...all].sort();
}

/** A character's challenge value for encounter fights: their best skill. */
const challenge = (c: Character): number => Math.max(c.ranks.command, c.ranks.agent, c.ranks.mage, c.ranks.emissary);

/** Apply one site outcome to the responder. Returns the report text and whether it went badly. */
function siteOutcome(ctx: TurnContext, c: Character, e: Encounter, kind: SiteOutcome): { text: string; failed?: boolean; reward?: boolean } {
  const { state, rng } = ctx;
  const r = ctx.rules.encounters;
  const nation = state.nations[c.nationId]!;
  const wound = (n: number): string => {
    const loss = Math.min(n, Math.max(0, c.health - 1));
    c.health -= loss;
    return `${c.name} was wounded (-${loss} health)`;
  };
  const loot = (): Artifact | undefined => Object.values(state.artifacts)
    .filter((a) => a.location.kind === 'hex')
    .sort((a, b) => distanceIds((a.location as { hex: string }).hex, e.hex) - distanceIds((b.location as { hex: string }).hex, e.hex) || (a.id < b.id ? -1 : 1))[0];
  const give = (a: Artifact): string => {
    delete a.hidden; delete a.guard; delete a.droppedBy;
    if (c.artifacts.length < ctx.rules.magic.maxArtifactsPerCharacter) {
      c.artifacts.push(a.id);
      a.location = { kind: 'character', characterId: c.id };
      return `${a.name} is now ours`;
    }
    a.location = { kind: 'hex', hex: e.hex };
    return `${a.name} lies here (our pack is full)`;
  };
  switch (kind) {
    case 'escape': return { text: 'got away unharmed' };
    case 'nothing': return { text: 'nothing came of it' };
    case 'injure': return { text: wound(r.injury), failed: true };
    case 'kill':
      if (rng.chance(r.killChance)) { killCharacter(state, c, ctx.rules); return { text: `${c.name} was slain`, failed: true }; }
      return { text: wound(r.injury * 2), failed: true };
    case 'combat': {
      const p = Math.min(95, r.guardChance + Math.round(challenge(c) / 2));
      if (rng.chance(p)) { nation.gold += r.treasure; return { text: `won the fight and took ${r.treasure} gold`, reward: true }; }
      return { text: 'lost the fight: ' + wound(r.injury), failed: true };
    }
    case 'heal': c.health = 100; return { text: `${c.name} was fully healed`, reward: true };
    case 'gold': nation.gold += r.treasure; return { text: `found ${r.treasure} gold`, reward: true };
    case 'artifact': { const a = loot(); if (a) return { text: 'found an artifact: ' + give(a), reward: true }; nation.gold += r.treasure * 2; return { text: `found a hoard of ${r.treasure * 2} gold`, reward: true }; }
    case 'locate': {
      const leads = (nation.artifactLeads ??= {});
      const near = Object.values(state.artifacts).filter((a) => a.location.kind === 'hex').map((a) => ({ a, hex: (a.location as { hex: string }).hex }))
        .sort((x, y) => distanceIds(x.hex, e.hex) - distanceIds(y.hex, e.hex) || (x.a.id < y.a.id ? -1 : 1)).slice(0, 2);
      for (const { a, hex } of near) leads[a.id] = { hex, turn: ctx.turn, exact: true };
      return near.length ? { text: 'saw where artifacts lie: ' + near.map((x) => `${x.a.name} at ${hexLabel(x.hex)}`).join(', '), reward: true } : { text: 'saw nothing of worth' };
    }
    case 'perceive': {
      const foes = Object.values(state.nations).filter((n) => !n.eliminated && n.id !== c.nationId && (n.committedAlliance ?? n.alliance) !== (nation.committedAlliance ?? nation.alliance));
      const foe = foes.length ? foes[rng.int(0, foes.length - 1)] : undefined;
      const cap = foe ? capitalOf(state, foe.id) : undefined;
      if (!foe || !cap) return { text: 'saw only mist' };
      recordArea(state, c.nationId, cap.hex, r.sight, ctx.rules, { source: 'scout', details: true, includeHidden: false });
      return { text: `glimpsed the lands around the capital of ${foe.name} (see Intel)`, reward: true };
    }
    case 'curse': {
      const victims = Object.values(state.characters).filter((t) => t.status === 'active' && t.nationId !== c.nationId &&
        (state.nations[t.nationId]?.committedAlliance ?? state.nations[t.nationId]?.alliance) !== (nation.committedAlliance ?? nation.alliance)).sort((a, b) => (a.id < b.id ? -1 : 1));
      const t = victims.length ? victims[rng.int(0, victims.length - 1)] : undefined;
      if (!t) return { text: 'the thought found no victim' };
      t.health = Math.max(1, t.health - r.injury);
      return { text: `an enemy character somewhere was struck down (-${r.injury} health)`, reward: true };
    }
    case 'spell': case 'bonus': {
      const k = kind === 'spell' && c.ranks.mage > 0 ? 'mage' : (['command', 'agent', 'emissary', 'mage'] as const).reduce((b, x) => (c.ranks[x] > c.ranks[b] ? x : b), 'command');
      c.ranks[k] = Math.min(ctx.rules.characters.maxRank, c.ranks[k] + r.bonusRank);
      return { text: `${c.name} learned much: ${k} rank +${r.bonusRank}`, reward: true };
    }
    case 'scout': scout(ctx, c); return { text: 'nearby lands revealed (see Intel)', reward: true };
    case 'steal':
      if (rng.chance(Math.min(90, c.ranks.agent))) { nation.gold += r.treasure * 3; return { text: `slipped away with ${r.treasure * 3} gold`, reward: true }; }
      return { text: 'was caught stealing: ' + wound(r.injury), failed: true };
    case 'stealitem': {
      const a = loot();
      if (a && rng.chance(Math.min(80, Math.round(c.ranks.agent / 2)))) return { text: 'stole an artifact: ' + give(a), reward: true };
      return { text: 'was caught stealing: ' + wound(r.injury), failed: true };
    }
    case 'spirits':
      if (rng.chance(50)) { nation.gold += r.treasure * 2; return { text: `the spirits left gems worth ${r.treasure * 2} gold`, reward: true }; }
      return siteOutcome(ctx, c, e, 'combat');
  }
}

function resolveResponses(ctx: TurnContext) {
  const { state, rng } = ctx;
  const r = ctx.rules.encounters;
  for (const [id, e] of Object.entries(state.encounters ?? {}).sort(([a],[b]) => a.localeCompare(b))) {
    delete state.encounters![id];
    const c = responders(state, id, e).find(ch => ch.id === e.characterId);
    const nation = state.nations[id];
    if (!c || !nation || nation.eliminated) continue;
    const report = (text: string, find?: 'artifact' | 'encounter', failed = false, reward = false) => ctx.report(id, { category: 'event', characterId: c.id, hexes: [e.hex],
      text: c.name + ' at ' + hexLabel(e.hex) + ': ' + text, data: { sceneStage: e.stage, sceneFailed: failed, sceneReward: reward || find === 'artifact', sceneResponse: response ?? 'flee', sceneTitle: encounterTitle(e), ...(find ? { find } : {}) } });
    const ai = id !== state.playerNationId;
    const side = nation.committedAlliance ?? nation.alliance;
    const harm = (what = encounterTitle(e)) => {
      const loss = Math.min(r.injury, Math.max(0, c.health - 1));
      c.health -= loss;
      report(what + ' wounded ' + c.name + ' for ' + loss + ' health.', undefined, true);
    };
    const dragonRefuses = () => {
      const name = encounterTitle(e);
      return !dragonEligible(state, id, e.index) || Object.values(state.armies).some(a => a.dragon?.name === name);
    };
    const joinDragon = () => {
      const name = encounterTitle(e);
      const armies = Object.values(state.armies).filter(a => a.nationId === id && !a.dragon);
      const army = ai ? armies.sort((x, y) => (x.id < y.id ? -1 : 1))[0] : armies.find(a => a.id === e.armyId);
      if (!army) return report(name + ' found no army of ours to fly with and left.', undefined, true);
      army.dragon = { name, throughTurn: ctx.turn + r.dragonTurns - 1 };
      report((response === 'offer' ? name + ' took our ' + r.dragonOfferGold + ' gold and' : name) + ' joined ' + army.name + ' through turn ' + army.dragon.throughTurn + ' (+' + r.dragonStrength + ' battle strength).');
    };
    // bots: meek before an eligible dragon (offer gold when rich), otherwise fight only if strong
    let response = e.response;
    if (ai) {
      if (e.stage === 'dragon') response = dragonRefuses() ? (c.ranks.command >= 50 ? 'fight' : 'flee') : nation.gold > r.dragonOfferGold * 2 ? 'offer' : 'recruit';
      else if (e.stage === 'guardian') response = guardianChance(c, ctx.rules) >= 50 ? 'fight' : 'flee';
      else if (e.stage === 'riddle') response = 'answer';
      else if (e.stage === 'trail') response = 'investigate';
      else {
        // a bot picks any reply but running, unless it is weak
        const n = SITES[e.index]!.options.length;
        response = c.health < 40 ? 'flee' : 'choose';
        e.option = rng.int(0, Math.max(0, n - 2));
      }
    }
    if (e.stage === 'trail' && response === 'investigate') {
      const site: Encounter = { hex: e.hex, characterId: c.id, stage: 'site', index: e.index };
      state.encounters![id] = site;
      report('Discovered ' + encounterTitle(site) + '. Respond next turn from this hex.', 'encounter');
    } else if (e.stage === 'site' && (response === 'choose' || response === 'say')) {
      const site = SITES[e.index]!;
      const sideKey: Side = side === 'free' ? 'free' : side === 'dark' ? 'dark' : 'neutral';
      let kind: SiteOutcome;
      let said: string;
      if (response === 'say') {
        said = `said "${e.word ?? ''}"`;
        kind = (site.word && normalize(site.word.answer) === normalize(e.word ?? '') ? site.word.outcome : 'injure') as SiteOutcome;
      } else {
        const opt = site.options[e.option ?? -1] ?? site.options.at(-1)!;
        said = `chose to ${opt.label}`;
        kind = opt[sideKey] as SiteOutcome;
      }
      const out = siteOutcome(ctx, c, e, kind);
      report(`${site.title}: ${said}; ${out.text}.`, kind === 'artifact' && out.reward ? 'artifact' : undefined, !!out.failed, !!out.reward);
    } else if (e.stage === 'riddle' && response === 'answer') {
      const puzzle = catalog.riddles[e.index]!;
      const solved = ai ? rng.chance(r.botSolveChance) : puzzle.answers.some(a => normalize(a) === normalize(e.answer ?? ''));
      report(solved ? 'Riddle solved, ' + claimArtifact(ctx, c, e) : 'The answer was wrong. The vault sealed itself; search again with Find Artifact.', solved ? 'artifact' : undefined, !solved);
    } else if (e.stage === 'guardian' && response === 'fight') {
      const p = guardianChance(c, ctx.rules, state);
      if (rng.chance(p)) report('The spirit was driven off (' + p + '%), ' + claimArtifact(ctx, c, e), 'artifact');
      else harm('The guardian spirit');
    } else if (e.stage === 'dragon' && (response === 'recruit' || response === 'offer')) {
      const name = encounterTitle(e);
      const offer = response === 'offer';
      if (offer && nation.gold < r.dragonOfferGold) {
        report('We offered ' + name + ' ' + r.dragonOfferGold + ' gold, but the treasury holds only ' + nation.gold + '. Nothing was paid and the dragon stayed where it was.', undefined, true);
        continue;
      }
      if (offer) nation.gold -= r.dragonOfferGold;
      if (dragonRefuses()) report(name + (offer ? ' took our ' + r.dragonOfferGold + ' gold and' : '') + ' refused to serve your allegiance.', undefined, true);
      else if (rng.chance(dragonChance(state, c, e, response, ctx.rules))) joinDragon();
      else harm(name + (offer ? ' took our ' + r.dragonOfferGold + ' gold, would not join us and' : ' despised your meekness, would not join us and'));
    } else if (e.stage === 'dragon' && response === 'fight') {
      const name = encounterTitle(e);
      if (rng.chance(dragonChance(state, c, e, response, ctx.rules))) {
        nation.gold += r.treasure * 4;
        report('Drove off ' + name + ' and took ' + r.treasure * 4 + ' gold from its hoard.', undefined, false, true);
      } else harm(name);
    } else if (e.stage === 'dragon' && side === 'free') harm('Fleeing from ' + encounterTitle(e) + ',');
    else report('Withdrew from ' + encounterTitle(e) + '.');
  }
}

const origins = 'encounters.origins';

/** What makes an encounter unique in the world: its site (a trail leads to its site), dragon or artifact vault. */
function encounterKey(e: Encounter): string {
  if (e.stage === 'dragon') return 'dragon:' + e.index;
  if (e.stage === 'riddle' || e.stage === 'guardian') return 'vault:' + (e.artifactId ?? e.index);
  return 'site:' + e.index;
}
function discover(ctx: TurnContext) {
  const { state, rng } = ctx;
  const year = campaigns[state.scenarioId];
  const r = ctx.rules.encounters;
  if (!year || state.gameOver) return;
  const start = ctx.scratch[origins] as Record<string, string>;
  const occupied = new Set(Object.values(state.armies).map(a => a.dragon?.name));
  const pending = state.encounters ??= {};
  const vault = (hex: string): Artifact | undefined => Object.values(state.artifacts).find(a => a.hidden && a.guard && a.location.kind === 'hex' && a.location.hex === hex);
  for (const [id, e] of Object.entries(pending)) {
    const here = responders(state, id, e);
    if (!here.length) {
      delete pending[id];
      ctx.report(id, { category: 'event', hexes: [e.hex], text: 'Lost the trail at ' + hexLabel(e.hex) + '.' });
    } else if (!here.some(c => c.id === e.characterId)) e.characterId = here[0]!.id;
  }
  const travellers = Object.values(state.characters).filter(c => start[c.id] && start[c.id] !== c.hex &&
    isCharacterFree(c) && !state.nations[c.nationId]?.eliminated);
  for (const c of rng.shuffle(travellers)) {
    const id = c.nationId, hex = c.hex;
    const army = c.armyId && state.armies[c.armyId];
    // A first notice (trail, army event) is not yet a find worth telling allies about.
    const report = (text: string) => ctx.report(id, { category: 'event', characterId: c.id, hexes: [hex], text: c.name + ' at ' + hexLabel(hex) + ': ' + text });
    if (army) {
      if (army.commanderId !== c.id || !rng.chance(r.armyChance)) continue;
      const event = rng.pick(catalog.army.filter(a => a.years.includes(year)));
      let result: string;
      if (event.effect === 'supply') {
        army.food += r.food;
        result = '+' + r.food + ' food';
      } else if (event.effect === 'scout') {
        scout(ctx, c);
        result = 'nearby lands scouted';
      } else {
        army.morale = Math.max(0, Math.min(100, army.morale + (event.effect === 'fear' ? -r.morale : r.morale)));
        result = 'morale now ' + army.morale;
      }
      report(event.title + ' encountered by ' + army.name + ' (' + result + ').');
      continue;
    }
    const terrain = state.hexes[hex]!.terrain;
    if (pending[id] || isWater(terrain) || !rng.chance(r.characterChance)) continue;
    // Each encounter happens to one character at a time, world-wide.
    const busy = new Set(Object.values(pending).map(encounterKey));
    const dragons = catalog.dragons.filter((d, i) => d.years.includes(year) && !occupied.has(d.name) && !busy.has('dragon:' + i));
    const label = hexLabel(hex);
    const open = SITES.filter((x, i) => x.years.includes(year) && !busy.has('site:' + i));
    // a site tied to this very hex comes first; others wait in their kind of land
    const fixed = open.filter((x) => x.hexes?.includes(label));
    const sites = fixed.length ? fixed : open.filter((x) => !x.hexes?.length && (!x.terrains || x.terrains.includes(terrain)));
    const event: Encounter = { stage: 'site', index: 0, characterId: c.id, hex };
    if (['mountains','hills','wasteland'].includes(terrain) && dragons.length && rng.chance(r.dragonChance)) {
      const dragon = rng.pick(dragons);
      occupied.add(dragon.name);
      event.stage = 'dragon';
      event.index = catalog.dragons.indexOf(dragon);
    } else if (vault(hex) && !busy.has('vault:' + vault(hex)!.id) && rng.chance(r.riddleChance)) {
      // a traveller stumbles on the guarded hiding place of a secreted artifact
      const a = vault(hex)!;
      event.stage = a.guard === 'spirit' ? 'guardian' : 'riddle';
      event.index = event.stage === 'riddle' ? rng.int(0, catalog.riddles.length - 1) : 0;
      event.artifactId = a.id;
    } else if (sites.length) {
      event.index = SITES.indexOf(rng.pick(sites));
    } else continue;
    pending[id] = event;
    ctx.report(id, { category: 'event', characterId: c.id, hexes: [hex],
      text: c.name + ' at ' + hexLabel(hex) + ': ' + encounterTitle(event) + '. Respond next turn or withdraw.',
      data: { sceneStage: event.stage, sceneTitle: encounterTitle(event) } });
  }
}

const RESPONSES = ['investigate', 'fight', 'look', 'answer', 'recruit', 'offer', 'flee', 'choose', 'say'] as const;

/** The reply to a pending encounter is an order: it takes one of the responder's order slots. */
const respondEncounter: OrderDefinition = {
  code: 'respond_encounter',
  phase: 'admin',
  priority: -50,
  name: 'Investigate Encounter',
  description: 'Automatic. Respond to the encounter waiting in this hex: pick a choice, say a word, answer a riddle, deal with a dragon, or flee. Without this order the party withdraws.',
  params: [
    { name: 'response', type: 'enum', values: RESPONSES, label: 'Response' },
    { name: 'answer', type: 'string', optional: true, label: 'Answer' },
    { name: 'option', type: 'number', integer: true, min: 0, optional: true, label: 'Choice' },
    { name: 'word', type: 'string', optional: true, label: 'Word' },
    { name: 'armyId', type: 'armyId', optional: true, owner: 'own', label: 'Army for the dragon' },
  ],
  validate(ctx, order) {
    const e = ctx.state.encounters?.[ctx.nationId];
    if (!e) return ['no encounter awaits our response'];
    if (!responders(ctx.state, ctx.nationId, e).some((ch) => ch.id === ctx.character.id)) return [`${ctx.character.name} is not at the encounter (${hexLabel(e.hex)})`];
    if (order.params.response === 'answer' && !String(order.params.answer ?? '').trim()) return ['give an answer to the riddle'];
    if (order.params.response === 'choose' && (e.stage !== 'site' || !SITES[e.index]?.options[Number(order.params.option)])) return ['pick one of the choices'];
    if (order.params.response === 'say' && (e.stage !== 'site' || !SITES[e.index]?.word || !String(order.params.word ?? '').trim())) return ['pick the word to say'];
    if (e.stage === 'dragon' && order.params.response === 'offer' && ctx.state.nations[ctx.nationId]!.gold < ctx.rules.encounters.dragonOfferGold) return [`the offer needs ${ctx.rules.encounters.dragonOfferGold} gold, the treasury has ${ctx.state.nations[ctx.nationId]!.gold}`];
    return [];
  },
  execute(ctx, order) {
    const e = ctx.state.encounters![ctx.nationId]!;
    e.characterId = ctx.character.id;
    e.response = order.params.response as Encounter['response'];
    const answer = String(order.params.answer ?? '').trim();
    if (answer) e.answer = answer; else delete e.answer;
    if (typeof order.params.option === 'number') e.option = order.params.option; else delete e.option;
    const word = String(order.params.word ?? '').trim();
    if (word) e.word = word; else delete e.word;
    if (typeof order.params.armyId === 'string' && order.params.armyId) e.armyId = order.params.armyId; else delete e.armyId;
    return { success: true, text: `${ctx.character.name} at ${hexLabel(e.hex)}: ${encounterReplyText(ctx.state, e, order.params, ctx.rules)} (see the encounter report).`, charge: false, hexes: [e.hex] };
  },
};

export const encounterModule: EngineModule = {
  id: 'encounters',
  orders: [respondEncounter],
  phaseHandlers: [
    // after the admin orders, so an Investigate Encounter order has set the response
    { id: 'encounters.respond', phase: 'admin', stage: 'after', run: resolveResponses },
    { id: 'encounters.origin', phase: 'movement', stage: 'before', run(ctx) {
      if (campaigns[ctx.state.scenarioId]) ctx.scratch[origins] = Object.fromEntries(Object.values(ctx.state.characters).map(c => [c.id, c.hex]));
    } },
    { id: 'encounters.expire', phase: 'ranks', stage: 'after', priority: 50, run(ctx) {
      for (const a of Object.values(ctx.state.armies)) if (a.dragon && a.dragon.throughTurn <= ctx.turn) {
        ctx.report(a.nationId, { category: 'event', text: a.dragon.name + ' left ' + a.name + '.' });
        delete a.dragon;
      }
    } },
    { id: 'encounters.discover', phase: 'ranks', stage: 'after', priority: 80, run: discover },
  ],
};
