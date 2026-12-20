import { neighborOffset } from '../../engine/hex';
import { isWater, type GameState, type Hex, type HexEdge } from '../../engine/types';

/** Prefer open water, then a riverbank. East and west leave the nameplate clear. */
export function dockEdge(state:GameState,hex:Hex):HexEdge | undefined {
  let bank:HexEdge | undefined;
  for (const edge of [1,4,0,5,2,3] as const) {
    const n=neighborOffset(hex,edge);
    const adjacent=state.hexes[n.col+','+n.row];
    if (isWater(adjacent?.terrain)) return edge;
    if (bank===undefined && (hex.edges[edge]?.includes('river') ||
        adjacent?.edges[((edge+3)%6) as HexEdge]?.includes('river'))) bank=edge;
  }
  return bank;
}
