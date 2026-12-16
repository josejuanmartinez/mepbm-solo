# Solo PBM Strategy Engine — Design & Feature Plan

A single-player, browser-based, turn-based grand strategy game in the style of classic
play-by-mail games: every turn the player writes **orders** for their **characters**, all
orders from all nations (player + bots) resolve **simultaneously** in a fixed phase order, and
the player receives a **turn report**. The map is an explorable hex map (Joverseer-like).

## Content policy (read first)
- The engine is **data-driven**. All world content (map, nations, characters, artifacts,
  scenario setup) and all rule numbers (costs, odds, combat values, movement costs) live in
  JSON under `data/`. The owner will later drop in their own licensed content.
- Shipped content is **original placeholder content** written by us: an invented continent,
  invented nation/character/place names. Do **not** use Tolkien/Middle-earth names, and do
  **not** open or transcribe `rulebook-1-93.pdf`. Design genre-typical mechanics instead.
- Two scenario slots: `scenario-a` ("Age of Kings", early era, large/young nations) and
  `scenario-b` ("Age of Shadow", late era, fewer/stronger nations). Same engine, different data.

## Tech stack
- TypeScript (strict) + Vite. No framework; plain DOM for panels, **Canvas 2D** for the map.
- Vitest for tests. `npm run dev`, `npm run build`, `npm test`, `npm run typecheck`.
- Saves in `localStorage` (JSON-serialised `GameState`).
- Deterministic: all randomness through a seeded RNG stored in `GameState`.

## Architecture
```
index.html
data/
  rules.json                     # all tunable numbers
  scenarios/<id>/scenario.json   # meta, nations, alliances, start turn, victory conditions
  scenarios/<id>/map.json        # hexes: terrain, features, population centers
  scenarios/<id>/characters.json # starting characters
  scenarios/<id>/armies.json     # starting armies
  artifacts.json, spells.json    # shared catalogs
src/
  engine/        # PURE logic, no DOM. Must run under vitest/node.
    types.ts     # all core types (single source of truth)
    rng.ts       # seeded PRNG (mulberry32 or similar), state stored in GameState
    hex.ts       # offset/axial coords, neighbors, distance, pathfinding helpers
    data.ts      # load + validate JSON data into a GameState (newGame(scenarioId, playerNationId, seed))
    state.ts     # GameState helpers, lookups, visibility/fog-of-war
    orders/      # order catalog: definitions, validation, per-order executors
    turn.ts      # resolveTurn(state, ordersByNation) -> {state, reports}
    economy.ts   # production, taxes, upkeep, market
    combat.ts    # army/army, army/PC, challenges
    ai/          # bot nations: generate orders from state
  ui/            # DOM + canvas
    map/         # renderer, camera, picking, layers, minimap
    panels/      # hex info, character/army/nation panels, order editor, report viewer
    app.ts       # wires engine + ui, screens (new game, main, report)
  main.ts
tests/           # vitest, mirrors src/engine
```

### Core model (src/engine/types.ts) — summary
- `Hex { id: "x,y" col,row (offset, odd-q, flat-top), terrain, features: ('river'|'road'|'bridge'|'ford')[] per edge or flags, pcId? }`
- Terrain: `sea | coast | plains | forest | hills | mountains | swamp | desert | wasteland`.
- `PopulationCenter { id, name, hex, nationId|null, size: camp|village|town|major_town|city, fortification: none|tower|fort|castle|keep|citadel, loyalty 0-100, docks, hidden, capital }`
- `Nation { id, name, alliance: 'light'|'dark'|'neutral', isPlayer, gold, resources {food, timber, ore, mounts, leather, mithril-like rare}, taxRate, relations {nationId: -2..2}, victoryPoints, eliminated }`
- `Character { id, name, nationId, hex, ranks {command, agent, emissary, mage} 0-100, health 0-100, stealth, challenge, artifacts[], spells[], status: active|dead|captive|hidden, armyId? }` — max N characters per nation (rules.json), max 2 orders/turn each.
- `Army { id, nationId, commanderId, hex, troops {heavyCav, lightCav, heavyInf, lightInf, archers, levies: {count, training, weapons, armor}}, morale, food, navy? }`
- `Order { characterId, code: string, params: Record<string, unknown> }`
- `GameState { scenarioId, turn, seed/rngState, hexes, pcs, nations, characters, armies, artifacts, playerNationId, pendingOrders, history (reports), gameOver? }`
- `TurnReport { turn, nationId, entries: ReportEntry[] }` with typed entries (movement, combat, intel, economy, events) so the UI can render and link to hexes.

### Turn resolution phases (fixed order, simultaneous within a phase; resolve in RNG-shuffled order where conflicts matter)
1. Admin (transfers, tax rate, name/retire characters)
2. Emissary (influence/take PC, create camp, improve PC, diplomacy)
3. Agent (scout, steal, sabotage, assassinate, kidnap, rescue)
4. Mage (cast spells, research, locate artifacts)
5. Recruitment & army admin (recruit, train, equip, transfer troops)
6. Movement (characters, armies; terrain costs; armies may block)
7. Combat (army vs army in same hex; then army vs PC)
8. Post-combat (PC capture, loyalty)
9. Economy (production, upkeep, starvation, market prices)
10. Ranks/experience, victory checks, report generation

