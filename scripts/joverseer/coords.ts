/**
 * Joverseer hex numbering -> our internal hex ids, and hex-side -> edge mapping.
 *
 * Joverseer (from its source: HexReader, MapPanel.getHexLocation, HexSideEnum):
 *  - Hex number `no` = column * 100 + row (XXYY), both 1-based on the standard map.
 *  - POINTY-TOP hexes in horizontal rows. Rows with an ODD absolute row number are
 *    unshifted, rows with an EVEN row number are shifted half a hex to the RIGHT.
 *  - Hex sides 1..6 = TopRight, Right, BottomRight, BottomLeft, Left, TopLeft.
 *
 * Ours (src/engine/hex.ts): FLAT-TOP hexes, odd-q (odd columns sit half a hex
 * lower), ids "col,row" 0-based, edges 0=N,1=NE,2=SE,3=S,4=SW,5=NW.
 *
 * A pointy-top grid cannot be laid onto a flat-top grid without turning it, so
 * the importer ROTATES THE MAP 90 DEGREES CLOCKWISE (the only kind of transform
 * that keeps every adjacency, river and road intact without mirroring):
 *
 *   r0 = row - rowBase          (rowBase = minRow if minRow is odd, else minRow - 1)
 *   c0 = column - minCol
 *   ourCol = K - r0             (K = rowSpan - 1, rounded UP to an even number)
 *   ourRow = c0
 *
 * So Joverseer's north edge becomes our east edge and its west edge our top edge.
 * K is even so that "Joverseer row shifted right" == "our column shifted down".
 * When the row span is even, one extra all-sea column is added at our column 0.
 * Edge mapping (ourEdge = (side + 1) % 6):
 *   TopRight(1)->SE(2), Right(2)->S(3), BottomRight(3)->SW(4),
 *   BottomLeft(4)->NW(5), Left(5)->N(0), TopLeft(6)->NE(1)
 */
import { hexId } from '../../src/engine/hex';
import type { HexEdge, HexId } from '../../src/engine/types';

export interface JoverseerHexNo {
  col: number;
  row: number;
}

export function splitHexNo(no: number): JoverseerHexNo {
  return { col: Math.floor(no / 100), row: no % 100 };
}

/** Coordinate transform for one map, built from the extent of its hexes. */
export interface HexTransform {
  minCol: number;
  maxCol: number;
  rowBase: number;
  /** Largest r0 mapped (even). ourCol = k - r0. */
  k: number;
  width: number;
  height: number;
  toId(no: number): HexId | null;
  /** Inverse, for tests and messages. */
  toHexNo(id: HexId): number | null;
}

export function buildTransform(hexNos: Iterable<number>): HexTransform {
  let minCol = Infinity, maxCol = -Infinity, minRow = Infinity, maxRow = -Infinity;
  for (const no of hexNos) {
    const { col, row } = splitHexNo(no);
    minCol = Math.min(minCol, col);
    maxCol = Math.max(maxCol, col);
    minRow = Math.min(minRow, row);
    maxRow = Math.max(maxRow, row);
  }
  if (!Number.isFinite(minCol)) throw new Error('terrain file has no hexes');
  const rowBase = minRow % 2 === 1 ? minRow : minRow - 1;
  let k = maxRow - rowBase;
  if (k % 2 === 1) k += 1;
  const width = k + 1;
  const height = maxCol - minCol + 1;
  return {
    minCol, maxCol, rowBase, k, width, height,
    toId(no) {
      const { col, row } = splitHexNo(no);
      const r0 = row - rowBase;
      const c0 = col - minCol;
      const x = k - r0;
      if (r0 < 0 || x < 0 || c0 < 0 || c0 >= height) return null;
      return hexId(x, c0);
    },
    toHexNo(id) {
      const [xs, ys] = id.split(',');
      const x = Number(xs), y = Number(ys);
      if (!(x >= 0 && x < width && y >= 0 && y < height)) return null;
      return (y + minCol) * 100 + (k - x + rowBase);
    },
  };
}

/** Joverseer hex side (1..6) -> our edge index on the same hex, or null for unknown sides. */
export function sideToEdge(side: number): HexEdge | null {
  if (!Number.isInteger(side) || side < 1 || side > 6) return null;
  return ((side + 1) % 6) as HexEdge;
}

export const SIDE_NAMES: Readonly<Record<number, string>> = {
  1: 'TopRight', 2: 'Right', 3: 'BottomRight', 4: 'BottomLeft', 5: 'Left', 6: 'TopLeft',
};

/**
 * Joverseer's own neighbour rule (pointy-top, even absolute rows shifted right),
 * implemented independently from the transform so tests can cross-check them.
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
