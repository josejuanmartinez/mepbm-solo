import { pcTip } from './placeCard';
import { climateAt } from '../../engine/calendar';
import { pcProduction } from '../../engine/economy';
import { knownArmySize, knownCommander } from '../../engine/intel';
import { RULES } from '../../engine/rules';
import { RESOURCE_KINDS } from '../../engine/types';
import { ALLIANCE_ICON, FORT_ICONS, PC_SIZE_ICONS, RESOURCE_ICONS, TERRAIN_ICONS, icon } from '../icons';
import { ALLIANCE_LABELS, armySide, showMapCharacter, storesByPc } from '../logic/nation';
import { landscape } from './landscape';
import { terrainArtFor } from '../map/theme';
import { nationBadge } from '../heraldry';
import { armyPortrait, portrait, settlement } from './portraits';
/** Side panel describing the selected hex (only what the viewer can see). */
import { appendFeatures } from './features';
import { artifactMarks, MARK_LOOK } from '../logic/startingLore';
import { encounterTitle } from '../../engine/encounters';
import { artifactChip } from './magicCard';
import { hexLabel } from '../../engine/hex';
import {
  isArmyVisible,
  isPcVisible,
  nationName,
  type HexSet,
} from '../../engine/state';
import type { GameState, HexId, NationId, CharacterId } from '../../engine/types';
import { type KnownPc, FORT_LABELS, knownPcAt, PC_SIZE_LABELS, TERRAIN_LABELS } from '../map';
import { button, h, swatch } from './dom';
import { healthBar, rankChips, rankSymbol, statChips, troopChips } from './widgets';
import type { AllyMark } from '../logic/allyPlans';

export function pcOwnerTag(state: GameState, nationId: NationId | null): HTMLElement {
  return nationTag(state, nationId);
}

function nationTag(state: GameState, nationId: NationId | null): HTMLElement {
  const color = nationId ? (state.nations[nationId]?.color ?? '#999') : '#9a9a9a';
  return h('span', 'nation-tag', nationId ? nationBadge(color, nationId, state.scenarioId) : swatch(color), nationName(state, nationId));
}

function row(label: string, value: Node | string): HTMLElement {
  return h('div', 'kv', h('span', 'k', label), h('span', 'v', value));
}

export interface HexInfoOptions {
  inspection?: boolean;
  state: GameState;
  viewer: NationId;
  visible: HexSet;
  hex: HexId | null;
  /** Allied plans touching this hex (letters drawn on the map). */
  allyMarks?: readonly AllyMark[];
  /** Clicking one of our armies selects its commander. */
  onSelectCharacter?: (id: CharacterId) => void;
  /** Opens the reply to the encounter in this hex. */
  onEncounter?: () => void;
}

export function settlementHeading(state: GameState, known: KnownPc, hex?: HexId, picture = true): HTMLElement {
  const fortIcon = FORT_ICONS[known.fortification];
  const tags = h('span', 'pc-tags',
    h('span', 'pc-tag', icon(PC_SIZE_ICONS[known.size]), PC_SIZE_LABELS[known.size]),
    ...(fortIcon ? [h('span', 'pc-tag', icon(fortIcon), FORT_LABELS[known.fortification])] : []));
  const caption = h('span','pc-caption',known.name);
  if (!picture && hex) {
    const owner=known.ownerKnown && known.nationId ? state.nations[known.nationId] : undefined;
    caption.className='pp-pill';
    caption.tabIndex=0;
    caption.replaceChildren(...(owner?[nationBadge(owner.color,owner.id,state.scenarioId)]:[]),
      h('b','',known.name), h('small','pp-hex',hexLabel(hex)));
    pcTip(caption,state,hex,[known.name,PC_SIZE_LABELS[known.size],owner?.name,known.live?'':'Last known',hexLabel(hex)].filter(Boolean).join(' / '));
  }
  const title = h('div', 'pc-name', picture ? settlement(state, known, hex) : null, caption, tags);
  if (known.capital) title.append(h('span', 'badge capital', 'Capital'));
  if (known.hidden) title.append(h('span', 'badge', 'Hidden'));
  if (!known.live) title.append(h('span', 'badge', 'Last known'));
  return title;
}

