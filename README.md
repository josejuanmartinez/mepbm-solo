# Middle-earth solo campaigns

Play 1650 or 2950 as one nation against the other nations controlled by the computer. Choose **New Campaign**, select a shield and open the council briefing. Choose Nation to read the profile from the supplied rulebook, Scenario for the historical setting, or Victory points for the solo objectives.

## Run locally

Install Git and Node.js 22.12+ with npm. From the repository root run

```sh
npm ci
npm run import-campaigns
npm run dev
```

Open the local address printed by Vite. On Windows use `npm.cmd` if PowerShell blocks npm scripts. The first import needs network access. Run it before starting Vite or building. Save from the menu or use Ctrl+S. The browser also autosaves after resolution. Export important saves before clearing site data.

## Play a turn

Select a commander to see their troops, movement points, morale, food and remaining turns of supplies before choosing orders. Select **Inspect hex** to see terrain and current climate. Your own settlements show loyalty, gross resource output before upkeep and tax income. Foreign and independent settlements require intelligence. Scout Hex and Scry Hex report production. Scout Population Centre and Scry Pop Center also record loyalty and docks. Each figure retains its observation turn. Reveal Production looks for one material within three hexes and reports up to five producing settlement locations. It grants no detailed survey. Fogged hexes show dated intel where available. Passive sight identifies foreign armies and commanders. Scouting and magic can provide additional intelligence.

| Keys | Action |
| --- | --- |
| Tab / Right, Shift+Tab / Left | Cycle characters |
| N, O | Find missing or invalid orders, review all orders |
| J | Respond to a pending encounter |
| Ctrl+Enter | Confirm end turn, even with empty slots |
| R | Consult dispatches |
| Q, E | Toggle side panels |
| 1 through 4 | Nation, Characters, Armies, Intel |
| WASD, wheel or +/-, F, C | Pan, zoom, fit map, centre on capital |
| ?, Esc | Help, close or cancel |

After sealing orders, the map plays a recap over the resolved world. Right, Enter or Space advances. Escape or **Skip all** returns to play. Foreign army routes are clipped to hexes visible at the start or end of resolution. The recap uses movement paths, dispatches and changes between snapshots. It cannot reconstruct every intermediate state. The full written report remains under **Report**.

The first action under a character is always movement. Pick a destination for an individual or a company. Army commanders can choose the quickest route to a destination or draw the route themselves. Click the shortcut again to change a planned move.

Use Create Company with a character who has Command. Give another unattached character at that location Join Company targeting the leader on the same turn. Move Company brings the group along. Solo companies currently support members of your own nation. Leave Company and Disband Company release members.

Agents have Scout and Steal Gold. Commanders have Recruit and Train. Mages can use Prentice Magery at home to gain 1-5 ranks. Influence raises loyalty at home and lowers it elsewhere. Shared alignment does not block foreign influence or theft.

## Balanced Dark Servants

Check **Balanced Dark Servants** under New Campaign options to start Dark Servants with 25% more troops per stack. The option defaults off. Human and computer nations on that side pay 25% less troop gold upkeep, keep morale during food shortages, and gain two morale per fully fed turn up to 100. A neutral joining later gains the ongoing benefits. Fleets, recruitment, ration requirements, desertion and ordinary forced march costs are unchanged. The setting persists in the campaign save.

## Computer opponents

Easy uses conservative attack thresholds and fewer optional actions. Normal coordinates assaults, scouts roads beyond current sight, accounts for supplies and dragon strength, and keeps a reserve for threatened capitals. Both use the standard income rules. Hard also has the existing 15% income bonus and can counter standing tactics. Difficulty applies to all computer nations, including allies.

Run `npm run arena -- 10 42 73 107` after importing both campaigns to compare ten-turn openings. The script reverses the alliances for each seed and prints Normal then Easy. Capture counts include changes of ownership, including recaptures and independent settlements. Neutral nations play Normal and are excluded from those totals. These tests measure opening pressure. Victory points in these runs strongly favoured the Free People.

## Calendar and victory

