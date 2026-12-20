import { expect, it } from 'vitest';
import { newGame } from '../../src/engine/data';
import { neighborOffset } from '../../src/engine/hex';
import { isWater } from '../../src/engine/types';
import { dockEdge } from '../../src/ui/map/dockEdge';

it.each(['1650','2950'] as const)('places every %s dock beside water or a river',year=>{
  const state=newGame(year,'n01',12);
  const sites=Object.values(state.pcs).filter(pc=>pc.docks!=='none');
  expect(sites.length).toBeGreaterThan(0);
  for(const pc of sites) {
    const hex=state.hexes[pc.hex]!;
    const edge=dockEdge(state,hex);
    expect(edge,pc.name).toBeDefined();
    const n=neighborOffset(hex,edge!);
    expect(isWater(state.hexes[n.col+','+n.row]?.terrain) || hex.edges[edge!]?.includes('river'),pc.name).toBe(true);
  }
});
