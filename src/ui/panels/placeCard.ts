/** Hover cards of settlements and characters: the living scene on top, the facts below. */
import { hexLabel } from '../../engine/hex';
import { mapOwner, visibleHexes } from '../../engine/state';
import { RANK_KINDS, type Character, type GameState } from '../../engine/types';
import { icon, PC_SIZE_ICONS, RANK_ICONS, type IconName } from '../icons';
import { knownPcAt, type KnownPc } from '../map/renderer';
import { FORT_LABELS, PC_SIZE_LABELS, TERRAIN_LABELS } from '../map/theme';
import { cardTip } from '../tooltip';
import { h } from './dom';
import { characterScene, settlementScene } from './scenery';
import { portraitImage } from './speaking';
import { healthBar, RANK_TITLES } from './widgets';

type Fact = [IconName, string] | null | undefined | false;
const nationName = (state: GameState, id: string | null | undefined) => (id ? state.nations[id]?.name ?? '?' : 'Independent');

function card(cls: string, art: HTMLElement, name: string, kind: string, facts: Fact[], ...rest: (HTMLElement | null)[]): HTMLElement {
  return h('div', 'magic-card scene-card ' + cls, h('div', 'mc-art', art), h('div', 'mc-body',
    h('div', 'mc-name', name), h('div', 'mc-kind', kind),
    h('ul', 'mc-effects', ...facts.flatMap((f) => (f ? [h('li', '', icon(f[0]), h('span', '', f[1]))] : []))), ...rest));
}

/** What the viewer knows of the settlement on a hex (null: nothing). */
function known(state: GameState, viewer: string, hexId: string): KnownPc | null {
  const hex = state.hexes[hexId];
  return hex ? knownPcAt({ state, viewer, visible: visibleHexes(state, viewer) }, hex) : null;
}

/** A settlement named by an objective: place and size are common knowledge; the owner too, until it changes hands. */
function famous(state: GameState, viewer: string, hexId: string): KnownPc | null {
  const pc = state.pcs[state.hexes[hexId]?.pcId ?? ''], seen = known(state, viewer, hexId);
  if (!pc) return seen;
  const owner = mapOwner(state, pc, viewer);
  return { name: pc.name, ownerKnown: owner !== undefined, nationId: owner ?? null, size: pc.size, fortification: pc.fortification, capital: pc.capital, hidden: pc.hidden, live: true, ...(seen?.docks ? { docks: seen.docks } : {}) };
}

/**
 * Tip of a settlement. `text` is its plain title, shown alone when the viewer does not know the place.
 * `goal`: the settlement is the target of an objective; the text is added as a last line.
 */
export function pcTip(el: HTMLElement, state: GameState, hexId: string, text: string, viewer = state.playerNationId, goal = ''): void {
  const look = () => (goal ? famous : known)(state, viewer, hexId);
  if (!look()) { el.title = text; return; }
  cardTip(el, text, () => {
    const pc = look()!, live = state.pcs[state.hexes[hexId]!.pcId ?? ''];
    const own = pc.live && live?.nationId === viewer ? live : undefined;
    return card('place', settlementScene(state, pc, hexId), pc.name,
      [PC_SIZE_LABELS[pc.size] + (pc.capital ? ', capital' : ''), pc.ownerKnown ? nationName(state, pc.nationId) : 'Unknown owner'].join(' / '), [
        [PC_SIZE_ICONS[pc.size], `Hex ${hexLabel(hexId)}, ${TERRAIN_LABELS[state.hexes[hexId]!.terrain].toLowerCase()}`],
        pc.fortification !== 'none' && ['shield', FORT_LABELS[pc.fortification] + ' walls'],
        own && ['loyalty', `Loyalty ${own.loyalty}`],
        pc.docks && ['anchor', pc.docks === 'port' ? 'Port' : 'Harbor'],
        pc.hidden && ['eye', 'Hidden from other nations'],
        !pc.live && ['help', 'As last known'],
        goal ? ['scroll', goal] : null,
      ]);
  });
}

/** Tip of a character. Skills, health and whereabouts show only for the viewer's own people. */
export function characterTip(el: HTMLElement, state: GameState, c: Character, viewer = state.playerNationId, note = ''): void {
  const own = c.nationId === viewer, army = own && c.armyId ? state.armies[c.armyId] : undefined;
  const kind = nationName(state, c.nationId) + (c.champion ? ' / Champion' : '') + (c.status !== 'active' ? ` / ${c.status}` : '');
  const role = army && `${army.commanderId === c.id ? 'Commands' : 'Travels with'} ${army.name}`;
  const skills = RANK_KINDS.filter((k) => c.ranks[k] > 0);
  const relics = own ? c.artifacts.flatMap((id) => state.artifacts[id]?.name ?? []) : [];
  const text = [c.name, kind, ...(own ? [skills.map((k) => `${RANK_TITLES[k]} ${c.ranks[k]}`).join(', ') || 'No class ranks', `Hex ${hexLabel(c.hex)}`, `Health ${c.health}`, role] : ['Skills, health and gear unknown']), note].filter(Boolean).join('\n');
  cardTip(el, text, () => {
    if (!own) return card('person foreign', portraitImage(c, state.scenarioId), c.name, kind, [['help', 'Skills, health and gear unknown'], note ? ['scroll', note] : null]);
    const pc = c.status === 'captive' ? null : known(state, viewer, c.hex);
    return card('person', characterScene(state, c, pc), c.name, kind, [
      ...skills.map((k): Fact => [RANK_ICONS[k], `${RANK_TITLES[k]} ${c.ranks[k]}`]),
      c.status !== 'captive' && ['flag', `Hex ${hexLabel(c.hex)}${pc ? ', ' + pc.name : ''}`],
      role ? ['army', role] : null,
      relics.length > 0 && ['chest', relics.join(', ')],
      note ? ['scroll', note] : null,
    ], healthBar(c.health));
  });
}
