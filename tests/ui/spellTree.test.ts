import { describe, expect, it } from 'vitest';
import { newGame } from '../../src/engine/data';
import { RULES } from '../../src/engine/rules';
import { paramCandidates, type CandidateContext } from '../../src/ui/logic/orders';
import type { Character, GameState } from '../../src/engine/types';

function tree(s: GameState, me: Character, rules = RULES) {
  const ctx: CandidateContext = { state: s, nationId: me.nationId, character: me, visible: new Set(), orderCode: 'research_spell', rules } as never;
  return paramCandidates(ctx, { name: 'spellId', type: 'spellId' })!.filter((c) => c.group === 'Spirit Mastery');
}

describe('research spell tree', () => {
  const setup = () => {
    const s = newGame('2950', 'n01', 3);
    const me = Object.values(s.characters).find((c) => c.nationId === 'n01')!;
    me.ranks.mage = 40;
    me.spells = ['js502'];
    me.artifacts = [];
    return { s, me };
  };

  it('one known lost spell does not open its list; the reason names the unlocking artifacts', () => {
    const { s, me } = setup();
    const t = tree(s, me);
    expect(t.map((c) => [c.value, c.depth])).toEqual([['js502', 0], ['js504', 1], ['js506', 2]]);
    expect(t[0]!.context).toBeTruthy();
    expect(t[1]!.unavailable).toMatch(/lost spell of Spirit Mastery.*carry/);
  });

  it('an artifact with access to the list opens it, step by step', () => {
    const { s, me } = setup();
    me.artifacts = [Object.values(s.artifacts).find((a) => a.effects.some((e) => e.type === 'spellAccess' && e.list === 'Spirit Mastery'))!.id];
    const t = tree(s, me);
    expect(t[1]!.unavailable).toBeUndefined();
    expect(t[2]!.unavailable).toMatch(/learn one of these first: Sickness/);
  });
});
