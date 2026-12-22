# Data schema

All world content and rule numbers live in JSON under `data/`. The engine is
data-driven: replace these files with your own and the game runs on them.
Types for every file are in `src/engine/types.ts` (section "Data files").
Loading and validation happen in `src/engine/worldData.ts` (pure) and
`src/engine/data.ts` (scenario registry, `newGame`, `listScenarios`).

```
data/
  rules.json                       tunable numbers (costs, odds, limits, defaults)
  artifacts.json                   shared artifact catalog (ids, no names)
  spells.json                      shared spell catalog (ids, no names)
  names.json                       shared display names for artifacts/spells
  scenarios/<id>/scenario.json     meta, nations, victory, artifact placements
  scenarios/<id>/map.json          size, terrain grid, edges (rivers/roads), hex flags, population centers
  scenarios/<id>/characters.json   starting characters
  scenarios/<id>/armies.json       starting armies
  scenarios/<id>/names.json        display names for everything in the scenario
  scenarios/<id>/artifacts.json    optional: extra artifacts only this scenario has (same format as data/artifacts.json)
```

Only `1650` and `2950` are registered in the Vite glob.
Use `npm run import-campaigns` first. The historical scenario-a and scenario-b worlds are test fixtures.
The encounter catalog and seasonal production model are described in [the README](../README.md).

Validation runs on every `newGame()` and in `npm test`. Errors are listed all
together, each naming its file and entity, for example
`characters.json(scenario-a) character "c0101": placed on sea hex 0,3`.

## Conventions

### Hex coordinates
- The grid is **pointy-top hexes in horizontal rows, "odd-r" layout** — the same layout as
  Joverseer: rows with an even 1-based number `YY` (odd 0-based row) are shifted half a hex
  to the right.
- **Internal hex id** (used in every JSON file): `"col,row"`, 0-based, e.g. `"0,0"`, `"43,38"`.
- **Display label** (shown to the player, used in reports and default PC names):
  4 digits `XXYY`, **column first, 1-based**, each half zero-padded to 2 digits.
  `"0,0"` displays as `0101` and `"43,38"` as `4439`. This is exactly the Joverseer hex
  number. If a coordinate reaches 100, both halves widen equally (`"100,5"` gives `101006`).
  Helpers: `hexLabel(id)` and `parseHexLabel(label)` in `src/engine/hex.ts`.
- **Edges** are numbered clockwise from the upper-right side: `0`=NE, `1`=E, `2`=SE, `3`=SW,
  `4`=W, `5`=NW (Joverseer hex side minus 1). The edge opposite `e` is `(e+3)%6`.
- **Map size always comes from `map.json`** (`width`, `height`). No engine code assumes a size.
  The shipped placeholder maps are 44 x 39.

### Ids and names
- Every entity has a **stable string id**. Ids are what the other files refer to.
  The shipped data uses `n01`..`n25` (nations), `cNNKK` (character KK of nation NN),
  `armyNNK`, `pcXXYY` (population center at display label XXYY), `a01`.. (artifacts), `s01`.. (spells).
  You may use any ids, as long as each is unique within its kind.
- **Display names never live in the rules data.** They live in `names.json` files (see below).
  A missing name is not an error: the entity shows its id instead.
  The shipped names are neutral placeholders ("Nation 01", "Character 01-02", "Town 2213").
  **Fill `names.json` with your own names.**

### Percentages
`Percent` fields are numbers 0..100 (ranks, loyalty, health, morale, training, tax rate).

---

## names.json (per scenario) and data/names.json (shared)

Used by `mergedNames()` / `buildGameState()` in `worldData.ts`. The shared file
is applied first, then the scenario file. A scenario entry wins over a shared one.

| Field | Type | Meaning |
|---|---|---|
| `scenario` | string | Scenario title shown on the new-game screen (e.g. "Scenario A"). |
| `nations` | `{ nationId: name }` | Nation names. |
| `characters` | `{ characterId: name }` | Character names. |
| `pcs` | `{ pcId: name }` | Population center names. |
| `armies` | `{ armyId: name }` | Army names. |
| `artifacts` | `{ artifactId: name }` | Artifact names (usually in `data/names.json`). |
| `spells` | `{ spellId: name }` | Spell names (usually in `data/names.json`). |
| `hexes` | `{ hexId: label }` | Optional region or landmark labels, copied to `Hex.label`. |

Validation treats a key that matches no existing id (for example a typo) as an
**error**. A missing name is only a **warning** (`scenarioNameWarnings()`).
Unknown sections are errors. `data/names.json` may contain only `artifacts` and `spells`.

---

## scenario.json

Used by `buildGameState` (nations, relations, victory, artifacts) and `listScenarios` (new-game screen).

| Field | Type | Required | Meaning |
|---|---|---|---|
| `id` | string | yes | Must equal the folder name and the registry key in `data.ts`. |
| `description` | string | yes | Short blurb for the new-game screen. |
| `startTurn` | integer >= 1 | yes | First turn number. The character limit schedule is applied from this turn. |
| `victory` | VictoryCondition[] | yes | See below. Evaluated by the victory checks (F10). |
| `nations` | NationDef[] | yes | All nations, player and bots. |
| `artifactPlacements` | `{ artifactId: hexId }` | no | Artifacts lying in a hex at the start (for example ruins). Must be land, and the artifact cannot also be held by a character. Artifacts neither placed nor held start with location `unknown`. |

### Victory conditions
| `kind` | Extra fields | Meaning |
|---|---|---|
| `eliminate_alliance` | `alliance`: free, dark or neutral | Win when every nation of that alliance is eliminated. |
| `victory_points` | `points` > 0 | Win when a nation or alliance reaches this many VP. |
| `hold_pcs` | `pcIds`: pcId[], `turns` > 0 | Hold all listed PCs for N consecutive turns. |
| `turn_limit` | `turn` > startTurn | Game ends at this turn (highest score wins). |

### NationDef (`nations[]`)
| Field | Type | Required | Meaning / allowed values | Used by |
|---|---|---|---|---|
| `id` | string | yes | Unique nation id. | everywhere |
| `short` | string (1-4 chars) | yes | Short code drawn on map markers. | UI |
| `color` | CSS colour | yes | Map and nation colour, e.g. `#3b6fd4`. | UI map |
| `alliance` | free, dark or neutral | yes | Side. `free` and `dark` are the two opposing alliances. Neutral nations must eventually commit to one of them. Shipped scenarios: n01-n10 free, n11-n20 dark, n21-n25 neutral. | relations, AI, victory |
| `committedAlliance` | free or dark | no | **Neutral nations only.** The side the neutral has finally committed to. Leave it out while uncommitted. The commitment mechanic itself comes in a later feature. | diplomacy (later) |
| `playable` | boolean | yes | Whether the player may choose this nation. At least one must be true. | new-game screen |
| `description` | string | no | Blurb for the new-game screen. | UI |
| `gold` | number >= 0 | yes | Starting treasury. | economy |
| `resources` | `{food, timber, ore, mounts, leather, rare}` | yes | Starting stockpile. All six keys are required, each a number >= 0. `rare` is the precious metal. | economy, recruitment |
| `taxRate` | Percent | no | Default: `rules.production.defaultTaxRate`. | economy |
| `relations` | `{ nationId: -2..2 }` | no | Overrides of the default relations (-2 hated, -1 disliked, 0 neutral, 1 friendly, 2 allied). Defaults come from `rules.setup.relations`, by alliance pairing. | diplomacy, AI |
| `ai` | `{personality, difficulty}` | no | Bot hints. `personality`: aggressive, balanced or economic. `difficulty`: easy, normal or hard. Ignored for the player. | AI (F9) |
| `mapRange` | `{x1, y1, x2, y2, extra?: [[xx, yy], ...]}` (XX/YY labels) | no | Turn-map area always visible to the nation (Joverseer `maps.csv`; the last column only on odd rows). Imported by `scripts/import-joverseer.ts`. | visibility |

