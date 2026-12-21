import { layoutRect } from './fitScreen';
import { motion } from './logic/motion';
import type { Scene } from './logic/replay';
import type { MapView, MarchMove } from './map/MapView';
import { h } from './panels/dom';
import { renderResult } from './panels/resultLine';
import { autoStory, playback } from './logic/stories';
import { showCombatView } from './panels/combatView';
import { icon } from './icons';
import { hexLabel } from '../engine/hex';
import type { GameState, ReportEntry } from '../engine/types';
import './results.css';

export async function playScenes(map: MapView, host: HTMLElement, scenes: Scene[], state?: GameState) {
  const mode = playback();
  if (mode === 'fast') return;
  const animate = !motion.matches;
  // National decisions and the new season need no public map coordinate: one board at the end.
  const extras = state?.history.at(-1)?.entries.filter(e => !e.hexes?.length && autoStory(e,mode)) ?? [];
  const guard = h('dialog', 'march-guard');
  guard.style.setProperty('--map-top', layoutRect(host).top + 'px');
  document.body.append(guard);
  guard.showModal();
  let stopped = false;
  // Esc cuts the playback short at any stage (the combat and story viewers handle their own keys).
  const escape = (e: KeyboardEvent) => {
    if (document.querySelector('.combat-overlay,.story-dialog[open]')) return;
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopImmediatePropagation();
    stopped = true;
    map.stopMarches();
    finishResults?.();
  };
  let finishResults: (() => void) | null = null;
  window.addEventListener('keydown', escape, true);
  try {
    // 1. Every move of the turn at once: no panel, no buttons, one camera framing.
    const marches = scenes.filter(s => !s.flash && s.path.length > 1);
    if (animate && marches.length) {
      const view = map.saveCamera();
      await map.animateMarches(marches.map((s): MarchMove => ({
        hexes: s.path,
        army: !!s.army,
        owner: s.army ?? state?.playerNationId ?? '',
        moverId: s.sighted ? undefined : s.moverId,
        warship: s.warship,
        anonymous: !!s.sighted && !s.sighted.nationId,
      })));
      // Back to where the player was looking before the dispatches start.
      map.restoreCamera(view);
    }
    // 2. Results, hex by hex. A march of ours with something to tell (blocked, failed) reports at its last hex.
    // Sightings of foreign armies only ever play in the movement phase.
    const results = scenes.flatMap((s): Scene[] => {
      if (s.flash) return [s];
      if (s.sighted) return [];
      const moves = !!s.entries?.length && s.entries.every(e => Array.isArray(e.data?.path));
      if (!moves) return [s];
      const plain = s.entries!.every(e => !e.combat && e.success !== false);
      return plain ? [] : [{ ...s, path: [s.path.at(-1)!] }];
    });
    if (!stopped && results.length) await showResults(map, guard, results, state, animate, (f) => { finishResults = f; });
    if (!stopped && state && animate && extras.length) {
      guard.close();
      await storyBoard(state, extras);
    }
  } finally {
    window.removeEventListener('keydown', escape, true);
    map.stopMarches();
    guard.close();
    guard.remove();
    map.setHighlight([]);
  }
}

/** One dialog for the results without a place (season, national decisions), their scenes side by side with the text. */
function storyBoard(state: GameState, entries: ReportEntry[]): Promise<void> {
  const rows = h('div', 'dispatch-results');
  rows.append(...entries.map(e => renderResult(e)));
  const close = h('button', 'btn primary', 'Continue');
  const dialog = h('dialog', 'story-dialog story-board', h('h2', '', state.history.at(-1)?.entries.find(e => e.data?.newSeason) ? 'A new season' : 'Tidings'), rows, h('footer', '', close));
  document.body.append(dialog);
  return new Promise(resolve => {
    const done = () => { clearTimeout(timer); dialog.close(); dialog.remove(); resolve(); };
    const timer = window.setTimeout(done, Math.min(14000, 6000 + entries.length * 2000));
    close.onclick = done;
    dialog.addEventListener('cancel', ev => { ev.preventDefault(); done(); });
    // Reading or touching the board keeps it open.
    dialog.addEventListener('pointerdown', () => clearTimeout(timer), { once: true });
    dialog.showModal();
    close.focus();
  });
}

