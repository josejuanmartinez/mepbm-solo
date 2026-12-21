/**
 * Order details as a small card: a difficulty chip, a lead sentence (what the order does) and
 * one glyph-tagged row per further fact (requirements, risks, gains, costs). Pure: the panel
 * renders it. Descriptions are written for this: one fact per sentence, difficulty first
 * ("Hard. ..."), and lines after the first newline are value rows (troop prices) kept as they are.
 */
import type { IconName } from '../icons';

export type Difficulty = 'Automatic' | 'Easy' | 'Average' | 'Hard' | 'Very hard' | 'Varies';
export interface DetailPoint { glyph: IconName; text: string }
export interface OrderDetail { difficulty?: Difficulty; lead: string; points: DetailPoint[]; rows: string[] }

const DIFFICULTY = /^(Automatic|Easy|Average|Hard|Very hard|Varies)\.\s*/;
const RANK_WORD = /\b(command|agent|emissary|mage)\b/i;

/** First matching rule names the row's glyph. Ranks use the rank the sentence mentions. */
const RULES: [RegExp, IconName | 'rank'][] = [
  [/\bvictory\b/i, 'crown'],
  [/\b(killed|kill|wounded|die|dies|drown|storms?|piracy|beware|overrun|overruns|is lost|are lost)\b/i, 'skull'],
  [/\b(fails?|blocks?|cannot|no longer)\b|^(not|neither|only|without this order)\b/i, 'fail'],
  [/\b(holds off|protects|defence|guards?)\b/i, 'shield'],
  [/\b(duel|single combat)\b/i, 'challenge'],
  [/\bhealth\b/i, 'heart'],
  [/\b(rank|ranks|teaches|proficiency)\b|\bgains?\b[^.]*\b(command|agent|emissary|mage)\b/i, 'rank'],
  [/\b(commands?|commanders?)\b/i, 'command'],
  [/\b(harder|easier|at random)\b/i, 'challenge'],
  [/\b(assault|garrison|captures|battle)\b/i, 'swords'],
  [/\b(hostages?|prison|captives?|captured?|captor|escape|set loose|holds up to)\b/i, 'chains'],
  [/\b(gold|costs?|paid|fee|upkeep|treasury)\b/i, 'gold'],
  [/\bloyalty\b/i, 'loyalty'],
  [/\bmorale\b/i, 'flag'],
  [/\bfood\b/i, 'food'],
  [/\b(ships?|warships|transports|docks|sails?|navy|shore)\b/i, 'anchor'],
  [/\bartifacts?\b/i, 'chest'],
  [/\b(hidden|hide|stealth|evade|secreted|unseen)\b/i, 'stealth'],
  [/\b(see|sees|reveal|reveals|scout|learn|visible)\b/i, 'eye'],
  [/\bterrain\b/i, 'tPlains'],
  [/\b(fortifications?|forts?|highest level)\b/i, 'castle'],
  [/\b(bridges?|river|roads?|hexes|movement points|moves?|travel|halts?|stops?|leaves?|withdraws)\b/i, 'boot'],
  [/\b(spells?|cast)\b/i, 'mage'],
  [/\b(troops?|armies|army)\b/i, 'army'],
  [/\b(market|caravans?|stock|stores)\b/i, 'chest'],
  [/\b(success|chance|hard|helps?)\b/i, 'challenge'],
  [/\b(sides?|alliance|allies|ally|approve|relations?|levels?|neutrals?)\b/i, 'shield'],
  [/\b(population cent(?:re|er)s?|PCs?|settlements?|camp|capital)\b/i, 'town'],
  [/\b(character|characters|companions?|company)\b/i, 'figure'],
  [/\bfalse\b/i, 'help'],
];

export function pointGlyph(text: string): IconName {
  for (const [re, glyph] of RULES) {
    if (!re.test(text)) continue;
    if (glyph !== 'rank') return glyph;
    const w = RANK_WORD.exec(text)?.[1]?.toLowerCase();
    return (w as IconName | undefined) ?? 'xp';
  }
  return 'dot';
}

/** Sentences, and clauses after a semicolon, each starting with a capital. */
export function sentences(prose: string): string[] {
  return prose.split(/(?<=[.!?])\s+(?=[A-Z0-9(])|;\s+/)
    .map((s) => s.trim()).filter(Boolean)
    .map((s) => s[0]!.toUpperCase() + s.slice(1))
    .map((s) => (/[.!?)]$/.test(s) ? s : s + '.'));
}

export function orderDetail(text: string): OrderDetail {
  const [first = '', ...rows] = text.split('\n');
  let prose = first.trim();
  const d = DIFFICULTY.exec(prose);
  if (d) prose = prose.slice(d[0].length);
  const [lead = '', ...rest] = sentences(prose);
  return {
    ...(d ? { difficulty: d[1] as Difficulty } : {}),
    lead,
    points: rest.map((t) => ({ glyph: pointGlyph(t), text: t })),
    rows: rows.filter((r) => r.trim()),
  };
}
