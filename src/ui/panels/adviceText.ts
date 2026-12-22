/**
 * Adviser text: amounts, resources, troops, ranks and nations become glyph pills (appendValues),
 * and game terms carry a hover tooltip explaining them (first occurrence per text only).
 */
import { RESOURCE_KINDS, resourceName, type Fortification, type PcSize, type RulesConfig, type Terrain } from '../../engine/types';
import { icon, PC_SIZE_ICONS, type IconName } from '../icons';
import { appendValues } from './resultLine';
import { h } from './dom';

interface Term { pattern: string; tip: string; glyph?: IconName }

const TERRAINS: [Terrain, IconName, string][] = [
  ['plains','tPlains','Plains'], ['forest','tForest','Forest'], ['hills','tHills','Hills'], ['mountains','tMountains','Mountains'],
  ['swamp','tSwamp','Swamp'], ['desert','tDesert','Desert'], ['wasteland','tWaste','Wasteland'], ['coast','tCoast','Coast'],
  ['coastalWaters','tCoastal','Coastal waters'], ['sea','tSea','Sea'],
];
const SIZES: [PcSize, IconName, string][] = (['camp','village','town','major_town','city'] as const).map((s) => [s, PC_SIZE_ICONS[s], s === 'major_town' ? 'Major town' : s[0]!.toUpperCase() + s.slice(1)]);
const FORTS: [Exclude<Fortification,'none'>, IconName, string][] = [['tower','tower','Tower'], ['fort','fort','Fort'], ['castle','castle','Castle'], ['keep','keep','Keep'], ['citadel','citadel','Citadel']];

