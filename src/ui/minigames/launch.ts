/** Where the minigames meet the orders: which order offers which game, and the games played as the turn ends. */
import { duelValue } from '../../engine/combat';
import { spellDifficulty } from '../../engine/effects';
import { featKey, featOf, type FeatKind } from '../../engine/minigames';
import { attackArmyTargets } from '../../engine/orders/combat';
import { commandedArmy } from '../../engine/army';
import { pcAt } from '../../engine/state';
import type { Character, GameState, Order } from '../../engine/types';
import type { GameUi } from '../context';
import { icon, type IconName } from '../icons';
import { canAct, type SummaryRow } from '../logic/orders';
import { h } from '../panels/dom';
import { playGame, type Game } from './arena';
import { battleGame } from './battle';
import { digGame } from './dig';
import { duelGame } from './duel';
import { runeGame } from './runes';

interface Offer { kind: FeatKind; target: string; name: string; glyph: IconName; unit: string; game: () => Game }

function offerFor(ui: GameUi, c: Character, order: Order): Offer | null {
  const { state, rules } = ui, max = rules.minigames;
  const param = (k: string) => String(order.params[k] ?? '');
  switch (order.code) {
    case 'attack_army': case 'attack_pc': case 'destroy_pc': {
      const army = commandedArmy(state, c);
      if (!army || army.commanderId !== c.id) return null;
      const foe = order.code === 'attack_army' ? attackArmyTargets(ui, army, param('nationId'))[0] : undefined;
      const seen = foe && state.armySizes?.[state.playerNationId]?.[foe.id];
      return { kind: 'battle', target: '', name: 'Read the Line', glyph: 'swords', unit: '% strength',
        game: () => battleGame(state, foe?.nationId ?? pcAt(state, army.hex)?.nationId ?? null, !!seen && seen.turn >= state.turn - 1, max.battle) };
    }
    case 'challenge': {
      const foe = state.characters[param('characterId')];
      return foe ? { kind: 'duel', target: foe.id, name: 'Strike, Parry, Feint', glyph: 'challenge', unit: '% duel strength',
        game: () => duelGame(state, c, foe, duelValue(state, c, rules), duelValue(state, foe, rules), max.duel) } : null;
    }
    case 'research_spell': {
      const spell = state.spells[param('spellId')];
      return spell ? { kind: 'research', target: spell.id, name: 'Rune Weaving', glyph: 'mage', unit: '% chance',
        game: () => runeGame(spell.name, spellDifficulty(spell), max.research) } : null;
    }
    case 'find_artifact':
      return { kind: 'find', target: '', name: 'Hot and Cold', glyph: 'chest', unit: '% chance', game: () => digGame(c.ranks.mage, max.find) };
    default: return null;
  }
}

/** Store a result; the order cards read it from there. */
export function keepFeat(state: GameState, key: string, score: number): void {
  (state.feats ??= {})[key] = score;
}

/** One line on an order's card: which minigame comes after End Turn. Null when the order has none. */
export function minigameNote(ui: GameUi, c: Character, order: Order): HTMLElement | null {
  const offer = offerFor(ui, c, order);
  if (!offer) return null;
  const el = h('div', 'mg-tile-note', icon(offer.glyph, 'sm'), h('span', '', 'After End Turn: ' + offer.name), h('b', '', `+${ui.rules.minigames[offer.kind]}%`));
  el.title = `A short game before this order is carried out: up to +${ui.rules.minigames[offer.kind]}${offer.unit}.\nYou can skip it: losing or skipping costs nothing.`;
  return el;
}

export interface TurnGame { key: string; who: string; order: string; game: () => Game }

/** The games this turn's valid orders bring, one per bonus, without those already played. */
export function turnGames(ui: GameUi, rows: readonly SummaryRow[]): TurnGame[] {
  const list = new Map<string, TurnGame>();
  for (const { character: c, orders } of rows) {
    if (!canAct(c)) continue;
    for (const { order, name, errors } of orders) {
      const offer = errors.length ? null : offerFor(ui, c, order);
      if (!offer) continue;
      const key = featKey(offer.kind, c.id, offer.target);
      if (featOf(ui.state, key) === undefined && !list.has(key)) list.set(key, { key, who: c.name, order: name, game: offer.game });
    }
  }
  return [...list.values()];
}

/** Play them one by one, after the orders are sealed and before the turn is resolved. */
export async function playTurnGames(ui: GameUi, rows: readonly SummaryRow[]): Promise<void> {
  const { state } = ui, games = turnGames(ui, rows), seed = `${state.scenarioId}|${state.rngState}|`;
  let skipAll = false;
  for (const [i, g] of games.entries()) {
    const score = await playGame(g.game(), seed + g.key, { who: g.who, order: g.order, step: i + 1, of: games.length, skipAll: () => { skipAll = true; } });
    if (score !== null) keepFeat(state, g.key, score);
    if (skipAll) return;
  }
}
