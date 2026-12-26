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
- Scale/structure to match (numbers only, content stays original): 25 nations per scenario
  (10 free, 10 dark, 5 neutral that must later commit to a side); 44×39 hex grid shown as
  XXYY labels (0101..4439); character limit schedule 12/15/17/19/21 at turns 1/6/11/16/21
  (hostages count); 2 orders per character, 3 for champions.
- NO invented names anywhere. All display names are placeholders ("Nation 01", "Character 01-01",
  "Town 2213", "Artifact 01") resolved by id from `data/scenarios/<id>/names.json`, which the
  owner fills with real names. Entities in other files carry ids only.
- Two scenario slots: `scenario-a` ("Scenario A", early era, younger nations) and
  `scenario-b` ("Scenario B", late era, stronger established nations); both 25 nations. Same engine, different data.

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
- `Hex { id: "x,y" col,row (0-based offset, odd-r, pointy-top = Joverseer layout; label XXYY = Joverseer hex number), terrain, features: ('river'|'road'|'bridge'|'ford')[] per edge or flags, pcId? }`
- Terrain: `sea | coast | plains | forest | hills | mountains | swamp | desert | wasteland`.
- `PopulationCenter { id, name, hex, nationId|null, size: camp|village|town|major_town|city, fortification: none|tower|fort|castle|keep|citadel, loyalty 0-100, docks, hidden, capital }`
- `Nation { id, name, alliance: 'free'|'dark'|'neutral', isPlayer, gold, resources {food, timber, ore, mounts, leather, mithril-like rare}, taxRate, relations {nationId: -2..2}, victoryPoints, eliminated }`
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

## Agent process rules (avoid permission prompts — the user is away)
- Create/modify files ONLY with the Write/Edit tools. Never shell heredocs, `cat >`, `echo >`, `sed -i`.
- Shell: single standalone commands starting with `npm`, `npx`, `node`, `git`, `ls`, `cat`, `mkdir`. No `;`, `&&`, pipes or redirects. Throwaway scripts go in files run via `node`/`npx tsx`.
- Run `npm test`/`npm run ...` via the PowerShell tool (from Git Bash vitest fails with "reading 'config'" due to drive-letter casing).
- Never ask the user anything; pick sensible defaults and note them in the handoff.

## Feature plan (one subagent per feature, sequential)
Each feature: implement → tests pass (`npm test`, `npm run typecheck`, `npm run build`) →
append a short **handoff note** to the "Progress log" below (what exists, key APIs, gotchas).
Keep handoff notes ≤ 15 lines.

| # | Feature | Scope |
|---|---------|-------|
| F1 | Scaffold & core types | Vite+TS+Vitest, folder layout, `types.ts`, `rng.ts`, `hex.ts` with tests, `rules.json` skeleton, CLAUDE.md conventions, git init + first commit |
| F2 | World data & new game | Original placeholder continent (~40×30 hexes) for both scenarios (map generator script allowed, output committed as JSON), nations (≈10 in A, ≈8 in B, 2 alliances + neutrals), PCs, starting characters/armies, `data.ts` loader + validation, `newGame()`; `docs/DATA_SCHEMA.md` documenting every JSON file |
| F3 | Map renderer | Canvas hex map: pan/zoom (wheel, drag, keyboard), terrain colours/patterns, rivers/roads, PCs by size/fort with nation colours, unit markers, selection + hover, hex info panel, layer toggles, minimap, fog-of-war shading |
| F3b | Joverseer map importer | Node script `scripts/import-joverseer.ts`: reads map/game-metadata files from a LOCAL Joverseer install/checkout the user supplies (path arg), converts terrain, rivers/roads/fords/bridges and population centers into our `map.json` schema, AND whatever starting-setup data Joverseer's game metadata holds (nations, PCs with owners/sizes/forts, starting characters, artifacts) into scenario.json / characters.json / artifacts.json, writing a full scenario folder per Joverseer game type. Map dimensions taken from the source data. Write it against Joverseer's file-format code (public GitHub repo, read the loader code only); never fetch, read, commit or bundle actual map data. Unit-test with small synthetic fixtures. Document usage in DATA_SCHEMA.md |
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

### F2 — World data & new game (done)
- Data format and every field documented in `docs/DATA_SCHEMA.md`. Scenario files: scenario/map/characters/armies/names.json. Shared: artifacts/spells/names.json. **Names live only in names.json**, which falls back to ids. Placeholders like "Nation 01", "City 2213".
- `map.json`: `width`/`height` (the only source of map size), `terrain` = row strings with a 1-char legend, `edges` listed once (the loader mirrors them), `flags`, `pcs`. Shipped map: 44x39, both scenarios. 25 nations each: n01-10 `free`, n11-20 `dark`, n21-25 `neutral`. Alliance values are `free|dark|neutral`. B is stronger and has 2 neutrals with `committedAlliance` set.
- `src/engine/worldData.ts` (pure): `validateScenarioBundle(bundle, catalogs, rules) -> string[]`, `buildGameState(...)` (throws `ScenarioDataError{problems}`), `missingNameWarnings`, `mergedNames`, `validateEffects`, `buildHexes`. `src/engine/data.ts`: static JSON registry `SCENARIOS`, `newGame(scenarioId, nationId, seed)`, `listScenarios()`, `playableNations()`, `validateScenario()`, `CATALOGS`.
- `hex.ts`: `hexLabel("0,0")="0101"` / `parseHexLabel` (XXYY, column first, 1-based) for all player-facing hex text.
- types: `Character.champion` (3 orders vs 2), `Nation.committedAlliance?`, `Army.name`, generic `Effect` tagged union (15 types) + `RankRequirement`. Spells and artifacts are effect-based templates (8 + 7 entries, together covering every effect type). Effects are validated only; executing them is F6/F7.
- rules.json: `limits.characterLimitByTurn` schedule (12/15/17/19/21; captives count) + `championOrdersPerCharacter`. Helpers `characterLimitForTurn`, `ordersAllowed` in rules.ts. New `setup` section holds newGame defaults (relations by alliance pairing, character/PC/army defaults, `spellSuccessBase`).
- `scripts/generate-world.ts` (`npm run generate-world`, tsx) rebuilds both scenarios deterministically (terrain from hand-placed coast/bays/ranges/regions, vertex-graph rivers, findPath roads with bridges) and **overwrites names.json**. Don't run it after hand edits. `npm run typecheck` now also checks `scripts/` (tsconfig adds node types).
- Gotchas: `GameState.version` = `SAVE_VERSION` (1). `nextId` starts at 1, and generated ids must not clash with data ids (`cNNKK`, `armyNNK`, `pcXXYY`). Default relations come from `rules.setup.relations`. A nation's character count at startTurn must fit the schedule.

### F3 — Map renderer (done)
- `src/engine/state.ts` (pure): `visibleHexes(state, nation, rules?) -> HexSet` (own PCs by `pcSight[size]`, free chars = active|hidden, armies; clipped to map), `sightSources`, `isPcVisible/isCharacterVisible/isArmyVisible(entity, viewer, visible)` (hidden PCs/chars never seen by others), `charactersByHex`, `armiesByHex`, `pcAt`, `capitalOf`, `nationName`, `armyTroopCount`. Tests: `tests/state.test.ts`.
- `src/ui/map/`: pure `camera.ts` (world = hex radius 1; `Camera{cx,cy,zoom px/unit}`, `mapBounds`, `fitCamera`, `zoomAt`, `panBy`, `clampCamera`, `zoomLimits`, `visibleHexRange`), `picking.ts` (`pickHex`, `hexAtWorld`), `minimapMath.ts`; tests in `tests/ui/mapMath.test.ts`. `renderer.ts` = stateless `renderMap(ctx, scene, cam, vp, dpr)` (terrain batched per colour + glyphs at zoom>=13, grid, rivers/roads drawn once per shared edge, bridges/fords, PCs, banners, character dots, labels at zoom>=32, PC names >=44, fog, highlight/selection/hover). `knownPcAt` falls back to `state.intel[viewer][hex].pc` snapshots (drawn faded). `theme.ts` holds colours + display labels.
- `MapView` (`src/ui/map/index.ts`): `new MapView(container)`, `setState(state, viewer?)` (recomputes visibility/indexes/minimap — call after every state change), `onHexClick(cb)`/`onHexHover(cb)` (return unsubscribe), `select`, `centerOn(hex, zoom?)`, `centerOnCapital`, `setHighlight(ids)`, `get/setLayers`, `fitToMap`, `zoomBy`, `pickHex(prompt) -> Promise<HexId|null>` (next click resolves, Esc -> null; click listeners are not fired in pick mode), `requestRedraw`, `destroy`. Redraws only via coalesced rAF; keyboard pan uses an rAF loop only while keys are held.
- Keys (ignored while typing in inputs): arrows/WASD pan, +/- zoom, C/Home capital, F fit, Esc cancel pick. Minimap 200x180 bottom-right, click/drag moves camera.
- Panels (`src/ui/panels/`): `renderHexInfo(el, {state, viewer, visible, hex})`, `renderLayersPanel(el, map)`, `renderLegend(el)`, `dom.ts` (`h()`, `swatch()`; text via textContent). `src/ui/app.ts` `startApp(root, {scenarioId, nationId, seed})` defaults scenario-a / n01 / 20261217; CSS in `src/style.css` (dark theme vars).
- Gotchas: run npm from the project dir — `npm --prefix <dir> test` from elsewhere gives the "reading 'config'" vitest error. Edge features are mirrored, so the renderer draws edges 0-2 per hex (3-5 only at the map border). Loyalty shown for own PCs and live-visible foreign ones.

### F3b — Joverseer importer (done)
- `npm run import-joverseer -- --source <local Joverseer> --game-type 2950 [--out data/scenarios/2950]` (CLI `scripts/import-joverseer.ts`). It finds `<type>.terrain` + sibling files and `NationReader.java` below --source, then prints skipped data, format uncertainties, a "needs manual input" list and the validation result (exit 1 if invalid). Usage, file formats and mapping tables: DATA_SCHEMA.md "Importing from Joverseer".
- Pure modules in `scripts/joverseer/`: `coords.ts` (`buildTransform`, `sideToEdge`, `joverseerNeighbor`), `parse.ts` (one parser per file), `convert.ts` (`convertJoverseer(files, {gameType, scenarioId, rules})` -> `{bundle, needsInput, problems, uncertain, stats}`). Tests: `tests/joverseer/import.test.ts`, with synthetic fixtures in `tests/fixtures/joverseer/` loaded via `?raw` imports.
- Joverseer is pointy-top (even rows shifted right), so the map is **rotated 90° clockwise** (source north = our east). Edge = (side+1)%6. Our labels differ from Joverseer numbers. `map.json.source` stores `minCol/rowBase/k` for converting back. A later renderer option could rotate the view back.
- Registry is now auto-discovered: `data.ts` uses `import.meta.glob('../../data/scenarios/*/*.json')` and `bundlesFromFiles()`. Shipped `scenario-*` come first. Never import data.ts from tsx scripts (no glob there). scripts/tsconfig now has `vite/client` types.
- New optional per-scenario `artifacts.json` (`ScenarioBundle.artifacts`), merged by `scenarioCatalogs()` in worldData (validate/build/name warnings). Imported artifacts are `jaNNN`.
- `data/scenarios/joverseer-*/` is git-ignored (licensed content). Nation names come only from the user's local NationReader.java. No Joverseer data was fetched or committed.
- Only nations that own PCs are imported. Gold, resources, colours, victory and startTurn are defaults. Games without `startchars` get characters from army commanders only. Rank and troop scales are clamped to 0..100 (unverified).

### Hex layout change — engine switched to Joverseer's native layout (done)
- Supersedes the hex statements in the F1, F3 and F3b notes above. `src/engine/hex.ts` is now **pointy-top, odd-r**: 0-based odd rows (= even YY) are shifted half a hex right. Edges are `0=NE,1=E,2=SE,3=SW,4=W,5=NW` (Joverseer side - 1). `EDGE_NAMES`, `DIRECTIONS`, the new `EDGE_CORNERS` (corner pairs for `hexCorners`, which now starts at the upper-right corner) and `hexToPixel` are updated: rows are 1.5*size apart and columns sqrt(3)*size apart.
- Importer: no rotation. `scripts/joverseer/coords.ts` has `hexNoToId(no)` = `"XX-1,YY-1"`, `idToHexNo`, `mapExtent` (width = max XX, height = max YY), and `sideToEdge` = side-1. `hexLabel(id)` is the Joverseer number, and PC ids are `pc<JoverseerXXYY>`. `map.json.source` is just `{format, gameType}` (no `minCol/rowBase/k`). `buildTransform` was removed.
- Shipped scenario-a/b were regenerated with `npm run generate-world` (44x39, XX 01-44, YY 01-39). All ids, edges, PCs, characters and armies are new. names.json was overwritten (it had no hand edits).
- UI: `camera.mapBounds/visibleHexRange`, renderer corners (`EDGE_CORNERS` from hex.ts), hex label position (near the top corner) and minimap polygons are now pointy-top. The minimap is now 200x156.
- Gotcha: edges 0-2 (NE/E/SE) are still the "owned" half used for canonical storage and drawing once. Anything that hard-codes an edge index must use the new meaning.

