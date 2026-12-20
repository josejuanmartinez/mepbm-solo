import { commandedArmy, troopTypesPresent } from '../../engine/army';
import { isWater, type Character, type GameState } from '../../engine/types';
import type { KnownPc } from '../map/renderer';

/** Only the character's own command can supply a standard or field encampment. */
export function characterSetting(state: GameState, c: Character, known: KnownPc | null) {
  const captive = c.status === 'captive';
  const pc = !captive && known?.live ? known : null;
  const army = !captive && c.status !== 'dead' ? commandedArmy(state,c) : undefined;
  const commands = !!army && army.hex === c.hex;
  const terrain = state.hexes[c.hex]?.terrain;
  const location = captive ? 'prison' : pc ? 'settlement' : isWater(terrain) ? 'deck' :
    commands && troopTypesPresent(army).length ? 'encampment' : 'field';
  return { location, pc, commands };
}