async function showResults(map: MapView, guard: HTMLDialogElement, scenes: Scene[], state: GameState | undefined, animate: boolean,
  onFinish: (finish: () => void) => void) {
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
    if((e.target as Element).closest('.cv-watch,.result-film')) { paused=true; schedule(); }
  },true);
  guard.append(panel);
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
  let finish!: () => void;
  const done = new Promise<void>(resolve => { finish = resolve; });
  onFinish(() => finish());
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
    prev.disabled = i === 0;
    meter.value = i + 1;
    const priority = scene.entries?.some(e=>e.combat || e.data?.naval || e.data?.pcFall) ? 'Battle' :
      scene.entries?.some(e=>e.success===false) ? 'Setback' : '';
    panel.classList.toggle('priority-result',!!priority);
    if (scene.flash) {
      // A quick sweep over every encounter hex: no text, no pause.
      const hexes = scene.flash;
      heading.replaceChildren(h('div', 'sighted-army', icon('eye', 'sm'), h('span', '', `${hexes.length} encounter${hexes.length === 1 ? '' : 's'} \u2014 see the report`)), h('span', 'dispatch-count', (i + 1) + ' / ' + scenes.length));
      rows.replaceChildren();
      panel.classList.add('compact');
      panel.classList.remove('has-films');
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
    const target = scene.path[scene.path.length - 1]!;
    const entries = scene.entries ?? [{ text: scene.text }];
    const pc = state?.hexes[target]?.pcId;
    const place = pc && state?.pcs[pc]?.nationId === state?.playerNationId ? state?.pcs[pc]?.name : undefined;
    const summary = entries.length > 1 ? entries.length + ' results' :
      scene.title === 'Event' ? 'Dispatch' : scene.title;
    heading.replaceChildren(h('div', '', h('span', 'dispatch-hex', (priority ? priority+'  /  ' : '') + 'HEX ' + hexLabel(target)),
      h('h2', '', place && entries.length > 1 ? place + ' / ' + summary : place ?? summary)), h('span', 'dispatch-count', (i + 1) + ' / ' + scenes.length));
    // Each result with a scene plays it in a second column of its own row, all at once.
    rows.replaceChildren(...entries.map(e => renderResult(e, scene.entries ? undefined : scene.title)));
    const films = animate && !!rows.querySelector('.result-film');
    panel.classList.remove('compact');
    panel.classList.toggle('has-films', films);
    rows.scrollTop = 0;
    map.select(target);
    anchorHex = target;
    map.centerOn(target, Math.max(map.getCamera().zoom, 72));
    map.setHighlight([target]);
    duration = Math.max(films ? 5600 : 4200, scene.text.split(/\s+/).length * 320);
    // Long dispatches wait for the reader.
    if (rows.scrollHeight > rows.clientHeight + 24) paused = true;
    schedule();
    // Battles and duels keep their own full screen.
    const battles = state ? scene.entries?.filter(e => e.combat) ?? [] : [];
    if (battles.length && watched !== i) {
      watched = i;
      clearTimeout(timer);
      void (async () => {
        for (const e of battles) {
          if (index !== i || !guard.open) return;
          await showCombatView(state!, e.combat!);
        }
        if (index === i && guard.open) schedule();
      })().catch(error => { console.error(error); finish(); });
    }
  }
  let watched = -1;
  next.onclick = () => show(index + 1);
  prev.onclick = () => { paused = true; show(index - 1); };
  skip.onclick = () => finish();
  pause.onclick = () => { paused = !paused; schedule(); };
  rows.onscroll = () => { if (rows.scrollTop && !paused) { paused = true; schedule(); } };
  const key = (e: KeyboardEvent) => {
    if (document.querySelector('.combat-overlay,.story-dialog[open]')) return; // the combat viewer handles its own keys
    if (e.key === 'Escape') return; // playScenes ends the playback
    e.stopImmediatePropagation();
    if (e.key === 'Tab' || ['PageDown', 'PageUp', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
    if (e.target instanceof HTMLButtonElement && ['Enter',' '].includes(e.key)) return;
    e.preventDefault();
    if (e.repeat) return;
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
  } finally {
    clearTimeout(timer);
    cancelAnimationFrame(frame);
    window.removeEventListener('keydown', key, true);
    panel.remove();
  }
}