### F4 — Turn engine & economy (done)
- `src/engine/turn.ts`: `resolveTurn(state, ordersByNation, {rules?, registry?}) -> {state, reports}` (structuredClone, RNG from `state.rngState`), `endTurn(state, botOrders)` (adds `state.pendingOrders` as the player's). Flow: structural checks (`checkOrderSet`: code, own character, 2/3 orders per character, no duplicate codes unless `allowDuplicate`) -> for each PHASE: `before` handlers, phase orders (RNG-shuffled, then stable-sorted by `def.priority`), each fully re-validated just before executing, gold cost charged on success -> `after` handlers. Then turn+1, pendingOrders cleared, player report pushed to history.
- **Plugging in (F5-F7)**: write an `EngineModule {id, orders?: OrderDefinition[], phaseHandlers?: PhaseHandler[]}` (`src/engine/orders/registry.ts`) and append it to `BUILTIN_MODULES` in `src/engine/orders/index.ts`. `OrderDefinition {code, phase, params: OrderParamSpec[], name, description, requiredRank?, championOnly?, priority?, cost?(rules), validate?(vctx, order) -> string[], execute(ctx, order) -> {success, text, hexes?, pcId?, armyId?, data?}}`. `PhaseHandler {id, phase, stage: 'before'|'after', priority?, run(ctx)}`. Context: `ctx.state/rules/rng/turn/phase`, `ctx.report(nationId, entry)` (only to nations that should know), `ctx.scratch` (per-turn shared data); exec ctx adds `nationId`, `character`, `costGold`.
- Param types (`OrderParamSpec` in types.ts, JSON-safe for UI generation): hexId, characterId, nationId, pcId, armyId, artifactId, spellId (existence + `owner: own|other`), number (min/max/integer), enum (values), string, boolean. `validateOrder(state, nationId, order, {rules, registry})` / `validateOrders(...)` for the UI. `registry.list(rules)` / `info(code)` give resolved `OrderInfo`.
- `data/orders.json` overrides name/description/cost.gold/requiredRank/disabled/numericCode per code; `registry.get(830)` or code "830" resolves numeric codes. `createRegistry(overrides?, modules?)`; `getDefaultRegistry()`.
- Admin orders (`orders/admin.ts`): `set_tax{rate}`, `transfer_gold{nationId, amount}` (recipient gets a report entry), `name_character{pcId, rank}` (namer at own PC >= `characters.nameMinPcSize`; limit schedule counting captives; `limits.maxNewCharactersPerTurn` via scratch; id `cNNKK` + name "Character NN-KK" via `nextCharacterIdentity`, `createdTurn = turn+1`, cost `characters.nameCost`), `retire_character{}` (deletes the character, drops artifacts in hex; commanders can't), `set_relation{nationId, relation -2..2}`.
- `economy.ts`: `pcProduction`, `nationIncome`, `nationUpkeep`, `taxLoyaltyDelta`, `desert`; module `economy` = orders `market_buy/market_sell{resource, amount}` + handlers `economy.upkeep` (after, prio 0: tax loyalty drift, income, upkeep, insolvency/starvation, summary entry with `data`) and `economy.market` (after, prio 100: `updateMarket`, public price entry to all). `market.ts` is pure math (`initialMarket`, `priceForStock`, `buyCost`, `sellProceeds`, `updateMarket`).
- New `GameState.market {prices, stock}` (init in buildGameState). New rules sections `economy`, `market`, plus `characters.newCharacterRank/nameMinPcSize` (documented in DATA_SCHEMA.md).
- Gotchas: army food upkeep comes from the nation food stock (Army.food untouched; F5 may change). Retired character ids can be reused by later naming. Shuffle only consumes RNG when a phase has orders. Rejected-at-start orders are reported with the def's phase (or 'admin').

### F5 — Movement & command (done)
- Pure helpers: `src/engine/army.ts` (`armyLandPoints`, `armyFoodNeed/Capacity`, `isNavalCapable`, `addTroops` (weighted merge)/`removeTroops`, `commandedArmy`, `armyCharacters`, `nextArmyIdentity` -> `army<NN><K>`/"Army NN-K", `estimateTroops`); `src/engine/movement.ts` (`landStepCost`, `characterStepCost`, `armyStepCost` incl. sea, `areHostile`, `relationToward`, `canUseDocks`, `fortificationStops`, `planRoute`, `findRoute`, `armyAllowance`, `planArmyMove`) — usable by UI/AI for route previews.
- Modules in `orders/movement.ts` + `orders/command.ts`, registered in BUILTIN_MODULES (turn.ts untouched). New param type `hexPath` (string[] of hex ids, start hex optional) in types/validate.ts.
- Movement phase: `join_army{armyId}`/`leave_army{}` (prio -20), `move_character{destination|path}` (immediate, must fit `characterPoints`, never blocked; non-commanders leave their army; commanders must use move_army), `move_army{destination|path, forcedMarch?}` (commander only; plans a terrain-only route cut at the allowance into `scratch['movement.intents']`). Handler `movement.resolve` resolves all army moves simultaneously: step time = points spent / allowance, events sorted by time, ties by RNG-shuffled mover order; entering a hex with a hostile army halts the mover and pins hostile movers there; hostile fortified PCs halt. Characters with `armyId` follow. Reports: owner `movement` entry (`data.path`, `data.stopped` = arrived|points|enemy|pinned|fort), `intel` encounter entries to the other side, `intel` sightings (`data.sighting`) to nations that see a moved army's end hex.
- Navy: army with `transports*transportCapacity >= troops` may embark from usable docks, sail (`navalPoints`/hex, `navyPoints` budget when the route touches sea), land at usable docks or any `coast` hex (`coastLanding`).
- Recruitment phase: `create_army` (empty army at own PC >= `command.createArmyMinPcSize`), `transfer_command{characterId}`, `recruit{troopType,count}` (PC cap per turn shared via scratch, gold+resources from troops.cost), `train_troops{troopType?}`, `equip_troops{troopType,item}`, `build_ships{kind,count}`, `transfer_troops{armyId,troopType,count}`, `disband_troops`, `pick_up_food/drop_food{amount}`. Costs are paid inside execute (no fixed order gold cost). Handler `command.cleanup` dissolves armies with no troops and no ships.
- Food (resolves the F4 note): `nationUpkeep` no longer has `food`; handler `command.supply` (economy, after, prio 10) feeds each army from the nation stock if at an own PC, else from `Army.food`; shortfall = per-army starvation (economy.starvation* desertion/morale), fed armies gain `command.fedMoraleGain` up to `fedMoraleCap`. Nation summary entry has `data.armyFoodNeed/FromStock/Carried`. The nation-level food starvation block in economy.ts was removed.
- New rules: movement.{cavalryTroopTypes, slowTroopTypes, slowArmyPoints, forcedMarch*, hostileRelationMax, fortPassageMinRelation, dockAccessMinRelation, navyPoints, transportCapacity, coastLanding}, `command` section, visibility.armyEstimateRounding (all in DATA_SCHEMA.md).
- Gotchas: routes ignore enemy positions (only terrain); move_army's order entry just says "sets out", the outcome is the separate `movement` entry. Army-vs-PC interactions, combat on encounter and the effect of morale on combat are F6. Tests use `tests/helpers/world.ts` (`smallWorld()` 10x10 plains + add helpers). On this machine run npm via PowerShell from the project dir (the Bash tool hit the vitest "reading 'config'" error).

### F6 — Combat (done)
- `src/engine/combat.ts` (pure, on TurnContext): strength pieces `qualityFactor`, `stackStrength`, `armyBaseStrength`, `moraleMultiplier`, `commandMultiplier`, `tacticMultiplier`, `effectiveTactic`, `armyStrength(state, army, {role, terrain, tactic, enemyTactic, defendStance, fortification}) -> breakdown`, `pcDefenseStrength`, `casualtyPercents`, `applyCasualties`; `attackPairs`/`formBattles` (sides), `fightBattle`, `assaultPc`, `retreatHex`; character fate `killCharacter`/`captureCharacter`/`woundCharacter`/`replaceCommander`/`rollCharacterFate`; phase 8 `applyPcFall`, `loseCapital`, `bestCapitalCandidate`, `resolvePcFalls`, `dropDeadCharactersArtifacts`; duels `duelValue`, `resolveDuel`. Formulas documented at the file top and in DATA_SCHEMA "combat".
- `src/engine/effects.ts`: `characterEffects(state, c)` (usableBy/committedAlliance + requiredRank filters), `sumEffect`, `effectiveRank` — reuse in F7.
- `orders/combat.ts` = `combatModule` (in BUILTIN_MODULES): `set_tactic{tactic}` (persists in new optional `Army.tactic`), `defend{tactic?}`, `attack_army{nationId?, tactic?}` (no nation = all hostile armies), `attack_pc{mode?: capture|raze, tactic?}`, `challenge{characterId}` (any character; duel runs immediately in execute). Attack/defend only record intents in `scratch['combat.intents']`; handler `combat.resolve` (combat/after) fights every hex's battles, then PC assaults; falls go to `scratch['combat.pcFalls']` and are applied by `combat.pcFalls` (postCombat/before). `combat.artifacts` (postCombat/after) drops artifacts of any dead character in its hex. `combat.heal` (ranks/before) heals free characters by `characters.healPerTurn` every turn (no "not acting" check — F7 may refine; don't double-heal).
- Presence checks (enemy armies, PC, duel opponent in the same hex) only apply while resolving (`vctx.turn` set), so the UI can plan move+attack. Battles need an attack order; defenders without orders fight with `defense` values. Ties go to the defending side.
- Rules: `combat` section rewritten (tactics matrix, casualties, rout, character risk, PC defence/capture, capital loss, `challenge` sub-section); `CombatRules`/`ChallengeRules`/`TACTICS`/`Tactic` in types.ts, validated in rules.ts.
- Reports: participants get a detailed `combat` entry (own armies exact, others `~N` rounded, tactics, outcome, `data.battle/won/side/ownLosses/routed/destroyed`); observers (visibility snapshot taken before the first battle) get a one-line summary (`data.observed`). Assaults use `data.assault`, PC falls `data.pcFall` (old owner: `capitalLost/newCapitalId`), duels `data.duel`.
- Gotchas: a commander killed/captured is replaced by the best other character in the army (command >= minCommandRank); otherwise the army is leaderless (no one can order it). Destroyed armies are deleted (ships too). Captives keep their artifacts. Nation elimination on losing all PCs is not done (F10).

### F7 — Emissary, agent, mage orders, ranks (done)
- New modules in BUILTIN_MODULES: `orders/emissary.ts` (influence_pc, take_pc, create_camp, improve_pc, fortify_pc, dismantle_fortification, recruit_character, diplomacy), `orders/agent.ts` (guard prio -100, hide, scout_hex/area/character/pc, steal_gold, sabotage_fortification/bridge, assassinate, kidnap, rescue; admin `reveal_character`), `orders/magic.ts` (cast_spell, research_spell, locate_artifact, pick_up/transfer/drop_artifact), `orders/ranks.ts` (handlers ranks.experience, ranks.commitment, ranks.cleanup). Formulas in each file header + DATA_SCHEMA "Character-action odds"; numbers in new rules sections `emissary`, `agent`, `magic` (+ `characters.healPerTurnActive/healAtOwnPcBonus`).
- Odds helpers `src/engine/odds.ts` (`actionChance`, `applyProtection`, `nationSide`). Agent rolls go through `attempt(ctx, spec)` in agent.ts (guards, caught -> killed/captive at captor capital, detection reports to victims). Order `requiredRank` mins are taken from the shipped RULES at import time.
- `effects.ts` now also: spell buffs (`Character.buffs`, active while `state.turn <= untilTurn`, included in `characterEffects`), `effectiveStealth`, `protectionOf`, `knownSpells` (learned + grantSpell), `artifactLocation`, `validateEffectTarget` / `executeEffect` (every effect type generic). New `src/engine/intel.ts`: `snapshotHex`, `recordIntel` (keeps a known hidden PC / same-turn details), `recordArea`, `describeSnapshot`. IntelSnapshot gained `source`, pc `loyalty/hidden/capital/docks`, character `hidden`; renderer's `knownPcAt` uses them.
- Experience: turn.ts records successes in scratch `SCRATCH_XP` (rank = `OrderResult.experience` ?? `OrderDefinition.experience` ?? requiredRank kind; null = none); attack_army/attack_pc/recruit/train_troops train command. Also `SCRATCH_ACTORS` (orders per character) drives F6's `combat.heal`, refined in place (resting/acting/own-PC bonus; no second heal handler).
- Neutrals: `Nation.commitment {free,dark}` from diplomacy + relations each turn; `commitNation()` sets `committedAlliance` and resets relations by `setup.relations`. Uncommitted neutrals can't court others.
- Ids: `nextCharacterIdentity` is monotonic per nation via new `GameState.characterSeq` (+ max existing KK); `reserveCharacterIdentity` advances it; retire records it. `combat.ts` exports `detachCharacter`; killCharacter clears buffs.
- Gotchas: captives taken by agents move to the captor's capital (rescue there). Recruited characters keep their old-nation id. Spell gold/health costs are paid even on failure (charge=false). Tests: `tests/orders/f7.test.ts` (force odds via min=maxChance). No automatic "sight" intel snapshots yet (F10 polish).

### F8 — Game UI (done)
- Router `src/ui/app.ts` `startApp(root, opts?)`: title screen (`screens/title.ts`: Continue = autosave, load slots, import file; scenario cards, nations grouped free/dark/neutral with colour, seed, difficulty) -> `GameScreen` (`src/ui/game.ts`, implements `GameUi` from `context.ts`). `?scenario=&nation=&seed=` URL params skip the title. Difficulty is written to every bot `Nation.ai.difficulty` (`applyDifficulty`) and kept in save meta.
- Layout: top bar (turn, gold, Orders/Report/Save/Help/Menu/End turn), left tabs (`panels/sidebar.ts`: Nation, Characters, Armies, Intel), map, right panel (`panels/orderEditor.ts` `OrderEditor` above the F3 hex info + "give orders" chips for own characters in the hex). CSS in `src/ui/game.css` (imported by main.ts) on top of `src/style.css`.
- Pure helpers (vitest, `tests/ui/{orders,save,reports}.test.ts`): `ui/logic/orders.ts` (`ordersForCharacter` grouped by phase w/ rank/champion filter, `paramCandidates` per param type incl. fog/intel + per-order-code tweaks, `previewRoute`/`extendPath` via F5 movement helpers, `setCharacterOrder` slot editing, `ordersSummary`, `charactersWithoutOrders`), `logic/save.ts` (envelope `{format:'mepbm-save', saveVersion, savedAt, meta, state}`, `parseSave` + `migrateState` hook, `writeSlot` trims old history on quota errors, slots `autosave`/`slot1-3` under `mepbm.save.*`), `logic/reports.ts` (sections economy/orders/movement/combat/intel/events, `linkifyHexes` makes XXYY labels clickable but not amounts like "2010 gold"), `logic/nation.ts`, `logic/shortcuts.ts`.
- Order params: hexId = "Pick on map" (`MapView.pickHex`), hexPath = repeated picks (Esc finishes; gaps auto-filled by cheapest route), entities = dropdowns, enum/number/boolean inputs; number inputs commit on `change`. Orders are stored in `state.pendingOrders` even when invalid (errors shown live via `validateOrder`); move orders highlight the route on the map.
- End turn: confirm (idle/invalid counts) -> busy overlay -> `endTurn(state, generateBotOrders(state))` -> autosave -> report viewer (`panels/reportViews.ts`, history selector, hex links centre the map). `src/engine/ai/index.ts` `generateBotOrders` is a stub returning {} — F9 implements it.
- Shortcuts (help overlay "?"): Ctrl+Enter end turn, N next idle character, [ ] prev/next character, O orders summary, R report, Q/E toggle left/right panel, 1-4 tabs, Ctrl+S save menu, Esc close. Map keys unchanged (WASD/arrows, +/-, C, F).
- Gotchas: Q/E/N/R/O/1-4 must not be reused by MapView. Panels re-render wholesale on every order change (cheap at current sizes). localStorage falls back to an in-memory store if unavailable. Verified in headless Chrome (title, order editor with route preview, end turn, report, save menu, continue) with no console errors.

### F9 — Bot AI (done)
- `src/engine/ai/index.ts`: `generateBotOrders(state, opts?)` (every non-player, non-eliminated nation) and `generateNationOrders(state, nationId, {rules?, registry?})` (any nation). Pure; each bot uses a private RNG seeded from `(rngState, turn, nationId)`, so the game's `rngState` is NOT advanced. ~40-100 ms for 24-25 bots on the shipped maps.
- `ai/bot.ts` `NationBot.plan()`: budgeted `add()` (slots 2/3, duplicate codes, gold/resource budget with a reserve, then `validateOrder`). Plan: food buys, naming (class by `ai.roleMix`), armies (fight/defend/retreat in hex, assault PCs, strikes on enemy/independent PCs or weaker armies within `strikeRangeTurns` using F6 strength helpers, garrison/recruit/train, new armies via create_army+recruit, disband when insolvent), emissaries, agents, mages, then admin tasks (tax, relations: own side 2 / enemies -2 / uncommitted neutrals +1, market sell/buy) on leftover slots. Uncommitted neutrals stay defensive. Bots see the full state (no fog).
- `ai/graph.ts`: map as index arrays with landStepCost per edge (cached per `state.hexes` object) + bounded Dijkstra `flood`/`routeTo`/`cutRoute` — one flood per unit instead of a pathfinder per target. Armies plan over land only.
- New `rules.ai` section (types `AiRules`, validated; DATA_SCHEMA "ai"): difficulty easy/normal/hard (`incomeBonusPercent` applied to bots only by `economy.botIncomeBonus`, `attackRatio`, `optionalOrderPercent`, `maxStrikeArmies`, `readEnemyTactics`), personality factors, reserve, tax band, ranges, thresholds.
- Balance (rules.json only; generate-world NOT re-run so names.json is untouched): goldBySize x~3.3 (300/800/1600/3000/5000), food output x2, troop gold upkeep heavyCav 2 / lightCav 1 / heavyInf 1, characterUpkeep 50, fortificationUpkeep 30/60/120/200/300, nameCost 3000. Start: every nation has positive net income (A ~+650..+5000, B ~+170..+4650).
- `ai/simulation.ts`: `runSimulation(state, turns, {onTurn, now})` (bot orders for ALL nations incl. the player's), `checkInvariants`, `nationEconomy`, `summarize`. `npm run simulate -- --scenario scenario-a --turns 50 [--seed N --difficulty hard --nations --economy --failures]` uses `scripts/lib/scenarioLoader.ts` (`newGameNode`, node:fs loader; tsx has no import.meta.glob).
- Tests: `tests/ai.test.ts` (purity, slots/validation, tactics/strike/neutral/food/naming/emissary behaviour, graph vs findRoute), `tests/simulation.test.ts` (both scenarios, 30 turns x2: invariants, battles/assaults/captures/naming, deterministic).
- Gotchas: neutrals usually commit within ~10-15 turns (diplomacy + friendly relations from both sides). Nations that lose all PCs keep playing with characters (elimination is F10). Most failed bot orders are dice rolls or targets that moved.

### F11 — retro UI (done)
- Fonts (OFL, npm `@fontsource/*`, imported in main.ts): MedievalSharp (display/map names), Pixelify Sans (UI/labels/numbers), IM Fell English (prose). No CDN.
- `ui/theme/textures.ts` `installRetroTheme()` generates parchment/wood/stone/leather textures + gold/wood/iron pixel frames on canvas and sets CSS vars `--tex-*`, `--frame-*` (use as `border-image: var(--frame-wood) 8 / 16px / 0 stretch`). Styles: `src/style.css` (vars, map chrome, legacy var names kept), `ui/game.css` (buttons, panels, order sheet, seal, modals, report scroll), `ui/screens/title.css`.
- `ui/icons.ts`: 12x12 palette-char pixel icons -> inline SVG (`icon(name, cls?, title?)`), maps `RESOURCE_ICONS/RANK_ICONS/PHASE_ICONS/SECTION_ICONS`. `ui/heraldry.ts` `shieldSvg(color, i)` generic shields. `ui/panels/widgets.ts` `rankChips`, `healthBar`.
- Map: `ui/map/sprites.ts` draws dithered terrain tiles (4 variants), fog, PC sprites by size/fort/capital, army standards, character figures; cached per art bucket `[8..46]` and upscaled nearest-neighbour above. `renderer.ts` keeps its exports; adds `iconScale(zoom)` and `Scene.highlightPath` (dashed march line, set by `MapView.setHighlight`). Wavy rivers, dotted roads, shore ripples, names at z>=40. Legend thumbnails use the real sprites.
- Screens: animated pixel title backdrop (`screens/titleScene.ts`), keyboard main menu, heraldic nation picker; report = "Turn N Dispatches" scroll; order editor = turn sheet; wax-seal END TURN -> `modal.showTurnResolution` stamp/hourglass -> fanfare. `showBusy` still exported.
- Sound: `ui/sound.ts` WebAudio blips, off by default (localStorage `mepbm.sound`), toggle in top bar and title menu; buttons with `.no-sfx` are silent.
- Existing CSS class names / DOM hooks kept, so shortcuts and logic are unchanged. Tests: `tests/ui/{icons,sprites}.test.ts`. Screenshots in `docs/screenshots/` (headless Chrome via CDP, 1366x768 + map-1920).

### F10 - victory, polish and documentation
- Earlier placeholder and fixture notes are historical. See README for the two imported campaigns and current controls.
- victory.ts handles elimination, rankings and objectives. End screen supports map review. R opens dispatches on demand.
- calendar.ts drives six-turn seasons and production. encounterModule handles replies, movement discoveries and dragon expiry.
- New campaigns open a briefing. Selected commanders show army details. replayScenes builds a visibility-filtered recap.
- Run npm run import-campaigns before browser checks. npm run smoke uses installed Chrome with scripted movement, riddle and turn limit.
- Solo balance, coverage limits and content extension steps are in README. Keep encounter indices stable across saves.

### Campaign briefing, intelligence, orders and opponents
- Nation profiles extracted from the supplied PDF chapters N and O into data/nation-profiles.json. Shared livery migration covers existing imports and saves.
- Foreign production and loyalty use dated surveys. Reveal Production reports locations. Prentice Magery grants 1-5 ranks at home.
- Solo companies use companyLeaderId on each character. Only armies accept explicit paths. Role shortcuts always lead with movement.
- AI uses fog by default. Normal and Hard coordinate attacks and send scouts. scripts/arena.mjs runs paired openings.
- Free People led on points in all twelve ten-turn openings. Review long-run balance separately from early capture counts.

### Rules pass: stores, order types, IVCs, ally plans, turn results
- Resources live in `PopulationCenter.stores` (`engine/stores.ts`: ensurePcStores/takeStores/missingStores); `Nation.resources` is a cached sum (`economy.stores*` handlers). `economy.localStores` true = spend only at the issuing PC.
- Recruits per PC per turn are flat, 100 (camp) to 500 (city), whatever the troop type (`troops.recruitsBySize`, `recruitableAt`; the user's rule, not the rulebook's points). One order per `OrderInfo.type` per character per turn (misc unlimited; validate.ts `checkOrderSet`).
- turn.ts: no shuffle; within a phase orders sort by priority then `registry.sequence` (order number); nations in id order. UI re-sorts a character's slots (`sortCharacterOrders`).
- Mages start with spells (`pickStartingSpells`, easy, one per category per 10 ranks); research checks `spellPrerequisite`/`maxKnownSpells`. Old saves migrate in save.ts.
- Commanders may Move Character (detaches; next commander takes over). `prospectiveArmy` lets a character who gets command / creates an army this turn plan Move Army.
- Visibility adds Joverseer turn-map rectangles (`Nation.mapRange`, `mapRangeHexes`); allegiance scope via map layer. Importer reads `maps.csv`; the two git-ignored joverseer scenario.json files were patched in place.
- IVCs: `engine/ivc.ts` (5 per nation, alliance-weighted, `rules.victory.individual`), tracked by `victory.ivc`, scored once in `declareGameOver` (`vp.total.ivc`). Kills credited in resolveDuel/assassinate. Shown in the Nation tab.
- UI: `logic/allyPlans.ts` (bot orders of allies, cached per turn, also executed at end turn) -> map routes + letter seals; `logic/turnResults.ts` + `panels/turnBoard.ts` + `MapView.floatText` for rising hex labels and result cards. Autofill/quick buttons in orderEditor only show playable orders.
- Tests: tests/rulesPass.test.ts, tests/ui/turnResults.test.ts.

### Abilities, leaders, allegiance offers, glyphs
- Nation abilities: data/nation-abilities.json (mechanics from rulebook N/O, paraphrased) -> `Nation.abilities` (`engine/abilities.ts`), hooked into agent odds, rank waiver (validate.ts), name_character, market, recruit training, ships, fortify, force-march/starvation morale, army morale. lostSpell/stormProof/uncoverSecrets are informational.
- Leaders: `engine/leaders.ts` + data/nation-leaders.json; `ui/panels/speech.ts` speech bubbles (ghost hints in MapView cycle one group at a time; offers).
- Allegiance offers: `engine/allegiance.ts` (state.allegianceOffers, PC.lastThreatTurn, order `propose_allegiance` for neutral players); UI `ui/panels/offers.ts` popup + Nation tab. Unanswered = refusal.
- Turn board duel card (`DuelCard`, art public/art/cards/duel.webp); new pixel glyphs (troops, stealth, xp, challenge, encounter, army) + `troopChips`/`statChips`; map focus bubble shows class glyphs.
- 2950 listed first/default on the New Campaign screen. e2e test timeout raised to 20 s (25 bots x 10 turns under parallel load).
- Top bar gold shows expected next-turn treasury in parentheses (`expectedGold` in ui/logic/orderPicker.ts: gold + forecast net - pending order costs + market sales); re-rendered in setPendingOrders.
- Order dropdown hides unavailable orders; a 'Show unavailable orders' checkbox at the top (off by default, remembered per editor session) reveals them with reasons.
- Hints/PC widget: AllyRoute.text (allyPlans.ts `placeText` + objectiveText) says who goes where exactly (PC name/size/owner, enemy army+nation, or terrain + hex label) and why (assault/attack/defend/agent-emissary order/support you/reinforce/threaten). MapView.unstackGhosts lifts overlapping ghost bubbles (lowest keeps its spot). Hex panel PC title shows size + fortification tags with new pixel glyphs (PC_SIZE_ICONS, FORT_ICONS in icons.ts); Size/Fortification rows removed.
- Order outcomes: src/ui/logic/outcomes.ts `orderOutcomes` -> dropdown rows show "(+0–+N rank glyph, effect glyph...)" from rules.characters.xpPerSuccess (capped at maxRank) plus simple effects (influence ±loyalty from gainBase+rank*gainPerRank, take/camp loyalty, fort ±1, troops, intel, duel, battle...); hover hint lists them. AI fog audit: bot camp siting now ignores PCs it doesn't know (knowsPc); other target scans already filter by sees/knownCharacter/intel.
- AI scouting: rules.ai.scouting (maxScouts, ranges, borderWeight/enemyBorderWeight, siteWeight/siteStaleTurns/siteRangeTurns, knownSites). intel.ts `assignKnownSites` (setup + save migrate) gives Dark nations `Nation.knownSites` = hexes of foreign capitals + major towns (hidden too; location only). bot.explore scores fog-edge hexes (+ near known enemies = borders) and stale known sites (walks there over several turns, scout_area on arrival). Sight snapshots already keep each hex's last-seen state. Shortcut bar: commanders get Move Army only, others Move Character only (prospective/alone moves remain in the dropdown).
- Map PC name plates (renderer.ts step 11) now start with the size glyph and, if fortified, the fortification glyph (PC_SIZE_ICONS/FORT_ICONS).
- Fog army sizes: IntelSnapshot.armies[].approxTroops optional (passive 'sight' of another alignment's army omits it); GameState.armySizes[viewer][armyId] = last learned {troops, turn} (recordIntel from scout/magic, combat.ts noteArmySize for battle/assault participants). intel.ts knownArmySize(state, viewer, army, rules) → exact own / approx same side / learned / null ("size unknown" in hex panel & scout cards). Bot: perceived() scales enemy strength to the known size or rules.ai.unknownArmyTroops.
- Troop names: names.json "troops" {nationId: {troopType: name}} → Nation.troopNames; armies are named after their largest troop type (army.ts refreshArmyNames: setup, save migrate, handler ranks.armyNames). Joverseer importer reads metadata/info/troopTypeDescriptions.csv (scripts/joverseer/troops.ts; 1650=PBM, 2950=WTR) into the git-ignored scenarios; local 1650/2950 names.json were patched.
- Hints: no more auto ghost cycle. MapView hintGroups()/toggleHint(i)/hintText(); game.ts hint tray (top centre of the map): one letter per hint (seal = nation colour, count badge for coordinated groups); toggling pins its routes + leader bubble ("X and I move together. …"). City name plates: size level 1-5, fort level 1-5, anchor + H/P for harbor/port. Order panel location line: owner, size, fort, loyalty, own stores, docks, "Besieged" (visible enemy-side army in the PC hex; no engine siege state).
- Recruit defaults: command.ts maxRecruit (PC recruits left, gold, local stores) / bestRecruit (most troops, heavier on ties); orderEditor defaultParams + recruitLimits (subtracts other pending orders' gold and same-PC recruits); changing troop type resets count to its max; probeOrder tries default enum values first. Top-bar gold: "gold → next".
- Caravans: market_sell (320) sells an amount from THIS PC's stores, not while under siege; new nation_sell (325, "Nation Sell to Caravans", economy.ts) at own capital sells percent of one product from every own PC not under siege. economy.ts pcUnderSiege = hostile army with troops in the PC hex. Sell defaults: amount = all stored at the PC (re-set when the product changes); nation_sell 100%.
- data/orders.json names no longer carry order numbers ("120 / 225 ... - Cast Spell" -> numericCode 120 + "Cast Spell"). "Show extra solo orders" checkbox removed: [Solo] extras are always listed.
- Turn replay: Scene.card (logic/replay.ts) = matching turn-result card, rendered via turnBoard resultCardEl (glyph cards) instead of "Field dispatch" text; titles come from the card (order name / Battle / Encounter / Challenge).
- Vision: rules.visibility.sharedByAlliance (true) makes visibleHexes default scope 'allegiance' (committed allies share sight + turn maps; uncommitted neutrals see alone); 'nation' scope still available. Allegiance map layer toggle removed.
- Portrait click opens characterSheet (panels/characterSheet.ts via portraits.setCharacterView): art + nation, status/leader, location, ranks/health/stats (own + allies), army (known size), company, artifacts, spells, effects, orders.
- Guard Location (rulebook): no range effect; agent XP on order + per thwarted theft/sabotage (we give xpPerSuccess on success).
- Guard Location per rulebook 605: agent rank +1-5 on order (rules.agent.guard xpMin/xpMax) and per thwarted attempt; only theft/sabotage (steal_gold, sabotage_fortification, sabotage_bridge from/to hexes via AttemptSpec.guarded) are contested (contestGuard: thwart 100*m*g/(m*g+t)+bonus, m=2); thwarted thief killed/captured/wounded, failed guard killed/wounded. Old guardFactor/guardCaughtBonus removed (guards no longer affect assassinate/kidnap/scouting).
- New Campaign nation panel shows the leader (data.ts scenarioLeader via leaders.ts pickLeaderId: overrides, else champion / strongest) with portrait + rank chips.
- New Campaign panel: leader moved under the nation shield (title.ts .ni-left column).
- Bug-fix pass (combat/visibility/magic/artifacts/AI/UI): armies engaged by an enemy in their hex cannot march off (movement.ts engagingArmies). Beaten armies never rout: < combat.minArmyTroops disband, else stay (a surviving garrison keeps its PC); characters are never captured in battle, losers killed (loss*lossKillFactor) or wounded by losses. Foreign characters only show (also in order pickers) as commanders of armies (state.isCharacterVisible needs state). Opening relations ±1 (save migration clamps ±2 at start turn).
- Magic per rulebook (orders/magic.ts): 71 spells in data/spells.json (ids js<number>, lists, difficulty, lost/alignment); proficiency Character.spellRanks (arcana.learnSpell), cast = proficiency + artifact bonus + castEase; 2 spells/turn, second costs health; research_spell at own PC pays 1000 even on failure, list hierarchy, lost lists via nation ability or spellAccess artifact (arcana.researchBlocks). Combat spells/artifacts add flat points; shields absorb (shieldFloorPercent).
- Artifacts (arcana.ts): power texts -> effects (rank/combat/stealth/spellAccess/scrying); nation-owned start with a keeper character, the rest secreted in land hexes (hidden, guard riddle/spirit). find_artifact (900), use_scrying_artifact (935), steal_artifact (685, agent), drop = hide. Guarded finds / travellers reaching a vault open encounters (encounters.openArtifactVault, stages riddle/guardian). Dragons: meek / offer gold / fight / flee, flat encounters.dragonStrength. Locate spells store Nation.artifactLeads.
- Bridges (orders/bridges.ts): destroy_bridge 475, build_bridge 490 (rules.command.bridges); GameState.bridgeRuins tracks torn-down bridges. steal_gold from own-side PCs is low risk / low XP (OrderResult.experienceUnits).
- AI (bot.ts): attackRatio floored by ai.safetyRatio, unseen PCs get an assumed garrison (ai.unseenGarrisonPercent); planBridges (tear down when threatened, rebuild to attack); agents kill army commanders first and target PCs blocked for emissaries; allied theft when short of gold; emissaries pick PCs by ai.influenceRankBySize, skip army-held ones, work in companies; mages research by value (lost lists first), curse companies, locate + find best artifacts (spellAccess first).
- UI: turn playback shows every result line in a label pinned to its hex (MapView.showCallout; logic/replay groups own entries per hex); floaters burst and auto turn board removed. Moving army sprite hides the static banner (Scene.marching). Loose characters get their own figure (selection no longer highlights the army banner). Allied letters that need you flicker with (!) and the tray opens.
- Gotchas: test fixtures/tests reference js* spell ids; vitest failing every file with "Cannot read properties of undefined (reading 'config')" / "failed to find the current suite" = the shell's cwd uses a lower-case drive (c:\ vs C:\), which loads vitest twice; run from C:\Users\... (PowerShell Set-Location C:\...).

### Allied companies, letters, rumours, hostages, siege/threaten, standings
- Companies (orders/movement.ts): `companyAllowed` = same nation, or same side + both relations >= `rules.companies.minRelation` (2); max 9; dead/captured commander -> highest-command member takes over (`succeed`). Bots now answer friendship in kind (bot.planRelations).
- Letters: `engine/ai/requests.ts` `answerLetter` (move_army / move_company / join_company; reach, safety, willingness roll seeded per letter), `applyLetters` (replaces that ally character's orders; join_company follows up until `activeUntil`), `allyCalls` (ally asks the player only when its attack is in doubt and a player army can reach, or its same-class company is near a player character). Stored in `GameState.letters`. UI `panels/letters.ts`; hint tray gets Write, red HELP letters, green RE ribbons; old route drawn faded (`AllyRoute.previous`).
- Hostages: `engine/hostages.ts` (heldById / prisonPcId; orders 363, 625-660; ransoms in `GameState.ransoms`, offers resolved in random order; escape each turn; sync with holder). Kidnap holds the hostage (3 max, else capital prison).
- Rumours: `engine/rumours.ts` public rumours from the turn's events (turn.ts puts reports in scratch `turn.reports`), 585 Uncover Secrets / 580 Spread Rumours (resolved at end of turn). Category `rumour`. `shareAllyFinds`: artifact/encounter finds go to same-side nations (`data.allyFind`; own finds `data.find`), highlighted `.ally-find`.
- Combat: 498 `threaten_pc` (capture via SCRATCH_PC_FALLS), 260 `siege_pc`; `PopulationCenter.siegedTurn` (also set by assaults) = no production, caravans blocked, `feedSiegedPcs` eats stores then loyalty. Bots threaten at >= `ai.threatenMinChance`, else siege when too strong to storm.
- Health: `characters.healRange` [1,5]/turn; second spell costs `magic.secondSpellHealth` [1,5]; failed casts practise (`castGainFailure`); `arcana.spellLevel` shown in the character sheet.
- UI: `panels/standings.ts` (top-3 FLIP animation, caravan prices vs `market.previous`); playback of foreign armies: no text, shield or allegiance icon, 3x speed (`MapView.animateMarch` opts).
- Tests: tests/features.test.ts. Gotcha: `npm run smoke` currently stops at the title nation picker (`.shield-card`), unrelated to these changes.

### Rulebook victory points, merged ally hint bubbles
- VP is now recalculated every turn (rulebook "Victory Points"), not cumulative: `victory.ts` `areaPoints()`
  ranks every nation per area (pcs, wealth = gold reserves, military, characters), using
  `rules.victory.rankPoints` = 500/450/400/367/333/300/275/250/225/200, then 100 for 11th-25th place.
  `refreshVictoryPoints()` runs at game creation (worldData), so turn 0 already shows real scores.
  Goal and IVC points that have been earned stay on top (`vp.total.goals` / `ivc`).
- The fixture `victory_points` thresholds were raised to 1900/2000 to match the new scale.
- Standings overlay moved left of `.map-controls` (right: 62px).
- Ally hint groups render ONE speech bubble (the lead nation speaks), with `.speech-shields` for every nation
  in the group. `allyPlans.groupHintText()` merges routes that share a goal into one sentence (AllyRoute.mover/goal).
- Group hint bubble = big shields row + one name-free line ("We travel to X to threaten it."), built in MapView.renderHints.
  allyPlans.objectiveText only uses orders whose phase runs after movement (pre-move orders happen at the start hex).
- Letters: `letters.openLetterAt(host, hex)` pins a letter widget beside the hex (MapView.anchorAt/unanchor; follows pan/zoom,
  Esc or a left click closes it). The hex is the letter's destination. Write = pick a hex, then the widget. Right-click a hex
  (MapView.onHexContext) opens it. When a unit is selected, a quick right-click on open ground shows a menu instead
  (Move here / Write a letter); a right-drag still moves at once.
- Letter card has an "Anyone" choice (default): `requests.answerAnyone()` asks every ally with letters left; the first that agrees answers (one letter spent on it), otherwise the first refusal returns.

### Handoff: rulebook fixes, caravan top-up, forced-march preview, shields in dispatches
- Capture (255 `attack_pc`) and Destroy (250 new `destroy_pc`) are separate orders. Capture shrinks the PC one size; destroy leaves ruins. `applyPcFall` skips a PC an ally took earlier the same turn.
- Hire Army (770 `create_army`) now hires troops: params troopType/count/food, min `command.hireArmy.minTroops`, cost = recruitCost + `hireArmy.gold` (`hireCost`).
- Caravan trades (`market_buy/sell`, `nation_sell`) run in admin (priority 50), before recruiting. While planning (`!ctx.turn`), `missingFor(..., planning)` counts pending `market_buy` orders at the same hex. UI: `buyMissingButton` fills free slots with buys.
- `changePcOwner` records the owner in `mapOwners` when the old or new owner is the player or on the player's side. Replay names known capturers/losers.
- Encounters are unique world-wide (`encounterKey`); 10 original sites were added to `data/encounters.json`.
- Spells: research lists show depth (easy, then └ average, then └└ hard), hide locked spells behind "Show all", and explain the reason ("learn one of these first: …"). The character widget lists known spells with level and %.
- Drag-move: if normal MP runs out but a forced march reaches the destination, the order becomes `force_march` and the extra steps are drawn orange (`DestinationPreview.forcedFrom`).
- Dispatch text draws nation names as shields (`setNationGlyphs` in panels/resultLine.ts). Army sightings show a shield only. The replay panel follows its hex (`MapView.hexClientPoint`).
- Agents at a same-side PC get Guard Location as their first quick order.

### Handoff: starting artifacts, artifact chips, turn-start selection
- Starting artifacts come from the rulebook nation tables. They were parsed once from the text extract (name → id via names.json; Ecthelion II = c0606, Thorin II = c0807) and written into `characters.json` `artifacts`. Leftover nation artifacts were handed to a character at their capital. `scenario.json artifactPlacements` is now empty for both joverseer scenarios. Test: tests/startingArtifacts.test.ts.
- Effects are always read live from `character.artifacts` (`characterEffects`), so transfer, steal, drop and death remove them. `captureCharacter(..., taker?)` and `seizeArtifacts` give a captive's artifacts to the kidnapper or the guard that caught the agent (rulebook). Extras over the carry limit are left in the hex.
- UI: the character widget shows artifact chips (chest icon, gold; greyed out when alignment or rank makes them inert) next to spell chips. Tooltips come from `ui/logic/effectText.ts`. `rankChips(c, state)` shows "base (boosted)".
- `GameScreen.selectTurnCharacter` makes every turn open with the first unfinished character selected.

### Rulebook combat, combat viewer, order odds, UI polish
- Combat follows rulebook G-2/G-3: troop strength/constitution (E-7), per-type modifier avg of 8 figures (terrain/tactic tables in `rules.combat`), tactic ±10%, relations effect, rounds until a side is gone, damage split by constitution share, <100 troops disband. PC defence = (size + fortification) × (1 + loyalty/100). Tactic 'hold' removed. No per-nation climate tables yet (100) and no war machines.
- Losing characters: `rollCharacterFate` captures (held by the winning commander via `holdBy`, artifacts seized) / kills / wounds. Hostage escapes still run every ranks phase, including the capture turn.
- `ReportEntry.combat: CombatView` (battle | assault | challenge). UI `panels/combatView.ts` `showCombatView()`; playback opens it automatically for scenes carrying combat; dispatch rows get a "Watch the battle" button.
- `orders/estimate.ts` `estimateOrder()`: dry-runs an order on cloned state with a scripted RNG exploring both branches of each chance() (≤16 runs) → `OrderEstimate {chance, death, capture, wound}`. Order slots show a green→red % badge and a skull/blood-drop risk glyph (guard uses `rules.agent.guard` odds).
- In-game tooltips (`ui/tooltip.ts`, popover top layer) replace native `title` hovers.
- 'Clear Digits' @font-face (unicode-range digits → Verdana) is first in --font-ui/display/body and map canvas fonts: pixel fonts made digits unreadable.
- Briefing cover: leader card + settlements by size / characters by class / troops by type. Foreign army scenes in playback use a slim one-row strip. Balanced Dark Servants defaults on.

### Rulebook turn sequence, overrun, encounter order, pill pickers
- PHASES now follow rulebook X-10: admin, combat, emissary, agent, mage, recruitment, movement, postCombat (scouting/lore), economy, ranks. PC falls resolve right after combat. Armies fight where they start the turn; AI marches one turn and attacks the next (no move+attack in one turn).
- Movement blocking (rulebook E): `movement.blockRelationMax` 0 (only tolerant/friendly let an army pass, either way); forts need relation >= 1. `forcePastRatio` 3× troops pushes past, `overrunRatio` 5× destroys the blockers and kills their characters (`data.overrun`). Starting beside an enemy only pins if it ordered Defend.
- Assault/destroy/threaten/siege refuse PCs of nations on our committed side (`allyPcError`) and validate at planning time.
- `respond_encounter` ("Investigate Encounter", admin, uses a slot); the encounter dialog writes it; resolution moved to admin 'after'.
- Cast Spell: `practice: true` raises proficiency with no target; `effectTargetParams(effect)` drives which target fields the editor shows; candidates filtered by `validateEffectTarget`.
- Rank gains are appended to the character's last successful order entry ("Rank up: …") instead of a separate row.
- Balanced Dark Servants: `economy.balancedDarkStarvationFactorPercent` 50 halves starvation desertion.
- UI: `panels/pillPicker.ts` (character/PC/spell pill dropdowns with tooltips), army/company attachment line in the character widget, own plain marches use the slim playback strip at 3× speed, ×N badge above figures.
- Run tests with `npm test` (bare `npx vitest` from Git Bash fails to load suites on this machine).
- Research spell tree: candidates carry `group` (spell list) and `context` (known spell, greyed, never pickable); `withTreeParents` in orderEditor keeps a parent per depth so indented spells always sit under their own list. Depth is relative to the list's easiest spell (Teleport starts at average).
- Lost spells: Joverseer "Access to <list>" artifact powers now import as `spellAccess` effects (convert.ts `ACCESS_LISTS`; both joverseer scenarios' artifacts.json patched). House rule `magic.knownSpellOpensLostList` (on): knowing any spell of a lost list opens the list (rulebook F-4 is per spell). `hasSpellAccess`/`researchBlocks` now take `rules`; the lock reason names the artifacts that unlock the list. tests/ui/spellTree.test.ts.

### Rulebook economy, collapse, simplified army economy, courting neutrals (handoff)
- Rulebook upkeep (H-2): troops 6/3/4/2/2/1 gold, characters 20 per skill point, forts 500/level, docks, transports; tax at 100% by PC size (`production.goldBySize`). A shortfall raises the tax rate; above 100% the nation collapses.
- `state.armyEconomy {simplified, difficulty}` (title toggle "Simplified army economy", on by default). Simplified: no troop upkeep, troops cost `troops.simplifiedCost`. Off: upkeep reduced by `troops.upkeepDiscountPercent[difficulty]` (player/others). See balance.ts `armyUpkeepFactor`, `troopUnitCost`.
- Collapse (victory.ts `collapseNation`/`resolveCollapses`): bankruptcy, no commander, no major town/city. A collapsed nation issues no orders; armies desert; PCs lose loyalty, and at 0 any emissary takes them. The last commander cannot retire.
- Neutrals: attacking an uncommitted neutral makes it join the opposite side (`Nation.provokedBy`). Stand and Defend (840), as in the rulebook: it always stops an enemy leaving the hex through the 3 guarded sides (no evasive movement exists), unless that enemy overruns it. Starting in a hex with an enemy no longer pins an army otherwise (rulebook E). Title-screen options are collapsible cards (`optionCard`).
- Locate artifact is a roll: `effects.ts locateChance` (power penalty; `locatePercentPerMageRank` overrides, master ring 0.03 × mage rank).
- Market prices are integers in [minPrice, maxPrice] = [1, 50].
- Court letters (engine/diplomacy.ts): pick a neutral shield in the letter widget and send gold/resources. Gold value / `letters.court.goldPerPoint` (capped) is added to `Nation.commitment[side]` at once; conviction % = commitment / `commitThreshold`. Commit check stays in ranks.ts.
- Top bar gold popover (game.ts `goldPopover`): tax per PC, upkeep by item, each order's gold (`expectedGold().lines`). It updates on every order edit (write → setPendingOrders → renderTop).
- Army names (army.ts `troopArmyName`): main troop name + "plus" the other types present. Troop names use "with" (data, importer, save migration).
- Simplified army economy now also covers forts: `emissary.fortify.simplifiedResources` (timber/ore with the gold, paid once); fort upkeep 0. Off: fort upkeep gets the difficulty discount (`balance.ts fortUpkeepFactor`, `fortResources`).
- Glyph text: `panels/resultLine.ts glyphLine/appendValues` turns resource/troop/rank/morale words into glyphs; used in order errors, descriptions, hints and all tooltips (tooltip.ts).
- Army names: every troop type uses the nation's Joverseer troop name ("X with maces, plus Y with bows & Z").
- Title nation cards: an idling map figure beside each shield (`idleFigure`, shared 250 ms timer). Shields draw a wider copy of the banner underneath so transparent banner edges never show the field colour. Rhudaur (1650 n24) shield = `bannerhillmen` (crop of Runeboard Cards/Armies/hillmen.jpg).
- Orders can define `describe(state, rules)` for settings-dependent text; UI uses `registry.describe(code, state, rules)`. Recruit lists per-troop costs for the current army economy (one row per troop; `glyphLine` renders `\n`-separated rows compactly as glyph + number). No "rulebook" wording in player-facing text.
- Manoeuvres (430/435, `train_troops`) are free as in the rulebook: one type +`command.manoeuvres.troops` (1-10) training and commander +1-7 command; whole army +1-5 per type and +1-5 command for the commander and every other commander in the army. Training cap 100. `trainGain`/`trainCostGold` removed.
- Replay: any plain own move (army or character, entry with `data.path`, no combat, not failed) uses the slim strip, not a dispatch.

- Cast Spell availability fix: `spellBlock` (src/ui/logic/orderPicker.ts) now checks every optional target field for each targeted effect, instead of a fixed effect→field map. Before, spells such as heal were never accepted, so a mage whose only other spell couldn't be cast (e.g. conjure troops without an army) lost Cast Spell entirely. The probe also preselects a castable spell. Test in tests/ui/orders.test.ts.

- Ally plan marks (src/ui/logic/allyPlans.ts): `AllyMark` now carries `mover` ('army'|'character'), `characterId`, `armyId`, `arrives` and `destination`. `routeOf` returns the ordered `target`. When a move stops short, the reached hex gets "stops here this turn, short of XXYY" and the ordered goal gets a mark with `arrives:false`; the hint bubble says "as far as X this turn, on the way to Y". On the map (renderer.ts), seals show an army glyph or the character's best class glyph instead of letters; unreached goals are faded and dashed. In hexInfo, each plan shows portrait, ranks and health, or the army's troops. Test: tests/ui/allyPlans.test.ts.

- Spending expected income (`rules.economy.spendExpectedIncome`, default true): `spendableGold(state, nation, rules, phase?)` in economy.ts is the treasury plus max(0, next turn's net income). It is cached per state by turn, tax rate, PC/troop/character counts, and from the economy phase on it returns just the treasury. `goldShort()` builds the error "costs X gold, treasury has Y (+Z expected)". It is used by the generic order gold check (validate.ts), market buy, cast/research spell, improve/fortify PC, bridges, recruit `missingFor`/`maxRecruit`, and the UI recruit and buy-materials limits. The treasury can go negative during the turn; the end-of-turn forced tax rise covers it. Ransoms and gold transfers still need real treasury gold. Test: tests/spendable.test.ts.

- Hex hover card (MapView.updateTooltip): framed dark card. Title row is a terrain glyph (new 12×12 `TERRAIN_ICONS` in icons.ts: tSea…tWaste), the hex number and the terrain name. PC row is the owner's shield (or "?"), name (★ for capital) and owner. Chips show the size glyph with its level (1–5), the fort glyph with its level (1–5), and an anchor for docks. An armies row shows one shield per nation with visible armies (×N). Styles are in game.css (.tt-*).

- Finish-turn popup (game.ts refresh): the bottom "All orders set" button is gone. When the order progress turns complete, `completeSeen` fires `endTurnFlow()` once, 450 ms later, unless a modal is open or a hex pick is in progress. It does not fire on load, and dismissing it leaves the glowing Seal button. It fires again only after the orders go incomplete and complete again.

- Hex panel heading: the terrain glyph replaces the colour swatch, and climate is now a tag in the heading ("Climate: Mild") instead of a full-width kv row. `.kv` rows under `.hex-head` are capped at 380px so label and value stay close on the wide bottom panel.

- Ally seals now appear on every hex an ally acts on or travels to (MapView.setAllyPlans no longer filters to `affectsPlayer`), matching what the hex panel lists. The 'H' (help) seal still marks hexes that touch the player.

- Ally seals now use the shared rank art for classes (`artUrl('ranks', …)` via `scene.illustration` in renderer.ts; `rankSymbol` in hexInfo), the same images as the character lists. The pixel class icons are no longer used there. Seal radius is 7–12px.

- Ally seals are drawn at 25% opacity and become fully opaque when their hex is hovered or selected (renderer.ts uses `scene.hover`/`scene.selected`). The hex hover card lists that hex's ally plans (up to 4, each with a seal and its text, then "+N more"), using `scene.allyMarks`, which now carries `text`.

- Court letters are now conditional offers (diplomacy.ts). `CourtOffer.pcId` can promise a non-capital PC (`promisablePcs`), valued by `rules.letters.court.pcValueBySize`. `sendCourt` only adds commitment pressure and hands nothing over. `outstandingPromises` reserves gold, resources and PCs already pledged. `honourCourtPromises(ctx, neutral, side)` is called from `commitNation` (ranks.ts) and the aggression commit in combat.ts. It pays the promises of the side the neutral joined (gold may go negative, then the forced tax rise; resources come from the capital's stores; the PC changes owner if still ours) and voids the others (`AllyLetter.settled`). UI (letters.ts): neutrals get their own row, "Offer terms", a PC select, and the "Weighing it"/"Refused" verdict. Tests in diplomacy.test.ts.

- Court meter wording: the heading reads 'Won over to our side (X)' with an alliance glyph. The rival side's conviction gets its own line with its glyph, plus the rule 'first to 100% while leading by N points'.

- Court letters are immediate gifts again (this replaces the conditional-promise note above). `sendCourt` hands over gold, resources (from the capital's stores) and an optional non-capital PC (`giftablePcs`, valued by `pcValueBySize`) at once, and adds commitment pressure. A neutral joins when one side reaches 100% while leading by the margin. The promise and settlement code was removed. In the letter widget, the letter's hex PC (if ours and not the capital) is the default gift PC, and "Anyone" is now "All my allies".

- Spell and artifact pills were extracted to `panels/magicPills.ts` (`magicPills(state, c, rules)`). They are used by the order editor head and by the character popup (characterSheet.ts) for own and allied characters, replacing the plain comma lists. Allied plan cards (hexInfo) use an equal-width grid (`.ally-plan-grid`): name and health on one line, ranks below.

- `Order.why?: OrderPurpose` ('scout'|'home'|'emissary'|'agent'|'curse'|'artifact'|'company') is AI only. bot.ts tags lone-character moves via `moveCharacterToward(c, hex, why)` / `add(..., {why})`. `allyPlans.objectiveText` prefers it over guessing (e.g. "to scout the land around it"), so a plain commander walking to an enemy PC reads as scouting, not "to threaten it".

### Batch 12b: encounters, buyouts, voice bubbles
- Encounters: `data/encounters.json` `sites` holds 33 wiki-style sites `{title, years, hexes?, terrains, art, story, options[{label, free, neutral, dark}], word?}`. Sites are found directly; no trail stage for new events. A site tied to a hex fires there first, otherwise one matching the terrain and year.
- `respond_encounter` responses `choose` (param `option`) and `say` (param `word`). Outcomes go through `siteOutcome()` in `encounters.ts`; `siteStakes()` gives the UI the set of possible results without saying which reply leads where. New rules: `encounters.killChance`, `encounters.bonusRank`.
- Encounter UI: dropdowns only (choice, word, riddle answer, sorted so the answer isn't first); art from `site.art`; stake pills.
- Caravans: `market.buyout` flags goods whose stock hit 0, and their next price is multiplied by `market.buyoutFactor` (3).
- `buyoutPlan(state, side, rules)` in `market.ts` is deterministic, so all allies agree. It runs every `ai.buyout.everyTurns` turns and splits the stock equally. Bots buy their share in `planBuying` and sell surplus into a buyout.
- `allyCalls` adds a `kind: 'buyout'` letter to the player. Accepting it adds a market_buy order and keeps the character's other orders.
- Standings widget gains a stock column and a pulsing x3 marker on bought-out goods.
- Voices: `VOICE_LINES` in `voices.ts` holds the user-provided transcripts. `SelectionVoice.onLine` makes `GameScreen.speak()` draw a bubble that follows the camera for 2.2 s.
- The `rare` resource is shown as **Mithril** everywhere: `RESOURCE_NAMES` / `resourceName()` in types.ts for engine texts, the UI label maps, and `enumLabel`. The internal key stays `rare` so old saves still load.
- New games hand a starting artifact whose only powers are skill bonuses its bearer lacks to the nation's best character in that skill (same hex first) — see `buildGameState` in worldData.ts. Bots also pass such artifacts on in play (`planArtifactHandover`), and the artifact pill greys out with a hint.
- Starting artifact reassignment also covers spell-only items held by non-mages and spare weapons (only one combat artifact counts). It repeats until nothing moves.
- Weapon in use: `Character.weaponId`, read through `wieldedWeapon()` in effects.ts. It defaults to the strongest usable weapon and falls back to that if the chosen one is no longer carried. `characterEffects` drops the combatBonus of the other weapons. The order editor's artifact pills show a tick; clicking another weapon switches it as a free action, with no order. The rulebook has no shield artifacts and allows only one weapon, so there is no double wielding.
- Armies start with `setup.armyFoodTurns` (3) turns of rations sized to their starting troops, capped by carry capacity, unless the scenario sets food (`buildGameState`).
- Speech bubble (`.voice-bubble`, not `.speech-bubble`, which the ghost hints use): shown on every selection, even with sound off or autoplay blocked. It sits `radius*0.75` above the hex, using the new `hexClientPoint().radius` in screen pixels (`r` is the camera zoom, not a size).
- 775 Disband Army (`disband_army`, command.ts): anyone with command skill in the army can give it; the army is removed and its baggage lost. `disbandsArmy()` (army.ts) is true when pending orders empty the army (disband or transfer every troop with no refill, or a 775). Then the commander moves as a character: `move_army` validates and executes as `move_character` (planning uses `disbandsArmy`, the turn uses scratch `SCRATCH_DISBANDED`, written by 775 and by `dissolveEmptyArmies`). The UI offers Move Character instead.

### Pixel font: monogram everywhere
- `src/ui/fonts/monogram-extended.ttf` (CC0, datagoblin; credit in `public/font-licenses/monogram.txt`) via @font-face in `style.css`.
- `--font-display/ui/body` all monogram; a global rule forces it on every element with `font-synthesis: none` (no fake bold) and `font-size-adjust: ex-height 0.56`.
- Canvas: `canvasFont(px)` in `src/ui/map/theme.ts` (`PIXEL_FONT_SCALE` = 1); renderer uses it for every label.
- `@fontsource/*` imports removed from `main.ts`; the deps in package.json are now unused (left in place).

### Top nations: animated rank changes
- `renderStandings(el, state, rules, settled = true)` in `src/ui/panels/standings.ts`. `last` holds the top three ids and VP as last shown; when the turn changes, rows slide from their old place (climbers scale up, rise above, glow green; fallers sink, flash red), newcomers come up from below, dropped nations leave as fading ghost rows, VP count to the new total with a +N/-N badge.
- Gotcha: `refresh()` passes `settled = !this.busy`, so renders during turn playback don't use up the animation; `endTurnFlow` re-renders the standings once `busy` is cleared. Skipped when the overlay is hidden or reduced-motion is on.

### Esc opens the menu
- `onKey` in `src/ui/game.ts`: Esc still closes the top modal, the report or a hex pick first; when nothing is open (and not busy or typing) it calls `quit()` (the "Leave game?" menu dialog). A second Esc closes that dialog.

### Map landmarks, dragons, snow, Mount Doom (visual only)
- `data/landmarks.json`: kind, name, Joverseer hex labels, optional `scenarios`. `src/ui/map/landmarks.ts`: `landmarksFor(scenario)`, `dragonSightings(state)` (last dragon encounter per dragon from the player's reports, until driven off or joined an army), `landmarkSprite(kind, R, frame)`: code-painted pixel art, cached; `ANIMATED_LANDMARKS` use the map tick (4 frames); `LANDMARK_SIZE` shrinks some (Beorn, Rhosgobel, troll caves).
- Renderer step 6b draws them before settlements at half a hex; in a settlement hex they shrink into the lower-left corner; faded under fog; hidden in the ownership view and below zoom 9.
- Caradhras is not a sprite: `terrainStyle` 'caradhras' paints that mountain tile fully white.
- Snow is falling flakes only: `snowfall()` in `theme.ts` (mountains + north of Angmar's range, not in summer; Angmar heavy; Caradhras always). MapEffects uses it instead of the old climate rule.
- Mount Doom: extra glow, lava, ash plume and eruptions in `ambience.ts` (volcano style hex).
- Gotcha: native `<select>` popups ignore `font-size-adjust`; `select option` is enlarged 1.35em in `style.css` to match.

### Scrolling settlement names
- A name too long for its plate is not cut with "…" while the map animates: `renderMap` returns `marquees` (CSS-px boxes) and `MapEffects` draws them each frame, clipped, holding 1.4 s then gliding left in a loop. With reduced motion (tick 0) the renderer falls back to "…".

### Order fixes (caravans, influence, manoeuvres, relations, pill lists)
- Transport by Caravans crashed the editor: its product list includes `gold`, which had no `RESOURCE_ICONS` entry. `resourceChoice` handles gold itself.
- `OrderDefinition.hidden`: still executes but `registry.list()` leaves it out. `influence_pc` is hidden (Influence Up/Down replace it; old saves, bots and tests still use it).
- Optional params can name their empty choice: `emptyLabel(code, param)` in orderEditor ("Whole Army" for train_troops troopType), passed to `pillPicker({ emptyLabel })`.
- 180/185 relations (admin.ts): allies (same allegiance) can only be upgraded, the opposing allegiance only downgraded; if either side is an uncommitted neutral, any level. User decision (not the rulebook's friendly/hated limits).
- `.pp-option` sets its own dark text colour (buttons inherited white).

### UI batch: defend, glyphs, spell families, army clicks, ents, order hints
- Stand and Defend overlay: tinted neighbours were placed at edge-midpoint x sqrt3 (1.5 R); the neighbour centre is midpoint x 2. Side choices are words with a mini hex (`sideGlyph`), not arrows.
- Enum params whose values are all troop types or hex sides use `pillPicker` with glyphs (`enumGlyph` in orderEditor); `enumLabel` gives full troop names ("Heavy cavalry").
- `Candidate.heading` draws section rows in `pillPicker`; spells get families from `SPELL_FAMILIES` (orders.ts, by spell list) for Cast and Research.
- Attack Enemy or Nation: empty choice reads "All enemies at hex"; unavailable when the commander's army has no army move this turn and no army it may attack in its hex.
- Clicking our army in the hex panel (`onSelectCharacter`) or the army card of an army we only travel with selects its commander.
- Character card: army line clamped to 2 lines (explanation in tooltip); spell/artifact pills capped at 2 rows with a "+N more" toggle (`collapseOverflow` in magicPills.ts).
- Order menu: the description is an absolutely positioned panel beside the menu (`.order-hint`, flips right via `.hint-right`), so its length never resizes the list (that caused hover flicker). Popovers default to overflow:auto; `.order-menu` sets visible.
- Landmark `ents` at 2317/2416 (Fangorn), size .8.
- Relation orders: `relationChangeBlock` (admin.ts) is shared by validation and the UI nation list, which shows blocked nations as locked.
- Order picker button: the name keeps `min-width: min-content` and the row wraps, so price pills drop to their own line instead of overlapping the text; the caret is absolutely positioned.
- Recruit/Hire troop list: each type shows "up to N" (`recruitMax`: stores, treasury, PC points) and the cost of one troop (`recruitNote` in orderEditor).
- Product lists (`resourceChoice`) show "up to N": PC stores for Sell to Caravans and caravan transport (origin PC), the nation for Nation Sell and Nation Transport (other unbesieged PCs), treasury after fee for caravan gold, treasury and caravan stock for buying.
- Lonely Mountain (lonePeak style): ground and region colour are the plains colours; only the peak keeps snow.
- Landmarks and dragon sightings are drawn before the fog of war (renderer step 5b), so the fog clouds cover them.
- Landmark `gollumLake` ("Gollum's cave") at 2310, the mountain hex below Goblin-gate: cave mouth, dark lake, boat, blinking eyes.
- Hex hover tooltip (MapView.updateTooltip) lists landmark names, special peaks (`PEAK_NAMES`: Caradhras, The Lonely Mountain, Mount Doom) and dragon sightings.
- Carrock landmark removed (the PC is there). Argonath: one king per hex, 2619 and 2719, either side of the Anduin.
- Ruins of Khazad-dûm (2950): animated red fire glow and embers in the gate. Ents animated (sway, raised branches, stepping, blinking).
- Forest birds over Dunland (`inDunland` in theme.ts, displayed 1415-2020) are drawn black, in flocks of 6 instead of 3: the crebain.
- Pick Up Food defaults to all the food in the stores at the army's PC, capped by what the army can still carry (`defaultParams`).
- Choice notes read "max N" (not "up to N"); Purchase from Caravans shows the unit price as a gold glyph + "N each".
- vite.config.ts: `cacheDir` is `node_modules/.vite-test` under Vitest. The dev server's lock in node_modules/.vite made every suite fail with "reading 'config'" while `npm run dev` ran.
- "+N more" opens a popover (`.spell-popover`) holding the hidden chips (moved, so listeners stay), returned on close. Esc with any popover open no longer opens the game menu. In the character card the list's max-height is the space left down to the card's bottom; the head aligns to the top.
- Troop tooltips (`troopTitle` in logic/nation.ts): attack (strength), defence (constitution), best/worst tactic, on troop chips, army stacks, troop pickers, combat view and briefing.
- Mûmakil animated (legs, rocking body, trunk, ear, pennant).
- Victory conditions render via `ivcLine` (panels/ivcLine.ts): glyph per kind, targets in pills; briefing and sidebar.
- `ivcLine(state, me, cond)`: pills show only the target; hovering gives its state (town owner unless hidden, our artifact holder or "whereabouts unknown", character alive/dead and nation, progress). Webs also at 2714 and 2815.

### Order-family pills (UI only)
- Order menu rows are families (`src/ui/logic/orderFamilies.ts`); their pills now come from
  `familyOutcomes()` in `src/ui/logic/outcomes.ts`: the union of every mode's `orderOutcomes`.
  One pill per icon: gains and losses share it ("−12 to +8", "±1", "±troops", tone 'mixed' = neutral);
  neutral texts drop when a signed one exists. Pill row wraps under the order name (game.css).
- Change Taxes card shows the exact loyalty/turn and gold vs current rate for the chosen rate.
- `Outcome.tone` ('gain'|'loss'|'mixed') sets the pill colour explicitly; otherwise the text sign decides.
- Every order code now has an outcome entry (relations ±1, trade gold ±, transport fee, hostages, artifacts…).
- A family whose modes cost differently shows no price pill on its row; the hover hint lists
  "Costs: mode: price · …". `VARIABLE_COST` in orderEditor.ts marks parameter-dependent prices.
- Gotcha: `npm test` fails every suite ("reading 'config'") while `npm run dev` is running, even
  with the separate test cacheDir. Stop the dev server before running tests.
- Withered Heath dragons (landmark `heathDragon`, hexes 2903/3103) now fly in the ambience layer
  (`src/ui/map/ambience.ts`): one wide wobbling ellipse per landmark hex around their centroid, with a ground
  shadow. The effects canvas is ABOVE the fog: flyers are clipped to a Path2D of the admitted `tiles`
  (visible hexes when the fog layer is on). Do the same for any new flyer. The static sprite in renderer.ts is only used below zoom 22 or with reduced motion.
  A dragon encounter sighted on a heath hex replaces that hex's flyer.

### Turn playback revamp (UI only)
- `playScenes` (src/ui/replay.ts): 1) every march at once via `MapView.animateMarches(MarchMove[])`: one camera
  framing (fitCamera over all routes, zoom ≤ 56), all units step hex by hex together on `.march-layer`, no panel or
  buttons (Esc stops; a safety timeout ends a stalled loop), then `restoreCamera` returns to the view; 2) result scenes hex by hex (sightings and plain own moves dropped; a failed/blocked own move
  reports at its last hex); 3) placeless results (season, national) in one `.story-board` dialog.
- Small story scenes are no longer separate dialogs: `renderResult` puts `storyFilm()` in a second grid column
  (`.result-line.has-film > .result-film`, built lazily by IntersectionObserver; click = large `watchStory`). This
  applies to the dispatch and the report screen. Battles/duels still open `showCombatView` full screen.
- `scene.marching` is now an array (static standards hidden for every animated army).

### Map adviser — Realm counsel follows the bot economy (2026-12-20)
- `src/ui/logic/counsel.ts`: `counsel(..., strategy)`; Realm tab = inner `realm()`, Character tab = rest. Both end in `unique()` (dedupe by order code / action+target, max 2).
- Deficit is the normal state: Realm says "Upkeep runs N gold over income" and offers, in order: local `market_sell` (least amount closing the gap, keeps `ai.resourceKeep` / food reserve), `nation_sell` from the capital (least percent), then `set_tax` (emergency rate when reserves can't ride out `ai.reserveTurns`, else one `ai.tax.step` if avg loyalty >= `highLoyalty`). Fallback "Keep selling". Never "cut expenses".
- Then: hostile troops within `THREAT_RADIUS` of a town (intel, capital first, skipped if our nearby troops >= `safetyRatio`x), hungry army (`pick_up_food`), PCs below `ai.lowLoyalty` (`influence_up`), easing taxes when avg loyalty < `tax.lowLoyalty`, recruiting into the smallest army below `armyTargetTroops`.
- Recruit / ease-tax are gated on `projected>=0` (next-turn treasury), not on net income.
- `offer()`: selected character -> `action:'plan'`; another character -> `action:'focus'` (selects them, stays in Realm, where the same tip becomes a one-click order).
- Tests: `tests/ui/counsel.test.ts` (insufficient sale, pending sale, nationwide sale, focus->plan, tab separation). Not yet checked in a browser.
- Autofill (order editor) now calls `autofill(state, rules, registry, charId, picks, limit)` in counsel.ts: adviser `plan` tips first (Realm, then Character), then shortcuts; one per type, validated together, and any order that lowers next-turn gold is dropped if `headroom()` (expectedGold minus the bot reserve) would go negative. Gotcha: `recruit` validates even at 0 gold (debt), so this gate is what stops repeated levies.
- Map controls (game.ts): Animations button removed (always on; the saved playback preference is no longer read,
  `playback()` is 'cinematic'). "Layers" is a hover/focus/click menu (`.layers-menu > .layers-pop`); "Legend" toggles
  `.legend-strip`, a horizontal strip of side-by-side `.lg-sec` sections (notes as hover titles) above the controls.
- Victory-condition lines (`ivcLine`): no leading glyph (pills carry theirs). Pill hovers describe the target, not
  only progress: artifact (alignment, powers via effectText, usable-by, required rank), town (size, fort, capital, hex,
  owner when known, loyalty if ours), character (nation, ranks, alive/dead), counters explain what counts.

### Guided tour + adviser text (2026-12-20)
- `src/ui/tutorial/steps.ts` `tutorialSteps(state, rules)`: pure step list built from the live game (capital, a character, biggest army, nearest ally/enemy/neutral PC the map shows via `isPcVisible`/`mapOwner`). Step = title/body + optional `hex`/`zoom` (camera), `select`, `show`, `tab`, `spot` (CSS selector to ring), `mark` (map highlight). Steps whose subject is missing are dropped.
- `src/ui/tutorial/tutorial.ts` `Tour`: stages each step, draws a fixed `.tour-ring` (clamped to the viewport) via rAF, renders into the adviser bubble; arrows/Esc; on end restores selection, camera and hidden panels; `mepbm.tour.v1` in localStorage.
- Adviser: on turn 1 until answered, the bubble shows only "New here?" Show me / Skip (no tabs, no advice). Scroll icon beside × restarts the tour. Game passes `openTab`/`showPanel`; Report button has `data-tour="report"`; PC info section has `.pc-sec`.
- `src/ui/panels/adviceText.ts` `adviceText()/appendAdvice()`: glyph pills (appendValues) + dotted glossary terms with tooltips (first use per text, numbers from rules). Used by tips, tip buttons and tour bodies.
- Tests: `tests/ui/tutorial.test.ts` (both campaigns: coverage, only own/known hexes). Tour verified in Chrome via Playwright (26 steps, no page errors).
- Tour map marks use `MapView.setMarks(hexes)` / `scene.marks` (gold outlines, kept across setState), not `setHighlight` (that draws a movement route). Glossary terms carry their own glyph; `appendValues` now draws `{:iconName}` tokens (used in tooltips: terrains with army/character costs, PC sizes, fortification levels, docks, movement incl. forced march).
- Tour steps are structured: `body` (lead-in), `points` (bullets), `table` ({head, rows}; `{:icon}` allowed in heads), `after`; rendered by `adviceBlock()` (adviceText.ts) with one shared term-tooltip set per step. Roster tabs: `.left-panel` is a size container; under 400px only the active tab shows its label. Character widget arrows show a TAB keycap.
- Adviser text: `[Label]` draws a copy of a real control (`UI_PILLS` in adviceText.ts: Autofill, End turn, Orders, Report, Roster, Choose order, Shortcut buttons, roster tabs, Realm...); unknown labels stay as text. New `taxes` icon (open chest with coins); glossary sizes use `PC_SIZE_ICONS` (major town has its own icon).
- Pills may carry `target` (selector of the real control): during the tour every named control gets a thin `.tour-ring-minor`, the hovered pill's ring glows. Keycap pills: `[Tab]`, `[Shift+Tab]`, `[Q]`, `[R]`, `[O]`, `[Esc]`, `[Ctrl+Enter]`; `[Write]` = letters button. Orders button has `data-tour="orders"`.
- Water (rulebook): characters cross water (order 810 = hex distance between land hexes, cannot stop on water); armies need enough transports and sail as a navy (`movement.navyPoints`). Glossary/tour text follow this; `characterCost` null for water only means "cannot stop there".
- Tour step hooks: `plans` (game `tourAlliedPlans`: unfold the tray, open the first letter, undo on leave), `letter` (open the letter card at a hex, close on leave), `dock: 'left'` (adviser at the map's left edge, bubble ≤300px). Adviser fonts reduced 2px.
- Letters polish: letter card puts "Neutrals" label + Progress button on their own header row (`.letter-neutrals-head`), so the card no longer overflows. `send_gold` refusal names only the relevant alliance (or says the player is sworn to none) instead of "Free Peoples or Dark Servants".

### Bot emissary companies (safe rally)
- `NationBot.planCompanies()` (bot.ts, run first in `planCharacters`): free emissaries that would pick the same foreign PC (`emissaryTarget`, claim `company:<hex>`) gather at a **safe own PC** (`safeRally` = own PC, not `dangerous()`), under the member with the best Command rank (needs 2 free slots). All there → `create_company` + `move_company` (leader), `join_company` (members); otherwise the others travel to the rally hex (`why:'company'`) and the leader waits.
- Formed bot companies: at a safe foreign PC every member `emissaryAct`s (emissary phase precedes movement); otherwise `move_company` toward a new target, or `disband_company` when none is worth it.
- Fallback = old behaviour: no commander / no safe rally within `rules.ai.companyRallyTurns` (1) → emissaries go separately, now labelled `why:'emissary'` ("to work on X's loyalty"), not "to join a company".
- Gotcha: `join_company`/`move_company` validate against the *player's* `pendingOrders` (`willLeadCompany`), so the bot adds them with `skipValidate`; create(-16) → join(-15) → move(1) all resolve in the movement phase of one turn.
- Same-nation companies need no relations (`companyAllowed`); bots don't form cross-nation companies.
- Voices (selection): `src/ui/voices.ts` + `src/ui/voiceQuotes.json`. All 374 clips are 100% Windows speech (David/Zira) + ffmpeg per-voice pitch/echo, rendered offline by `scripts/gen-voice-quotes.ps1` (`-Force` re-renders; edit `$styles` to retune). No ElevenLabs/Kokoro/Runeboard audio. `lines`: 14 people banks x 3 short lines -> `public/voices/<bank>-<i>.mp3`. `quotes`: every named character (332) has a first-person quote <=7 words with a voice bank -> `public/voices/q/<slug>.mp3`; played on the first selection each turn (`select(c, scenario, turn)`), else a people line. `voiceBank()` uses the quote's voice, else nation/look/gender. While a line plays, every portrait of that face talks nonstop (`talk(id, until)`/`hush(id)` in `panels/speaking.ts`, until clip ends). Test: `tests/ui/voices.test.ts`.

- Army names: `troopArmyName` (src/engine/army.ts) now joins main and other troop types with ". " instead of ", plus " (e.g. "Beorning footmen with battle axes. Woodman footmen with hand axes").
- Music: procedural, no audio files. `ui/logic/musicScore.ts` (pure, tested in `tests/ui/musicScore.test.ts`) composes seeded 8-bar phrases per mood (`title` D dorian + frame drum, `game` A aeolian sparse, `end` G mixolydian): pad/bass chord per 2 bars, harp arpeggios, lead motif A A' A B ending on the tonic. `ui/music.ts` synthesises it with WebAudio (recorder lead, plucked harp, saw strings, triangle bass, noise+sine drum, generated convolution reverb), lookahead scheduler, crossfade between moods. API: `playMusic(mood|null)` (called in `app.ts` startGame/showTitle and `endScreen`), `duckMusic(s)` (voices.ts ducks under clips), `musicEnabled/setMusicEnabled/onMusicChange` (localStorage `mepbm.music`, on by default, independent of SFX). Toggles: top bar note icon and title menu "Music". `sound.ts` now exports the shared `audioContext()` that resumes on the first pointer/key gesture.
- Gotcha: if every suite fails with "Cannot read properties of undefined (reading 'config')" and `.vite-test` is already separate, delete `node_modules/.vitest-cache` (corrupt vitest module cache).

- **Map polish (crown, hex chips)**: capital crowns are centred on the hex (`crownAnchor` x = 0 for every size in `paintPc`). The waving own-PC flag in `ambience.ts` was removed (the villager stroll at zoom 48+ stays). Unit counts stay as the floating pill (`badge()` in `renderer.ts`, "2A" / "×N"); over a standard it sits just above the flag top (`sprite.oy / sprite.r * size`). Gotcha fixed: `title.css` had a global `.chip-row` 3-column grid that broke the hex panel's "Give orders" chips; it is now scoped to `.balance-list`, and `.chip` is `nowrap`.
- Toasts: `toast(text, kind, ms, { center: true })` (modal.ts) shows an announcement centred over `.map-host` (falls back to the viewport). Used for "Turn N begins" and the allies' calls for help; other toasts stay bottom-centre.
- END TURN: `sealBtn` moved from the top bar into `.orders-foot`, a footer pinned under `.orders-content` in the Orders panel (game.ts); `OrderEditor` now renders into `ordersContent`, so the footer survives re-renders. Styled as a wide red button in command.css (`.orders-foot .seal-btn`); still hidden when the game is over and with the bottom panel (E).
- Withered Heath flyers (`ambience.ts`) are no longer clipped to visible hexes: like all scenery/landmarks they show under fog of war.
- Roaming scenery: `ROAMING_LANDMARKS` (landmarks.ts) = heathDragon, mumakil, caravan, chariot. At zoom 22+ with motion allowed, the renderer skips their static sprite and `ambience.ts` walks one per landmark hex on a meandering path within the region (`wander()`: mixed sines, no loop; `PACE` hexes/s, `REST` = grazing stop period via warped time; sprite mirrored when heading west). Reduced motion / low zoom: static sprite in its hex as before.
- Pill picker trigger (`.pp-trigger`) is `height:auto` so wrapped troop max/cost pills stay inside the box.

### 2026-12-20 - Campaign usability
- ROADMAP.md tracks the review, verified changes and player validation targets.
- Game HUD keeps national readiness in the footer. Ranks & prices opens the existing standings overlay.
- Briefing prose and report details use Georgia. Centered map toasts hide while reports are open.
- OrderEditor.taxImpact shares income and loyalty calculations between order cards and the Autofill tax review.
- Cancel rejects the proposed batch. The advisor names the character with room for an order.

### 2026-12-20 - War council and first campaign
- screens/opening.ts uses scenario holdings and ranks for setup and current national data for Strategy.
- panels/council.ts provides objectives, last-known sightings, optional routines, report history and display controls.
- GameState.routines is optional. prepareRoutines runs after resolution before autosave. Invalid batches stop as a unit.
- projectedEconomy uses pending taxes for estimates without increasing the order spending allowance.
- The short first-turn guide and full tour coexist. Display preferences are local to the browser.
- See ROADMAP.md for screenshots and docs/PLAYTEST.md for remaining human validation.

### 2026-12-20 - Council Hall and Book of Deeds
- GameScreen.openCouncil opens the Hall or Guidance. The original national briefing is now under Realm records.
- panels/adviser.ts hosts only the requested full tour. Optional guidedCampaign and autoCouncil flags travel with saves.
- logic/deeds.ts validates chapter suggestions, counts active slots and stores result achievements locally.
- logic/routines.ts manages eligible per-card repeats. Interrupted requests stop and can be acknowledged by character.
- Council dialogue uses player reports and counsel. scenery.councilTable renders the national chamber.
- Run node scripts/smoke-council.mjs for 50 starts and npm run smoke for the two end-to-end flows.
- ROADMAP.md links the current screenshots and records remaining human playtests.

### 2026-12-20 - Contextual Council walkthrough
- Council and Deeds call OrderGuide.start to select a character and highlight a live slot. OrderEditor pins the suggested mode with its draft parameters.
- The guide writes no orders itself. Dismiss preserves drafts. scripts/smoke-council.mjs exercises entry, selection and dismissal across both eras.
- Recruit cap (rulebook 400s/770): a PC's recruits are shared by all Recruit/Hire Army orders that turn (`command.recruited.<pcId>` turn scratch). A later order now takes what is left (count clamped in `execute`, cost paid on the clamped count) instead of failing; it fails only when nothing is left (Hire Army: when fewer than `hire.minTroops` remain). One command order per character per turn is enforced by `checkOrderSet` (type clash) and the slot menu.
- Council = one small minimizable popup on the map (`panels/councilDock.ts`, state in localStorage `mepbm.council`): animated chamber (`councilTable` in scenery.ts; speaker = whoever the next suggestion is for), this turn's to-do list (built in `GameScreen.renderTodo` from `planning()`: "Orders for everyone" then up to 5 suggested orders with "Show me how", ticked when drafted), the step guide, then the roster strip. No Council modal, no Deeds/achievements, no guided/meet-each-turn flags. Repeat orders live on each order slot (↻). Menu (`panels/settings.ts`): Realm records, save/load, shortcuts, main menu, sound/music/display; Esc opens it. Realm records (`screens/briefing.ts`) opens on a new campaign with "?" / "Start".
- Council to-do: first item is a stepped checklist (`GameScreen.orderStep`): 1 order to a commander → 2 → 2 to a mage → emissary → agent → finish all orders; role = character's highest rank, roles the nation lacks are skipped. Every item's "Show me how" runs the step guide on a suggested order. Item detail = the order label as glyph pills (`Counsel.plan`), the counsel prose is the hover tooltip. Roster strip no longer has the "x/16 orders / Next" button.
- Text sizes: New Campaign shrinks pixel text via `font-size-adjust: ex-height 0.42` on `.setup-body` (title.css); Realm records copy ~70% of original (briefing.css), Georgia drop cap.
- Council completion + levels: a to-do item that becomes done turns green, flashes and folds away (`CouncilDock.celebrate`, keyed by `GameScreen.todoOpen`, sfx `done`); finished items leave the list and up to 4 open suggestions refill. Council level = player experience across games: +1 XP per completed suggestion (once per key per turn), stored in localStorage `mepbm.councilXp` (`src/ui/logic/councilLevel.ts`, xpToNext = 4 + 2·(level−1)); header "Council · Level X", XP bar, level-up stamp + fanfare.
- Order dropdown removed: `renderQuickOrders` lists every playable order family as a button (2 columns, grouped by section; first playable form, influence up/down by ownership); empty slots say "Free slot · pick an order above"; a set slot shows a static title, its form buttons switch mode. OrderGuide rings the suggested button (`.quick-order[data-family]`) and its "Add <family>" button adds the exact suggested order.
- Order timing: order buttons and slots are listed as the engine runs them (`compareOrderTiming` in logic/orders.ts: PHASES index, then priority, then order number; `sortCharacterOrders` uses it). Buttons sit under phase headings (PHASE_CATEGORY); Move is a normal button in Movement. A dawn→dusk bar (`timingBar()`, icons `dawn`/`dusk`) runs beside both lists; slot 1 / last slot numbers carry early/later tooltips.
- Council tasks by level (`src/ui/logic/councilTasks.ts`, `GameScreen.taskStep`): level 1 = basic order steps; level 2 = tactics (recruit, train, influence, patrol, sell, food); 3 = building (improve, fortify, research, camp, hire army, new character, artifact); 4+ = victory goals from the nation's IVCs (march toward / take a hold_pc target, hunt a character, gather artifacts, duels). Done = such an order drafted this turn; `planOrder(ui, codes, extra)` (deeds.ts) builds the "Show me how" order. XP per task: `taskXp` (tier value).
- New turn: `playTurnCard` (screens/turnCard.ts) letterbox + rising sun + "Turn N / Season Year", skippable. End Turn glows once every character has ≥1 valid order. Scout scenes draw found foreign armies/characters (from intel of the scouted hexes). `describeSnapshot` says "major town" and omits "none" fortification.
- Council tiers now 2 tactics (+cast spell), 3 building, 4 intrigue (steal gold, sabotage, sway a neutral = upgrade_relations to an uncommitted neutral or court letter, influence down, challenge, destroy bridge), 5 war (take/destroy enemy PC, attack army, ask an ally = any ally letter this turn → "Write letter" button, assassinate), 6 victory goals. XP per task = tier (goals 6).
- Player level = Council level (localStorage `mepbm.councilXp`), shown by `playerBadge()` (title.ts) above the main menu and in the New Campaign header. Portrait screens ≤1000px wide get `#rotate-device` (index.html + style.css) and the app is hidden.
- Small screens: `installFitScreen` (src/ui/fitScreen.ts) sets CSS `zoom` on <html> so the layout stays at ≥1366×768 CSS px and scales down uniformly. Under zoom Chrome reports rects/clientX in screen px but positions in CSS px: use `layoutRect`/`layoutPoint`/`layoutViewport` for anything placed from measurements (map pointer/resize/drag, tooltips, popovers, tutorial rings, replay panel). Portrait ≤1000px still shows the rotate screen.
- Deploy: `npm run deploy` (build → scripts/stage-deploy.mjs copies dist/ to .deploy/middleearth/ → `wrangler deploy`). wrangler.jsonc publishes Worker "middleearth" (static assets only) on route agonia.games/middleearth*; the main site is the separate Worker "agonia-site". Live: https://agonia.games/middleearth/
- Council beacon: on a new game (no history) `CouncilDock.beacon(true)` pulses the popup and shows a "Start here" tag beside it; it goes away on the first click in the popup or the first completed item.
- Tour bubble (.adviser.touring) z-index 40, above the Council popup (34); the Start-here beacon hides during the tour.
- Eagles' Eyrie: the landmark sprite is the eagle only (no crag); 'eyrie' is in ROAMING_LANDMARKS, so with motion two eagles per eyrie hex wheel in wide drifting loops (~3-5 hexes) in ambience.ts, gliding half the loop; static eagle when motion is off or zoomed out.
- Roaming scenery under fog: `ambience(..., visible)` (MapView passes `scene.visible` when the fog layer is on). Walkers, eagles and heath dragons whose ground point is on an unseen hex are drawn on an offscreen veil, tinted #dcc79c at .45 (source-atop) and laid down: faded but visible. No shadows under fog.
- Inline nation glyph is now `nationBadge()` (heraldry.ts): round, gold-ringed disc with the arms, like the city labels (28px, `.nation-badge`). Used in hex/unit nation tags, pills, result lines, relations and standings; large shields (topbar, letters, combat) unchanged.
- Start-here is now a spotlight: `CouncilDock.beacon(true)` appends `.dock-spotlight` to body (z 900): a dark shade with an even-odd clip-path hole around the Council (follows it each frame via layoutRect) and the "Start here" note with "Got it". Cleared by Got it, clicking the shade, using the Council or completing an item; hidden while a modal (.overlay) or the tour is open.
- Council task detail line (level 2+) now reads "<Character> can do it" (letters: "Send a letter to an ally"); the tier name (Tactics/Building/...) is no longer shown.
- Autoplay toggle (topbar `.autoplay-btn`, `setAutoplay` in game.ts): when on, `endTurnFlow(true)` fills the player's orders with `generateNationOrders(state, playerNationId)`, seals without dialogs, plays the results, then starts the next turn after 1.5 s. Off = stops after the current turn; stops on game over, resolution error or an open modal. Council XP is not earned while autoplay is on. Session-only (not saved).
- End screen: a fallen player nation (eliminated or bankrupt) is always a defeat (`declareGameOver` checks it first), even if its alliance leads. Neutral offers: `rules.allegiance.maxOffersPerTurn` (1) caps new offers map-wide per turn; neutrals are tried in shuffled order; new offers avoid PCs asked for by pending/recent offers (`buildDemands(..., avoid)`). Test: tests/allegiance.test.ts.

### 2026-12-21 - Navies and pixel art
- Orders 794, 798 and 830 share optional GameState.anchoredShips[nationId][hex]. Use transportsNeeded and shiftShips in army.ts. Anchored ships still incur upkeep.
- planArmyMove with naval:true covers water, river banks and shore stops. The order editor, ally previews and AI use the same planner. Legacy direct port-to-sea Move Army routes remain supported.
- fightNavalBattle resolves before land combat. Warship ratings in rules.json follow nation number for 1650 and 2950. Simultaneous damage and the 3% open-sea hazard rate are solo estimates.
- tests/movement.test.ts and tests/ai.test.ts cover navigation, loading, upkeep, hazards, ship screening and AI landfall.
- characterSprite in sprites.ts retains existing pose anchors. turnCard.ts and turnCard.css render a capital-specific dawn with reduced motion and skip controls.

### 2026-12-21 - Campaign visuals and illustrated fleet reports
- Map renderer adds blended edges, seasonal forests/water, animated mist and fortified flags. Extra ranks are restricted to own forces. Storm forks use existing weather bands.
- Naval reports include sunk (warships, transports for each side), drowned, fleetNations and viewerSide. renderResult shows exact losses, storyFilm uses representative ships. Old dispatches retain their text.
- Battlefield assaults include a trebuchet. Portrait equipment badges require an explicit matching viewer. HUD styles live in command.css and council.css.
- Chrome checks covered 1650/2950, order overflow at 1024/1280/1440, terrain palettes and sample assault and naval scenes.

### Shore fleets and settlement icons
- Map renderer uses shipSprite with moored=true for land-based fleets. All phases share one frame with furled sails, stowed oars and an anchor. Water travel keeps its animation.
- Own unassigned ships use a hull or a compact anchor on occupied hexes. This display does not issue order 794 or change fleet ownership.
- paintPc adds courtyard shading, outlined card skylines, distinct small settlements and scaled gatehouses. Checked all sizes and a crowded Corsairs port in Chrome.

### 2026-12-21 - Order details cards
- Order descriptions are written for `orderDetail()` (src/ui/logic/orderDetails.ts): an optional difficulty word first ("Automatic." / "Easy." / "Average." / "Hard." / "Very hard." / "Varies.", taken from the rulebook order table and set only where the engine rolls or the rulebook agrees), then a lead sentence, then one fact per sentence. Lines after the first newline are value rows (recruit prices).
- `orderDetailsCard()` (orderEditor.ts) shows the difficulty chip in the summary, the bold lead line and one glyph per fact (keyword rules in `RULES`, first match wins, rank glyphs follow the rank named). Text goes through `appendAdvice`, so terms get tooltips.
- Numbers that come from rules.json are interpolated from `RULES` (hire army, manoeuvres, equip/ship costs, food carry, movement points, company size, threaten force); no more config keys leaking into text.
- resultLine tokens keep ranges together ("+1-5", "1-10 command"), including in dispatches.
- tests/ui/orderDetails.test.ts checks the parser and that every order has a lead and no leaked keys.

### Map readability and road artwork
- renderer.ts reserves settlement captions, sprites and badges in screen pixels. Stack badges look for free spaces, with priority for the selected hex. Crowded rows may omit the owner subtitle.
- MapView.speechPosition uses the same label bounds for spoken lines. MapEffects clears weather and selection bursts under captions before scrolling any long names.
- Roads run through edge midpoints with continuous curves, paired ruts, and plank bridges. No route or movement costs changed.
- Checked Fornost Erain, Bree and Havens of Umbar at 25, 42, 60 and 90 zoom in Chrome.
- Capital crowns now occupy a dedicated slot in the PC nameplate at zoom 40 and above. At atlas zoom a smaller crown is centred over the keep. Checked Buhr Widufiras in 2950 at four zoom levels.

### 2026-12-21 - Council level per nation and scenario
- Council XP is stored per `councilKey(scenarioId, nationId)` in localStorage `mepbm.councilXp.byNation` (JSON map). A new nation or scenario starts at level 1; a new campaign with the same pair keeps it. The old global `mepbm.councilXp` is ignored.
- Menu > "Reset Council level" (confirm) calls `resetCouncilXp` and `CouncilDock.resetLevel()` (no level-up burst), then re-renders the to-do list.
- Title: the main-menu badge shows the Continue campaign's Council level (hidden without an autosave); the New Campaign badge follows the selected nation and scenario.
- Start-of-game note: "Help needed?" plus "Experienced player instead? Minimize the Council...".

### Council Room and fords
- The nation plaque and council table open GameScreen.openCouncilRoom. The Nation tab and popup share victoryObjectives in sidebar.ts for live conditions and endgame scoring.
- drawCrossing in renderer.ts paints ford shallows and stepping stones along the road. Movement rules unchanged.
- Verified both entry points and ford rendering in Chrome. Typecheck, 559 tests and production build passed.

### 2026-12-21 - Compact order grid
- The order picker (`renderQuickOrders`, orderEditor.ts) shows 40px square glyph tiles (`orderTile`), one per family, glyph from `FAMILY_ICONS`. Each phase is a `.qo-group` (small header + `.qo-tiles`), and groups flow side by side.
- The name is visually hidden (`.qo-label`, kept for aria and innerText). Hover or keyboard focus shows a shared fixed tooltip (src/ui/panels/hoverTip.ts `attachTip`): name, difficulty chip and the description's lead line.
- `scripts/smoke.mjs` waits for `.hall-dialogue`, which no longer exists in src, so smoke fails at the intro before the order panel (stale already, not from this change).

### Company and scouting dispatches
- Movement saves companyIds at formation, each join, departure and movement. Agent scouts record spottedIds or spottedArmies and estimatedTroops for historical playback.
- peopleSummary feeds report rows and enlarged scenes. Scouting draws up to 12 discoveries with full totals in text. Older reports lack these snapshots.
- Verified Chrome dispatches, reduced motion and enlarged view. Typecheck, 560 tests and build passed.

### 2026-12-21 - One Ring (990) and group-order exclusion
- Order `one_ring` (990, victory.ts, phase ranks, allowDuplicate): Free/Dark character alone (no army/company) at `rules.victory.oneRing.hex` (3423) carrying `oneRing.artifactId` (ja014), in scenarios `oneRing.scenarios`. It works only if every one of the character's orders that turn is 990 (SCRATCH_ORDERS), then sets `state.ringDisposed`; `evaluateVictory` ends the game first thing (`condition: 'one_ring'`). Bots don't pursue it yet.
- "How the war is won" (`victoryConditionTexts`) lists the Ring when `oneRingInPlay`. The picker lets One Ring be picked again for the second slot.
- `GROUP_ORDERS` (validate.ts): Hire Army, Join Army, Create Company, Join Company exclude each other per character (`checkOrderSet` rejects the later one; the tile picker hides them).
- tests/oneRing.test.ts.

### The beacon pass and Shelob's Lair
- screens/turnCard.ts shares paintPass with the sealing sequence. Await seal.ready before synchronous resolution, then call hide. The chapter supports skipping and reduced motion.
- Shelob's Lair uses the webTunnel sprite centered just below the top point of hex 3124.
- Checked the pass, Escape skip and landmark in Chrome. Typecheck, 564 tests and build passed.
- Both turn scenes use Monogram and smooth opacity fades. Await hide() before map replay. Verified both transitions in Chrome, typecheck and build.
- Rohan uses a dedicated greenhorse pixel device in scenes.ts. Checked the nation badge at 18 to 96 px in Chrome.
- Snowbound troll caves above Penmorva (2007) and a wreck in coastal waters (0903) use the decorative landmark layer. Terrain unchanged. Checked in Chrome.
- **Nation roulette (New Campaign):** `title.ts` `suggestNation()` jumps a blue `.roulette` highlight (the selected look) randomly between the shields for 0.5s (fixed total, ease-out), slowing down, and lands on a random nation (equal odds) (marked `.suggested` + "Suggested" tag) and selects it. Nothing is preselected (Begin disabled until a pick); clicking any card bumps `spin` and stops the roulette on that choice; changing scenario reruns it. Instant under reduced motion. UI-only `Math.random`.
- **Single Move tile:** the order grid shows one `Move` tile (boot); for an army that can sail (navy or anchored transports) its choices add "Sail: destination / Sail: draw path" (`move_navy`) — the separate Move Navy tile is gone. Build Ships uses the new `ship` icon. Player text never shows order numbers (Ring victory line now names "Dispose of the Ring").
- **Council Room redesign:** `game.ts openCouncilRoom` = full-width `.room-banner` (council table canvas, nation emblem/name/turn + gold/armies/VP pills overlaid) above `.room-goals` (How the war is won | IVCs). `endgame.ts victoryConditionShort()` gives glyph+short text (+detail tooltip) used there and in the Nation tab; the briefing keeps the long `victoryConditionTexts`. Council level badge (`title.ts playerBadge`) now shows the nation's emblem (`.pb-crest`).
- **Scenario map thumbnails:** New Campaign tomes show a terrain thumbnail (`title.ts scenarioThumb`, data from engine `scenarioMapPreview(scenarioId)`: terrain rows + capitals), capitals dotted in nation colour.
- **Portrait mouths:** `speaking.ts` no longer runs idle chatter; mouths move only between `talk()` and `hush()` (voice line playing, or its estimated length when sound is off), and the timer stops when nobody talks.
- Army inspection now uses one campScene with commander and scaled ranks. Foreign army details remain hidden. Checked 375 and 1500 troops in Chrome.
- **Season glyphs:** top bar date = season icon (`spring/summer/autumn/winter` in icons.ts) + year; hovering gives the season name. Ship icon hull now brown on blue water.
- **Character sheet line:** ranks | health | stealth & challenge on one `.sheet-line` (`.sheet-sep` pipes). Vitest 'reading config' failures cleared by deleting `node_modules/.vite-test`.
- Army and settlement inspection uses scene-relative tooltip targets, character pills and known settlement data. Vista features follow the painted buildings. Chrome checked Beoraborn and Maethelburg. Typecheck and build passed.
- healthBar now returns a full-width bottom meter with exact HP tooltip. Verified profile and commander pill at 52 HP in Chrome.
- armyScene uses knownPcAt and settlement vistas for stationed armies, with settlement tooltip, pill and glyph stats. Checked Maethelburg in Chrome, typecheck and build.
- Selected character HP spans the portrait including its faded edge. Verified 215px strip in a 478px profile.
- Old Forest (1310) uses the oldForest decorative landmark with a hollow willow, swaying moss and fireflies. Checked placement in Chrome.
- Crickhollow and Brandywine Ford (1311) are decorative. The ford follows river edge 5. Verified in Chrome, typecheck and build.
- **Spell list room:** `magicPills.ts collapseOverflow` pins the character card's `.oe-head` to the top (`.spells-tight`) when the spells overflow, so the list uses the space above/below before folding into "+N more".
- **Eagles:** `ambience.ts` eagles drawn at half size (z*.55) with half the loop radius around the eyrie.
- **Khand caravans:** landmark hexes moved south into Khand (4032, 4334, 4036, around the capital 4133); caravan walkers use a round range (ry = rx = span+1.8) instead of the flat oval. Stale `node_modules/.vite/lock` (left by a killed Playwright vite server) also breaks vitest with 'reading config': delete it.
- Northmen (n02) use northmenFish in both campaigns. Verified at 18 to 96 px in Chrome.
- Revised northmenFish to a curved silver fish biting a gold hook. Checked at badge sizes.
- Dúnadan Rangers use a dedicated drawn longbow emblem in scenes.ts. Generic archers unchanged. Checked 18-96px in Chrome.
- **Army troop table:** `.army-stacks` rows are short (130-180px: icon, name, count) and the table is centred in the panel, text left-aligned. My Playwright vite servers leave `node_modules/.vite/lock` behind: delete it before `npm test`.
- **Attack tile:** the order grid hides Attack when the commander's army has no hostile target in its hex (`attackArmyTargets` now exported from engine/orders/combat.ts); combat resolves before movement so it could only waste a slot. Defend stays (Block Direction works at movement).
- **Retro art engine (`src/ui/pixelArt/retro/`):** draws every settlement scene, the map town icons and portrait lighting.
  - `stage.ts`: 560x158 indexed framebuffer + depth buffer, 4 palette banks (plain, firelit, reflected, both), 72s dusk/night/dawn/day cycle, mirrored water. `kit.ts`: materials, buildings, actors. `settlements.ts`: `settlement(place, buildingsOnly)`, `landmarks` table (named places) or `town()` by culture.
  - Gotcha: colour ramps must be registered before the first paint (the palette is fixed then). t=0 is dusk, used for stills and reduced motion.
  - `vistas.ts vista(...)` is a cached wrapper; cards show columns 156..404. Map icons = `cutout()` averaged down in `sprites.ts paintPc`; `footing()` seats the town on the fort walls, which stay standard so fort levels read alike.
  - `portraitLight.ts relight()`: culture backdrops, key/rim light and spell glow around the figure from `portrait.ts`.
- **Map art:** `map/terrainArt.ts` holds per-pixel tile relief (dunes, fen, lava crust) and scenery (woods, downs, meadow, swell). `wind` must never change how many `rnd()` calls are made. `sprites.ts model()` shades character stamps.
- Removed the unused `skyline.ts` and `coastalSites.ts waterfront()`.

### Livery, order card, turn cinematics, new land, people, glyphs and arms
- `ui/theme/motifs.ts` `applyMotif(el, nation, scenario, craft)` sets `--motif` (cloth) and `--frieze` (edge strip); `ui/theme/livery.css` uses them, holds the order card, and must stay the LAST stylesheet import in `main.ts`.
- `ui/panels/orderVignette.ts`: animated order-card header (fixed 160/58 ratio, never cropped). Number fields have -/+ steps, plus a slider when the cap is known.
- `ui/screens/cinematic.ts` `paintTurn(canvas, state, dawn)` -> `(seconds, progress)`; used by `turnCard.ts` (skippable). Stage `paint()` takes an optional `hour` (0-72) and returns the darkness.
- Land: `map/landPaint.ts` (384 px chunks, runs in `landWorker.ts`, no DOM) and `map/livingLand.ts` (worker queue, cache). Never paint land on the main thread; hex tiles stand in until a chunk is ready.
- People: `map/figures.ts` + `map/riders.ts` (map figures), `panels/councilChamber.ts`, `pixelArt/retro/people.ts` `sitter()` (every portrait; Aragorn in `faces.ts`), all modelled with `retro/sculpt.ts`.
- Glyphs: `pixelArt/retro/glyphs.ts` (93, 24x24) drawn with `retro/forge.ts` (pure; bevels, dithers and inks flat shapes). Use `icon()`, `iconUrl()` or `iconCanvas()`. `ICONS` keeps only the 12x12 grids stamped into map sprites and nation arms. Add a glyph = one entry in `GLYPHS`.
- Nation arms stay the original devices (`scenes.ts device()`, `darkEye.ts`); redrawn ones were tried and turned down.
- City labels: `map/nameplates.ts` `nameplate()` carves a cached plate per people (`plateStyle`: 10 materials with finials, edge work, banners); gems = size 1-5, crown + crest = capital, gold line = the player's own, which also catch the light (`shinePlate()`, drawn by `MapEffects`; off with reduced motion). Drawn at 2 px per art pixel from z 56. Hovered towns are drawn last at full width; finials drop out when neighbours are close.
- Letters: `stop_theft` (`answerLetter`) is always granted by a sworn ally and binds it for `agent.steal.allyStopTurns` turns through `theftBanUntil`; it goes to one named ally, never to "All my allies".

### 2026-12-22 - Windows, popups and toasts
- `ui/theme/dialogs.css` holds the look of every modal, letter card, hex menu, dispatch scroll, toast and tooltip. It must stay the LAST stylesheet import in `main.ts` (after `livery.css`).
- `textures.ts ornateFrame(metal)` draws the jewelled frame (56 px, slice 22) used as `--frame-ornate`; `applyMotif` tints it to the nation's metal, and the title screen gets the gold default.
- Windows live on `document.body`, outside `.game`: `motifs.ts dress(el)` copies the resolved livery variables onto them. Call it for any new top-level window.
- `openModal(..., { glyph })` picks the header medallion (default scroll); `confirmDialog` takes a glyph as its 5th argument. The header X closes like Esc (a confirm counts it as Cancel).
- `dom.ts factChip(glyph, value, text, tone)` = summary pill (tones good/warn/bad), used by Orders summary and Orders outstanding.
- The frame is `.modal::before` over the content (pointer-events none), so `.modal` must keep `overflow:visible`; only `.modal-body` scrolls.
- `pillPicker` lists are popovers (top layer, flip up near the bottom, close on outside scroll), so the order card's `overflow:hidden` cannot clip them. Train, equip, transfer and disband offer only troop types in the army (`OWN_TROOP_ORDERS` in logic/orders.ts).
- Army names: `troopArmyName` falls back to "<nation> levies" when the nation has no name for its main troop type, so raw ids (army222) never show; old saves are renamed on load.
- Army standards: `sprites.ts standardBearer()` draws the whole pole; `figures.ts`/`riders.ts` draw none when `banner` is set, and the grip stays at `hand` in every pose.

### 2026-12-22 - Allied plans, letters, nation pages, vellum
- Allied plans: `src/ui/panels/planList.ts` (rows by section: near you, replies, armies, characters). `AllyRoute` gained
  `place`/`purpose`/`onward`. `plansOpen` in game.ts keeps the list open across order changes; it no longer opens by itself.
  The tour relies on `.hint-tray-label`, `.hint-letters` and `.hint-letter.open`: keep those classes.
- Letters: numbered steps, glyph per request (`KIND_GLYPH`); the card is capped to the map height (`.map-anchors` is a size
  container) and `.letter-actions` is sticky, so Send is always visible.
- Nation text: `nationStory(scenarioId, id)` = first sentence + rest (behind "Read the full history"). Abilities are tiles from
  `abilityCard.ts` (`abilityBrief` = what + how much, full rule in the tooltip); add a case there for a new ability kind.
- `parchmentTexture` is dithered 2px vellum; New Campaign is parchment sheets on a wooden table.
- Styles for all of this are at the end of `theme/dialogs.css`.
- Abilities `uncoverSecrets` (any character, rank 40; `rules.abilities.secretOrders`) and `stormProof` (storms, not pirates) now work.
  The order menu honours rank waivers (`orderAvailability` takes state + rules), so "anyone can scout" nations are offered it too.
- Council: starts minimized and opens `OPEN_DELAY` after the map is in view (councilDock.ts), on loaded games too unless kept minimized.
- Victory points tab = `victorySheet` in briefing.ts.

### 2026-12-22 - Spell and artifact cards
- Hovering a spell or artifact pill shows a card: animated picture left, effects right. `panels/magicCard.ts`: `artifactTip` / `spellTip`
  (any element + notes), `artifactChip` / `spellChip` (ready pills). They use `tooltip.ts cardTip(el, text, build)`.
- Artifacts: `logic/relicLook.ts relicLook()` picks one of 32 models plus metal, gem, aura, traits and proportions: `LORE` (by plain
  name) first, then words in the name, then the strongest power, then a hash of the name. `pixelArt/retro/relics.ts relic()` draws it
  (80x80, pure). To restyle one, edit its `LORE` line. Key by name, not id: ids mean different things in 1650 and 2950.
- Spells: `logic/spellLook.ts` maps each name to a scene, colour, mode and glyph; `panels/magicArt.ts SCENES` paints the 15 scenes and the
  16 artifact auras (96x96, still when motion is reduced, stops once off the page). `paintMagic()` draws one still frame.
- `glyphs.ts glyphAt(name, scale)` recuts a glyph at a larger size. `effectText` must cover every effect type (no default case).
- `tests/ui/magicArt.test.ts`: a new spell needs a `LOOKS` entry, and no two artifacts of a scenario may look the same.

### 2026-12-22 - Army roster and skill dice
- Army panel (bottom centre): `panels/armyRoster.ts armyRoster()` draws one card per troop type: animated figures of the nation's own
  people (more men, more figures), count, and training / weapons / armour gauges; numbers in the tooltip. Headline = `.army-facts` pills
  in orderEditor.ts; ships and dragons are pills there too.
- The panel is only ~190px high (148px at 1280x720) and `bottom.ts` swaps anything taller for a "View Army" button. Card layout
  changes with `data-kinds` (number of troop types), CSS at the end of `theme/dialogs.css`; re-measure with 6 types after changing it.
- Skill gains roll as dice in dispatches and reports: `logic/rankGains.ts` reads the gain from the result text, `panels/rankRoll.ts`
  animates it (still when motion is reduced). Show only: the engine already rolled. `withoutRankUp` removes the words the dice replace.
- A new wording for a skill gain in the engine needs a case in `rankGains` and `tests/ui/rankGains.test.ts`.

### 2026-12-22 - Minigames
- Optional short games, played between End Turn and turn resolution (encounter games: in the encounter window). Result (0-1) goes to `state.feats[featKey(kind, who, target)]`; one try, wiped by `endTurn`.
  Losing or leaving costs nothing; bots do not play. Bonus sizes: `rules.minigames` (small on purpose).
- Engine side: `engine/minigames.ts featBonus()` is added in `researchChance`, `findChance`, `guardianChance` (pass the state), `resolveDuel`
  (challenger) and `makeFighter` (army strength, by commander id). Order cards show the odds without it.
- Dragons have a hidden mood (`dragonMood`, fixed by hex + index). `dragonChance` adds the bonus when the reply suits it, player only.
  Never show the odds with the mood: pass `withMood = false`.
- UI side: `ui/minigames/arena.ts playGame(game, seed)` runs any `Game` (rules, stage, verdict); `launch.ts offerFor` maps order -> game;
  `playTurnGames` runs those of the valid sealed orders from `endTurnFlow` (never in autoplay); order cards only announce them.
  Games: battle, duel, runes (research), dig (find), and in hints.ts pairs (riddle), glints (site), prints (trail), blows (guardian).
- Encounters: `encounterReplies()` lists the replies as cards; riddle and site hints strike out wrong ones.
- Timed choices have no fuse when motion is reduced.

### 2026-12-22 - Pedia, scene cards, northern snow
- Pedia (topbar button after Orders, key I): `ui/panels/pedia.ts openPedia(ui)`, facts in `ui/logic/pedia.ts` (derived from rules, tested).
  Pictures go through `lazy(cls, make)`, so only those on screen exist. Hidden capitals founded later stay unnamed.
- `ui/panels/placeCard.ts`: `pcTip(el, state, hex, text)` and `characterTip(el, state, c, viewer?, note?)` give any element a hover card with the
  living scene. Settlements show only what `knownPcAt` knows; foreign characters show the portrait and nation, no skills.
  A hover card needs the class `magic-card`, or its animation keeps running after the tip closes.
- Council character list: one line each, name + class glyphs + order slots; the hover card has the numbers.
- Snow: `theme.ts snowbound()` (Angmar, the wastes above it, Withered Heath) gives plains, hills and mountains the style 'tundra';
  `landPaint.ts` paints drifts, white hills, lower snow lines and frosted pines. Visual only.
- Landmark `swans` at 1714. The topbar goods use two rows below 1760px so the Pedia button fits.

### 2026-12-22 - Easterling and Haradrim faces, fog sheet
- Portrait origin 22 = Haradrim (1650 only), 25 = Easterlings: `characterArt` sends 2950's n22 (Rhûn) as 25.
  `retro/people.ts` has `harad` / `east` branches (eyes, headgear, moustache); skins are picked in `portrait.ts`, map figures in `figures.ts`.
- Hair under a hood is clamped to the hood's opening (`lock` and `shown` in people.ts), so it cannot poke through the cloth.
- Fog of war is one world-space sheet (`map/fogSheet.ts`), cached per visible-hex set; `fogTile` is only the legend's sample now.
- The grid starts off; changing the map view no longer touches it (Layers panel only).

### 2026-12-22 - Settlement names by zoom, battle figures
- `renderer.ts` nameplates claim room by `weight` (selected, capitals, size, own); one that crowds another (`LABEL_AIR`) or covers a greater
  town stays hidden until the zoom gives it room. Hover always shows it; a hidden capital keeps its crown. The Owners layer is not thinned.
- Towns up to 4 hexes off screen take part, and the test uses unrounded positions, so names do not blink while dragging.
- `battlefield.ts` draws whole figures (`figure` + army roster `KIT`, `riderFigure`), which already hold weapon, shield and horse:
  never crop these sprites or paint gear over them.

### 2026-12-22 - One ship style, calmer title screen
- `src/ui/map/ships.ts` `paintShip(ctx,x,y,hull,rig)` is the only ship painter outside the settlement kit; hulls cog, swan,
  warship, boat. Used by `shipSprite`, `dockSprite` and the `elvenShips` landmark. Ships and docks never draw water: the ground does.
- Title scene: every figure is drawn at the scenery's pixel size (scale 1), the company in two ranks (`escort` behind `company`);
  riders use `riderFigure`. The coast shows only its own settlement ships.
- Forochel (`inForochel` in `map/theme.ts`, displayed 0101 to 1404) is snowbound; its water carries pack ice (`pack` in `landPaint.ts`).

### 2026-12-22 - Yes/no order fields
- Boolean order params render as one line (`label.oe-field.oe-check` in orderEditor.ts): box, then text; clicking the text ticks it too.

### 2026-12-22 - Objective hover cards
- `ivcLine.ts` pills use `pcTip(..., goal)` / `characterTip(..., note)`: living scene plus the objective's rule. With `goal`, a town
  shows its scene and size even under fog (objectives are public); its owner comes from `mapOwner`.
- Starting knowledge: every nation knows who holds all starting settlements (hidden too; `recordMapOwners`) and artifacts
  (`logic/startingLore.ts`), until they change hands; then "unknown". Hidden settlements are still not drawn on the map until found.

### 2026-12-22 - One pixel face, shorter records
- Long passages (records, letters, Council, order guide, reports) use the pixel font too; no Georgia and no drop caps. Do not add a book face back.
- Realm records: explanations of Victory points slots are hovers; the full nation history is at the end of the Scenario tab.

### Personal orders, duels, aid letters, reissue (2026-12-22)
- Orders: `refuse_challenges` 215, `guard_character` 610, `pass` 999 (repeatable). Duels are to the death (`combat.challenge.killPercent` 100); army commanders can only be challenged by a character with an army; a losing commander's troops lose morale.
- `name_character`: own classes at any own PC (`characters.nameOwnClassCost`), other classes only by commanders at the capital (`namesOwnClass`, `nameCost`).
- `disband_army` only by the army's commander. `steal_artifact` may target allies.
- `isCharacterVisible` includes sworn allies' characters; `mapOwner` trusts a known capture over an old sighting.
- `GameState.lastOrders` (optional in old saves) feeds the reissue button in `orderEditor.ts`.
- Letters: `send_curse/send_agent/send_emissary`; allies ask for aid (`aidCall`, `letters.aid`; for gold only when `unavoidableShortfall` > 0: selling everything and top taxes cannot cover the turn), accepting fills a caravan order.
- Bots challenge/refuse in `planDuels` (`ai.duels`).
- UI: `rankGains.ts` merges gains per person and skill into one roll; `selectionRing` in `MapEffects.ts`; `probeOrder(..., spent)` skips spell kinds already used this turn.
- Gotcha: `game.ts` refreshes the panels before playback, else they show pre-turn health.
- `recon_area` 925 (command rank, no rank gain) shares `surveyArea` with `scout_area`. Each order's rank gain is written on its own report row (`OrderGain` in scratch SCRATCH_XP). Casting trains spell proficiency only, not mage rank.
- Rank gains follow the rulebook: `characters.orderXp` (code -> range; not listed = none), `combat.commandGainWinner` for commanders of a winning army; `takeSpoils` in combat.ts also gives morale, training and the losers' food (`CombatViewArmy.spoils`).
- Fleeing: an army commander may order `move_character`; it runs only if the army is gone by the movement phase (bots: `ai.fleeRatio`).
- `pickStartingSpells` no longer hands out lost spells (nation ability only) or spells of the other side. Knowing one lost spell no longer opens its list (`knownSpellOpensLostList` removed). `fortify_pc`/`dismantle_fortification` need command rank (bots: `planWalls`).
- Tests: `tests/personalOrders.test.ts`.
- Gold mines (rulebook H-1 Mining): `production.goldMine` per terrain; `pcProduction().mined` is included in `.gold`; `NationIncome.mined`, forecast `mined`. Title hosts: horse/spears, foot, bows, drawn far rank first (`titleScene.ts` `battle`).
- Naming: `namedRanks(state,c,params,rules)` gives the ranks and `own` (nothing above the namer's ranks: any own PC, 5000); else a commander at the capital, 10000. `orderVignette` draws a duel for challenge, and walking away for refuse_challenges.
- D-1 size table: goods = `production.resources` x `percentBySize` (camp 100% ... city 20%) x terrain x climate; Improve costs 4000/6000/8000/10000. `raisedAt` (orders/command.ts) counts the player's earlier Recruit/Hire orders at the PC while planning.
- Sales while planning: `leftAfterSales` (stores.ts) is what earlier pending sales leave; a second seller gets "No food left to sell", earlier orders are never edited. `probeOrder` in the editor runs on the state without the order being replaced.
- Mountains without a road: `fedToClimb` (army.ts) needs a full turn's rations, else the step costs 4/3 (16, unaffordable) and `ArmyMovePlan.hungry` says why. Planning uses `armyAtMarch` (food, recruits and hires ordered this turn).
- `rivalCandidates`: targets of lore spells (enemies/neutrals, starting characters known). `artifactKnown`/`effectHint`: figures only when researched or carried.

### 2026-12-23 - Trails, picture minigames, Council wording
- `map/trail.ts` draws a move (ribbon since 2026-12-24, see below). `OrderEffects.trails` lists every move ordered this turn;
  the renderer draws them all beneath settlements (the focused character's in gold), `OrderEffects` animates one traveller.
  Trails do not depend on the selection. Routes leaving one hex are nudged apart (`trailShift`). The drag preview uses the same painter.
- `map/mounted.ts` `mountedSprite(color, look, step)`: any character on a galloping horse (`riderFigure(..., coat)` gives the horse alone).
  Lone characters ride on order trails and in the turn replay; armies march as a column.
- `figures.ts`: `Motion.stance` (`high low thrust duck jump parry`, beats 0-3 wind-up, 4-7 strike) draws on the larger `FENCER` frame, not `FIGURE`.
- Duel game: rival winds up high, low or straight; duck, jump or parry. Battle game: spears beat horses beat bows beat spears; same troop = half a point.
  What is on screen when the player answers counts, also after a feint. Skill gives more time and fewer feints; scouting removes battle feints.
- `arena.ts`: `Game.demo` (animated intro), `Choice.big` (the picture is the button), `Stage.tell` (screen readers only), `Round` 'even'.
- Council: `couldDo(name, code, orderName)` in `councilTasks.ts` words suggestions ("Beorn could study magic", never a command); a new order type needs a phrase there.

### 2026-12-23 - Artifact powers, selection colour, one-line goods
- New artifact effects from the import texts (`arcana.powerEffect`): `openSeas` (a fleet with the holder aboard ignores storms, not pirates),
  `hidePc` (the Mantle), `victory` (the Ring). `migrateState` restores them in old saves. Every artifact now shows a power.
- The selected hex was violet here; replaced 2026-12-26 by cream outlines on the hex's contents.
- Settlements stand `PC_LIFT` above the hex centre (`renderer.ts`) so the nameplate does not cover them.
- Topbar goods always stay on one line; the type shrinks below 1760px and 1660px, and gold stacks its forecast below 1320px.
- Hidden settlements of allies are drawn, faded (`state.isAllyHiddenPc`, shared sight only); enemies' and neutrals' never (`isPcSecret`).
  Orders are unchanged: `isPcVisible` still keeps them the owner's to enter or supply.

### 2026-12-23 - Units and their scenery, VGA style
- `figure(..., k)`: always model at the size drawn, never stretch a sprite. `k` of .8 or more (but not exactly 1, the map size) gives natural proportions and
  `retro/studio.ts` `expose()` (lamp, cast shadows, small palette shared by all poses of one id). Map size, small sizes and fencing stances use
  `clay.fire({ cel: true })`: flat tones, no dither, big heads. `createClay(..., scale)` keeps coordinates on a finer canvas; `panel` is cut cloth, `slab` a board.
- `scenery.ts` `actor` draws people through `figure` with `map/likeness.ts` (also the council: `seated`), plus `flyStandard` (sprites.ts) for banners.
- `retro/props.ts`: chest, tent, desk, bookcase, throne, dummy, bars. `retro/rooms.ts` `paintRoom` court / prison / study (its window is transparent:
  the town is painted first). Palettes per culture in `retro/halls.ts`.
- Open country: `landscape.ts` `wilds(terrain, hex, hour)` uses the settlement painter (`scenes.wilds` in settlements.ts). Only wide strips (hexInfo, scenes.ts) still use the old one.
- Spies' stories show the target town at night (`vista().paint(ctx, t, 0, 560, 20)`).
- `portrait-study/vga-portraits.patch` (+ .png): untried idea of the same treatment for character portraits; not in the game.

### 2026-12-24 Bug batch: captures, gold routes, war aid, requests, artifact places, hidden-choice games
- `assaultPc` picks the taker from troop counts before `settle`: an army that wins and then disbands (<100) still takes the PC.
- `economy.ts`: `isTradeEnemy`, `goldRouteBlock` (own capital to their capital, neither besieged). Used by caravan_transport, letters, court gifts, bots. User rule: no trade with enemies at all (stricter than rulebook 948).
- `ai/support.ts` `warEffort` + `rules.ai.support`: rich bots fund the poorer ally that fights most; `aidCall` lets fighting allies ask a rich player.
- Requests: `trackCalls`/`callStatus`/`callSummary` (letters.ts); `game.ts` keeps `callLog` for the turn; listed first in Allied plans, reopenable.
- Artifacts: find/pick-up/vault texts name the hex; `artifactMarks` (startingLore.ts) marks located/found hexes on the map for one turn; `artifactWhereabouts` uses `artifactLeads`.
- Artifact lists: headings by `artifactGroup`, then name; `pillPicker` has a finder above 12 choices. Hidden artifacts in the hex are no longer labelled "lying here".
- Encounters: `encounterReplyText` is the one wording for card, summary, toast and report; a dragon offer needs the gold and the report says it was paid.
- Battle orders (Defend too, rulebook 240) start with a tactic chosen.
- Minigames: `minigames/rival.ts` (pure). Duel: 5 moves, first to 3 hits, tell may bluff. Battle: push/lure/hold, 2 of each, 5 clashes (no troop types: armies differ; `lineOf` draws our real troops, the enemy's are never shown). Losing earns nothing.

### 2026-12-24 Ribbon trails, map marks, encounter dialog, allied aid plan
- `ai/support.ts` `aidPlan` (rules `ai.aid.coverTurns/cushion`, `ai.support.maxGift`): one side-wide gold plan every bot computes alike and carries out its own line of. Accepted player requests (`applyLetters`) replace unasked gifts.
- `pcUnderSiege` ignores same-side armies; UI must use it, not "foreign army here".
- Food param `foodTo: 'army'|'pc'` on `market_buy` (default army, rulebook 310/315), `caravan_transport`, `nation_transport` (default pc); what does not fit goes to stores.
- `settlementSightings` (detection.ts): a PC reports any army commander there to its nation and all allies. `characterSightings[..].near` = radius of a vague spell.
- `trail.ts`: `drawTrail` (cached pixel ribbon + arrowhead; army solid, lone traveller broken; gold edge if focused), `drawFlow` (moving chevrons). Prints and pennants are gone.
- `startingLore.ts` `hexMarks`/`MARK_LOOK`: encounter gold, artifact teal, character orange; drawn by renderer, tooltip in MapView.
- Encounters: `.encounter-alert` banner over the map, button in hexInfo (`onEncounter`), dialog shows one uncropped picture and "Who answers?" pills.
- `figures.ts`: `LEVEL` drill frame is wide enough for a levelled weapon; speaking gesture is an open palm. Event figures in scenes.ts are modelled to fit (`k`), never cropped.
- Newly named mages now get casting ranks for their starting spells (save round trip failed without).

### 2026-12-24 New settlements: limit and names; smoke script repaired
- `engine/founding.ts`: `foundingRoom` (rules `emissary.camp.maxNew` 3, plus one per home settlement lost), `campNames` (never empty, never a name in use), `recordHomes`.
- State: `Nation.homePcs`, `Nation.campsGiven`, `PopulationCenter.foundedBy`; `save.ts` fills them in for old saves. `changePcOwner(..., given = true)` for gifts: no loss, no freed place.
- `data/camp-names.json`: `shared` lists per nation, overridden by `1650` / `2950` where the nation differs. 12 each, one word (rulebook 555: letters only, max 17), all unique (tests/founding.test.ts).
- Create Camp refuses a taken name when ordered; two equal names in one turn: the later camp takes the next free one. Bots use the same names and limit.
- `node scripts/smoke.mjs [1650|2950]` runs one campaign; `SMOKE_DIR` collects screenshots, `failed.png` on an error. It checks the ribbon's colours (gold edge, red out of range).

### 2026-12-26 Real names for new settlements
- `data/camp-names.json` rewritten: attested names only (Tolkien first; published MERP / PBM names for Harad, Khand, Rhûn, Dunland, Gothic Northmen). Never invent any. Replaces the 12-each lists: lengths vary, at least 4 free per nation and scenario, unique across nations, and never a name already used in the game in either campaign (settlement, landmark, region, person, artifact; tested).
- `campNames`: own list, then its alliance's, then anyone's, numerals only as a last resort. Names already on settlements in old saves stay.

### 2026-12-26 Quieter hex selection
- Selecting a hex outlines what stands in it in cream: settlement and unit sprites (`drawRim` in `sprites.ts`), nameplate (`focus` rim). Only an empty hex shows six still corners (`renderer.ts`, `COLORS.selected`); hover keeps its full thin outline. The violet turning ring and the burst on selecting are gone from `MapEffects.ts`.
- Nameplates: the double-size frame starts at zoom 84 (was 56), names shrink up to 3px before wrapping, and the nation line shows only under a one-line name.

### 2026-12-26 Rivers as running water
- `ui/map/rivers.ts` `riversOf(state)`: one network from the river hex sides. Flow direction = distance to the sea (lakes passed through), width grows downstream and by `major_river`, bends lean on the corners, `drift` winds the course (none at bridges/fords). Cached per `state.hexes`.
- `landPaint.ts` paints it per chunk in the worker (`riverbed` distance field): `Chunk.river` has 4 looping frames (banks, current threads, rapids in hills/mountains, frozen edges in the north). Trees and slopes keep clear of the river.
- `livingLand.ts` `drawRiverWater` lays it above the grid (Rivers layer toggle); `strokeRivers` stands in from afar and until `landReady()`. `ambience.ts` drifts glints downstream at the same `CURRENT`.
- `landmarks.json` `side`: the landmark stands on that hex side, in the river, and replaces the drawn bridge there (Ruins of Tharbad, 2950, a broken bridge; the rules still have a bridge on that side).
- Smoke and other browser checks: run one campaign at a time (drag steps used to fail at random: the "Need help?" spotlight, now hidden there), and run them on a copy if anything else edits the workspace, a Vite reload breaks them.

### 2026-12-26 Landmarks remodelled
- `ui/map/model.ts` `Model`: tiny solid modeller (ball, tube/limb, post, box, roof, land, `ground`) ray-traced from the south and above, one sun, cast shadows, dithered tones. x right, y up, z towards the viewer; 10 units = the sprite's R. Materials: `masonry`, `boards`, `straw`, `leaves`, `bark`, `turf`, `crag`, `plain`.
- `ui/map/landmarkModels.ts` `PLACES`: one entry per place: `model`, plus `behind` / `front` for flat things (trees, webs, smoke, mist). `moves: true` paints 4 frames. Swans, elven ships, Tharbad and dragons are still drawn by hand in `landmarks.ts`.
- Mount Doom (`mountDoom`, 3424) is a landmark too: the painted land has no volcano. Its crater is placed under the fire in `ambience.ts`; change them together.
- The view is tilted: a deep roof overhang hides the wall below it, so keep walls tall and roofs shallow. `clear` levels a mountain in front of its gate.
- `landmarkSoon` (renderer) paints about 24 ms per redraw and shows an older frame or size meanwhile; `landmarksOwed` asks for another redraw. `LANDMARK_SIZE` default is 1.3.
