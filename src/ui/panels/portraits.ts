import { livingPlace } from '../pixelArt/livingPlace';
import type { HexSet } from '../../engine/state';
import { knownPcAt } from '../map/renderer';
import { armyScene } from './scenery';
import type { Army, Character, GameState, HexId } from '../../engine/types';
import type { KnownPc } from '../map';
import { portraitImage } from './speaking';
import { artUrl, hostArt, siteArt } from '../art';
import { openModal } from '../modal';
import { button, h } from './dom';

/** Content shown when a character portrait is clicked (set by the game screen); default: the artwork. */
let characterView: ((c: Character) => Node) | null = null;
export function setCharacterView(fn: ((c: Character) => Node) | null): void {
  characterView = fn;
}

/** Content shown when a settlement picture is clicked (set by the game screen): the artwork plus all its details. */
let pcView: ((hex: HexId) => Node) | null = null;
export function setPcView(fn: ((hex: HexId) => Node) | null): void {
  pcView = fn;
}

function frame(cls: string, source: string | HTMLImageElement, name: string, inspect = true, content?: () => Node | null) {
  const img = typeof source === 'string' ? h('img') : source;
  img.alt = '';
  if (typeof source === 'string') img.src = source;
  if (!inspect) return h('span', cls, img);
  const title = 'View artwork for ' + name;
  const el = button(img, cls, e => {
    e.stopPropagation();
    const view = content?.();
    if (view) return void openModal(name, view, [{ label: 'Close' }], { wide: true, glyph: 'eye' });
    const full = h('img', 'full-art');
    full.src = img.src;
    full.alt = name;
    openModal(name, full, undefined, { glyph: 'eye' });
  }, title);
  el.setAttribute('aria-label', title);
  return el;
}

export function portrait(c: Character, scenario: string, inspect = true, viewer?: string) {
  const el = frame('portrait', portraitImage(c, scenario), c.name, inspect, () => characterView?.(c) ?? null);
  if (viewer === c.nationId && c.artifacts.length && c.status !== 'dead') {
    el.dataset.equipped = 'true';
    el.title = c.name + ' carries ' + c.artifacts.length + (c.artifacts.length === 1 ? ' artifact' : ' artifacts');
  }
  const condition = c.status === 'active' ? c.health < 100 ? 'wounded' : '' : c.status;
  if (condition) {
    el.dataset.condition = condition;
    el.setAttribute('aria-label', (el.getAttribute('aria-label') ?? c.name) + ', ' + condition);
  }
  return el;
}

export function settlement(state: GameState, pc: Pick<KnownPc, 'size' | 'name' | 'nationId'> & { hex?: HexId }, hex: HexId | undefined = pc.hex) {
  const id = siteArt(pc,state.scenarioId,hex ? state.hexes[hex]?.terrain : undefined);
  const el = frame('settlement', artUrl('places', id), pc.name, true, () => (hex && pcView ? pcView(hex) : null));
  el.append(livingPlace(id));
  return el;
}

export function armyPortrait(state: GameState, a: Army, visible: HexSet) {
  const url = artUrl('hosts', hostArt(state.scenarioId, a.nationId));
  return frame('host-art', url, a.name, true, () => {
    if (a.nationId !== state.playerNationId) return null;
    return armyScene(state,a,knownPcAt({state,viewer:state.playerNationId,visible},state.hexes[a.hex]!));
  });
}
