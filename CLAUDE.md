# CLAUDE.md — project conventions

Solo play-by-mail grand strategy game (TypeScript + Vite, Canvas 2D map, Vitest).
Design doc / source of truth: `docs/PLAN.md` (read it first, incl. its Content policy:
no Tolkien names, never open `rulebook-1-93.pdf`; ship original placeholder content only).

## Conventions
- `src/engine/` is **pure**: no DOM, no `window`, no `localStorage`; must run under Vitest/node.
  UI (`src/ui/`) depends on engine, never the reverse.
- All types live in `src/engine/types.ts`. `GameState` must stay JSON-serialisable
  (plain objects/arrays, `Record` not `Map`, no classes/Dates/functions).
- **No magic numbers** in engine code: costs, odds, combat values, limits go in `data/rules.json`
  (typed by `RulesConfig`, loaded/validated in `src/engine/rules.ts`). World content goes in `data/`.
- **Deterministic RNG**: never `Math.random()` in engine. Use `src/engine/rng.ts`
  (`withRng(state, rng => ...)` or `createRng(state.rngState)` then write `rng.state` back).
- Hex grid: flat-top, odd-q offset ids `"col,row"`; edges 0=N,1=NE,2=SE,3=S,4=SW,5=NW (`src/engine/hex.ts`).
- TypeScript strict with `noUncheckedIndexedAccess`; tests in `tests/` mirror `src/engine`.

## Before finishing any task
1. `npm test` 2. `npm run typecheck` 3. `npm run build` — all must pass.
4. Append a handoff note (<=15 lines: what exists, key APIs, gotchas) under "## Progress log" in `docs/PLAN.md`.
