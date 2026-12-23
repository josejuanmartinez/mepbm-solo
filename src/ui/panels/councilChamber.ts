import { isWater, type Character, type GameState } from '../../engine/types';
import { figure, FIGURE } from '../map/figures';
import { likeness } from '../map/likeness';
import { pcArchitecture, shade, unitLook, heroCrest } from '../map/sprites';
import { bayer, mix, rgb, type RGB } from '../pixelArt/retro/stage';
import { hallStyle } from '../pixelArt/retro/halls';
import { nationLogo } from '../heraldry';
import { panorama } from './scenery';

/** The council at its table: a torchlit hall in the nation's own style, with the realm carved in relief before them. */
const W = 560, H = 158, FLICKER = 4;
const TORCH = [96, 217, 343, 464] as const;
const TABLE = { x: 280, y: 126, rx: 196, ry: 30 };

function build(state: GameState) {
  const nation = state.nations[state.playerNationId]!, hall = hallStyle(pcArchitecture(state.scenarioId, nation.id));
  const ramps = Object.fromEntries((['wall', 'trim', 'floor', 'table', 'sky'] as const).map(k => [k, hall[k].split(' ').map(rgb)])) as Record<'wall' | 'trim' | 'floor' | 'table' | 'sky', RGB[]>;
  const flag = rgb(nation.color), fire = rgb(hall.fire);
  const pick = (r: RGB[], v: number, x: number, y: number) => r[Math.max(0, Math.min(r.length - 1, Math.floor(v * r.length + ((bayer(x, y) + .5) / 16 - .5) * .95)))]!;
  const rnd = (x: number, y: number) => { const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return n - Math.floor(n); };
  // Realm relief for the table top.
  const land = Object.values(state.hexes), cols = Math.max(...land.map(h => h.col)) + 1, rows = Math.max(...land.map(h => h.row)) + 1;
  const chart = (u: number, v: number) => state.hexes[`${Math.floor(u * cols)},${Math.floor(v * rows)}`];
  const CH: Record<string, string> = { plains: '#b9b35c', forest: '#4f7a3c', hills: '#b08d4c', mountains: '#d9d0c0', swamp: '#5c7a5a', desert: '#e0a85c', wasteland: '#6c3a34', coast: '#dcc684' };
  const paint = (f: number, front: boolean) => {
    const canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext('2d')!, image = ctx.createImageData(W, H);
    const flare = [1, 1.09, .95, 1.04][f]!;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      let c: RGB | null = null, lit = .13;
      for (const t of TORCH) { const d = Math.hypot(x - t, (y - 50) * 1.15); lit += Math.max(0, 1 - d / 92) ** 1.7 * .62 * flare; }
      const tx = (x - TABLE.x) / TABLE.rx, ty = (y - TABLE.y) / TABLE.ry, d = tx * tx + ty * ty;
      if (front) {
        // Carved table: a polished top, a gilt rim and a deep apron.
        if (d < 1) {
          const glow = Math.max(0, 1 - Math.hypot((x - 280) / 150, (y - 122) / 30));
          const u = (x - 280) / (132 + (y - 104) * .5) * .5 + .5, v = (y - 105) / 40;
          const hex = u > 0 && u < 1 && v > 0 && v < 1 ? chart(u, v) : undefined;
          if (d > .955) c = pick(ramps.trim, .55 - ty * .3 + (Math.floor(Math.atan2(ty, tx) * 40) & 1 ? .12 : -.1), x, y);
          else if (d > .9) c = pick(ramps.table, .16, x, y);
          else if (hex) {
            const west = chart(u - .012, v - .012), h = (t: typeof hex | undefined) => !t || isWater(t.terrain) ? 0 : t.terrain === 'mountains' ? 3 : t.terrain === 'hills' ? 2 : 1;
            const rise = h(hex) - h(west), base = isWater(hex.terrain) ? rgb(Math.sin(y * 2 + x * .3) > .8 ? '#5fb4c4' : '#256a8c') : rgb(CH[hex.terrain] ?? '#b9b35c');
            c = mix(base, rise > 0 ? [255, 246, 206] : [26, 12, 34], Math.min(.55, Math.abs(rise) * .3)); c = mix(c, [26, 12, 34], (.32 - glow * .3 + Math.abs(bayer(x, y) - 8) * .006));
          } else if (u > -.012 && u < 1.012 && v > -.05 && v < 1.05) c = pick(ramps.trim, .6, x, y);
          else c = pick(ramps.table, .34 + lit * .22 + glow * .3 + Math.sin(y * 1.7 + Math.sin(x * .05) * 2) * .05 - (rnd(x >> 3, y) > .9 ? .1 : 0), x, y);
        } else if (y > TABLE.y && Math.abs(tx) < 1 && y < TABLE.y + Math.sqrt(1 - tx * tx) * TABLE.ry + 10) {
          const pane = Math.abs(((x - 280) / 15) % 1);
          c = pick(ramps.table, .2 + (pane > .85 || pane < .1 ? -.12 : .06) - Math.abs(tx) * .12, x, y);
        }
      } else if (y < 92) {
        // Three great windows between torchlit piers.
        const bay = [156, 280, 404].map(b => x - b).reduce((a, b) => Math.abs(b) < Math.abs(a) ? b : a), wide = Math.abs(x - 280) < 60 ? 33 : 26, crown = Math.abs(x - 280) < 60 ? 8 : 16;
        const a = Math.abs(bay), arch = crown + (hall.timber ? a * .75 : hall.round ? 24 - Math.sqrt(Math.max(0, 1 - (a / wide) ** 2)) * 24 : Math.max(0, a - wide * .45) * 1.4);
        if (a < wide - 4 && y > arch + 4 && y < 76) {
          c = ramps.sky[Math.max(0, Math.min(4, Math.floor((y - 8) / 70 * 5 + (bayer(x, y) + .5) / 16 - .3)))]!;
          const ridge = 52 + Math.abs(((x * 1.0 + 20) % 38) - 19) * .9 + Math.sin(x * .7) * 1.4;
          if (y > ridge) c = mix(ramps.sky[1]!, ramps.sky[0]!, y > ridge + 5 ? .8 : .1);
          else if (y < 40 && rnd(x, y) > .988) c = [255, 248, 220];
          if (Math.hypot(x - 296, y - 32) < 7) c = ramps.sky[4]!;
          if (a < 1 || (y - 22) % 20 === 0 || Math.abs(a - (wide >> 1)) < .6) c = ramps.wall[0]!;
        } else if (a < wide && y > arch && y < 79) c = pick(ramps.trim, (bay < 0 ? .25 : .7) + (a > wide - 2 ? -.2 : .1), x, y);
        else {
          const pier = Math.min(...[38, 96, 217, 343, 464, 522].map(p => Math.abs(x - p)));
          if (hall.timber) {
            const seam = x % 13 === 0 ? -.2 : 0;
            c = pick(ramps.wall, lit * .8 + seam + Math.sin(x * 1.1 + Math.sin(y * .12) * 2) * .05, x, y);
          } else {
            const r = Math.floor(y / 9), off = (r & 1) * 10, joint = y % 9 === 0 || (x + off) % 20 === 0;
            c = pick(ramps.wall, lit * .82 + (rnd(Math.floor((x + off) / 20), r) - .5) * .12 + (joint ? -.17 : (y % 9 === 1 ? .06 : 0)), x, y);
          }
          if (pier < 9) {
            const q = x - [38, 96, 217, 343, 464, 522].reduce((p, z) => Math.abs(z - x) < Math.abs(p - x) ? z : p);
            c = pick(ramps.wall, .12 + lit * .75 + (1 - (q / 9) ** 2) * .22 - q * .012 + (hall.timber && Math.sin(y * .5 + q * .6) > .6 ? -.16 : 0), x, y);
            if (y < 9 || y > 82 || y === 24 || y === 25) c = pick(ramps.trim, .3 + lit * .5 - q * .03, x, y);
          }
          if (y > 86) c = pick(ramps.trim, .15 + lit * .5, x, y);
        }
        // Rafters fade into the dark above.
        if (y < 7 && a > 0) c = mix(c, ramps.wall[0]!, .55);
      } else {
        const z = 1 / (y - 74), wx = (x - 280) * z * 3.4, wy = z * 92, tile = (Math.floor(wx) + Math.floor(wy)) & 1;
        c = pick(ramps.floor, .2 + lit * .45 + (tile ? .12 : 0), x, y);
        // A runner in the nation's colours leads up to the dais.
        if (Math.abs(x - 280) < 46 + (y - 92) * .8) c = mix(flag, ramps.floor[0]!, Math.abs(x - 280) > 41 + (y - 92) * .8 ? 0 : .4 + (bayer(x, y) < 8 ? .14 : 0));
      }
      if (!c) continue;
      if (lit > .4 && !front) c = mix(c, fire, Math.min(.2, (lit - .4) * .35));
      image.data.set([c[0], c[1], c[2], 255], (y * W + x) * 4);
    }
    ctx.putImageData(image, 0, 0);
    return canvas;
  };
  const back = Array.from({ length: FLICKER }, (_, f) => paint(f, false)), table = paint(0, true);
  // Hanging banners with the nation's own device.
  const banner = document.createElement('canvas'); banner.width = 30; banner.height = 62;
  const b = banner.getContext('2d')!;
  for (let y = 0; y < 62; y++) for (let x = 0; x < 30; x++) {
    const tail = y > 50 ? Math.abs(x - 14.5) * .8 < 62 - y ? 1 : 0 : 1; if (!tail) continue;
    const edge = x < 2 || x > 27, fold = Math.sin(x * .55) * .16;
    const c = edge ? ramps.trim[x < 2 ? 2 : 1]! : mix(flag, fold > 0 ? [255, 240, 200] : [14, 6, 28], Math.abs(fold) + (bayer(x, y) < 5 ? .06 : 0));
    b.fillStyle = `rgb(${c.map(Math.round).join()})`; b.fillRect(x, y, 1, 1);
  }
  const logo = nationLogo(nation.id, state.scenarioId, nation.color), badge = new Image();
  if (logo) badge.src = logo.url;
  badge.onload = () => { b.save(); b.beginPath(); b.arc(15, 22, 11, 0, 7); b.clip(); b.imageSmoothingEnabled = true; b.drawImage(badge, 4, 11, 22, 22); b.restore(); b.strokeStyle = '#ffe08a'; b.beginPath(); b.arc(15, 22, 11, 0, 7); b.stroke(); };
  return { back, table, banner, fire: hall.fire, trim: ramps.trim };
}

