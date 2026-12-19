import { describe, expect, it } from 'vitest';
import { newGame } from '../src/engine/data';
import { effectiveRank, effectiveStealth } from '../src/engine/effects';
import { seizeArtifacts } from '../src/engine/combat';
import { RULES } from '../src/engine/rules';

describe('starting artifacts (rulebook nation tables)', () => {
  for (const sid of ['1650', '2950']) {
    it(`${sid}: artifacts start in characters' hands, none lie at capitals`, () => {
      const s = newGame(sid, 'n01', 3);
      const held = Object.values(s.artifacts).filter((a) => a.location.kind === 'character');
      expect(held.length).toBeGreaterThan(100);
      for (const a of held) {
        const loc = a.location as { characterId: string };
        expect(s.characters[loc.characterId]!.artifacts).toContain(a.id);
      }
    });
  }

  it('a held artifact boosts its bearer and the bonus leaves with it', () => {
    const s = newGame('2950', 'n01', 3);
    const holder = Object.values(s.characters).find((c) =>
      c.artifacts.some((id) => s.artifacts[id]!.effects.some((e) => e.type === 'rankBonus' && c.ranks[e.rank] > 0)))!;
    const art = s.artifacts[holder.artifacts.find((id) => s.artifacts[id]!.effects.some((e) => e.type === 'rankBonus' && holder.ranks[e.rank] > 0))!]!;
    const fx = art.effects.find((e) => e.type === 'rankBonus') as { rank: 'command' | 'agent' | 'emissary' | 'mage'; amount: number };
    const before = effectiveRank(s, holder, fx.rank);
    expect(before).toBeGreaterThanOrEqual(holder.ranks[fx.rank] + fx.amount);
    // Captured: the captor takes it, and the bonus goes too.
    const taker = Object.values(s.characters).find((c) => c.nationId !== holder.nationId && c.artifacts.length === 0)!;
    const stealth = effectiveStealth(s, taker);
    seizeArtifacts(s, holder, taker, RULES);
    expect(holder.artifacts).not.toContain(art.id);
    expect(taker.artifacts).toContain(art.id);
    expect(effectiveRank(s, holder, fx.rank)).toBe(holder.ranks[fx.rank]); // every artifact went with the capture
    expect(effectiveStealth(s, taker)).toBeGreaterThanOrEqual(stealth);
  });
});