export function renderHexInfo(container: HTMLElement, o: HexInfoOptions): void {
  container.replaceChildren();
  const hex = o.hex ? o.state.hexes[o.hex] : undefined;
  if (!hex) {
    container.append(h('p', 'muted', 'Click a hex on the map to see its details.'));
    return;
  }
  const { state, viewer, visible } = o;
  const seen = visible[hex.id] === true;

  container.append(
    h(
      'div',
      'hex-head',
      h('span', 'hex-label', hexLabel(hex.id)),
      h('span', 'terrain-tag', icon(TERRAIN_ICONS[hex.terrain]), TERRAIN_LABELS[hex.terrain]),
      h('span', 'terrain-tag climate-tag', 'Climate: ', h('b', '', climateAt(state, hex).name)),
    ),
  );
  if (hex.label) container.append(h('div', 'hex-region', hex.label));
  if (!seen) {
    const snap = state.intel[viewer]?.[hex.id];
    container.append(h('div', 'fog-note', snap ? 'Last seen on turn ' + snap.turn + ' via ' + snap.source : 'Outside your sight'));
    for (const a of snap?.armies ?? []) if (a.nationId !== viewer)
      container.append(row(nationName(state, a.nationId), a.approxTroops === undefined ? 'size unknown' : '~' + a.approxTroops + ' troops then'));
  }

  // Edge features
  appendFeatures(container, hex,state.scenarioId);

  // Population centre
  const known = knownPcAt({ state, viewer, visible }, hex);
  if (known) {
    const live = hex.pcId ? state.pcs[hex.pcId] : undefined;
    const own = live?.nationId === viewer;
    const sec = h('section', 'info-sec pc-sec', h('h3', '', 'Population centre'));
    const title = settlementHeading(state, known, hex.id, !o.inspection);
    if (o.inspection) sec.classList.add('pc-overview');
    sec.append(title, row('Owner', known.ownerKnown ? pcOwnerTag(state, known.nationId) : 'Unknown owner'));
    const home = own && live && known.live && isPcVisible(live, viewer, visible) ? live : undefined;
    const saved = state.intel[viewer]?.[hex.id]?.pc;
    const intel = saved && (!known.live || (saved.id === live?.id && saved.nationId === live.nationId)) ? saved : undefined;
    const income = home ? pcProduction(state, home, state.nations[viewer]!.taxRate, RULES) : undefined;
    const resources = income?.resources ?? intel?.output?.resources;
    if (home) sec.append(row('Loyalty', String(home.loyalty)));
    else if (intel?.surveyedTurn) sec.append(row('Loyalty, turn ' + intel.surveyedTurn, String(intel.loyalty)));
    if (resources) {
      const grid = h('div', 'pc-yields');
      for (const k of RESOURCE_KINDS) grid.append(h('span', '', icon(RESOURCE_ICONS[k]), k, h('b', '', '+' + resources[k])));
      sec.append(h('h3', '', home ? 'Production this turn' : 'Production, turn ' + intel?.output?.turn), grid);
    }
    if (income) sec.append(row('Tax income', '+' + (income.gold - income.mined) + ' gold'));
    if (income?.mined) sec.append(row('Gold mine', '+' + income.mined + ' gold'));
    if (home) {
      // Resources are kept at each population centre.
      const store = storesByPc(state, viewer, RULES).find((r) => r.pc.id === home.id);
      if (store) {
        const grid = h('div', 'pc-yields pc-stores');
        for (const k of RESOURCE_KINDS) {
          const d = store.change[k];
          grid.append(h('span', '', icon(RESOURCE_ICONS[k]), k, h('b', '', String(store.stores[k])), h('small', d < 0 ? 'neg' : 'pos', (d < 0 ? '\u2212' : '+') + Math.abs(d))));
        }
        sec.append(h('h3', '', 'Stores here (next turn)'), grid);
      }
    }
    const docks = home?.docks ?? (intel?.surveyedTurn ? intel.docks : undefined);
    if (docks && docks !== 'none') sec.append(row('Docks', docks === 'port' ? 'Port' : 'Harbor'));
    if (!home && !intel?.surveyedTurn) sec.append(h('div','fog-note','Scout Population Center for a detailed report.'));
    container.insertBefore(sec, container.querySelector('.hex-features'));
  }

  const event = state.encounters?.[viewer];
  if (event?.hex === hex.id && o.onEncounter && !state.gameOver) {
    const replied = state.pendingOrders.some((x) => x.code === 'respond_encounter');
    container.append(h('section', 'info-sec', h('h3', '', icon(MARK_LOOK.encounter.glyph, 'sm'), ' Encounter here'), h('div', 'unit-sub', encounterTitle(event)),
      button(replied ? 'Change the reply' : 'Choose who answers', 'btn small' + (replied ? '' : ' primary'), o.onEncounter)));
  }
  const relics = artifactMarks(state, viewer)[hex.id];
  if (relics) container.append(h('section', 'info-sec', h('h3', '', 'Artifacts located'),
    ...relics.map((m) => { const a = state.artifacts[m.artifactId]; return h('div', 'unit-sub', a ? artifactChip(state, a) : m.name, m.exact ? ' here' : ' within 1 hex'); })));
  const ships = state.anchoredShips?.[viewer]?.[hex.id];
  if (ships) {
    const berth = h('div','unit-sub',icon('anchor','sm'), 'Anchored: ' + ships.warships + ' warships, ' + ships.transports + ' transports');
    container.append(berth);
  }
  // Armies
  const armies = Object.values(state.armies).filter((a) => a.hex === hex.id && isArmyVisible(a, viewer, visible));
  if (armies.length) {
    const sec = h('section', 'info-sec', h('h3', '', `Armies (${armies.length})`));
    for (const a of armies) {
      const own = a.nationId === viewer;
      const size = knownArmySize(state, viewer, a, RULES);
      const troops = own ? `${size!.troops} troops · morale ${a.morale}` : !size ? 'size unknown' :
        `~${size.troops} troops${size.turn < state.turn ? ` (turn ${size.turn})` : ''}`;
      const cmd = knownCommander(state, viewer, a);
      const side = armySide(state, a.nationId);
      const item = h('div', 'unit', h('div', 'unit-name', armyPortrait(state, a, visible), icon(ALLIANCE_ICON[side], '', ALLIANCE_LABELS[side]), a.name), h('div', 'unit-sub', nationTag(state, a.nationId), ` · ${troops}`));
      if (own) item.append(h('div', 'unit-sub', troopChips(a)));
      if (cmd) item.append(h('div', 'unit-sub', icon('command', 'sm'), `Commander: ${cmd.name}`));
      if (a.dragon) item.append(h('div', 'unit-sub', 'Dragon: ' + a.dragon.name + (own ? ' through turn ' + a.dragon.throughTurn : '')));
      if (own && a.navy) item.append(h('div', 'unit-sub', `Fleet: ${a.navy.warships} warships, ${a.navy.transports} transports`));
      const pick = o.onSelectCharacter;
      if (own && pick && state.characters[a.commanderId]) {
        item.classList.add('pickable');
        item.tabIndex = 0;
        item.title = `Select ${state.characters[a.commanderId]!.name}`;
        item.addEventListener('click', () => pick(a.commanderId));
        item.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(a.commanderId); } });
      }
      sec.append(item);
    }
    container.append(sec);
  }

  // Characters
  const chars = Object.values(state.characters).filter((c) => c.hex === hex.id && showMapCharacter(c, viewer));
  if (chars.length) {
    const sec = h('section', 'info-sec', h('h3', '', `Characters (${chars.length})`));
    for (const c of chars) {
      const item = h('div', 'unit', h('div', 'unit-name', portrait(c, state.scenarioId,true,state.playerNationId), c.name, c.champion ? h('span', 'badge', 'Champion') : null));
      item.append(h('div', 'unit-sub', nationTag(state, c.nationId), c.status !== 'active' ? ` · ${c.status}` : ''));
      item.append(h('div', 'unit-sub', rankChips(c), c.nationId === viewer ? statChips(c) : null), healthBar(c.health));
      sec.append(item);
    }
    container.append(sec);
  }

  const sightings = Object.values(state.characterSightings?.[viewer] ?? {})
    .filter(c => c.hex === hex.id).sort((a,b) => b.turn - a.turn || a.name.localeCompare(b.name));
  if (sightings.length) {
    const sec = h('section', 'info-sec', h('h3', '', 'Last seen here'));
    for (const c of sightings) {
      sec.append(h('div', 'unit', h('div', 'unit-name', c.name),
        h('div', 'unit-sub', nationTag(state, c.nationId), (c.near ? `Within ${c.near} hex, turn ` : 'Turn ') + c.turn + ' via ' + c.source)));
    }
    container.append(sec);
  }

  if (o.allyMarks?.length) {
    const grid = h('div', 'ally-plan-grid');
    const sec = h('section', 'info-sec ally-plans', h('h3', '', 'Allied plans this turn'), grid);
    for (const m of o.allyMarks) {
      const c = m.characterId ? state.characters[m.characterId] : undefined;
      const army = m.armyId ? state.armies[m.armyId] : undefined;
      const glyph = m.mover === 'army' ? 'army' : m.letter === 'S' ? 'agent' : m.letter === 'E' ? 'emissary' : m.letter === 'W' ? 'mage'
        : c ? (['command', 'agent', 'emissary', 'mage'] as const).reduce((b, k) => (c.ranks[k] > c.ranks[b] ? k : b), 'command') : null;
      const seal = h('span', 'ally-seal' + (m.arrives === false ? ' short' : ''), glyph === 'army' ? icon('army') : glyph ? rankSymbol(glyph, 'ally-rank') : m.letter);
      seal.style.background = m.letter === 'H' ? '#2f7d32' : m.color;
      const card = h('div', 'ally-plan', seal, h('div', 'ally-plan-body', h('div', 'ally-plan-text', m.text)));
      const body = card.lastElementChild as HTMLElement;
      // One compact row: the host (small art, troop chips) beside its leader (portrait, health, ranks).
      const row = h('div', 'ally-plan-row');
      if (army) row.append(h('div', 'ally-host', armyPortrait(state, army, visible),
        h('div', 'ally-who-info', h('span', 'muted small', `${Object.values(army.troops).reduce((t, x) => t + (x?.count ?? 0), 0)} troops`), troopChips(army))));
      if (c) row.append(h('div', 'ally-who',
        h('div', 'ally-picture', portrait(c, state.scenarioId, true, state.playerNationId), healthBar(c.health)),
        h('div', 'ally-who-info', h('div', 'ally-who-line', h('span', 'unit-name', c.name)), rankChips(c, state))));
      if (row.childElementCount) body.append(row);
      if (m.destination) body.append(h('div', 'unit-sub muted', `Ordered to ${hexLabel(m.destination)}: arrives a later turn`));
      grid.append(card);
    }
    container.append(sec);
  }

  if (o.inspection && known) {
    const overview = container.querySelector<HTMLElement>('.pc-overview')!;
    const head = container.querySelector<HTMLElement>('.hex-head')!;
    const details = h('div', 'pc-surroundings');
    for (const child of Array.from(container.children)) {
      if (child !== head && child !== overview) details.append(child);
    }
    container.replaceChildren(head, overview);
    if (details.childElementCount) container.append(details);
  }
  if (!known && !armies.length && !chars.length && !sightings.length && !o.allyMarks?.length) {
    const art = landscape(terrainArtFor(state.scenarioId,hex),hex.id,1920);
    art.className='hex-landscape';
    art.setAttribute('aria-hidden','true');
    const vista=h('div','empty-hex',art);
    for(const child of Array.from(container.children)) {
      if (!child.classList.contains('info-sec')) vista.append(child);
    }
    container.prepend(vista);
  }
}
