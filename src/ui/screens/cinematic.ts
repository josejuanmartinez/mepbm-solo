import { calendar } from '../../engine/calendar';
import { capitalOf } from '../../engine/state';
import type { GameState } from '../../engine/types';
import { armySide } from '../logic/nation';
import { figure, FIGURE } from '../map/figures';
import { riderAnchor, riderFigure } from '../map/riders';
import { heroCrest, standardBearer, unitLook } from '../map/sprites';
import { bayer, mix, rgb, H as SCENE, type RGB } from '../pixelArt/retro/stage';
import { vista } from '../pixelArt/vistas';

/**
 * The two ends of a turn, over the player's own capital. Dusk: the sealed orders ride out while the
 * town lights its lamps. Dawn: the night runs by in a breath and the captain looks out on the new day.
 */
const W = 480, H = 270, TOP = 64, CROP = 40;
const clamp = (v: number) => Math.max(0, Math.min(1, v));
const css = (c: RGB) => `rgb(${c.map(Math.round).join()})`;

export function paintTurn(canvas: HTMLCanvasElement, state: GameState, dawn: boolean) {
  canvas.width = W; canvas.height = H;
  const g = canvas.getContext('2d')!; g.imageSmoothingEnabled = false;
  const scene = document.createElement('canvas'); scene.width = 560; scene.height = SCENE;
  const stage = scene.getContext('2d', { willReadFrequently: true })!;
  const near = document.createElement('canvas'); near.width = W; near.height = H;
  const f = near.getContext('2d')!;
  const nation = state.nations[state.playerNationId]!, { season } = calendar(state);
  const pc = capitalOf(state, nation.id) ?? Object.values(state.pcs).find(p => p.nationId === nation.id);
  const terrain = (pc && state.hexes[pc.hex]?.terrain) ?? 'plains';
  const view = vista(pc?.name ?? nation.name, state.scenarioId, nation.id, nation.color, pc?.size ?? 'town', pc?.fortification ?? 'tower', terrain, pc?.docks);

  const troop = unitLook(nation.id, state.scenarioId), coat = heroCrest(troop)?.coat ?? troop;
  const captain = Object.values(state.characters).filter(c => c.nationId === nation.id && c.status === 'active')
    .sort((a, b) => Object.values(b.ranks).reduce((x, y) => x + y, 0) - Object.values(a.ranks).reduce((x, y) => x + y, 0))[0];
  const leader = unitLook(nation.id, state.scenarioId, captain), hero = heroCrest(leader);
  const side = armySide(state, nation.id);
  const onFoot = ['orc', 'dwarf', 'shade', 'highlander', 'woodsman'].includes(coat);

  // The near ridge, in the colours of the home country.
  const winter = season === 'Winter';
  // Borrow the soil from the scene itself, so the near ground always belongs to the far one.
  view.paint(stage, 0, 0, 560, 58);
  const bank = stage.getImageData(30, 104, 500, 14).data, tones: RGB[] = [];
  for (let i = 0; i < bank.length; i += 28) tones.push([bank[i]!, bank[i + 1]!, bank[i + 2]!]);
  tones.sort((a, b) => a[0] + a[1] + a[2] - b[0] - b[1] - b[2]);
  const soil: RGB[] = winter ? ['#5a6f98', '#a9bcd6', '#eef4f8'].map(rgb) : [.12, .5, .86].map(q => tones[Math.floor(q * tones.length)]!);
  const crest = (x: number) => dawn
    ? 219 - 22 * Math.exp(-(((x - 104) / 74) ** 2)) + Math.sin(x * .05) * 2.5
    : 216 + Math.sin(x * .021 + 1) * 4 + Math.sin(x * .057) * 2;
  const ridge = document.createElement('canvas'); ridge.width = W; ridge.height = H;
  {
    const r = ridge.getContext('2d')!;
    for (let x = 0; x < W; x++) {
      const top = Math.round(crest(x));
      for (let y = top; y < H; y++) {
        const d = y - top, road = !dawn && d > 10 && d < 28;
        const v = .92 - d / 58 + Math.sin(x * .11 + y * .7) * .07 + ((bayer(x & 3, y & 3) + .5) / 16 - .5) * .5;
        let c = mix(soil[0]!, soil[2]!, Math.floor(clamp(v) * 5) / 5);
        if (road) c = mix(mix(c, rgb(winter ? '#8c90a8' : '#a07c54'), .72), [30, 16, 30], ((x * 7 + y * 13) % 11 === 0 ? .4 : 0) + (d < 12 || d > 26 ? .25 : 0));
        r.fillStyle = css(c); r.fillRect(x, y, 1, 1);
      }
      // Grass blades, or drifts in winter.
      if (!road(x)) { r.fillStyle = css(mix(soil[1]!, soil[2]!, (x % 5) / 5)); r.fillRect(x, top - (x * 37 % 5), 1, x * 37 % 5 + 1); }
    }
    function road(x: number) { return winter && x % 3 > 0; }
  }
  const flakes = { Winter: ['#ffffff', '#d6e4f4'], Autumn: ['#e8842c', '#b8441c', '#f0c040'], Spring: ['#ffd8e4', '#fff4d8'], Summer: ['#ffe9a0', '#fff8d0'] }[season as string] ?? ['#ffe9a0'];

  const light = (x: number, y: number, r: number, color: string, power: number) => {
    g.fillStyle = color;
    for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
      const px = Math.round(x) + i, py = Math.round(y) + j, v = (1 - Math.hypot(i, j) / r) * power * 12;
      if (v > bayer(px & 3, py & 3)) g.fillRect(px, py, 1, 1);
    }
  };
  const torch = (x: number, y: number, t: number, dark: number) => {
    g.globalAlpha = .5; light(x, y, 19, '#ff8c30', .3 + dark * .35); g.globalAlpha = 1;
    for (let i = 0; i < 14; i++) {
      const p = (i * .37 + t * 2.1) % 1;
      g.fillStyle = p > .62 ? '#e4481c' : p > .3 ? '#ffa030' : '#fff2ac';
      g.fillRect(Math.round(x - p * 5 + Math.sin(i * 7 + t * 8) * 1.6), Math.round(y - p * 10), p > .6 ? 1 : 2, 2);
    }
  };

  /** `t` in seconds, `k` the progress through the film from 0 to 1. */
  return (t: number, k: number) => {
    const ease = 1 - (1 - clamp(k)) ** 2;
    const hour = dawn ? 35.5 + ease * 15 : 5 + ease * 9;
    const dark = view.paint(stage, t, 0, 560, hour);
    // The camera drifts, and settles as the title lands.
    const pan = Math.round(CROP + (dawn ? -1 : 1) * (12 - ease * 24)), rise = Math.round((1 - ease) * (dawn ? 12 : 0));
    const [r, b, l] = stage.getImageData(pan + 3, 1, 1, 1).data as unknown as [number, number, number];
    const zenith: RGB = [r, b, l], deep = mix(zenith, [10, 14, 44], .18 + dark * .4);
    for (let y = 0; y < TOP + rise; y += 2) { g.fillStyle = css(mix(deep, zenith, Math.floor(y / (TOP + rise) * 7) / 7)); g.fillRect(0, y, W, 2); }
    if (dark > .5) for (let i = 0; i < 70; i++) if (Math.sin(t * 2 + i * 2.7) > -.5) { g.fillStyle = i % 5 ? '#9fb0e0' : '#fff6da'; g.fillRect((i * 97) % W, (i * 31) % TOP, 1, 1); }
    g.drawImage(scene, pan, 0, W, SCENE, 0, TOP + rise, W, SCENE);

    f.clearRect(0, 0, W, H); f.globalCompositeOperation = 'source-over';
    f.drawImage(ridge, 0, rise);
    const lights: [number, number][] = [];
    const shadow = (x: number, y: number, w: number) => { f.fillStyle = '#10081866'; f.fillRect(Math.round(x - w / 2), y - 1, w, 3); };
    if (dawn) {
      const beat = Math.floor(t * 9) % 16, foot = (x: number) => Math.round(crest(x)) + 4 + rise;
      const flag = standardBearer(nation.color, side, coat, `idle${beat}`);
      shadow(82, foot(82), 26); f.drawImage(flag.canvas, 82 - flag.ox, foot(82) - flag.oy);
      shadow(122, foot(122), 26);
      if (hero === null && leader === 'rider') f.drawImage(riderFigure(nation.color, { kind: 'idle', beat }), 126 - riderAnchor.ox, foot(122) - riderAnchor.oy);
      else f.drawImage(figure(nation.color, hero?.coat ?? leader, { kind: 'idle', beat: (beat + 5) % 16 }, 1, hero), 122 - FIGURE.ox, foot(122) - FIGURE.oy);
    } else {
      const speed = onFoot ? 118 : 215, gap = onFoot ? 44 : 74, n = onFoot ? 7 : 5;
      for (let i = n - 1; i >= 0; i--) {
        const x = Math.round((onFoot ? 215 : 120) + t * speed - i * gap), y = Math.round(crest(x)) + 21 + (i % 2) * 4;
        if (x < -40 || x > W + 40) continue;
        const beat = Math.floor(t * (onFoot ? 13 : 16) + i * 3) % 8;
        shadow(x, y, onFoot ? 24 : 42);
        if (i === 1) { const s = standardBearer(nation.color, side, onFoot ? coat : 'rider', `step${beat}` as 'step0'); f.drawImage(s.canvas, x - s.ox, y - s.oy); }
        else if (onFoot) f.drawImage(figure(nation.color, coat, { kind: 'walk', beat }), x - FIGURE.ox, y - FIGURE.oy);
        else f.drawImage(riderFigure(nation.color, { kind: 'walk', beat }), x - riderAnchor.ox, y - riderAnchor.oy);
        if (i % 2 === 0) lights.push([x + (onFoot ? 15 : 10), y - (onFoot ? 38 : 42)]);
        for (let j = 0; j < 9; j++) { const p = (j * .29 + t * 2.4) % 1; f.fillStyle = winter ? '#e8f0f8' : '#c8a47c'; f.globalAlpha = 1 - p; f.fillRect(Math.round(x - 14 - p * 30 - j), Math.round(y - 1 - p * 9 * ((j % 3) / 2 + .3)), 2, 2); f.globalAlpha = 1; }
      }
    }
    // Everything near takes the colour of the hour.
    f.globalCompositeOperation = 'source-atop';
    f.fillStyle = `rgba(14,12,52,${.12 + dark * .5})`; f.fillRect(0, 0, W, H);
    if (dawn) { f.fillStyle = `rgba(255,170,96,${ease * .13})`; f.fillRect(0, 0, W, H); }
    g.drawImage(near, 0, 0);
    for (const [x, y] of lights) torch(x, y, t, dark);

    if (dawn && ease > .25) for (let i = 0; i < 9; i++) {
      const x = Math.round(150 + t * 46 - i * 13 + (i % 2) * 5), y = Math.round(104 - t * 6 + Math.abs(i - 4) * 4 + Math.sin(t * 2 + i) * 2), up = Math.sin(t * 13 + i * 1.7) > 0 ? -2 : 1;
      g.fillStyle = '#1c1428'; g.fillRect(x, y, 2, 1); g.fillRect(x - 2, y + up, 2, 1); g.fillRect(x + 2, y + up, 2, 1);
    }
    for (let i = 0; i < (winter ? 130 : 34); i++) {
      const s = 1 + i % 3, fall = season === 'Summer' ? -5 : winter ? 22 : 15;
      const x = (((i * 83 + t * (winter ? 14 : 26) * s + Math.sin(t * 1.5 + i) * 7) % W) + W) % W, y = (((i * 47 + t * fall * s) % H) + H) % H;
      g.globalAlpha = dark > .6 ? .55 : .9; g.fillStyle = flakes[i % flakes.length]!; g.fillRect(Math.round(x), Math.round(y), s === 3 ? 2 : 1, s > 1 && !winter ? 1 : s === 3 ? 2 : 1);
    }
    g.globalAlpha = 1;
  };
}
