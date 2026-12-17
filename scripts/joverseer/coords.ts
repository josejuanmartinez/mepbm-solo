/**
 * Joverseer hex numbering -> our internal hex ids, and hex-side -> edge mapping.
 *
 * Joverseer (from its source: HexReader, MapPanel.getHexLocation, HexSideEnum):
 *  - Hex number `no` = column * 100 + row (XXYY), both 1-based on the standard map.
 *  - POINTY-TOP hexes in horizontal rows. Rows with an ODD absolute row number are
 *    unshifted, rows with an EVEN row number are shifted half a hex to the RIGHT.
 *  - Hex sides 1..6 = TopRight, Right, BottomRight, BottomLeft, Left, TopLeft.
 *
 * Ours (src/engine/hex.ts) uses exactly the same layout (pointy-top, odd-r with
 * 0-based rows), so the mapping is direct, with no rotation:
 *   our id   = "(XX - 1),(YY - 1)"   so hexLabel(id) === the Joverseer number
 *   our edge = side - 1              (0=NE,1=E,2=SE,3=SW,4=W,5=NW)
 * The grid always starts at 0101: width = max XX, height = max YY. Cells the
 * source does not list (e.g. when its numbering starts above 01) become sea.
 */
import { hexId, parseHexId } from '../../src/engine/hex';
import type { HexEdge, HexId } from '../../src/engine/types';

export interface JoverseerHexNo {
  col: number;
  row: number;
}

export function splitHexNo(no: number): JoverseerHexNo {
  return { col: Math.floor(no / 100), row: no % 100 };
}

/** Joverseer hex number -> our id, or null for numbers with XX or YY of 0. */
export function hexNoToId(no: number): HexId | null {
  const { col, row } = splitHexNo(no);
  if (!Number.isInteger(no) || col < 1 || row < 1) return null;
  return hexId(col - 1, row - 1);
}

/** Our id -> Joverseer hex number (inverse of hexNoToId). */
export function idToHexNo(id: HexId): number {
  const { col, row } = parseHexId(id);
  return (col + 1) * 100 + (row + 1);
}

/** Map extent from the source hex numbers. */
export interface MapExtent {
  width: number;
  height: number;
}

export function mapExtent(hexNos: Iterable<number>): MapExtent {
  let maxCol = 0, maxRow = 0, any = false;
  for (const no of hexNos) {
    const { col, row } = splitHexNo(no);
    if (col < 1 || row < 1) continue;
    any = true;
    maxCol = Math.max(maxCol, col);
    maxRow = Math.max(maxRow, row);
  }
  if (!any) throw new Error('terrain file has no hexes');
  return { width: maxCol, height: maxRow };
}

/** Joverseer hex side (1..6) -> our edge index on the same hex, or null for unknown sides. */
export function sideToEdge(side: number): HexEdge | null {
  if (!Number.isInteger(side) || side < 1 || side > 6) return null;
  return (side - 1) as HexEdge;
}

export const SIDE_NAMES: Readonly<Record<number, string>> = {
  1: 'TopRight', 2: 'Right', 3: 'BottomRight', 4: 'BottomLeft', 5: 'Left', 6: 'TopLeft',
};

/**
 * Joverseer's own neighbour rule (pointy-top, even absolute rows shifted right),
 * implemented independently from hex.ts so tests can cross-check them.
 */
export function joverseerNeighbor(no: number, side: number): number {
  const { col, row } = splitHexNo(no);
  const shifted = row % 2 === 0;
  switch (side) {
    case 1: return (shifted ? col + 1 : col) * 100 + (row - 1); // TopRight
    case 2: return (col + 1) * 100 + row; // Right
    case 3: return (shifted ? col + 1 : col) * 100 + (row + 1); // BottomRight
    case 4: return (shifted ? col : col - 1) * 100 + (row + 1); // BottomLeft
    case 5: return (col - 1) * 100 + row; // Left
    case 6: return (shifted ? col : col - 1) * 100 + (row - 1); // TopLeft
    default: throw new Error(`bad side ${side}`);
  }
}
