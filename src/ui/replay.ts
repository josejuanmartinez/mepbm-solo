import { REPLAY_HEX_MS } from './map/route';
import { motion } from './logic/motion';
import type { Scene } from './logic/replay';
import type { MapView } from './map/MapView';
import { h } from './panels/dom';
import { renderResult } from './panels/resultLine';
import { autoStory, playback } from './logic/stories';
import { watchStory } from './panels/stories';
import { showCombatView } from './panels/combatView';
import { nationShield } from './heraldry';
import { ALLIANCE_ICON, icon } from './icons';
import { hexLabel } from '../engine/hex';
import type { GameState } from '../engine/types';
import './results.css';

export async function playScenes(map: MapView, host: HTMLElement, scenes: Scene[], state?: GameState) {
  const mode = playback();
  if (mode === 'fast') return;
  const animate = !motion.matches;
  // National decisions and the new season need no public map coordinate.
  const extras = state?.history.at(-1)?.entries.filter(e => !e.hexes?.length && autoStory(e,mode)) ?? [];
  if (!scenes.length) {
    if (state && animate) for(const e of extras) if(await watchStory(state,e,true)) break;
    return;
  }
  const prev = h('button', 'btn', 'Back'), pause = h('button', 'btn', 'Pause');
  const next = h('button', 'btn primary', 'Next >'), skip = h('button', 'btn', 'Skip all');
  const heading = h('header', 'dispatch-heading');
  const rows = h('div', 'dispatch-results');
  rows.tabIndex = 0;
  rows.setAttribute('aria-label', 'Turn results');
  const meter = h('progress', 'dispatch-progress');
  meter.max = scenes.length;
  const panel = h('section', 'march-report dispatch', heading, meter, rows,
    h('div', 'march-actions', prev, pause, next, skip));
  // A manually opened scene must not advance the underlying map dispatch.
  rows.addEventListener('click',e=>{
    if((e.target as Element).closest('.cv-watch')) { paused=true; schedule(); }
  },true);
  const guard = h('dialog', 'march-guard', panel);
  guard.style.setProperty('--map-top', host.getBoundingClientRect().top + 'px');
  document.body.append(guard);
  guard.showModal();
  let index = 0, paused = false, timer = 0, duration = 0;
  // The panel stands beside the scene's hex (right of it when there is room, else left), following the camera.
  let anchorHex: string | null = null, frame = 0;
  const place = (): void => {
    frame = requestAnimationFrame(place);
    const at = anchorHex ? map.hexClientPoint(anchorHex) : null;
    if (!at) return;
    const w = panel.offsetWidth, ht = panel.offsetHeight, gap = at.r * 1.3, pad = 10;
    let left = at.x + gap;
    if (left + w > at.rect.right - pad) left = at.x - gap - w;
    left = Math.max(at.rect.left + pad, Math.min(left, at.rect.right - w - pad));
    const top = Math.max(at.rect.top + pad, Math.min(at.y - ht / 2, at.rect.bottom - ht - pad));
    panel.style.left = Math.round(left) + 'px';
    panel.style.top = Math.round(top) + 'px';
  };
  let skipAll = false;
  let finish!: () => void;
  const done = new Promise<void>(resolve => { finish = resolve; });
  function schedule() {
    clearTimeout(timer);
    pause.textContent = paused ? 'Resume' : 'Pause';
    if (!paused) timer = window.setTimeout(() => show(index + 1), duration);
  }
  function show(i: number) {
    if (i < 0) return;
    if (i >= scenes.length) return finish();
    index = i;
    const scene = scenes[i]!;
    if (scene.flash) {
      // A quick sweep over every encounter hex: no text, no pause.
      const hexes = scene.flash;
      heading.replaceChildren(h('div', 'sighted-army', icon('eye', 'sm'), h('span', '', `${hexes.length} encounter${hexes.length === 1 ? '' : 's'} \u2014 see the report`)), h('span', 'dispatch-count', (i + 1) + ' / ' + scenes.length));
      rows.replaceChildren();
      panel.classList.add('compact');
      meter.value = i + 1;
      const step = 450;
      hexes.forEach((hx, k) => window.setTimeout(() => {
        if (index !== i) return;
        anchorHex = hx;
        map.centerOn(hx);
        map.setHighlight([hx]);
      }, k * step));
      duration = hexes.length * step + 300;
      schedule();
      return;
    }
    const path = scene.path;
    const target = path[path.length - 1]!;
    const entries = scene.entries ?? [{ text: scene.text }];
    const pc = state?.hexes[target]?.pcId;
    const place = pc && state?.pcs[pc]?.nationId === state?.playerNationId ? state?.pcs[pc]?.name : undefined;
    const summary = entries.length > 1 ? entries.length + ' results' :
      scene.title === 'Event' ? 'Dispatch' : scene.title;
    heading.replaceChildren(h('div', '', h('span', 'dispatch-hex', 'HEX ' + hexLabel(target)),
      h('h2', '', scene.sighted ? 'Army on the march' : place && entries.length > 1 ? place + ' / ' + summary : place ?? summary)), h('span', 'dispatch-count', (i + 1) + ' / ' + scenes.length));
    meter.value = i + 1;
    prev.disabled = i === 0;
    // Plain marches (ours or foreign) need no dispatch: the map shows the move; a slim strip names whose it is.
    // Any plain move of ours, army or character (the entry carries its path): no dispatch, just the strip.
    const ownMarch = !scene.sighted && path.length > 1 && !!scene.entries?.length && scene.entries.every((e) => Array.isArray(e.data?.path) && !e.combat && e.success !== false);
    const seen = scene.sighted ?? (ownMarch && state ? { nationId: state.playerNationId, side: state.nations[state.playerNationId]?.alliance ?? 'neutral' } : undefined);
    if (seen) {
      // A foreign army on the march: no dispatch text, just whose standard it is.
      const n = seen.nationId && state ? state.nations[seen.nationId] : undefined;
      const badge = n && state ? nationShield(n.color, n.id, state.scenarioId) : icon(ALLIANCE_ICON[seen.side], 'lg');
      badge.title = n ? n.name : seen.side === 'free' ? 'Free peoples' : seen.side === 'dark' ? 'Dark servants' : 'Neutral';
      rows.replaceChildren();
      // Minimal strip: the map shows the march; we only name whose standard it is.
      heading.replaceChildren(h('div', 'sighted-army', badge, icon(scene.army || !ownMarch ? 'army' : 'figure', 'sm')), h('span', 'dispatch-count', (i + 1) + ' / ' + scenes.length));
    } else rows.replaceChildren(...entries.map(e => renderResult(e, scene.entries ? undefined : scene.title)));
    panel.classList.toggle('compact', !!seen);
    rows.scrollTop = 0;
    map.select(target);
    anchorHex = target;
    // Close enough to read hex numbers; single-hex events zoom in further.
    map.centerOn(path[0]!, Math.max(map.getCamera().zoom, path.length > 1 ? 56 : 72));
    map.setHighlight(path);
    map.animateMarch(path, !!scene.army, scene.army, true, scene.sighted ? undefined : scene.moverId, { warship: scene.warship, ...(seen ? { speed: 3, anonymous: !seen.nationId } : {}) });
    // sighted armies play three times faster
    duration = seen ? Math.max(1400, ((path.length - 1) * REPLAY_HEX_MS + 1800) / 3) : Math.max(4200, scene.text.split(/\s+/).length * 320) + (path.length - 1) * REPLAY_HEX_MS;
    // Long dispatches wait for the reader; plain marches always play on.
    if (path.length < 2 && rows.scrollHeight > rows.clientHeight + 24) paused = true;
    schedule();
    if (!seen && state && watched !== i && scene.entries?.some(e => e.combat || (animate && autoStory(e,mode)))) {
      watched = i;
      clearTimeout(timer);
      const queue = scene.entries;
      void (async () => {
        for (const e of queue) {
          if (index!==i || !guard.open) return;
          if (e.combat) await showCombatView(state,e.combat);
          else if (animate && autoStory(e,mode) && await watchStory(state,e,true)) {
            skipAll = true;
            finish();
            return;
          }
        }
        if (index===i && guard.open) schedule();
      })().catch(error => { console.error(error); finish(); });
    }
  }
  let watched = -1;
  next.onclick = () => show(index + 1);
  prev.onclick = () => { paused = true; show(index - 1); };
  skip.onclick = () => { skipAll=true; finish(); };
  pause.onclick = () => { paused = !paused; schedule(); };
  rows.onscroll = () => { if (rows.scrollTop && !paused) { paused = true; schedule(); } };
  const key = (e: KeyboardEvent) => {
    if (document.querySelector('.combat-overlay,.story-dialog[open]')) return; // the combat viewer handles its own keys
    e.stopImmediatePropagation();
    if (e.key === 'Tab' || ['PageDown', 'PageUp', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
    if (e.target instanceof HTMLButtonElement && ['Enter',' '].includes(e.key)) return;
    e.preventDefault();
    if (e.repeat) return;
    if (e.key === 'Escape') skip.click();
    if (e.key === 'ArrowLeft') prev.click();
    if (e.key.toLowerCase() === 'p') pause.click();
    if (['ArrowRight', 'Enter', ' '].includes(e.key)) next.click();
  };
  window.addEventListener('keydown', key, true);
  try {
    show(0);
    place();
    rows.focus({ preventScroll: true });
    await done;
    if (!skipAll && state && animate) {
      panel.hidden = true;
      for(const e of extras) if(await watchStory(state,e,true)) break;
    }
  } finally {
    clearTimeout(timer);
    cancelAnimationFrame(frame);
    window.removeEventListener('keydown', key, true);
    guard.close();
    guard.remove();
    map.setHighlight([]);
  }
}
