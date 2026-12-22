/**
 * The guided tour: what the adviser says, where the camera goes and what it highlights.
 * Built from the live game (the player's own capital, characters and armies, and only nations the
 * player has intel on), so every step points at something real. No DOM here: the controller in
 * tutorial.ts runs the steps.
 */
import { capitalOf, nationName, armyTroopCount, isPcVisible, mapOwner, visibleHexes } from '../../engine/state';
import { distanceIds, hexLabel } from '../../engine/hex';
import { nationSide } from '../../engine/odds';
import { PC_SIZES, TROOP_TYPES, type Alliance, type CharacterId, type GameState, type HexId, type RulesConfig } from '../../engine/types';
import { ALLIANCE_LABELS, TROOP_LABELS } from '../logic/nation';
import type { IconName } from '../icons';

export type TourTab = 'nation' | 'characters' | 'armies' | 'intel';

export interface TutorialStep {
  id: string;
  glyph: IconName;
  title: string;
  /** Short lead-in sentence. */
  body?: string;
  /** Bullet points after the lead-in. */
  points?: string[];
  /** A small table after the lead-in. */
  table?: { head: string[]; rows: string[][] };
  /** A closing sentence after the points or table. */
  after?: string;
  /** Camera: glide to this hex (at `zoom` if given). */
  hex?: HexId;
  zoom?: number;
  /** Select this character (opens the order editor in the bottom panel). */
  select?: CharacterId;
  /** Show this hex in the bottom panel. */
  show?: HexId;
  /** Open this roster tab. */
  tab?: TourTab;
  /** CSS selector of the interface element to spotlight. */
  spot?: string;
  /** Hexes to outline on the map. */
  mark?: HexId[];
  /** Unfold the allied plans and open the first letter while this step is shown. */
  plans?: boolean;
  /** Show the letter-writing card at this hex while the step is shown. */
  letter?: HexId;
  /** Move the adviser to the left edge of the map (keeps the right side clear for a card). */
  dock?: 'left';
}

/** Zoom levels for the tour's camera: close on one hex, or wide on a region. */
export const TOUR_ZOOM = { close: 64, region: 40, wide: 26 } as const;

const SIZE_LABELS: Record<string, string> = { camp: 'camp', village: 'village', town: 'town', major_town: 'major town', city: 'city' };