export function councilChamber(state: GameState, people: Character[], speaker: () => string | undefined) {
  const id = state.playerNationId, nation = state.nations[id]!, room = build(state), color = nation.color;
  let stand = '', rise = 0;
  return panorama(nation.name + ' council chamber', (ctx, t) => {
    const box = (c: string, x: number, y: number, w: number, h: number) => { ctx.fillStyle = c; ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h)); };
    ctx.drawImage(room.back[Math.floor(t * 7 + Math.sin(t * 3)) & 3]!, 0, 0);
    for (const x of [58, 502]) for (let y = 0; y < 62; y++) ctx.drawImage(room.banner, 0, y, 30, 1, x - 15 + Math.round(Math.sin(t * 1.3 + y * .09 + x) * y / 34), 10 + y, 30, 1);
    // Torches, each tongue a column of embers.
    for (const x of TORCH) {
      box('#1a0f14', x - 5, 57, 11, 3); box('#c08a3a', x - 4, 57, 9, 1); box('#1a0f14', x - 2, 60, 5, 12); box('#7a4a26', x - 1, 60, 2, 11);
      for (let i = -4; i <= 4; i++) { const h = (13 - i * i * .6) * (.75 + .25 * Math.sin(t * 11 + i * 2.1 + x)) + Math.sin(t * 17 + i) * 1.4; if (h > 0) { box('#a5281a', x + i, 57 - h, 1, h); box(room.fire, x + i, 57 - h * .78, 1, h * .78); if (Math.abs(i) < 3) box('#ffe27a', x + i, 57 - h * .5, 1, h * .5); if (!i) box('#fffbe0', x, 54, 1, 3); } }
      for (let i = 0; i < 4; i++) { const f = (t * .5 + i * .25 + x * .013) % 1; box(f < .6 ? '#ffc65a' : '#b8442a', x + Math.sin(f * 8 + i * 2 + x) * 5, 46 - f * 38, 1, 1); }
    }
    const voice = speaker(), seated = people.slice(0, 7), talking = people.find(p => p.id === voice);
    if (talking && !seated.includes(talking)) seated[seated.length - 1] = talking;
    if ((voice ?? '') !== stand) { stand = voice ?? ''; rise = t; }
    const up = Math.min(1, Math.max(0, (t - rise) * 3)), at = seated.findIndex(p => p.id === voice);
    // Half a circle around the far side of the table; those at the ends sit nearer.
    const n = seated.length, place = (i: number) => { const a = n > 1 ? (i / (n - 1) - .5) * 2 : 0; return { x: 280 + a * (n > 5 ? 186 : n * 34), near: a * a }; };
    const order = seated.map((_, i) => i).sort((a, b) => place(a).near - place(b).near);
    for (const i of order) {
      const p = seated[i]!, { x, near } = place(i), says = p.id === voice, k = 1.5 + near * .2, look = unitLook(id, state.scenarioId, p);
      const beat = Math.floor(t * 9 + i * 5) & 15, target = at >= 0 && !says ? place(at).x : 280, left = says ? x > 300 : x > target || x === target && i % 2 === 1;
      const coat = heroCrest(look)?.coat ?? look, body = coat === 'rider' ? 'northman' : coat;
      const tint = i % 3 === 1 ? shade(color, -.34) : i % 3 === 2 ? shade(color, -.18) : shade(color, -.08), sprite = figure(tint, body, { kind: says ? 'speak' : 'idle', beat }, k, null, false, likeness(p, coat));
      const y = 132 + near * 9 - (says ? 7 * up : 0);
      // High-backed chair.
      if (!says) { const cw = 15 * k; box('#150b12', x - cw, y - 66 * k * .8, cw * 2, 50 * k); box('#5a2e1e', x - cw + 2, y - 66 * k * .8 + 2, cw * 2 - 4, 48 * k); box(color, x - cw + 5, y - 66 * k * .8 + 6, cw * 2 - 10, 40 * k); box('#150b12b0', x - cw + 5, y - 66 * k * .8 + 6, cw * 2 - 10, 40 * k); for (const s of [-1, 1]) { box('#150b12', x + s * (cw - 1) - 3, y - 66 * k * .8 - 5, 6, 7); box('#ffcf62', x + s * (cw - 1) - 2, y - 66 * k * .8 - 4, 4, 4); } }
      else {
        const g = ctx.createRadialGradient(x, y - 50, 4, x, y - 50, 62); g.addColorStop(0, `rgba(255,226,140,${.42 * up})`); g.addColorStop(1, 'rgba(255,200,90,0)'); ctx.fillStyle = g; ctx.fillRect(x - 64, y - 114, 128, 128);
      }
      ctx.save(); ctx.translate(Math.round(x), Math.round(y)); if (left) ctx.scale(-1, 1);
      if (at >= 0 && !says) ctx.filter = 'brightness(.78)';
      ctx.drawImage(sprite, -Math.round(FIGURE.ox * k), -Math.round(FIGURE.oy * k)); ctx.restore();
      if (says) { const b = Math.round(Math.sin(t * 5)), top = y - 62 * k; for (let j = 0; j < 4; j++) box(j ? '#ffe07a' : '#fff6c8', x - 4 + j, top + j + b, 9 - j * 2, 1); }
    }
    ctx.drawImage(room.table, 0, 0);
    // Own towns gleam on the relief, the capital brightest.
    const land = state.scenario;
    for (const pc of Object.values(state.pcs)) {
      if (pc.nationId !== id) continue;
      const hex = state.hexes[pc.hex]!, v = (hex.row + .5) / land.height, y = 105 + v * 40, x = 280 + ((hex.col + .5) / land.width - .5) * 2 * (132 + (y - 104) * .5);
      const pulse = .5 + .5 * Math.sin(t * 3 + hex.col);
      box('#1a0c14', x - 1, y - 4, 4, 5); box(pc.capital ? '#ff5a3a' : color, x, y - 3, 2, 3); if (pc.capital) { ctx.globalAlpha = .35 + pulse * .5; box('#ffe99a', x - 2, y - 2, 6, 1); box('#ffe99a', x, y - 6, 2, 9); ctx.globalAlpha = 1; }
    }
    // Candles, goblets and sealed orders along the rim.
    for (const [x, y] of [[116, 119], [444, 119], [176, 143], [384, 143]] as const) {
      const g = ctx.createRadialGradient(x, y - 14, 0, x, y - 14, 25 + Math.sin(t * 9 + x) * 2); g.addColorStop(0, '#ffd77099'); g.addColorStop(1, '#ffb03000'); ctx.fillStyle = g; ctx.fillRect(x - 28, y - 42, 56, 56);
      box('#1a0c14', x - 5, y, 11, 3); box('#e2a43c', x - 4, y, 9, 1); box('#1a0c14', x - 3, y - 10, 6, 11); box('#fff2c8', x - 2, y - 9, 3, 10); box('#c9a878', x + 1, y - 9, 1, 10);
      const h = 5 + Math.sin(t * 12 + x) * 1.2; box('#ff8a2c', x - 1, y - 10 - h, 2, h); box('#fffbd0', x - 1, y - 12, 1, 2);
    }
    for (const [x, y] of [[98, 130], [462, 130], [142, 134], [418, 134]] as const) { box('#1a0c14', x - 3, y - 7, 7, 8); box('#e6ac40', x - 2, y - 6, 5, 4); box('#fff0a8', x - 2, y - 6, 1, 3); box('#8a5a20', x, y - 2, 1, 2); box('#7a1c28', x - 1, y - 6, 3, 1); }
    // Dust in the window light.
    for (let i = 0; i < 26; i++) { const f = (t * .03 + i * .137) % 1; ctx.globalAlpha = .5 * Math.sin(f * Math.PI); box('#ffe9b4', 120 + (i * 67) % 320 + Math.sin(t * .4 + i) * 8, 90 - f * 70, 1, 1); } ctx.globalAlpha = 1;
  }).canvas;
}