/** Game terms: a glyph, and a tooltip (first line = heading). Numbers come from the rules. */
function terms(rules: RulesConfig): Term[] {
  const n = rules.limits.ordersPerCharacter, champ = rules.limits.championOrdersPerCharacter;
  const mv = rules.movement;
  // Water: armies need transports (they sail as a navy); characters cross it freely (order 810
  // measures distance between land hexes), they just cannot stop on it.
  const armyCost = (t: Terrain) => mv.armyCost[t] ?? 'ships';
  const terrainLines = TERRAINS.map(([t, g, name]) => `{:${g}} ${name}: {:army} ${armyCost(t)} \u00b7 {:figure} 1`).join('\n');
  const sizeTip = (size: PcSize, name: string) => `${name}\n${rules.production.goldBySize[size]} gold a turn at normal taxes. Recruits up to ${rules.troops.recruitsBySize[size]} troops a turn, of any type. Makes ${rules.production.percentBySize[size]}% of the goods its land can yield.`;
  const fortTip = (f: Exclude<Fortification,'none'>, name: string) => `${name}\nFortification: defence ${rules.combat.fortification[f]}, upkeep ${rules.economy.fortificationUpkeep[f]} gold a turn. Harder for enemy agents and emissaries to work against.`;
  const sizes = SIZES.map(([s, g, name]) => `{:${g}} ${name}: ${rules.production.goldBySize[s]} gold`).join('\n');
  const forts = FORTS.map(([f, g, name]) => `{:${g}} ${name}: defence ${rules.combat.fortification[f]}, upkeep ${rules.economy.fortificationUpkeep[f]} gold`).join('\n');
  const goods = RESOURCE_KINDS.map((k) => resourceName(k)).join(', ');
  return [
    { pattern: 'population cent(?:re|er)s?|PCs?', glyph: 'town', tip: `Population centre (PC)\nA settlement. It pays taxes, produces and stores goods, and recruits troops. Five sizes:\n${sizes}` },
    ...SIZES.map(([s, g, name]): Term => ({ pattern: s === 'city' ? 'cit(?:y|ies)' : name.toLowerCase().replace(' ', '\\s') + 's?', glyph: g, tip: sizeTip(s, name) })),
    { pattern: 'fortifications?', glyph: 'castle', tip: `Fortifications\nHelp a PC's defenders in battle and cost upkeep. Five levels:\n${forts}` },
    ...FORTS.filter(([f]) => f !== 'keep').map(([f, g, name]): Term => ({ pattern: f + 's?', glyph: g, tip: fortTip(f, name) })),
    { pattern: 'docks|ports?|harbou?rs?', glyph: 'anchor', tip: `Docks\nLet a PC build and harbour ships.\n{:anchor} Port: builds up to ${rules.command.maxShipsByDocks.port} ships a turn, upkeep ${rules.economy.docksUpkeep.port} gold\n{:anchor} Harbor: builds up to ${rules.command.maxShipsByDocks.harbor} ships a turn, upkeep ${rules.economy.docksUpkeep.harbor} gold` },
    { pattern: 'terrain', glyph: 'tPlains', tip: `Terrain\nSets movement cost and what a PC produces. Roads halve the cost; crossing a river adds ${mv.riverCrossingCost}.\n{:boot} Points per hex: {:army} army \u00b7 {:figure} character\n${terrainLines}\n{:anchor} On water an army needs enough transports and sails as a navy (${mv.navyPoints} points). Characters cross water but cannot stop on it.` },
    { pattern: 'mov(?:e|es|ing|ement)|travel(?:s|ling)?', glyph: 'boot', tip: `Movement\n{:figure} Characters: up to ${mv.characterPoints} hexes a turn, whatever the terrain, across water too; they start and stop on land. They cannot force march.\n{:army} Armies: ${mv.armyPoints} points a turn; terrain sets the cost of each hex.\n{:anchor} Navies (armies with enough transports): ${mv.navyPoints} points on water.\n{:boot} Forced march (armies only): ${mv.forcedMarchPoints} points, but up to ${mv.forcedMarchMoraleLoss} morale lost and extra food eaten.` },
    { pattern: 'goods', glyph: 'chest', tip: `Goods\nProduced by your PCs and kept in their stores: ${goods}. Sell them to the caravans for gold, or use them to recruit and equip troops.` },
    { pattern: 'caravans?', glyph: 'chest', tip: 'Caravans\nThe market. Sell goods for gold or buy what you need. Each sale lowers the price; each purchase raises it.' },
    { pattern: 'upkeep', glyph: 'gold', tip: 'Upkeep\nGold paid every turn for characters, troops, fortifications and docks. It is usually more than tax income: selling goods covers the rest.' },
    { pattern: 'tax(?:es)?', glyph: 'taxes', tip: `Taxes\nSet at the capital (normally ${rules.production.defaultTaxRate}%). Higher taxes bring more gold but lower loyalty in every PC. Gold mines (mountains up to ${rules.production.goldMine.mountains ?? 0}, hills up to ${rules.production.goldMine.hills ?? 0} a turn per PC) do not depend on taxes or size, only on the season.` },
    { pattern: 'bankrupt(?:cy)?', glyph: 'skull', tip: 'Bankruptcy\nOut of gold: nothing is paid, loyalty and morale drain away and troops desert.' },
    { pattern: 'reserves?', glyph: 'chest', tip: `Reserve\nGold kept back for ${rules.ai.reserveTurns} turns of deficit plus ${rules.ai.minReserveGold}, so a bad turn never bankrupts you.` },
    { pattern: 'loyalty|loyal|disloyal', glyph: 'loyalty', tip: 'Loyalty\n0 to 100. High taxes and bankruptcy lower it; emissaries raise it. Rival emissaries can win disloyal PCs away.' },
    { pattern: 'morale', glyph: 'flag', tip: 'Morale\nAn army\'s will to fight. Hunger, forced marches and defeats lower it; a fed army slowly recovers.' },
    { pattern: 'champions?', glyph: 'challenge', tip: `Champion\nA character who gives ${champ} orders a turn instead of ${n}.` },
    { pattern: 'commanders?|command', glyph: 'command', tip: 'Command\nLeads armies: moves and fights them, recruits and trains troops, hires armies and sets taxes.' },
    { pattern: 'agents?', glyph: 'agent', tip: 'Agent\nWorks in the shadows: scouts, steals gold and artifacts, sabotages, kidnaps and assassinates.' },
    { pattern: 'emissar(?:y|ies)', glyph: 'emissary', tip: 'Emissary\nWorks with people: raises loyalty, sways other nations\' PCs, founds camps, improves PCs, and recruits new characters.' },
    { pattern: 'mages?|spells?', glyph: 'mage', tip: 'Mage\nStudies magic: researches and casts spells (healing, scrying, curses, battle magic and more).' },
    { pattern: 'characters?', glyph: 'figure', tip: `Characters\nYour agents in the world. Each has command, agent, emissary and mage ranks and gives ${n} orders a turn.` },
    { pattern: 'arm(?:y|ies)', glyph: 'army', tip: 'Army\nTroops led by a commander. It fights battles, besieges and takes PCs, and eats food every turn.' },
    { pattern: 'Free People', glyph: 'shield', tip: 'Free People\nOne of the two alliances. It wins when the Dark Servants are destroyed or collapse.' },
    { pattern: 'Dark Servants', glyph: 'burningEye', tip: 'Dark Servants\nOne of the two alliances. It wins when the Free People are destroyed or collapse.' },
    { pattern: 'neutrals?', glyph: 'flag', tip: 'Neutral nations\nNations that have not chosen a side. Sooner or later each one commits to an alliance.' },
    { pattern: 'alliances?', glyph: 'shield', tip: 'Alliances\nThe Free People and the Dark Servants. Allies share a victory, send letters with their plans and can trade goods.' },
    { pattern: 'capital', glyph: 'crown', tip: 'Capital\nYour seat of government: taxes, new characters and nationwide sales are ordered here.' },
    { pattern: 'hex(?:es)?', glyph: 'tPlains', tip: 'Hex\nOne map tile, named by its column and row (XXYY).' },
    { pattern: 'fog of war', glyph: 'eye', tip: 'Fog of war\nYou see only what your PCs, armies and characters see. Everything else is your last report.' },
    { pattern: 'dispatches', glyph: 'scroll', tip: 'Dispatches\nThe turn report: every order\'s result, sightings and battles.' },
    { pattern: 'orders?', glyph: 'quill', tip: `Orders\nEach character gives ${n} a turn (champions ${champ}). All nations' orders resolve together when the turn ends.` },
  ];
}