Validation: unique ids, every nation has **exactly one capital** and **at least one
character**, relation keys name real nations, and `committedAlliance` appears only on neutral nations.

---

## map.json

Used by `buildHexes` (hex grid) and `buildGameState` (PCs). The validator checks bounds, terrain chars and edge sanity.

| Field | Type | Required | Meaning |
|---|---|---|---|
| `width` | integer > 0 | yes | Columns. **The engine reads the map size only from here.** |
| `height` | integer > 0 | yes | Rows. |
| `legend` | `{ char: terrain }` | no | Overrides the default terrain legend (below). |
| `terrain` | string[] | yes | Exactly `height` strings of exactly `width` characters. `terrain[row][col]` is the terrain of hex `"col,row"`. |
| `edges` | EdgeDef[] | yes (may be `[]`) | Rivers, roads, bridges and fords on hex edges. |
| `flags` | `{hex, flags}[]` | no | Whole-hex flags. |
| `pcs` | PcDef[] | yes | Population centers. |
| `source` | object | no | Provenance written by importers (e.g. `{ "format": "joverseer", "gameType": "2950" }`). Ignored by the engine. |

### Default terrain legend
| Char | Terrain | Notes |
|---|---|---|
| `~` | sea | Open seas (water). |
| `=` | coastalWaters | Coastal waters (water). |
| `c` | coast | Land hex next to the sea (plains-like). |
| `.` | plains | |
| `f` | forest | |
| `h` | hills | |
| `M` | mountains | |
| `s` | swamp | |
| `d` | desert | |
| `w` | wasteland | |

Movement costs, production modifiers and defence bonuses per terrain are in `rules.json`.

### EdgeDef (`edges[]`)
| Field | Type | Meaning |
|---|---|---|
| `hex` | hexId | One of the two hexes sharing the edge. |
| `edge` | 0..5 | Edge index on that hex (0=NE, 1=E, 2=SE, 3=SW, 4=W, 5=NW). |
| `features` | (river, road, bridge, ford)[] | Non-empty. `bridge` and `ford` require `river` on the same edge. |

List each edge **once, from either side**. The loader mirrors it onto the
neighbour's opposite edge, and `Hex.edges` in the game state always carries both sides.
A `road` on an edge means a road runs from this hex's centre to the neighbour's centre.
A `river` means a river runs along the edge, between the two hexes.
Crossing a river edge costs `movement.riverCrossingCost` unless there is a bridge or ford.
An edge leading off the map is an error.

### flags (`flags[]`)
`{ "hex": "12,7", "flags": ["ruins"] }`. Allowed flags: `road` (road junction or
whole-hex road), `ruins`, `lair`, `ford`, `major_river`. Ruins and lairs are
places to search for artifacts (mage and agent orders).

### PcDef (`pcs[]`) — population centers
| Field | Type | Required | Meaning / allowed values |
|---|---|---|---|
| `id` | string | yes | Unique PC id (shipped: `pcXXYY`). |
| `hex` | hexId | yes | Must be land, in bounds, and hold at most one PC. |
| `nationId` | nationId or `null` | yes | Owner. `null` means independent. |
| `size` | camp, village, town, major_town or city | yes | Drives production, recruitment limits and sight (rules.json). |
| `fortification` | none, tower, fort, castle, keep or citadel | yes | Defence value in `rules.combat.fortification`. |
| `loyalty` | Percent | no | Default: `rules.setup.pcLoyalty`. |
| `docks` | none, port or harbor | no | Default none. Ports and harbors need an adjacent sea hex. |
| `hidden` | boolean | no | Hidden PCs are visible only to the owner and to successful scouts. |
| `capital` | boolean | no | Exactly one per nation. Independent PCs cannot be capitals. |
| `production` | `{ resource: number }` | no | Per-PC production modifiers, by resource (multiplier). |

---

## characters.json

`{ "characters": CharacterDef[] }`. Used by `buildGameState`, then by the order engine.

| Field | Type | Required | Meaning |
|---|---|---|---|
| `id` | string | yes | Unique character id. |
| `nationId` | nationId | yes | Owning nation. |
| `hex` | hexId | yes | Starting location. Must be land and in bounds. |
| `ranks` | `{command, agent, emissary, mage}` | yes | Each a Percent. At least one must be above 0. Rank decides which orders a character does well. |
| `health` | Percent | no | Default `rules.setup.characterHealth`. |
| `stealth` | number | no | Agent concealment bonus. Default `rules.setup.characterStealth`. |
| `challenge` | number | no | Personal duel value. Default `rules.setup.characterChallenge`. |
| `artifacts` | artifactId[] | no | Artifacts held. Each artifact may be held by only one character. |
| `spells` | spellId[] | no | Known spells. The character must meet each spell's `requiredRank`. |
| `status` | active, dead, captive or hidden | no | Default active. |
| `captorNationId` | nationId | with `captive` | The nation holding a captive. Required for `status: "captive"` and not allowed otherwise. |
| `champion` | boolean | no | Default false. **Champions issue `limits.championOrdersPerCharacter` (3) orders per turn.** Standard characters issue `limits.ordersPerCharacter` (2). |

A nation's character count must not exceed the character limit for `startTurn`
(see `limits.characterLimitByTurn`). **Characters held hostage still count**
toward their own nation's limit.
A character who commands an army gets `armyId` set automatically from armies.json.

## armies.json

`{ "armies": ArmyDef[] }`.

| Field | Type | Required | Meaning |
|---|---|---|---|
| `id` | string | yes | Unique army id. |
| `nationId` | nationId | yes | Owner. |
| `commanderId` | characterId | yes | Must be of the same nation, in the same hex, with command rank > 0, and command only this army. |
| `hex` | hexId | yes | Land, or sea if the army has `navy.transports` > 0. |
| `troops` | `{ troopType: TroopStack }` | yes | Troop types: `heavyCav`, `lightCav`, `heavyInf`, `lightInf`, `archers`, `levies`. A TroopStack is `{count, training, weapons, armor}`: count is an integer >= 0, the others are Percent. The total must be > 0. |
| `morale` | Percent | no | Default `rules.setup.armyMorale`. |
| `food` | number >= 0 | no | Food carried. Default `rules.setup.armyFood`. |
| `navy` | `{warships, transports}` | no | Integer ship counts. |

---

## artifacts.json and spells.json (shared fill-in templates)

These two files are **templates for you to fill in**, not finished content. The shipped
entries ("Artifact 01".."07", "Spell 01".."08") are placeholders. Each one demonstrates a
different effect type, so that every effect type below has a working example.
Replace or extend them with your own. Names go in `data/names.json`.

Both files describe what an item or spell does with the same **effect** objects
(see "Effects" below). Artifact effects are passive (`characterEffects` in
`src/engine/effects.ts`); spell effects are executed generically by `executeEffect`
when `cast_spell` succeeds (see "How effects execute" below).

### artifacts.json

`{ "artifacts": ArtifactDef[] }`

| Field | Type | Required | Meaning |
|---|---|---|---|
| `id` | string | yes | Unique artifact id. |
| `alignment` | free, dark or neutral | yes | Lore alignment of the item. |
| `usableBy` | Alliance[] | no | Alignment restriction. If set, only nations of these alliances benefit from the effects (e.g. `["dark"]`). |
| `requiredRank` | `{kind, min}` | no | The holder needs at least `min` in rank `kind` (command, agent, emissary or mage) for the effects to apply. |
| `effects` | Effect[] | yes | Non-empty. **Passive** effects while the artifact is held. |
| `description` | string | no | Free text for the UI. |

Example:
```json
{ "id": "a07", "alignment": "neutral", "requiredRank": { "kind": "mage", "min": 20 },
  "effects": [ { "type": "rankBonus", "rank": "mage", "amount": 10 }, { "type": "grantSpell", "spellId": "s01" } ] }
```
Where an artifact starts is set per scenario: held (characters.json `artifacts`),
lying in a hex (`scenario.json artifactPlacements`), or otherwise `unknown`.