export function tutorialSteps(state: GameState, rules: RulesConfig): TutorialStep[] {
  const me = state.playerNationId;
  const nation = state.nations[me]!;
  const capital = capitalOf(state, me);
  const homes = Object.values(state.pcs).filter((p) => p.nationId === me);
  const chars = Object.values(state.characters).filter((c) => c.nationId === me && c.status === 'active')
    .sort((a, b) => (a.id < b.id ? -1 : 1));
  const army = Object.values(state.armies).filter((a) => a.nationId === me).sort((a, b) => armyTroopCount(b) - armyTroopCount(a))[0];
  // A character who is not leading an army shows the four skills best.
  const hero = chars.find((c) => !c.armyId) ?? chars[0];
  const side: Alliance = nationSide(state, me) ?? 'neutral';
  const home = capital?.hex ?? homes[0]?.hex ?? hero?.hex;

  // Only what the map shows the player: PCs in sight or in intel, with an owner the map reveals.
  const visible = visibleHexes(state, me, rules);
  const known = Object.values(state.pcs).flatMap((pc) => {
    const seen = isPcVisible(pc, me, visible) ? pc : state.intel[me]?.[pc.hex]?.pc;
    const owner = seen ? mapOwner(state, seen, me) : undefined;
    return seen && owner && owner !== me ? [{ hex: pc.hex, pc: { name: seen.name, nationId: owner } }] : [];
  });
  const nearest = (keep: (alliance: Alliance) => boolean) => known
    .filter((k) => keep(nationSide(state, k.pc.nationId!) ?? 'neutral'))
    .sort((a, b) => (home ? distanceIds(home, a.hex) - distanceIds(home, b.hex) : 0))[0];
  const ally = side !== 'neutral' ? nearest((a) => a === side) : undefined;
  const enemy = nearest((a) => a !== 'neutral' && a !== side && side !== 'neutral');
  const neutral = nearest((a) => a === 'neutral');

  const slots = rules.limits.ordersPerCharacter;
  const champ = rules.limits.championOrdersPerCharacter;
  const limit = rules.limits.characterLimitByTurn;
  const counts = { free: 0, dark: 0, neutral: 0 } as Record<Alliance, number>;
  for (const n of Object.values(state.nations)) counts[n.alliance]++;
  const mv = rules.movement;
  const at = (hex: HexId | undefined, zoom: number) => (hex ? { hex, zoom } : {});

  const steps: (TutorialStep | false | undefined)[] = [
    {
      id: 'welcome', glyph: 'crown', title: 'Welcome',
      body: `You rule ${nationName(state, me)}, one of ${Object.keys(state.nations).length} nations at war.`,
      points: [
        'Each turn you write orders for your characters.',
        'When you end the turn, every nation\'s orders happen at once.',
        'Then you read the dispatches and plan again.',
      ],
      ...at(home, TOUR_ZOOM.region),
    },
    {
      id: 'map', glyph: 'tPlains', title: 'The map',
      body: 'The world is a grid of hexes.',
      points: [
        'Each hex has a four-digit number: column, then row.',
        'Terrain sets the movement cost and what a settlement produces.',
        'Drag to pan, scroll to zoom, click a hex to inspect it.',
      ],
      ...(home ? { hex: home, zoom: TOUR_ZOOM.wide, mark: [home] } : {}),
    },
    capital && {
      id: 'capital', glyph: 'crown', title: capital.name + ', your capital',
      body: `Your capital stands at ${hexLabel(capital.hex)}. Only here can you:`,
      points: ['Change the tax rate.', 'Name new characters.', 'Sell goods from every PC at once.'],
      hex: capital.hex, zoom: TOUR_ZOOM.close, show: capital.hex, mark: [capital.hex], spot: '.hex-panel .pc-sec',
    },
    capital && {
      id: 'pc', glyph: 'town', title: 'Population centres',
      body: 'Settlements are called population centres (PCs). A bigger PC pays more tax and raises more troops, but makes fewer goods:',
      table: {
        head: ['Size', 'Gold a turn', 'Recruits a turn', 'Goods'],
        rows: PC_SIZES.map((s) => [SIZE_LABELS[s]!, String(rules.production.goldBySize[s]), String(rules.troops.recruitsBySize[s]), `${rules.production.percentBySize[s]}%`]),
      },
      hex: capital.hex, show: capital.hex, spot: '.hex-panel .pc-sec',
    },
    capital && {
      id: 'pc-stats', glyph: 'loyalty', title: 'Loyalty and defences',
      body: 'Every PC panel shows:',
      points: [
        'Loyalty: high taxes and bankruptcy lower it; rival emissaries can win disloyal PCs away.',
        'Fortifications: tower to citadel, they help defenders hold out.',
        'Docks: a port or harbor builds and shelters ships.',
      ],
      hex: capital.hex, show: capital.hex, spot: '.hex-panel .pc-sec',
    },
    homes.length > 1 && !!home && {
      id: 'realm', glyph: 'flag', title: 'Your realm',
      body: `You hold ${homes.length} population centres, outlined on the map.`,
      points: ['Each one pays taxes into your treasury.', 'Each one keeps its own stores of goods.'],
      hex: home, zoom: TOUR_ZOOM.wide, mark: homes.map((p) => p.hex),
    },
    hero && {
      id: 'character', glyph: 'figure', title: hero.name,
      body: 'Characters do all your work. Each has four skill ranks:',
      table: {
        head: ['Rank', 'Used for'],
        rows: [
          ['command', 'Armies, recruiting, taxes'],
          ['agent', 'Scouting, theft, sabotage, assassination'],
          ['emissary', 'Loyalty, diplomacy, new camps'],
          ['mage', 'Researching and casting spells'],
        ],
      },
      after: 'A higher rank unlocks more orders and raises the odds.',
      select: hero.id, hex: hero.hex, zoom: TOUR_ZOOM.close, spot: '.character-profile',
    },
    hero && {
      id: 'orders', glyph: 'quill', title: slots + ' orders per turn',
      body: 'Click an order button to fill the next free slot.',
      points: [
        `Every character gives up to ${slots} orders a turn (champions ${champ}).`,
        'A character cannot give two orders of the same type (miscellaneous orders excepted).',
        'Use both slots where possible. Check every character before leaving a slot empty.',
        'The roster diamonds show filled slots. [Orders] opens the review ([O]).',
      ],
      select: hero.id, spot: '.orders-panel',
    },
    hero && {
      id: 'shortcuts', glyph: 'plus', title: 'Shortcuts and Autofill',
      points: [
        '[Shortcut buttons] list every order this character can give right now.',
        '[Autofill] fills the empty slots, starting with what I advise.',
        'Review drafts and costs. Use the curved arrow to repeat an eligible order.',
      ],
      select: hero.id, spot: '.quick-orders',
    },
    hero && {
      id: 'movement', glyph: 'boot', title: 'Moving',
      body: 'Movement orders ask for a destination: pick it on the map to see the route and its cost.',
      table: {
        head: ['Who', 'Points', 'Cost per hex'],
        rows: [
          ['Characters', String(mv.characterPoints), '1, always, even across water'],
          ['Armies', String(mv.armyPoints), 'Depends on terrain'],
          ['Forced march', String(mv.forcedMarchPoints), `Armies only; up to ${mv.forcedMarchMoraleLoss} morale lost`],
          ['Navies', String(mv.navyPoints), 'Armies with enough transports, on water'],
        ],
      },
      select: hero.id, hex: hero.hex,
    },
    {
      id: 'roster', glyph: 'figure', title: 'Your roster',
      body: 'All your characters are listed here: open it with [Roster] or [Q].',
      points: [
        'Click a character to give it orders.',
        'Press [Tab] to cycle through them ([Shift+Tab] goes back).',
        `You may keep ${limit[0]?.max ?? 0} at first, rising to ${limit[limit.length - 1]?.max ?? 0} by turn ${limit[limit.length - 1]?.fromTurn ?? 0}.`,
        'New characters are named at the capital.',
      ],
      tab: 'characters', spot: '.left-panel',
    },
    army && {
      id: 'army', glyph: 'army', title: 'Armies',
      body: `Armies fight battles and take PCs. Each has a commander: ${state.characters[army.commanderId]?.name ?? 'this one'} leads ${armyTroopCount(army)} troops. Per troop:`,
      table: {
        head: ['Troops', 'Strength', '{:gold}', '{:food}'],
        rows: TROOP_TYPES.map((t) => [TROOP_LABELS[t].toLowerCase(), String(rules.combat.troops[t].strength), String(rules.troops.upkeep[t].gold), String(rules.troops.upkeep[t].food)]),
      },
      after: 'Gold and food columns are upkeep per troop per turn.',
      select: army.commanderId, hex: army.hex, zoom: TOUR_ZOOM.close, mark: [army.hex], spot: '.forces-panel',
    },
    army && {
      id: 'army-care', glyph: 'food', title: 'Food, morale and training',
      points: [
        'Troops eat every turn: from your stores on your own PC, otherwise from the food they carry.',
        'Hungry troops lose morale and desert.',
        'Training, weapons and armour make each soldier count for more.',
        'Every troop costs gold upkeep.',
      ],
      select: army.commanderId, spot: '.forces-panel',
    },
    army && {
      id: 'armies-tab', glyph: 'banner', title: 'All your armies',
      body: 'The [Armies] tab lists every army with its troops, food and orders.',
      tab: 'armies', spot: '.left-panel',
    },
    {
      id: 'alliances', glyph: 'shield', title: 'Two alliances and the neutrals',
      table: {
        head: ['Side', 'Nations'],
        rows: [[ALLIANCE_LABELS.free, String(counts.free)], [ALLIANCE_LABELS.dark, String(counts.dark)], ['Neutrals', String(counts.neutral)]],
      },
      after: side === 'neutral' ? 'You are neutral: sooner or later you must commit to one side.' : `You fight for the ${ALLIANCE_LABELS[side]}. Your alliance wins together.`,
      tab: 'nation', spot: '.left-panel',
    },
    ally && {
      id: 'ally', glyph: 'flag', title: 'An ally: ' + nationName(state, ally.pc.nationId),
      body: `${ally.pc.name} belongs to an allied nation. Allies:`,
      points: ['Send letters with their plans: here is the first one, its route drawn on the map.', 'Open the others from [Allied plans].', 'Can share gold and goods.'],
      zoom: TOUR_ZOOM.region, mark: [ally.hex], plans: true, spot: '.hint-letter.open',
    },
    ally && !!home && {
      id: 'write', glyph: 'quill', title: 'Writing to allies',
      body: 'Press [Write], click a place on the map, and choose what to ask there:',
      points: ['March an army to that place.', 'Bring their company there.', 'Join your company.', 'Send you gold.'],
      after: 'You can also right-click any hex to write about it.',
      hex: home, zoom: TOUR_ZOOM.region, letter: home, spot: '.letter-card', dock: 'left',
    },
    enemy && {
      id: 'enemy', glyph: 'swords', title: 'An enemy: ' + nationName(state, enemy.pc.nationId),
      body: `${enemy.pc.name} belongs to the other alliance.`,
      points: ['Their PCs are yours to take.', 'Their agents will come for your characters.'],
      hex: enemy.hex, zoom: TOUR_ZOOM.region, mark: [enemy.hex],
    },
    {
      id: 'neutrals', glyph: 'help', title: 'Neutrals',
      body: 'Neutral nations have not chosen a side yet.',
      points: ['Emissaries and good relations can bring them over.', 'Each one that joins an alliance tips the balance.'],
      ...(neutral ? { hex: neutral.hex, zoom: TOUR_ZOOM.region, mark: [neutral.hex] } : {}),
    },
    {
      id: 'gold', glyph: 'gold', title: 'Gold',
      body: 'Your treasury.',
      points: [
        'Income: taxes from every PC, and selling goods to the caravans.',
        'Upkeep: characters, troops, fortifications and docks, every turn.',
        'Spending: recruiting, buying goods, building.',
      ],
      after: 'Upkeep is usually higher than income: that is normal, and selling goods covers the rest. Running out of gold means bankruptcy.',
      spot: '.gold-total',
    },
    {
      id: 'caravans', glyph: 'chest', title: 'Goods and the caravans',
      body: 'Your PCs produce food, timber, ore, mounts, leather and mithril.',
      points: [
        'The caravans buy and sell them.',
        'Each sale lowers the price and each purchase raises it: spread sales out.',
        'Keep enough food for your armies and enough materials to recruit.',
      ],
      spot: '.plaque.res',
    },
    capital && {
      id: 'taxes', glyph: 'taxes', title: 'Taxes',
      body: `Taxes are at ${nation.taxRate}%.`,
      points: ['A character with command rank changes them at the capital.', 'Higher taxes: more gold, lower loyalty everywhere.'],
      hex: capital.hex, show: capital.hex,
    },
    {
      id: 'intel', glyph: 'eye', title: 'Fog of war',
      points: [
        'You only see what your PCs, armies and characters see.',
        'Everything else is your last report, and it grows stale.',
        'Scouting orders and spells uncover more.',
        'The [Intel] tab keeps every sighting.',
      ],
      tab: 'intel', spot: '.left-panel',
    },
    {
      id: 'adviser', glyph: 'help', title: 'The Council',
      body: 'The Council popup lists what to do this turn, from your first order to a full turn. Follow it or ignore it.',
      points: ['Show me how walks you through a suggested order.', 'X in its corner tucks it away; Show brings it back.', 'The eraser starts the Council over at level 1.', '[Menu] holds Realm records, saving, sound and display.'],
      spot: '.council-dock',
    },
    {
      id: 'report', glyph: 'scroll', title: 'Dispatches',
      body: 'After each turn, [Report] or [R] opens the dispatches. They tell you:',
      points: ['What every order did.', 'What your characters saw.', 'Every battle fought.'],
      spot: '[data-tour="report"]',
    },
    {
      id: 'end-turn', glyph: 'hourglass', title: 'End the turn',
      body: 'When your orders are ready, press [End turn] or [Ctrl+Enter].',
      points: ['Every nation\'s orders resolve together.', 'The map plays out what happened.'],
      spot: '.seal-btn',
    },
    {
      id: 'victory', glyph: 'crown', title: 'Winning',
      body: 'An alliance wins when the other is destroyed or collapses. The standings track every nation. Good luck!',
      spot: '.standings-toggle',
      ...at(home, TOUR_ZOOM.region),
    },
  ];
  return steps.filter((s): s is TutorialStep => !!s);
}
