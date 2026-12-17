/** Shared handle the game-screen panels use to read state and trigger actions. */
import type { OrderRegistry } from '../engine/orders';
import type { HexSet } from '../engine/state';
import type { CharacterId, GameState, HexId, Order, RulesConfig } from '../engine/types';
import type { MapView } from './map';

export interface GameUi {
  readonly state: GameState;
  readonly map: MapView;
  readonly rules: RulesConfig;
  readonly registry: OrderRegistry;
  /** Hexes the player currently sees. */
  visible(): HexSet;
  selectedCharacterId(): CharacterId | null;
  /** Select a character (opens its order editor); `centre` moves the map to it. */
  selectCharacter(id: CharacterId | null, centre?: boolean): void;
  /** Show a hex in the info panel; `centre` moves the map there. */
  showHex(hex: HexId, centre?: boolean): void;
  /** Replace the player's pending orders (updates dependent views). */
  setPendingOrders(orders: Order[]): void;
}