/** Interface buttons named in adviser text as `[Label]`: drawn as small copies of the real control. */
/** `target`: the real control, ringed by the tour while the text is on screen. */
const UI_PILLS: Record<string, { glyph?: IconName; look: 'btn' | 'top' | 'seal' | 'slot' | 'tab' | 'quick' | 'key'; label?: string; target?: string }> = {
  Write: { glyph: 'quill', look: 'btn', target: '.letter-write' },
  'Allied plans': { glyph: 'letter', look: 'top', target: '.hint-tray-label' },
  Autofill: { glyph: 'quill', look: 'btn', target: '.autofill' },
  'End turn': { glyph: 'hourglass', look: 'seal', label: 'END TURN', target: '.seal-btn' },
  Orders: { glyph: 'quill', look: 'top', target: '[data-tour="orders"]' },
  Report: { glyph: 'scroll', look: 'top', target: '[data-tour="report"]' },
  Roster: { glyph: 'figure', look: 'top', target: '.roster-toggle' },
  Menu: { look: 'top' },
  'Choose order': { look: 'slot', target: '.quick-orders' },
  Tab: { look: 'key', label: 'TAB', target: '.cycle-key' },
  'Shift+Tab': { look: 'key', label: 'SHIFT+TAB', target: '.cycle-prev' },
  Q: { look: 'key' }, R: { look: 'key' }, O: { look: 'key' }, Esc: { look: 'key', label: 'ESC' },
  'Ctrl+Enter': { look: 'key', label: 'CTRL+ENTER' },
  'Shortcut buttons': { glyph: 'plus', look: 'quick', target: '.quick-orders' },
  'Map layers': { glyph: 'eye', look: 'btn', target: '.atlas-btn' },
  Owners: { glyph: 'shield', look: 'btn', target: '.owners-btn' },
  Realm: { glyph: 'tower', look: 'tab' },
  Nation: { glyph: 'shield', look: 'tab', target: '.tab[data-tab="nation"]' },
  Characters: { glyph: 'figure', look: 'tab', target: '.tab[data-tab="characters"]' },
  Armies: { glyph: 'banner', look: 'tab', target: '.tab[data-tab="armies"]' },
  Intel: { glyph: 'eye', look: 'tab', target: '.tab[data-tab="intel"]' },
};

