import { campScene } from './scenery';
import type { Army, Character, GameState, HexId } from '../../engine/types';
import type { KnownPc } from '../map';
import { artUrl, characterArt, hostArt, siteArt } from '../art';
import { openModal } from '../modal';
import { button, h } from './dom';

/** Content shown when a character portrait is clicked (set by the game screen); default: the artwork. */
let characterView: ((c: Character) => Node) | null = null;
export function setCharacterView(fn: ((c: Character) => Node) | null): void {
  characterView = fn;
}

/** Content shown when a settlement picture is clicked (set by the game screen): the artwork plus all its details. */
let pcView: ((hex: HexId, art: string) => Node) | null = null;
export function setPcView(fn: ((hex: HexId, art: string) => Node) | null): void {
  pcView = fn;
}

function frame(cls: string, url: string, name: string, inspect = true, content?: () => Node | null) {
  const img = h('img');
  img.alt = '';
  img.src = url;
  if (!inspect) return h('span', cls, img);
  const title = 'View artwork for ' + name;
  const el = button(img, cls, e => {
    e.stopPropagation();
    const view = content?.();
    if (view) return void openModal(name, view, [{ label: 'Close' }], { wide: true });
    const full = h('img', 'full-art');
    full.src = url;
    full.alt = name;
    openModal(name, full);
  }, title);
  el.setAttribute('aria-label', title);
  return el;
}

export function portrait(c: Character, inspect = true) {
  return frame('portrait', artUrl('faces', characterArt(c)), c.name, inspect, () => characterView?.(c) ?? null);
}

export function settlement(pc: Pick<KnownPc, 'size' | 'name' | 'nationId'> & { hex?: HexId }, hex: HexId | undefined = pc.hex) {
  const url = artUrl('places', siteArt(pc));
  return frame('settlement', url, pc.name, true, () => (hex && pcView ? pcView(hex, url) : null));
}

export function armyPortrait(state: GameState, a: Army) {
  const url = artUrl('hosts', hostArt(state.scenarioId, a.nationId));
  return frame('host-art', url, a.name, true, () => {
    if (a.nationId !== state.playerNationId) return null;
    const camp = campScene(state,a);
    const art = h('img','full-art');
    art.src = url;
    art.alt = a.name;
    camp.append(h('details','',h('summary','','Army artwork'),art));
    return camp;
  });
}
