import { describe, expect, it } from 'vitest';
import { newGame } from '../../src/engine/data';
import { RULES } from '../../src/engine/rules';
import { isPcVisible, visibleHexes } from '../../src/engine/state';
import { tutorialSteps } from '../../src/ui/tutorial/steps';

describe.each(['1650','2950'])('tour in campaign %s', (scenario) => {
  const player = Object.values(newGame(scenario,'n01',1).nations).find(n => n.isPlayer)?.id ?? 'n01';
  const s = newGame(scenario,player,1);
  const steps = tutorialSteps(s,RULES);

  it('covers the whole game, once each', () => {
    const ids = steps.map(t => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ['welcome','map','capital','pc','pc-stats','character','orders','roster','army','alliances','neutrals','gold','caravans','intel','end-turn','victory'])
      expect(ids).toContain(id);
    expect(steps.find(t => t.id==='orders')!.title).toContain(String(RULES.limits.ordersPerCharacter));
  });

  it('points only at real, owned or known things', () => {
    const me = s.playerNationId;
    const sight = visibleHexes(s,me,RULES);
    const known: Record<string,unknown> = {...s.intel[me]};
    for (const pc of Object.values(s.pcs)) if (isPcVisible(pc,me,sight)) known[pc.hex] = pc;
    const own = (hex: string) => Object.values(s.pcs).some(p => p.nationId===me && p.hex===hex) ||
      Object.values(s.characters).some(c => c.nationId===me && c.hex===hex);
    for (const t of steps) {
      if (t.select) expect(s.characters[t.select]?.nationId).toBe(me);
      for (const hex of [t.hex,t.show,...(t.mark ?? [])].filter((x): x is string => !!x)) {
        expect(s.hexes[hex]).toBeTruthy();
        expect(own(hex) || hex in known).toBe(true);
      }
      const text = [t.body, ...(t.points ?? []), ...(t.table?.rows.flat() ?? []), t.after].filter(Boolean).join(' ');
      expect(text.length).toBeGreaterThan(20);
    }
  });
});