function uiPill(label: string): HTMLElement | null {
  const p = UI_PILLS[label];
  if (!p) return null;
  const el = h('span', 'ui-pill ui-pill-' + p.look, p.glyph ? icon(p.glyph, 'sm') : null, p.label ?? label);
  el.setAttribute('aria-label', label + ' button');
  if (p.target) el.dataset.target = p.target;
  return el;
}

let cache: { rules: RulesConfig; re: RegExp; tips: Term[] } | null = null;
function compiled(rules: RulesConfig) {
  if (cache?.rules !== rules) {
    const list = terms(rules);
    cache = { rules, tips: list, re: new RegExp(list.map((t) => '\\b(' + t.pattern + ')\\b').join('|'), 'gi') };
  }
  return cache;
}

/** Write adviser text into `el`: glyph pills for values, dotted terms with tooltips.
 *  Pass one `seen` set to several calls (bullets, table cells) to explain each term only once. */
export function appendAdvice(el: HTMLElement, text: string, rules: RulesConfig, seen = new Set<number>()): HTMLElement {
  if (text.includes('[')) {
    text.split(/\[([^\]]+)\]/).forEach((part, i) => {
      if (i % 2) el.append(uiPill(part) ?? '[' + part + ']');
      else if (part) appendAdvice(el, part, rules, seen);
    });
    return el;
  }
  const { re, tips } = compiled(rules);
  let at = 0;
  for (const m of text.matchAll(re)) {
    const i = m.slice(1).findIndex((g) => g !== undefined);
    if (i < 0 || seen.has(i)) continue;
    seen.add(i);
    appendValues(el, text.slice(at, m.index));
    const t = tips[i]!;
    // The term's own glyph replaces any glyph appendValues would draw for the word.
    const term = h('span', 'advice-term', t.glyph ? icon(t.glyph, 'sm') : null, m[0]);
    term.title = t.tip;
    el.append(term);
    at = m.index + m[0].length;
  }
  appendValues(el, text.slice(at));
  return el;
}

export function adviceText(tag: 'p' | 'span' | 'div' | 'li' | 'td' | 'th', cls: string, text: string, rules: RulesConfig, seen?: Set<number>): HTMLElement {
  return appendAdvice(h(tag as 'div', cls), text, rules, seen);
}

/** A table cell holding only a number (or a dash): right-aligned, never wrapped. */
const NUMERIC = /^[\d\s.,%+\-\u2212\u2014]+$/;

/** Short labels ("heavy cavalry", "emissary") stay on one line; longer text wraps. */
const SHORT = 16;

/** Column headings: plain text, or `{:icon}` glyphs (no term tooltips). */
function appendAdviceHead(el: HTMLElement, text: string): HTMLElement {
  appendValues(el, text);
  return el;
}

/** Structured adviser speech: a lead-in, bullet points, a small table and a closing line. */
export function adviceBlock(rules: RulesConfig, parts: { body?: string; points?: string[]; table?: { head: string[]; rows: string[][] }; after?: string }): HTMLElement {
  const seen = new Set<number>();
  const el = h('div', 'advice-block');
  if (parts.body) el.append(adviceText('p', '', parts.body, rules, seen));
  if (parts.points?.length) el.append(h('ul', 'advice-points', ...parts.points.map((p) => adviceText('li', '', p, rules, seen))));
  if (parts.table) {
    const t = parts.table;
    el.append(h('table', 'advice-table',
      h('thead', '', h('tr', '', ...t.head.map((c, i) => appendAdviceHead(h('th', t.rows.length && t.rows.every((r) => NUMERIC.test(r[i] ?? '')) ? 'num' : ''), c)))),
      h('tbody', '', ...t.rows.map((r) => h('tr', '', ...r.map((c) => adviceText('td', NUMERIC.test(c) ? 'num' : c.length <= SHORT ? 'key' : '', c, rules, seen)))))));
  }
  if (parts.after) el.append(adviceText('p', 'advice-after', parts.after, rules, seen));
  return el;
}