### Fog of war
Player sees: own hexes/PCs/units, hexes within scouting range of own characters/armies/PCs,
and intel gathered by scouting orders (stored as last-known snapshots).

## Feature plan (one subagent per feature, sequential)
Each feature: implement → tests pass (`npm test`, `npm run typecheck`, `npm run build`) →
append a short **handoff note** to the "Progress log" below (what exists, key APIs, gotchas).
Keep handoff notes ≤ 15 lines.

| # | Feature | Scope |
|---|---------|-------|
| F1 | Scaffold & core types | Vite+TS+Vitest, folder layout, `types.ts`, `rng.ts`, `hex.ts` with tests, `rules.json` skeleton, CLAUDE.md conventions, git init + first commit |
| F2 | World data & new game | Original placeholder continent (~40×30 hexes) for both scenarios (map generator script allowed, output committed as JSON), nations (≈10 in A, ≈8 in B, 2 alliances + neutrals), PCs, starting characters/armies, `data.ts` loader + validation, `newGame()`; `docs/DATA_SCHEMA.md` documenting every JSON file |
| F3 | Map renderer | Canvas hex map: pan/zoom (wheel, drag, keyboard), terrain colours/patterns, rivers/roads, PCs by size/fort with nation colours, unit markers, selection + hover, hex info panel, layer toggles, minimap, fog-of-war shading |
| F4 | Turn engine & economy | `turn.ts` phase pipeline, order registry/validation framework, admin orders, economy (production, tax, upkeep, market buy/sell), report generation, end-turn flow |
| F5 | Movement & command | character & army movement with terrain/road/river costs and pathfinding, recruit/train/equip troops, transfer troops, army food/morale |
| F6 | Combat | army vs army, army vs PC (fortifications), PC capture, casualties, morale, commander risk, character challenges |
| F7 | Emissary, agent, mage orders | influence/take PC, camps, improve PC, diplomacy; scout/steal/sabotage/assassinate/kidnap; spells, artifact research, ranks & experience, naming new characters |
| F8 | Game UI | new-game screen (scenario + nation pick), order editor per character (validated, param pickers incl. click-on-map hex picking), nation/character/army lists, turn report viewer with hex links, save/load slots, end turn |
| F9 | Bot AI | per-nation heuristic AI: economy, expansion, army ops vs enemy alliance, agent/emissary usage; difficulty setting; full-game simulation test (bots only, 30 turns, no crashes) |
| F10 | Victory, polish & docs | victory conditions/end screen, intel snapshots polish, keyboard shortcuts, README update (how to run, how to plug in own content), e2e smoke |

## Progress log
<!-- Each feature agent appends a handoff note here. -->

### F1 — Scaffold & core types (done)
- Vite 8 + TypeScript 7 (strict, `noUncheckedIndexedAccess`) + Vitest 5. `build` = `tsc --noEmit && vite build`. `vite.config.ts` holds vitest config (`tests/**/*.test.ts`, node env). `base: './'`.
- `src/engine/types.ts`: all core types + const arrays (`TERRAINS`, `PC_SIZES`, `FORTIFICATIONS`, `RESOURCE_KINDS` [`rare` = precious metal], `RANK_KINDS`, `TROOP_TYPES`, `PHASES`). `Hex.edges: Partial<Record<HexEdge, EdgeFeature[]>>` + `flags`. `GameState` has `rngState`, `nextId`, `intel` (per-nation `IntelMap`), `history`, `pendingOrders`. `RulesConfig` types rules.json.
- `src/engine/rng.ts` (mulberry32): pure `nextFloat(s)->[v,s']`, `nextInt`; wrapper `createRng(s)` with `.next/.int/.chance(pct)/.d100/.pick/.shuffle` and `.state`; `withRng(gameState, rng => ...)` writes state back. `seedFromString`.
- `src/engine/hex.ts`: odd-q flat-top. `hexId/parseHexId`, offset<->axial<->cube, `DIRECTIONS` (edge 0=N,1=NE,2=SE,3=S,4=SW,5=NW), `neighbors`, `neighborIds`, `edgeBetween`, `oppositeEdge`, `distance(Ids)`, `hexesInRange`, `ring`, `line`, `hexToPixel/pixelToHex(p,size)` (size=outer radius, hex(0,0) at origin), `hexCorners`, `edgeEndpoints`, `findPath(start, goal, {cost(from,to,edge)->number|null, bounds?, maxCost?, minStepCost?})` -> `{path, cost}|null`.
- `data/rules.json` + `src/engine/rules.ts`: `RULES` (validated default), `validateRules(raw)` throws listing bad keys. Extend `RulesConfig` + validator when adding rule sections.
- Gotchas: `findPath` with no `minStepCost` = Dijkstra (safe); pass the cheapest step cost (e.g. road-reduced) for A* speed. Always pass `bounds`, otherwise an unreachable goal searches until `maxNodes`. The first-ever `vitest run` once failed with a transient "reading 'config'" error that didn't come back. Empty dirs hold `.gitkeep`.
