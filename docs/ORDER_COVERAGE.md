# Order coverage in 1650 and 2950

Compared with chapter L of [rulebook 1.93](../rulebook-1-93.pdf). The book lists 142 orders. The registry has 47 individually numbered matches. Another 23 numbers share forms in the editor. A match identifies the action available in the game. It does not certify every prerequisite, probability or outcome.

## Differences that affect play

- Turn resolution still uses engine phases. The picker uses names. Reference numbers in this document do not determine execution sequence. Encounter responses use J and consume no order slot. Unanswered encounters default to withdrawal.
- Some success rolls, skill thresholds, costs, production and combat outcomes are simplified. Relation changes and tax changes are deterministic when valid. New mage spells depend on the playable catalogue. Character names with duplicate prefixes require correction.
- Army movement models food, terrain, roads and crossings. Evasive movement doubles the cost of each step after hunger penalties. Rulebook pages 73 and 314?317 specify command and size but no probability table. The solo estimate is command divided by (1 + troop count / 4,000), rounded and bounded to 1?95%. Each blocked intermediate hex gets one roll. A guarded exit from the starting hex still stops a smaller army. Evasion also reduces movement sighting reports. Home steps and full naval rules are missing. Basic sailing is part of army movement. Members leave by moving independently. Commanders must move their group or hand over command first. Order 780 passes army or company leadership. Characters and companies use destination-only movement. Army commanders may also plot a path. Companies accept own characters and those of allied nations (same allegiance, both friendly toward each other; at most 9 characters). The solo game adds letters to allied bots and their calls for help.
- Scouting uses local snapshots. Scout reports and guard resolution do not reproduce the full information and interception rules. Order 945 can hide one centre at a time. Siege checks and the initial hidden target are unavailable.
- Only supported spells can be cast. Some artifact powers have no effect. The global Locate Artifact action is a solo extra and is distinct from the local search in order 900.
- The optional solo controls include direct treasury transfers, setting relations, setting tactics, taking a settlement through influence, diplomacy and locating an artifact. Some AI decisions still use these actions.

## Chapter L checklist