A scenario may add its own artifacts in `data/scenarios/<id>/artifacts.json`
(`{ "artifacts": ArtifactDef[] }`). They are appended to the shared catalog for that
scenario only (`scenarioCatalogs()` in worldData.ts). Their ids must not clash with shared ids.
Their names go in the scenario's `names.json` `artifacts` section.

### spells.json

`{ "spells": SpellDef[] }`

| Field | Type | Required | Meaning |
|---|---|---|---|
| `id` | string | yes | Unique spell id. |
| `school` | lore, scrying, conjuring, protection or curse | yes | Category, also used as the **research category** when learning spells. |
| `requiredRank` | `{kind, min}` | yes | Rank needed to learn and cast (usually `mage`, but e.g. `emissary` is allowed). Characters who start knowing a spell must meet it. |
| `cost` | `{gold?, health?}` | no | Paid per cast. Missing values count as 0. |
| `successBase` | Percent | no | Base success chance before rank modifiers. Default `rules.setup.spellSuccessBase`. |
| `learnable` | boolean | no | Default true. False means the spell cannot be researched: only starting knowledge or an artifact's `grantSpell` gives it. |
| `effects` | Effect[] | yes | Non-empty. Applied on a successful cast. |
| `description` | string | no | Free text for the UI. |

Example:
```json
{ "id": "s03", "school": "curse", "requiredRank": { "kind": "mage", "min": 40 },
  "cost": { "gold": 0, "health": 5 }, "successBase": 45, "learnable": true,
  "effects": [ { "type": "curse", "damage": 30 } ] }
```

### Effects

An effect is an object with a `type` and that type's parameters (`Effect` in
types.ts). For artifacts, effects are passive while held. For spells, they apply
to the cast's target. Several effects may be combined in one `effects` array.
Validation rejects unknown types, missing or non-numeric parameters, and
out-of-range values.

| `type` | Parameters | Meaning | Example |
|---|---|---|---|
| `rankBonus` | `rank`: command, agent, emissary or mage; `amount`: number | Adds `amount` to a rank (0-100 scale). | `{"type":"rankBonus","rank":"command","amount":15}` |
| `combatBonus` | `amount`: number (percent) | Increases the attack strength of the army the holder or caster is with by `amount`%. | `{"type":"combatBonus","amount":10}` |
| `defenseBonus` | `amount`: number (percent) | Increases that army's (or its defended PC's) defence by `amount`%. | `{"type":"defenseBonus","amount":15}` |
| `stealthBonus` | `amount`: number | Adds to the character's stealth. | `{"type":"stealthBonus","amount":20}` |
| `challengeBonus` | `amount`: number | Adds to the character's challenge (duel) value. | `{"type":"challengeBonus","amount":25}` |
| `heal` | `amount`: number >= 0 | Restores `amount` health to a character. | `{"type":"heal","amount":25}` |
| `scry` | `target`: hex, character, pc or nation; `range`: integer >= 0 (hexes) | Reveals information about a target within range. | `{"type":"scry","target":"hex","range":3}` |
| `revealProduction` | `range` in hexes | Reports up to five local sources of the chosen material. | `{"type":"revealProduction","range":3}` |
| `revealHidden` | `range`: integer >= 0 | Reveals hidden PCs and characters within range. | `{"type":"revealHidden","range":2}` |
| `teleport` | `range`: integer >= 0 | Moves the caster up to `range` hexes, ignoring terrain. | `{"type":"teleport","range":8}` |
| `curse` | `damage`: number >= 0 | Deals `damage` health to a target character. | `{"type":"curse","damage":30}` |
| `loyaltyChange` | `amount`: number (+/-) | Changes a target PC's loyalty. | `{"type":"loyaltyChange","amount":10}` |
| `moraleChange` | `amount`: number (+/-) | Changes a target army's morale. | `{"type":"moraleChange","amount":-15}` |
| `protection` | `amount`: number >= 0 (percent) | Hostile agent and curse actions against the holder are `amount`% less likely to succeed. | `{"type":"protection","amount":30}` |
| `grantSpell` | `spellId`: id in spells.json | The holder can cast this spell (mainly for artifacts). | `{"type":"grantSpell","spellId":"s01"}` |
| `locateArtifact` | none | Learns where an artifact is (the target is chosen in the order). | `{"type":"locateArtifact"}` |

#### How effects execute
- **Held artifacts (passive):** `rankBonus`, `combatBonus`, `defenseBonus`, `stealthBonus`, `challengeBonus`,
  `protection` count while held (subject to `usableBy` / `requiredRank`); `grantSpell` lets the holder cast the spell.
  Other types have no passive meaning.
- **Spells (`cast_spell`, targets given as order params `characterId`, `pcId`, `armyId`, `hexId`, `nationId`, `artifactId`):**
  `rankBonus`/`combatBonus`/`defenseBonus`/`stealthBonus`/`challengeBonus`/`protection` become a temporary buff on an own
  character (default the caster) for `magic.buffDuration` turns; `heal` restores health to an own character; `grantSpell`
  teaches an own character the spell; `curse` damages a foreign character (its protection lowers the cast chance);
  `scry` gives an intel snapshot/report for a hex, PC or character within `range` (or an overview of a nation);
  `revealHidden` snapshots everything within `range` including hidden PCs/characters (with `magic.revealExposes`, hidden
  foreign characters there lose their hidden status); `teleport` moves the caster to a land hex within `range`;
  `loyaltyChange` / `moraleChange` change a PC / army within `magic.targetRange`; `locateArtifact` reports where an artifact is.
  Character, PC and army targets must be within `magic.targetRange` hexes of the caster.

---

## rules.json

Typed by `RulesConfig` and validated by `validateRules()` in `src/engine/rules.ts`.
A bad or missing key throws an error naming the key.

### movement
| Key | Meaning |
|---|---|
| `characterPoints`, `armyPoints`, `cavalryArmyPoints` | Movement points per turn (cavalry-only armies use `cavalryArmyPoints`). |
| `characterCost`, `armyCost` | `{ terrain: points or null }`. Points to enter a hex of that terrain. `null` means impassable. |
| `roadMultiplier` | Cost multiplier when moving across a road edge (0.5 halves the cost). |
| `riverCrossingCost` | Extra points to cross a river edge without a bridge or ford. |
| `navalPoints` | Points per sea hex for armies at sea (also the cost of embarking). |
| `cavalryTroopTypes`, `slowTroopTypes`, `slowArmyPoints` | An army of only cavalry types moves `cavalryArmyPoints`; any slow type (e.g. levies) caps it at `slowArmyPoints`; otherwise `armyPoints`. |
| `forcedMarchPoints`, `forcedMarchMoraleLoss`, `forcedMarchFoodPercent` | Forced march (`force_march`) uses a fixed allowance, maximum fed morale loss, extra food = percent of one turn's ration (taken from carried food). |
| `hostileRelationMax` | Two nations are hostile when either one's relation toward the other is <= this (-1 = disliked or hated). A moving army halts on entering a hex with a hostile army; a moving hostile army already standing in that hex is pinned too. |
| `fortPassageMinRelation` | A foreign fortified PC (fortification other than none) lets an army pass only if its owner's relation toward the mover is >= this; otherwise the army halts in that hex. Independent PCs never stop armies. |
| `dockAccessMinRelation` | Foreign docks can be used to embark/disembark if the owner's relation toward the mover is >= this (own docks always). |
| `navyPoints` | Movement points of an army that moves by sea (starts at sea or its route enters sea). |
| `transportCapacity` | Troops per transport ship. An army can go to sea only if `transports * transportCapacity >= troops`. |
| `coastLanding` | true = armies may also disembark onto any `coast` terrain hex, not only at usable docks. |

Order 810 measures distance between land endpoints. Explicit character paths cost one point per step.
Army travel uses the infantry and mounted costs from E-11, including road and crossing costs.
Unfed armies pay one third extra, rounded up per hex. Major river edges require a bridge or ford.
See `src/engine/movement.ts`.

