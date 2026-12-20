# Council and onboarding redesign

The first five turns should teach players to use their whole roster and make informed decisions. The guide is optional. The simulation, victory rules and rewards stay unchanged.

## Try it

New campaigns open in the Hall. In a saved game choose Council. Turn off Guided campaign to hide lessons or turn on Meet each turn to reconvene automatically. Realm records keeps the scenario and nation background. Full tutorial is optional.

Choose **Show me how** in the Council or a Deeds lesson. Follow the [highlighted slot](docs/council-preview/guidance.png), open the [order menu](docs/council-preview/order-menu.png) and choose the suggested action. The guide moves to the [next slot](docs/council-preview/slot-two.png). Dismiss keeps drafts intact.

Open Deeds to see guidance, campaign priorities, achievements and victory conditions. The curved arrow on an eligible order toggles an editable draft for future turns. Manual changes and cancellations are separate from assigned character roles. Achievements are stored in the browser.

[Hall](docs/council-preview/hall.png) / [Map](docs/council-preview/map.png) / [Book of Deeds](docs/council-preview/deeds.png) / [Repeat control](docs/council-preview/repeat.png) / [End-turn review](docs/council-preview/review.png)

## Implementation

- [x] 01 Remove routine deficit and relative loyalty warnings. Use reserves, sales, risks and known intelligence.
- [x] 02 Teach every available slot, including champions. Default to planning when orders remain.
- [x] 03 Put repeat controls on eligible order cards. Show interruptions and keep roles separate.
- [x] 04 Retire competing first-turn prompts. Keep the detailed tutorial on demand.
- [x] 05 Put readiness, Council and Deeds on the main screen.
- [x] 06 Open the campaign in an illustrated Council Hall.
- [x] 07 Give actual councillors justified, actionable recommendations.
- [x] 08 Build the Book of Deeds with persistent learning achievements and official victory goals.
- [x] 09 Guide five turns with eligible tasks and optional help.
- [x] 10 Generate campaign objectives from current risks and opportunities.
- [x] 11 Vary the chamber by culture and heraldry.
- [x] 12 Add character dialogue and motion-aware atmosphere.
- [x] 13 Validate both eras and all 50 starting positions. Record browser and automated coverage separately.

## Player validation

Use [the playtest protocol](docs/PLAYTEST.md). Human outcomes remain unmeasured.

- [ ] First intentional order under two minutes and first turn under ten.
- [ ] 80% finish turn one unaided and 60% reach turn five.
- [ ] 90% can explain their objective.
- [ ] Returning players spend under three minutes on routine orders.

## Verification log

- 01 - Removed the fixed opening warnings. Advice now checks the reserve horizon and planned tax rate, prefers surplus sales to emergency taxes and uses the configured loyalty threshold. Eleven counsel tests passed.

- 02 04 05 06 - Chrome at 1366 x 768 opened directly in the Hall. The map has roster indicators and no permanent adviser. With 16 empty slots, the warning focused Continue planning.

- 03 08 09 - A real 2950 turn restored the repeated training draft, unlocked The art of war on success and opened turn two with Research Spell. Tests cover cancellations, rejected routines and failed achievements. Guard protects locations in this ruleset.

- 07 10 - Verified named speakers, draft review, foreign reports and actionable campaign priorities. Browser walkthroughs passed in both eras. Automated checks exercised five guidance chapters on all 50 starting rosters.

- 11 12 - Verified the animated table, roster portraits, council dialogue and the on-demand tutorial in Chrome. The hall shares a base layout with cultural masonry, banners, windows, firelight and a national settlement map. Reduced motion uses a still frame.

- 13 - All 533 tests passed, including checking each chapter against 50 starting rosters. Chrome rendered every starting hall and compared the Deeds and map rosters with scripts/smoke-council.mjs. Both era smoke tests, TypeScript checks and the production build passed. Vite still warns about large chunks. These checks do not simulate five full turns for every nation.

- Council walkthrough - Verified the guide opens without issuing orders across 50 starting positions. Followed both slots and moved to another character in 2950. Dismiss kept the first draft. All 533 tests, typecheck and build passed.
