/**
 * Bots-only simulation for balance tuning.
 *
 *   npm run simulate -- --scenario 1650 --turns 50 [--seed 12345] [--difficulty normal]
 *                       [--nations] [--economy]
 *
 * Every nation (the nominal player's too) is played by the bot AI. Prints the
 * starting economy of every nation (--economy), then one line per turn: orders
 * issued/failed, battles, assaults, PCs that changed hands, characters named/died,
 * insolvent nations, committed neutrals, PCs/troops per side and the time taken.
 * --nations prints a per-nation table at the end.
 * Uses the node-side scenario loader (data.ts relies on import.meta.glob, which tsx lacks).
 */
import { performance } from 'node:perf_hooks';
import { checkInvariants, nationEconomy, runSimulation } from '../src/engine/ai/simulation';
import { nationUpkeep } from '../src/engine/economy';
import { RULES } from '../src/engine/rules';
import type { GameState } from '../src/engine/types';
import { newGameNode } from './lib/scenarioLoader';

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] !== undefined ? process.argv[i + 1]! : fallback;
}
const flag = (name: string): boolean => process.argv.includes(`--${name}`);

const scenarioId = arg('scenario', '1650');
const turns = Number(arg('turns', '30'));
const seed = Number(arg('seed', '20261217'));
const difficulty = arg('difficulty', 'normal') as 'easy' | 'normal' | 'hard';

const state: GameState = newGameNode(scenarioId, 'n01', seed);
for (const n of Object.values(state.nations)) n.ai = { personality: n.ai?.personality ?? 'balanced', difficulty };

const pad = (v: unknown, w: number): string => String(v).padStart(w);

function nationTable(s: GameState): void {
  console.log('nation side      gold income upkeep (chars troops forts)  net   food pcs chars troops armies tax   VP');
  for (const id of Object.keys(s.nations).sort()) {
    const n = s.nations[id]!;
    const e = nationEconomy(s, id, RULES);
    const u = nationUpkeep(s, id, RULES);
    const side = n.alliance === 'neutral' ? `neu${n.committedAlliance ? `>${n.committedAlliance}` : ''}` : n.alliance;
    console.log(
      `${id}   ${side.padEnd(9)}${pad(e.gold, 6)} ${pad(e.income, 6)} ${pad(e.upkeep, 6)} (${pad(u.characters, 5)} ${pad(u.armies, 6)} ${pad(u.fortifications, 5)}) ${pad(e.income - e.upkeep, 5)} ${pad(e.food, 6)} ${pad(e.pcs, 3)} ${pad(e.characters, 5)} ${pad(e.troops, 6)} ${pad(e.armies, 6)} ${pad(n.taxRate, 3)} ${pad(n.victoryPoints, 4)}${n.eliminated ? ` (eliminated turn ${n.eliminatedTurn ?? '?'})` : ''}`,
    );
  }
}

console.log(`Simulating ${scenarioId}, ${turns} turns, seed ${seed}, difficulty ${difficulty}`);
if (flag('economy') || flag('nations')) {
  console.log('\nStarting economy:');
  nationTable(state);
}
console.log('\nturn orders fail battles assaults pcs+- named died insolv commit | free pcs/troops | dark pcs/troops | neutral pcs/troops | ms');
let problems = 0;
let gameOverShown = false;
const failures: Record<string, number> = {};
const res = runSimulation(state, turns, {
  rules: RULES,
  now: () => performance.now(),
  onTurn(s, t, reports) {
    if (flag('failures')) {
      for (const r of Object.values(reports)) {
        for (const e of r.entries) {
          if (e.category !== 'order' || e.success !== false) continue;
          const why = e.text.replace(/^.*? — /, '').replace(/\d+/g, '#').replace(/Character #-#|Army #-#|(Town|Village|Camp|City|Major Town) #/g, 'X').slice(0, 90);
          const key = `${e.orderCode}: ${why}`;
          failures[key] = (failures[key] ?? 0) + 1;
        }
      }
    }
    const bad = checkInvariants(s);
    problems += bad.length;
    const side = (k: 'free' | 'dark' | 'neutral'): string => `${pad(t.sides[k].pcs, 3)}/${pad(t.sides[k].troops, 6)}`;
    console.log(
      `${pad(t.turn, 4)} ${pad(t.orders, 6)} ${pad(t.ordersFailed, 4)} ${pad(t.battles, 7)} ${pad(t.assaults, 8)} ${pad(t.pcsChangedHands, 5)} ${pad(t.charactersNamed, 5)} ${pad(t.charactersDied, 4)} ${pad(t.insolventNations, 6)} ${pad(t.committedNeutrals, 6)} | ${side('free')}      | ${side('dark')}      | ${side('neutral')}         | ${pad(Math.round(t.ms), 4)} (bots ${Math.round(t.botMs)})`,
    );
    for (const b of bad.slice(0, 5)) console.log(`   INVARIANT: ${b}`);
    for (const r of Object.values(reports)) {
      for (const e of r.entries) if (e.data?.eliminated && r.nationId === e.data.nationId) console.log(`   ${s.nations[r.nationId]?.name ?? r.nationId} eliminated`);
    }
    if (s.gameOver && !gameOverShown) {
      gameOverShown = true;
      console.log(`   GAME OVER (turn ${s.gameOver.turn}, ${s.gameOver.condition}): ${s.gameOver.reason}`);
    }
  },
});
if (flag('failures')) {
  console.log('\nFailed orders by reason:');
  for (const [k, n] of Object.entries(failures).sort((a, b) => b[1] - a[1]).slice(0, 40)) console.log(`${pad(n, 5)}  ${k}`);
}
if (flag('nations')) {
  console.log(`\nAfter turn ${res.state.turn - 1}:`);
  nationTable(res.state);
}
const total = res.summaries.reduce(
  (a, t) => ({ battles: a.battles + t.battles, assaults: a.assaults + t.assaults, pcs: a.pcs + t.pcsChangedHands, named: a.named + t.charactersNamed, ms: a.ms + t.ms }),
  { battles: 0, assaults: 0, pcs: 0, named: 0, ms: 0 },
);
console.log(
  `\nTotals: ${total.battles} battles, ${total.assaults} assaults, ${total.pcs} PC captures/defections, ${total.named} characters named, ` +
    `avg ${Math.round(total.ms / Math.max(1, turns))} ms/turn, ${problems} invariant problems.`,
);
if (problems > 0) process.exitCode = 1;