### production
| Key | Meaning |
|---|---|
| `goldBySize` | Base gold per PC size, before tax scaling. |
| `resources` | Goods a hex can yield per turn before terrain and climate. |
| `percentBySize` | Share of them a PC makes available: camp 100 ... city 20 (rulebook D-1). |
| `goldMine` | `{ terrain: gold }` mined per turn by every PC there (season's mineral % applies; tax and size do not). |
| `terrainModifiers` | `{ terrain: { resource: multiplier } }`, applied to PCs in that terrain. |
| `defaultTaxRate` | Percent. Used when a nation has no `taxRate`. |
| `loyaltyPerTaxStep` | Loyalty change per turn for each 10% of tax above or below the default. |

### troops
| Key | Meaning |
|---|---|
| `cost` | `{ troopType: { gold, ...resources } }`, recruitment cost per unit. |
| `upkeep` | `{ troopType: { gold, food } }` per unit per turn. |
| `recruitsBySize` | Troops of any type a PC supplies per turn (all recruit and hire orders there together): camp 100 ... city 500. |

### command (army administration, `src/engine/orders/command.ts`)
| Key | Meaning |
|---|---|
| `minCommandRank` | Command rank needed to create an army or take over command. |
| `createArmyMinPcSize` | Smallest own PC size where `create_army` works. |
| `recruitStats` | `{ troopType: {training, weapons, armor} }` of new recruits (merged into existing stacks as a count-weighted average). |
| `trainGain`, `trainMax`, `trainCostGold` | `train_troops`: training gain per order, cap, gold per unit trained. |
| `equipGain`, `equipMax`, `equipCost` | `equip_troops`: weapons/armor gain per order, cap, `{weapons|armor: {gold, ...resources}}` per unit. |
| `shipCost`, `maxShipsByDocks` | `build_ships`: `{warships|transports: {gold, ...resources}}` per ship; ships per PC per turn by docks (none/port/harbor). |
| `foodCarryPerTroop` | Food an army can carry per troop. |
| `fedMoraleGain`, `fedMoraleCap` | A fully fed army gains this much morale per turn, up to the cap. |

Army food: each turn (economy phase, after income) every army eats `troops.upkeep[type].food` per
unit. At an own PC it eats from the nation's food stock first, otherwise (or for the rest) from
its carried `food`. Any shortfall = starvation for that army (`economy.starvationDesertionPercent`,
`economy.starvationMoraleLoss`). Load/unload carried food with `pick_up_food` / `drop_food`.

### combat (`src/engine/combat.ts`, orders in `src/engine/orders/combat.ts`)
Army strength = sum over stacks of `count * attack|defense[type] * qf(training, trainingWeight) * qf(weapons|armor, weaponsWeight|armorWeight) * (1 + terrainModifiers[type][terrain]/100)`
with `qf(v, w) = 1 + w * (v - 50) / 100`, then times morale, commander command rank (incl. artifact `rankBonus`),
artifact `combatBonus` (attackers) / `defenseBonus` (defenders) of the army's characters, defender-only
`terrainDefense`, `fortificationDefensePercent` (at an own or mutually allied PC) and `defendBonusPercent`
(`defend` order), the tactics matrix and a random factor. Armies with an attack order use `attack`, all others `defense`.

| Key | Meaning |
|---|---|
| `attack`, `defense` | Per troop type, base strength per unit. |
| `trainingWeight`, `weaponsWeight`, `armorWeight` | Quality weights (see formula). |
| `terrainModifiers` | `{ troopType: { terrain: percent } }` for every role. |
| `terrainDefense` | `{ terrain: percent }` defender bonus. |
| `fortification` | PC defence value per fortification level (added to `pcSizeDefense`). |
| `fortificationDefensePercent` | Percent bonus per level for armies defending at an own/allied PC. |
| `pcSizeDefense` | PC defence value by size. |
| `pcLoyaltyFactor` | PC defence multiplier `1 + f * (loyalty - 50) / 100`. |
| `pcTactic` | Tactic a PC counts as in the matrix. |
| `moraleFactor` | Percent of strength per morale point above or below 50. |
| `commandFactor` | Percent of strength per point of the commander's command rank. |
| `defendBonusPercent` | Bonus for armies with a `defend` order. |
| `randomMinPercent`, `randomMaxPercent` | Random factor range per army (and per PC). |
| `tactics.default`, `tactics.matrix`, `tactics.casualtyModifier`, `tactics.terrain` | Tactics `charge, standard, hold, ambush, surround, hit_and_run`: default tactic; `matrix[own][enemy]` percent strength modifier (enemy = tactic of the other side's largest army); percent change to the user's own casualties; tactics restricted to terrains (else the default is used). |
| `loserCasualties`, `winnerCasualties`, `minCasualties`, `maxCasualties` | Loser loses `loserCasualties * ratio` percent, winner `winnerCasualties / ratio` (ratio = winner/loser strength), clamped. |
| `annihilationRatio` | Ratio at which the losers are wiped out. |
| `moraleGainWinner`, `trainingGainWinner`, `commandGainWinner`, `spoilsFoodPercent` | Combat rewards [min, max] of the winners: morale, training per troop type, command rank per commander, share of destroyed armies' food. `razeMoraleGain`: extra for surviving a Destroy assault. Beaten armies never rout: they stay in the hex. |
| `minArmyTroops` | A beaten army left with fewer troops disbands; its characters stay in the hex (a PC defended by a surviving garrison is not taken). |
| `lossKillFactor`, `lossWoundFactor`, `woundMin`, `woundMax` | Characters with a beaten army (loss = its casualty percent): killed with chance loss * lossKillFactor, else wounded max(woundMin, loss * lossWoundFactor) health. Never captured in battle. |
| `winnerCharacterRisk` | Percent chance a character with a winning army is wounded (woundMin..woundMax). |
| `shieldFloorPercent` | Defensive spells/artifacts absorb damage points, but at least this percent of the attack always lands. |
| `attackMaxRelation` | The attacker's relation toward the target nation must be <= this (attack_army with a nation, attack_pc, challenge). `attack_army` without a nation attacks every hostile (movement.hostileRelationMax) army in the hex. |
| `allyMinRelation` | Nations that rate each other >= this fight on the same side if hostile to the other side. |
| `pcCaptureRatio` | An assault that beats the PC defence (+ garrison) by this ratio, with no garrison left, takes the PC in phase 8. |
| `pcFortDamage` | Fortification levels lost on every successful assault. |
| `capturedLoyalty` | Loyalty of a captured PC. |
| `razeLoyaltyLoss` | attack_pc mode `raze`: size drops one level (a camp is destroyed) and loyalty drops by this. |
| `capitalLossGoldPercent`, `capitalLossLoyalty` | When a capital is captured/destroyed: treasury loss, loyalty loss in all the nation's PCs; the largest remaining PC becomes the capital. |
| `challenge` | Duels: value = `challenge + challengeBonus + combatBonus * combatBonusWeight + command * commandWeight + agent * agentWeight`, times `(1 - healthWeight) + healthWeight * health/100`, times a random `randomMinPercent..randomMaxPercent`. The loser dies if the winner's value >= `killRatio` times his (or with `killPercent` chance), else loses `woundMin..woundMax` health; the winner loses `winnerWoundMin..winnerWoundMax`. |

Armies may carry a runtime `tactic` field (set by `set_tactic`); it is not read from armies.json.

### limits
| Key | Meaning |
|---|---|
| `maxCharactersPerNation` | Absolute cap on characters (21). |
| `characterLimitByTurn` | Schedule `[{fromTurn, max}]`, sorted by ascending `fromTurn`. On a given turn, the entry with the greatest `fromTurn` <= turn applies. Shipped: turns 1-5: 12, 6-10: 15, 11-15: 17, 16-20: 19, 21+: 21. **Captive (hostage) characters count toward their own nation's limit.** Helper: `characterLimitForTurn(rules, turn)`. |
| `ordersPerCharacter` | Orders per turn for a standard character (2). |
| `championOrdersPerCharacter` | Orders per turn for a character with `champion: true` (3). Helper: `ordersAllowed(rules, character)`. |
| `maxNewCharactersPerTurn` | New characters a nation may name per turn. |

### characters
| Key | Meaning |
|---|---|
| `orderXp` | `{ order code: [min, max] }`: rank points a successful order gives in the skill it needs (rulebook ranges, applied in phase "ranks"). An order not listed trains nothing. |
| `maxRank` | Rank cap (also for experience gains). |
| `healRange` | [min, max]: every free, injured character regains a random amount of health in this range each turn. |
| `nameCost` | Gold to name a new character. |
| `newCharacterRank` | Starting rank in the chosen class for a newly named character. |
| `nameMinPcSize` | Smallest own PC size where a character can be named (e.g. `town`). |

### visibility
| Key | Meaning |
|---|---|
| `characterSight`, `armySight` | Sight range in hexes. |
| `pcSight` | Sight range by PC size. |
| `armyEstimateRounding` | Foreign army sizes in encounter/sighting reports are rounded to a multiple of this. |

### setup (defaults used by newGame)
| Key | Meaning |
|---|---|
| `relations` | `{sameAlliance, opposingAlliance, withNeutral, neutralToNeutral}`, each -2..2. Default relations between nations by alliance pairing. |
| `characterHealth`, `characterStealth`, `characterChallenge` | Defaults for omitted character fields. |
| `pcLoyalty` | Default PC loyalty. |
| `armyMorale`, `armyFood` | Defaults for omitted army fields. |
| `victoryPoints` | Starting VP for every nation. |
| `spellSuccessBase` | Default spell `successBase` (percent) when spells.json leaves it out. |

### economy (turn phase "economy", `src/engine/economy.ts`)
Each turn, per nation: PC loyalty changes by `production.loyaltyPerTaxStep` per `taxLoyaltyStep`
percent of tax away from `production.defaultTaxRate` (higher tax = lower loyalty). Then income
(gold = `goldBySize * taxRate / 100`; resources = `resources * percentBySize * climate * terrainModifiers * PC production`)
is added, and upkeep is paid.

| Key | Meaning |
|---|---|
| `minTaxRate`, `maxTaxRate` | Allowed tax rate range. |
| `taxLoyaltyStep` | Tax percent per loyalty step (see above). |
| `characterUpkeep` | Gold per active/hidden character per turn. Troop gold upkeep is `troops.upkeep.gold`; troop food is eaten by each army (see "command" above), not charged here. |
| `fortificationUpkeep` | Gold per owned PC by fortification. |
| `navyUpkeep` | `{warships, transports}` gold per ship. |
| `localStores` | Resources are kept per PC (`PopulationCenter.stores`; `Nation.resources` is their cached sum). true: an order spends only the stores of the PC where it is issued; false: other own PCs (nearest first) cover a shortfall. |
| `insolvencyLoyaltyLoss`, `insolvencyDesertionPercent`, `insolvencyMoraleLoss` | When gold goes below 0 (treasury set to 0): loyalty loss on every own PC, percent of each troop stack that deserts, army morale loss. |
| `starvationLoyaltyLoss`, `starvationDesertionPercent`, `starvationMoraleLoss` | Starvation of an army that cannot get its ration: percent of each stack deserts, morale loss (`starvationLoyaltyLoss` is currently unused). |

### market (shared resource market, `src/engine/market.ts`)
Prices are posted at the end of each turn and stay fixed while the next turn's `market_buy` /
`market_sell` orders resolve (buys are limited by stock; contested stock goes in RNG order).
Then stock moves `stockReversionPercent` of the way to `targetStock` and the new price is
`basePrice * (targetStock / stock) ^ elasticity`, clamped to `[minPriceFactor, maxPriceFactor] * basePrice`.

| Key | Meaning |
|---|---|
| `basePrice` | Gold per unit, per resource, when stock = target. |
| `targetStock` | Stock level the market drifts toward, per resource. |
| `initialStockPercent` | Starting stock as percent of `targetStock`. |
| `elasticity` | How strongly price reacts to stock. |
| `stockReversionPercent` | Percent of the gap to target closed per turn. |
| `sellSpreadPercent` | Sellers receive price minus this percent. |
| `minPriceFactor`, `maxPriceFactor` | Price bounds relative to `basePrice`. |

### Character-action odds (emissary, agent, magic)
Each action sub-section has `minRank` (base rank needed to issue the order; the order's
`requiredRank` is built from the shipped value) and `base` (success percent). In general:
`chance = base + effectiveRank * rankFactor + bonus - difficulty`, rounded and clamped to
`[minChance, maxChance]`. Effective ranks include artifact and spell `rankBonus`.

### emissary (phase 2, `src/engine/orders/emissary.ts`)
| Key | Meaning |
|---|---|
| `rankFactor`, `minChance`, `maxChance` | Odds per emissary rank point; clamp. |
| `detectPercent` | Chance that the PC owner / target nation hears of a failed attempt. |
| `sizeDifficulty`, `fortificationDifficulty` | Difficulty (percent) by PC size / fortification level. |
| `influence` | `influence_pc`: own PC gets `+ownBonus`; foreign/independent difficulty `loyalty*loyaltyFactor + size + fortification`. Loyalty changes by `gainBase + rank*gainPerRank` (own capped at `maxLoyalty`). |
| `take` | `take_pc`: only if loyalty <= `maxLoyalty`, not a capital unless `allowCapital`, no owner army in the hex if `garrisonBlocks`. Difficulty `loyalty*loyaltyFactor + size + fortification`. The PC gets `newLoyalty`. |
| `camp` | `create_camp`: `cost` gold (on success), allowed `terrains`, starting `loyalty`; no PC within `minPcDistance` hexes. New PC id `pc<XXYY>`, placeholder name "Camp XXYY". |
| `improve` | `improve_pc`: needs loyalty >= `minLoyalty`; `cost[size]` gold to grow from that size (paid on success); difficulty `sizeDifficulty[size]`. |
| `fortify` | `fortify_pc`: loyalty >= `minLoyalty`; `cost[level]` gold to build that level; `maxBySize[size]` highest level for a PC size; difficulty `fortificationDifficulty[level]`. |
| `dismantle` | `dismantle_fortification`: lowers the level by one. |
| `recruit` | `recruit_character`: difficulty `target's highest rank * targetRankFactor`, then reduced by the target's protection; the character limit applies. |
| `diplomacy` | `diplomacy`: at a PC of an uncommitted neutral; adds `gainBase + rank*gainPerRank` to `Nation.commitment[side]` (side = the issuer's alliance or committed side). Every turn (phase "ranks") each side also adds `relationWeight * Σ (neutral→n + n→neutral)/2` over that side's nations (totals >= 0). A side with >= `commitThreshold` and >= `commitMargin` more than the other wins: `committedAlliance` is set and relations reset to `setup.relations` (same/opposing alliance). |

### agent (phase 3, `src/engine/orders/agent.ts`)
| Key | Meaning |
|---|---|
| `rankFactor`, `stealthFactor`, `hiddenBonus` | Odds per agent rank point, per stealth point (incl. stealthBonus), bonus while hidden. |
| `minChance`, `maxChance` | Clamp. |
| `maxTargetRelation` | Hostile actions (steal, sabotage, assassinate, kidnap) need our relation toward the victim <= this. |
| `targetAgentFactor` | Difficulty per agent rank point of a target character (+ its PC's `fortificationDifficulty` if it stands in an own PC). Protection then reduces the chance by its percent. |
| `pcLoyaltyFactor`, `fortificationDifficulty` | PC difficulty = `loyalty*pcLoyaltyFactor + fortificationDifficulty[fort]`. |
| `guard` | 605 Guard Location: `minRank`; agent rank +`xpMin`..`xpMax` when ordered and per thwarted attempt. Theft/sabotage at the guarded PC (or its bridges) is contested first: thwart = 100*m*g/(m*g+t) + `thwartBonus` (g guard rank, t thief rank, m `rankMultiplier`), clamped to min/maxChance. Thwarted thief: killed `thiefKillPercent`, else captured `thiefCapturePercent`, else loses `injury` health. Failed guard: killed `guardKillPercent`, else wounded `guardInjurePercent`. |
| `caughtKillPercent` | A caught agent is executed with this chance, else taken captive (executed if there is no captor nation). |
| `detectPercent` | Chance an uncaught failure is noticed by the victim. |
| `captivesToCapital` | Kidnapped / captured agents are moved to the captor's capital (rescue happens there). |
| `scoutHex`, `scoutArea`, `scoutCharacter`, `scoutPc` | `{minRank, base, caughtPercent, range}`. Only Scout Area uses range. The other scouting orders inspect the current hex. |
| `steal` | `{minRank, base, caughtPercent, goldPercent, maxGoldBySize, alliedCaughtPercent, alliedXp [min, max]}`: steals `goldPercent` of the owner's treasury, capped by PC size. From a nation of our own side the agent risks only `alliedCaughtPercent`; it then teaches `alliedXp` instead of `characters.orderXp.steal_gold` (enemy theft teaches more). |
| `stealArtifact` | 685: `{minRank, base, caughtPercent}` steal a carried artifact from a foreign character in the hex (difficulty as assassinate). |
| `sabotageFortification`, `sabotageBridge`, `assassinate`, `kidnap`, `rescue` | `{minRank, base, caughtPercent}`. |
Hostages (captives) keep counting toward their own nation's character limit (`limits`).

### magic (phase 4, `src/engine/orders/magic.ts`)
| Key | Meaning |
|---|---|
| `castEase` | Cast chance = the spell's casting proficiency (`Character.spellRanks`, set to mage rank +/- `learnSpread` when learned, + `castGain` [min,max] per successful cast, + `castGainFailure` per failed one; shown as level floor(proficiency / `levelStep`) + 1) + artifact mage bonus + `castEase[difficulty]`. |
| `secondSpellHealth` | Two spells a turn at most (different categories); the second costs a random [min, max] health (1-5). |
| `challengeDivisor` | A combat artifact adds combat/challengeDivisor to its holder's challenge value. |
| `conjuredTroops` | Conjure Hordes (512): troop type and quality. |
| `researchArtifact` | Research Artifact lore (412): artifacts described per cast = mage / perRank in [min, max]. |
| `find` | `find_artifact` (900): chance = base + mage * rankFactor + namedBonus (artifact named) + droppedBonus (our own drop) - terrainPenalty[terrain] - artifact power / powerDivisor. A riddle- or spirit-guarded artifact opens its encounter (answer the riddle / face the spirit next turn). |
| `hide` | Setup: artifacts no nation owns are secreted in land hexes weighted by `terrainWeight`; `riddlePercent` / `spiritPercent` of them are guarded. |
| `scrying` | `use_scrying_artifact` (935): radius around the target hex. |
| `minChance`, `maxChance` | Clamp for casting, research and locating. |
| `targetRange` | Max hexes to a spell's character/PC/army target. |
| `buffDuration` | Turns a buff spell lasts (counting the casting turn). |
| `research` | `research_spell` (705) at an own PC: chance = base + (effective mage - difficultyRank[difficulty]) * rankFactor; `costGold` is paid even on failure. Lost lists (Spirit Mastery curses, Conjuring Ways, Teleport, Dark Summons) need a nation `lostSpell` ability or a carried artifact with `spellAccess` (holder must have mage rank); Dark Summons and Conjure Hordes are Dark only. |
| `locate` | `locate_artifact`: `{minRank, base, rankFactor}`. |
| `maxArtifactsPerCharacter` | Carry limit for pick_up/transfer. |
| `revealExposes` | revealHidden strips the hidden status of revealed foreign characters. |
| `startingSpellRankStep` | New mages know one easy, learnable spell per this many mage ranks, each from a different category (healing, combat, conjuring, lore, movement, misc). |
| `maxKnownSpells` | Research limit per character. Average spells need a known easy/average spell of the same list, hard ones an average/hard one. |

### victory.individual (individual victory conditions, `src/engine/ivc.ts`)
Each nation gets `count` randomised conditions at setup (seeded), weighted by its original alliance.
Every condition still met when the game ends adds `points` VP (not counted in the running total before then).

| Key | Meaning |
|---|---|
| `count`, `points` | Conditions per nation (0 disables) and VP each. |
| `kills` | kill_characters: foreign characters killed by challenge or assassination. |
| `artifactGain` | gain_artifacts: artifacts held beyond the starting count. |
| `pcCandidates`, `characterCandidates` | hold_pc picks among the nearest rival PCs of town size or larger; character_dead among the highest-ranked rival characters. |
| `repeatable` | Kinds that may appear more than once (different targets). |
| `weights.<free\|dark\|neutral>` | Relative odds per kind: kill_characters, gain_artifacts, hold_pc, hoard_rare, hoard_artifacts, hold_artifact, character_dead. |

### abilities (nation abilities, `src/engine/abilities.ts`)
`data/nation-abilities.json` lists each nation's starting abilities by campaign year (`"1650"`/`"2950"` -> nation id -> `[{kind, ...}]`; kinds in `NationAbility`, types.ts). Magnitudes:

| Key | Meaning |
|---|---|
| `scoutOrders`, `strikeOrders` | Orders the scouting abilities and agentStrikeBonus affect. |
| `stealthChance`/`stealthBonus`, `challengeChance`/`challengeBonus` | newStealth / newChallenge: chance and bonus for named characters. |
| `hardyLoss` | `{supplied:[min,max], unsupplied:[min,max]}` force-march morale loss for hardy armies. |

`data/nation-leaders.json`: optional leader overrides by year (`nationId -> characterId`); otherwise champions, then highest ranks + challenge (`src/engine/leaders.ts`). Leaders speak in hint and offer bubbles.

### allegiance (neutral allegiance offers, `src/engine/allegiance.ts`)
| Key | Meaning |
|---|---|
| `offerChance`, `minTurns`, `cooldown` | Per-turn chance an uncommitted AI neutral asks a side; not before startTurn + minTurns; one per cooldown. |
| `pcSizes`, `quietTurns`, `threatRadius` | Demanded PC: non-capital of these sizes, owner holds another, no hostile army within threatRadius for quietTurns. |
| `extraChance`, `maxExtras` | Odds and cap of extra demands (gold, resource, artifact). |
| `gold`, `resource` | Demand size as a percent range of the payer's holdings; gold never leaves less than `reserve`; minimums. |
| `ai` | Bot approval chance = base + powerWeight * min(1, neutral/approver power) - costWeight * share, clamped to min/maxChance; `artifactShare` = cost share of an artifact. |

### ai (bot nations, `src/engine/ai/`)
Bots read the full state (no fog of war) and plan with these knobs. Difficulty comes from `Nation.ai.difficulty`
(written by the new-game screen), personality from `Nation.ai.personality`.
| Key | Meaning |
|---|---|
| `difficulty.<easy\|normal\|hard>` | `incomeBonusPercent` (extra gold income for bot nations in the economy phase; never the player), `attackRatio` (attack when own strength >= enemy * ratio), `optionalOrderPercent` (chance to issue each optional order: scouting, research, improvements, naming), `maxStrikeArmies` (armies on the offensive at once), `readEnemyTactics` (pick tactics against the enemy's standing tactic). |
| `personality.<aggressive\|balanced\|economic>` | `attackRatioFactor` (multiplies attackRatio), `recruitSharePercent` (share of spendable gold used per recruit order). |
| `reserveTurns`, `minReserveGold` | Gold kept back from discretionary spending: `max(0, upkeep - income) * reserveTurns + minReserveGold`. |
| `tax` | `{min, max, step, lowLoyalty, highLoyalty}`: tax goes down a step when average PC loyalty < lowLoyalty, up when money is short and loyalty >= highLoyalty. |
| `minNetIncomePercent` | Recruiting keeps net income >= this percent of income (a treasury above the reserve may fund extra upkeep). |
| `fleeRatio` | Below strength < enemy * ratio the commander defends and orders Move Character (works only if the army is gone). |
| `retreatRatio` | An army retreats to an own PC when its strength < enemy * ratio. |
| `strikeRangeTurns`, `characterRangeTurns` | How many turns of movement away armies / characters look for targets. |
| `minStrikeTroops`, `armyTargetTroops` | Smallest army sent on offensives; recruiting stops at this army size. |
| `foodReserveTurns` | Food is bought when the stock would not feed the armies for this many turns. |
| `resourceKeep` | Units of each non-food resource kept; surplus is sold when gold is short, shortfalls are bought when rich. |
| `lowLoyalty` | Emissaries raise own PCs below this loyalty. |
| `agentMinChance`, `emissaryMinChance`, `spellMinChance` | Minimum estimated success chance for agent/emissary actions and spells. |
| `safetyRatio` | Floor for every attack ratio (covers the battle dice): bots never attack armies or PCs unless stronger by this much; else they recruit, train or hold. |
| `unseenGarrisonPercent` | Unseen enemy PC without army intel: assume this percent of `unknownArmyTroops` defends it (by size), behind its fortifications. |
| `bridgeThreatRadius` | A PC of ours tears down a bridge when stronger enemy armies stand within this many hexes beyond it; torn-down bridges (`GameState.bridgeRuins`) are rebuilt to push on to an enemy PC across. |
| `influenceRankBySize` | Smallest emissary rank to work on a foreign PC of each size (small emissaries level up on small, unfortified PCs; an opponent's army in the PC blocks influence and sends agents after its commander). |
| `emissaryCompany`, `curseCompany` | Emissaries sent together to wear down one PC; mages with curses sent together after one character. |
| `artifactLeadTurns` | Artifacts located by our spells (`Nation.artifactLeads`) are followed up (Find Artifact) for this many turns. |
| `roleMix` | Wanted character mix (percent per class) when naming new characters. |
| `scouting` | Bot fog-of-war scouting: `maxScouts` per turn; plain goals `minRange`..`maxRange` hexes from a PC; `borderWeight` for unseen hexes next to seen ones, `enemyBorderWeight` more near known enemies; `siteWeight` for known sites not seen for `siteStaleTurns` within `siteRangeTurns` of movement; `knownSites {alliances, capitals, sizes}` = which nations know the hexes of foreign capitals / PCs of those sizes at setup (stored as `Nation.knownSites`). |

## orders.json (optional order metadata overrides)
`data/orders.json` = `{ "orders": { "<code>": { numericCode?, name?, description?, cost?: {gold?}, requiredRank?: {kind, min} | null, disabled?, type? } } }`.
`type` (command, agent, emissary, mage, movement, healing, combat, conjuring, lore or misc): a character may issue only one order of each type per turn except misc (cast_spell takes the spell's category). Orders resolve within each phase by `numericCode`, nations by id.
Overrides the built-in order definitions (`src/engine/orders/`). `numericCode` lets you map your
own order numbers (orders can then be issued with that number as `code`). Codes shipped so far:
`upgrade_relations`, `downgrade_relations`, `set_tax`, `transfer_gold`, `name_character`, `retire_character`, `set_relation`, `market_buy`, `market_sell`,
`create_army`, `transfer_command`, `recruit`, `train_troops`, `equip_troops`, `build_ships`, `transfer_troops`,
`disband_troops`, `pick_up_food`, `drop_food` (phase recruitment), `join_army`, `leave_army`, `move_character`,
`move_army`, `force_march` (phase movement), `set_tactic`, `defend`, `attack_army`, `attack_pc`, `challenge` (phase combat),
`influence_pc`, `take_pc`, `create_camp`, `improve_pc`, `fortify_pc`, `dismantle_fortification`, `recruit_character`,
`diplomacy` (phase emissary), `guard`, `steal_gold`,
`sabotage_fortification`, `sabotage_bridge`, `assassinate`, `steal_artifact`, `kidnap`, `rescue` (phase agent),
`destroy_bridge`, `build_bridge` (phase recruitment, rules.command.bridges),
`scout_hex`, `scout_area`, `scout_character`, `scout_pc`, `use_hiding_artifact` (postCombat),
`cast_spell`, `research_spell`, `find_artifact`, `use_scrying_artifact`, `pick_up_artifact`, `transfer_artifact`, `drop_artifact` (hides it; Find Artifact recovers it) (phase mage).

---

## Customise a campaign

Back up an imported folder before editing. Keep its folder name and scenario id.
Edit terrain and population centres in map.json, nations and victory in scenario.json,
then update characters, armies and names together. Each nation needs one capital.
Restart Vite and start a new campaign to validate changes. Run `npm run smoke` with
both imported campaigns present. Additional ids require changes in src/engine/data.ts,
the title picker and the encounter campaign mapping.

## Importing from Joverseer

`scripts/import-joverseer.ts` converts the game metadata of a **local** Joverseer copy
(a checkout of its GitHub repo, or an install whose `metadata` folder you extracted from the jar)
into a complete scenario folder. No Joverseer data is shipped with this project.
Imported folders named `joverseer-*` are git-ignored.

```
npm run import-joverseer -- --source <path to Joverseer> --game-type 2950 [--out data/scenarios/2950]
npx tsx scripts/import-joverseer.ts --source C:/src/joverseer --game-type 1650
```

- `--game-type`: `1650`, `2950`, `BOFA`, `1000` (alias `FA`), `UW`, `KS`, `CME`, `CMF`, `OOE`
  (also accepts `game2950` and so on). It is the prefix of the metadata files.
- `--out`: default `data/scenarios/joverseer-<type>`. The folder name becomes the scenario id.
  Only the two registered campaign folders appear in the game.
- The CLI searches below `--source` for `<type>.terrain`, reads the sibling files, and looks
  for `NationReader.java` anywhere below `--source` (nation names are hard-coded in that Java file).
  For `CMF`, missing files fall back to `CME.*`, as Joverseer does.
- It prints: the files it read or missed, skipped or adjusted source lines, **uncertain format
  details**, a **"needs manual input" list** (everything that got a default), and the result of
  `validateScenarioBundle()`. The exit code is 1 if validation fails. The files are written anyway.
- Code: `scripts/joverseer/coords.ts` (coordinates), `parse.ts` (one pure parser per file),
  `convert.ts` (`convertJoverseer(files, opts)` returns the bundle plus reports). Tests:
  `tests/joverseer/import.test.ts` with synthetic fixtures in `tests/fixtures/joverseer/`.

### Source files read
Formats come from Joverseer's loader classes (`org.joverseer.metadata.*`). In every file,
lines starting with `#` and empty lines are skipped, and a leading BOM is dropped.

| File | Separator | Columns used (0-based) | Becomes |
|---|---|---|---|
| `<type>.terrain` | `,` | 0 hex number (quotes allowed), 1 terrain code | map size, `terrain` |
| `<type>.traffic` | `,` | 0 hex, 2 side 1..6, 3 element code | `edges`, `major_river` flag |
| `<type>.pcs` | `,` | 0 hex, 2 size, 3 fortification, 4 nation (0 = none), 6 harbor, 7 name, 9 capital `True`, 12 hidden `True` | `pcs`, `ruins` flags, nations |
| `<type>.chars.csv` | `;` | 0 nation, 1 name, 2-5 command/agent/emissary/mage, 6 stealth, 7 challenge, 9 orders per turn (default 2) | character ranks |
| `<type>.startchars` | `;` | 0 hex, 1 name, 3 nation | starting characters |
| `<type>.startarmies` | `;` | 0 hex, 1 commander, 3 nation, 4 navy `1`, 7 morale; troop type i at columns 9+5i..12+5i (count, training, weapons, armor) in order HC, LC, HI, LI, AR, MA, WM, WA, TR | armies |
| `<type>.armies` (only if there is no startarmies) | `,` (quotes stripped) | 0 hex, 2 nation, 3 commander, 8 troops like `1200HC 300AR`, 9 navy `True`, 11 other characters split by `-` | armies; characters when there is no startchars |
| `<type>.arties.csv` | `;` | 0 number, 1 name, 2 alignment, 3+4 power 1 (text + bonus), 5 power 2, 6 owner (trailing comma removed) | scenario `artifacts.json` |
| `NationReader.java` | Java | rows `{ "Name", "Short", ... }` of the `nations_<type>` array. The row index is the nation number. Row 0 is a placeholder. | nation names, `short` |

### Coordinates and orientation
Joverseer numbers hexes `XXYY` (column*100 + row, 1-based) on a **pointy-top** grid:
odd rows are unshifted and even rows are shifted half a hex to the right. Its hex sides are
1 TopRight, 2 Right, 3 BottomRight, 4 BottomLeft, 5 Left, 6 TopLeft.
Our engine uses **exactly the same layout**, so the mapping is direct (no rotation):

```
our id    = "(XX - 1),(YY - 1)"        e.g. 0101 -> "0,0", 2213 -> "21,12", 4439 -> "43,38"
width     = largest XX, height = largest YY   (the grid always starts at 0101)
our edge  = side - 1
```
**Our hex labels are the Joverseer hex numbers** (`hexLabel(id)` gives back `XXYY`), and the map
looks the same as in Joverseer. Grid cells the source does not list become sea (reported under
"needs manual input"). Hex numbers with a `00` column or row are skipped. `map.json` `source` is
just `{ format: "joverseer", gameType }`.

| Joverseer side | 1 TopRight | 2 Right | 3 BottomRight | 4 BottomLeft | 5 Left | 6 TopLeft |
|---|---|---|---|---|---|---|
| Our edge `side - 1` | 0 NE | 1 E | 2 SE | 3 SW | 4 W | 5 NW |

### Mapping tables
| Joverseer | Ours |
|---|---|
| terrain 1 plains, 2 shore, 3 forest, 4 swamp, 5 hillsNrough, 6 mountains, 7 desert, 8 sea, 9 ocean | `.` plains, `c` coast, `f` forest, `s` swamp, `h` hills, `M` mountains, `d` desert, `~` sea, `~` sea |
| side element 1 Ford, 2 Bridge, 3 MajorRiver, 4 MinorRiver, 5 Road | `river`+`ford`, `river`+`bridge`, `river` (+ `major_river` flag on both hexes), `river`, `road` |
| PC size 1..5 | camp, village, town, major_town, city. Any other code is a ruin: a `ruins` hex flag, not a PC. |
| fortification 1..5 | tower, fort, castle, keep, citadel. Anything else is none. |
| harbor code | `1` port, `2` harbor. For 2950 and KS the codes are swapped, as in Joverseer. Docks without an adjacent sea hex are dropped. |
| nation number N | id `nNN`, `alliance` by Joverseer's per-game rule: 1-10 free, 11-20 dark, others neutral. UW: 24 is also dark. BOFA: 1-2 dark, 3-5 free. CME: 1 free, 2 dark. CMF: 1-2 free, 11-12 dark. |
| troops HC, LC, HI, LI, AR, MA | heavyCav, lightCav, heavyInf, lightInf, archers, levies. WA and TR become `navy.warships` and `navy.transports`. WM (war machines) are dropped. |
| orders per turn >= 3 | `champion: true` |
| artifact alignment | text starting with free/FP/good gives free, dark/DS/evil gives dark, anything else neutral |
| artifact power text | first number + keyword (command, agent, emissary, mage, stealth, combat or attack, defense, challenge) gives a rankBonus, stealthBonus, combatBonus, defenseBonus or challengeBonus effect. Anything else gives a no-op `rankBonus mage 0` (needs manual input). |

Ids: PCs `pc<XXYY>` (the Joverseer hex number), characters `cNNKK` (in source order), armies `armyNNK`, artifacts `jaNNN`.
Real names go only to the output `names.json`.

### Defaults and limitations (listed under "needs manual input")
- Only nations that own at least one PC are imported, because every nation needs a capital.
  Characters and armies of other nation numbers are dropped. A nation without a capital in the
  source gets its largest PC as capital.
- Gold, resources, colours (a palette by alliance), relations, AI hints, scenario description,
  `startTurn` (1) and victory conditions are defaults.
- Starting characters come from `startchars`. If that file is missing (it is missing for
  several game types), they come from army commanders and the characters listed with armies.
  A nation with no character gets a placeholder at its capital. Characters missing from
  `chars.csv` get command 30. Characters at sea or off the map start at their capital.
  A nation's characters beyond the turn-1 character limit are skipped.
- An army commander missing from the characters is added at the army's hex. An army is skipped
  if its commander is elsewhere or already commands an army, or if it has no land troops.
- Artifacts held by a starting character (matched by name) start with that character.
  All others start `unknown`. Their effects are guesses: review `artifacts.json`.
- **Uncertain** (the CLI says so too): `startchars` column 2 and `chars.csv` column 8 are unread,
  as in Joverseer. Rank, training, weapons and armor values are copied and clamped to 0..100,
  but Joverseer's scale may differ. Artifact powers are free text.

## Regenerating the shipped placeholder world

`npm run generate-world` (or `npx tsx scripts/generate-world.ts`) rebuilds both
shipped scenarios deterministically from the parameters at the top of
`scripts/generate-world.ts`: coast ellipse, bays, mountain ranges, terrain regions,
nation home positions and strength settings per scenario. It validates its output
before writing. **It overwrites the scenario folders**, including names.json, so
do not run it after you have hand-edited those files.


## rules.json: companies, hostages, rumours, siege, threaten, letters

| Key | Meaning |
|---|---|
| `companies.minRelation` / `maxMembers` | Characters of another nation join a company only if both nations share an allegiance and are at least this friendly toward each other (2 = friendly); at most `maxMembers` characters, commander included. |
| `hostages.maxPerCharacter` / `maxTotal` | Hostages one character can hold; hostages in the whole game (kidnapping fails beyond). |
| `hostages.escape` | Every turn: base + agent rank x rankFactor + stealth x stealthFactor - holder agent rank x holderFactor, clamped to min/maxChance. |
| `hostages.interrogate` | Interrogate Hostage (635): base + agent rank x rankFactor - hostage agent rank x targetFactor. |
| `hostages.ai` | Bots demand demandBase + sum of the hostage's ranks x demandPerRank, and pay a ransom when payReserve gold remains. |
| `rumours.publicChance` / `publicMax` | Chance a nation hears public rumours of the turn's events, and how many at most. |
| `rumours.uncover` | Uncover Secrets (585): chance base + emissary x rankFactor; 1 + rank / secretsPerRank secrets; focus on the owner of the PC there with focusBase + rank x focusRankFactor. |
| `rumours.secretPcSizes` | PC sizes whose locations are secrets (they become known sites). |
| `rumours.falsePercent` / `falseShift` | Rumours about a nation that issued Spread Rumours (580) this turn are false with this chance: location moved up to falseShift hexes, settlement name swapped. |
| `siege` | Siege (260): chance base + command x rankFactor + troopFactor x min(troopCap, troops / threaten.force[size]) - fortification[fort] - defenderFactor x defenders / troops; xp [min,max] command for every commander with the army; a sieged PC eats food[size] from its stores, else loses starvationLoyaltyLoss loyalty; no production while sieged. |
| `threaten` | Threaten (498): force[size] = approximate force needed; chance base + command x rankFactor + troopFactor x (troops / force - 1) - loyalty x loyaltyFactor - fortification[fort]; xp [min,max] command on success. |
| `letters` | Player letters to allies: perAllyPerTurn letters; armies go only where their strength >= enemy x safetyRatio; envoys travel up to maxTravelTurns; willingness - busyPenalty per busy level. |
| `ai.threatenMinChance` | Bot armies threaten instead of assaulting when the chance is at least this. |