| Number | Rulebook order | Engine action |
|---:|---|---|
| 120 | Cast Heal Spell | Shared form `cast_spell` |
| 175 | Change Allegiance | No separate order |
| 180 | Upgrade Relations | `upgrade_relations` |
| 185 | Downgrade Relations | `downgrade_relations` |
| 205 | Use Combat Artifact | No separate order |
| 210 | Issue Personal Challenge | `challenge` |
| 215 | Refuse All Personal Challenges | No separate order |
| 225 | Cast Combat Spell | Shared form `cast_spell` |
| 230 | Attack Enemy | Shared form `attack_army` |
| 235 | Attack Nation | Shared form `attack_army` |
| 240 | Defend | `defend` |
| 250 | Destroy Population Centre | Shared form `attack_pc` |
| 255 | Capture Population Centre | Shared form `attack_pc` |
| 260 | Siege Population Centre | `siege_pc` |
| 270 | Destroy/Capture Ships | No separate order |
| 275 | Scuttle Ships | No separate order |
| 280 | Abandon Ships | No separate order |
| 285 | Reaction to Encounter | No separate order |
| 290 | Investigate Encounter | No separate order |
| 300 | Change tax rate | `set_tax` |
| 310 | Bid from Caravans | No separate order |
| 315 | Purchase from Caravans | `market_buy` |
| 320 | Sell to Caravans | `market_sell` |
| 325 | Nation Sell to Caravans | No separate order |
| 330 | Cast Conjuring Spell | Shared form `cast_spell` |
| 340 | Transfer Food: Population Centre to Army | `pick_up_food` |
| 345 | Transfer Food: Army to Population Centre | `drop_food` |
| 347 | Transfer Food: Army to Army | No separate order |
| 349 | Transfer War Machines: Army to Army | No separate order |
| 351 | Transfer Weapons: Army to Army | No separate order |
| 353 | Transfer Armour: Army to Army | No separate order |
| 355 | Transfer Troops: Army to Army | `transfer_troops` |
| 357 | Transfer Ships | No separate order |
| 360 | Transfer Artifacts to Character | `transfer_artifact` |
| 363 | Transfer Hostages to Character | `transfer_hostages` |
| 370 | Upgrade Troop Weapons | Shared form `equip_troops` |
| 375 | Upgrade Troop Armour | Shared form `equip_troops` |
| 400 | Recruit Heavy Cavalry | Shared form `recruit` |
| 404 | Recruit Light Cavalry | Shared form `recruit` |
| 408 | Recruit Heavy Infantry | Shared form `recruit` |
| 412 | Recruit Light Infantry | Shared form `recruit` |
| 416 | Recruit Archers | Shared form `recruit` |
| 420 | Recruit Men-at-Arms | Shared form `recruit` |
| 425 | Retire Troops | `disband_troops` |
| 430 | Put Troops on Manoeuvres | Shared form `train_troops` |
| 435 | Put Army on Manoeuvres | Shared form `train_troops` |
| 440 | Make War Machines | No separate order |
| 444 | Make Armour | No separate order |
| 448 | Make Weapons | No separate order |
| 452 | Make Warships | Shared form `build_ships` |
| 456 | Make Transports | Shared form `build_ships` |
| 460 | Remove Harbour | No separate order |
| 465 | Remove Port | No separate order |
| 470 | Destroy Population Centre Stores | No separate order |
| 475 | Destroy Bridge | No separate order |
| 480 | Remove Fortifications | `dismantle_fortification` |
| 490 | Build Bridge | No separate order |
| 494 | Fortify Population Centre | `fortify_pc` |
| 496 | Build Road | No separate order |
| 498 | Threaten Population Centre | `threaten_pc` |
| 500 | Recruit Double Agent | No separate order |
| 505 | Bribe/Recruit Character | `recruit_character` |
| 520 | Influence Your Own Population Centre | Shared form `influence_pc` |
| 525 | Influence Other’s Population Centre | Shared form `influence_pc` |
| 530 | Improve Harbour to Port | No separate order |
| 535 | Add Harbour to Population Centre | No separate order |
| 550 | Improve Population Centre | `improve_pc` |
| 552 | Post Camp | No separate order |
| 555 | Create Camp | `create_camp` |
| 560 | Abandon Camp | No separate order |
| 565 | Reduce Population Centre | No separate order |
| 580 | Spread Rumours | `spread_rumours` |
| 585 | Uncover Secrets | `uncover_secrets` |
| 600 | Counter Espionage | No separate order |
| 605 | Guard Location | `guard` |
| 610 | Guard Character | No separate order |
| 615 | Assassinate Character | `assassinate` |
| 620 | Kidnap Character | `kidnap` |
| 625 | Release Hostage | `release_hostage` |
| 630 | Rescue Hostage | `rescue` |
| 635 | Interrogate Hostage | `interrogate_hostage` |
| 640 | Take Custody of Hostage | `take_custody` |
| 645 | Imprison Hostage | `imprison_hostage` |
| 650 | Execute Hostage | `execute_hostage` |
| 655 | Demand Ransom for Hostage | `demand_ransom` |
| 660 | Offer Ransom for Hostage | `offer_ransom` |
| 665 | Sabotage Bridge | `sabotage_bridge` |
| 670 | Sabotage Fortifications | `sabotage_fortification` |
| 675 | Sabotage Harbour or Port | No separate order |
| 680 | Sabotage Production Stores | No separate order |
| 685 | Steal Artifact | No separate order |
| 690 | Steal Gold | `steal_gold` |
| 700 | Forget Spell | No separate order |
| 705 | Research Spell | `research_spell` |
| 710 | Prentice Magery | `prentice_magery` |
| 725 | Name New Character | `name_character` |
| 728 | Name New Character as Commander | No separate order |
| 731 | Name New Character as Agent | No separate order |
| 734 | Name New Character as Emissary | No separate order |
| 737 | Name New Character as Mage | No separate order |
| 740 | Retire Character | `retire_character` |
| 745 | Create Company | `create_company` |
| 750 | Disband Company | `disband_company` |
| 755 | Join Company | `join_company` |
| 760 | Leave Company | `leave_company` |
| 765 | Split Army | No separate order |
| 770 | Hire Army | `create_army` |
| 775 | Disband Army | `disband_army` |
| 780 | Transfer Command | `transfer_command` |
| 785 | Join Army | `join_army` |
| 790 | Leave Army | `leave_army` |
| 792 | Drop Artifact | `drop_artifact` |
| 794 | Anchor Ships | No separate order |
| 796 | Pick up Artifact | `pick_up_artifact` |
| 798 | Pick up Ships | No separate order |
| 805 | Use Movement Artifact | No separate order |
| 810 | Move Character | `move_character` |
| 820 | Move Company | `move_company` |
| 825 | Cast Movement Spell | Shared form `cast_spell` |
| 830 | Move Navy | No separate order |
| 840 | Stand and Defend | No separate order |
| 850 | Move Army | `move_army` |
| 860 | Force March Army | `force_march` |
| 870 | Move Character & Join Army | No separate order |
| 900 | Find Artifact | No separate order |
| 905 | Scout Army | No separate order |
| 910 | Scout Area | `scout_area` |
| 915 | Scout Hex | `scout_hex` |
| 920 | Scout Population Centre | `scout_pc` |
| 925 | Recon Area | No separate order |
| 930 | Scout for Characters | `scout_character` |
| 935 | Use Scrying Artifact | No separate order |
| 940 | Cast Lore Spell | Shared form `cast_spell` |
| 942 | Move Turn Map | No separate order |
| 945 | Use Hiding Artifact | `use_hiding_artifact` |
| 947 | Nation Transport | No separate order |
| 948 | Transport by Caravans | No separate order |
| 949 | Transfer Ownership | No separate order |
| 950 | Relocate Capital | No separate order |
| 960 | Increase Caravan Prices | No separate order |
| 965 | Reduce Caravan Prices | No separate order |
| 990 | One Ring | No separate order |