Solo games start in spring. Six turns make a season and 24 make a year. Latitude, mountains, desert and season set the climate band. The [climate production table](https://github.com/JOverseer/joverseer/blob/406fe2f51aefc691f5c35db049419dca2466172f/joverseerjar/resources/metadata/info/climateProduction.csv) scales organic and mineral output after size, terrain and settlement modifiers. Gold here is tax income. The latitude bands and fixed calendar are solo design choices.

Both campaigns end on alliance elimination or collapse, player elimination, or a turn 60 points comparison. Losing all settlements **and** armies eliminates a nation. Alliance collapse thresholds are 5% of owned settlements and 20% capital coverage. Each turn, the three highest ranks in settlements, economy, military and characters score 4, 2 and 1 points respectively. Ties share rank. Uncommitted neutrals have no side. Review points in **Nation** and reopen the final results from the outcome badge.

The [rulebook](rulebook-1-93.pdf) chapters B, I, J, N and O inform the calendar, scoring categories and introductions. Solo scoring, deadlines and encounters are adaptations. The book's individual victory assignments and Ring victory are outside this ruleset. See [order coverage](docs/ORDER_COVERAGE.md).

## Encounters

Moving armies can automatically gain supplies, change morale or scout. Travellers can discover trails, riddles and dragons. Press **J** to choose a free character on the hex and set a response before sealing the next turn. Responses take no order slot. Silence means withdrawal. Investigating opens a site next turn if someone stays there. A correct answer can reveal an unknown artifact. A recruited dragon grants 35% more combat strength for three turns including the response turn.

This is a playable subset with original riddles and local odds. See the wiki on [encounters](https://wiki.mepbm.com/encounters), [riddles](https://wiki.mepbm.com/riddles) and [dragons](https://wiki.mepbm.com/dragons).

## Change content

1. Back up the imported directories outside the project. Reimporting overwrites local edits. Keep the two registered folder names and IDs.
2. Follow the [data schema](docs/DATA_SCHEMA.md). Edit names, placements, characters, armies and victory conditions in the selected campaign. Keep references consistent across files. Change shared costs, scoring and encounter odds in `data/rules.json`.
3. Append entries to `data/encounters.json`. Give riddles a clue and accepted answers. Sites use guard or vision. Dragons list years, eligible sides and optional excluded recruitment years. Keep existing indices stable for pending encounters in saves.
4. Restart Vite and start a fresh campaign. Existing saves contain a world snapshot. To regenerate illustrations from your own matching art folders use `npm run import-art -- "path/to/Art"` with ImageMagick installed.

## Verify

`npm test` runs deterministic engine and UI logic tests. `npm run typecheck` checks the app and scripts. `npm run build` produces dist. After importing both campaigns, `npm run smoke` uses installed Chrome through Playwright. Set BROWSER_CHANNEL to msedge to use Edge. It checks both briefings, commander and settlement panels, then seeds a journey and riddle for repeatable playback, report and end-screen checks.

## 1650 and 2950 campaigns

Run `npm run import-campaigns` after installing dependencies and before starting Vite or building. Git fetches the [JOverseer metadata](https://github.com/JOverseer/joverseer/tree/406fe2f51aefc691f5c35db049419dca2466172f/joverseerjar/resources/metadata) at a pinned revision and regenerates both local `data/scenarios/joverseer-*` directories. Git ignores those directories. Restart Vite after importing. Select **New Campaign** to use the imported data. Existing saves retain their original world.

Both campaigns use the source terrain, roads, rivers, settlements, nations, character ranks, armies and artifacts. Shore is land. Coastal waters and open seas are separate naval terrain types. River ports are preserved, though naval movement still requires sea hexes. The Nation tab lists all 71 spells and the scenario's artifacts. Twelve spells have playable effect mappings. The other spells are marked as reference only.

JOverseer gives anonymous army commanders and anonymous 1650 character slots. The importer assigns the highest available command ranks to armies, then fills remaining slots in roster order. It corrects the malformed Kh3 slot at 4014. The 2950 metadata has no character slots, so non-commanders start at their capitals. Nation-owned artifacts start at the owner's capital unless a specific character matches. Unknown locations stay unknown. Special artifact powers, spell thresholds, economic settings and victory rules use local approximations or defaults. No starting spell lists are assumed.



## Static hosting

Run `npm run smoke:dist` to build and check the production site in Chrome under a nested URL. Use `npm run preview` to play that build locally. Serve the contents of `dist/` over HTTP or HTTPS with `index.html` at the site root or in a subdirectory. Keep the trailing slash on the directory URL. Saves are local to the browser and site origin. Export saves before changing hosts.

The bundle includes the imported campaign data and artwork. Confirm distribution rights before publishing. Font notices ship in `font-licenses/`.
