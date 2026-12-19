import { brush, light, gold } from '../pixelArt/brush';
import { motion } from '../logic/motion';

// One static painting and a transparent bridge in front of the flowing water.
export function startTitleScene(sky: HTMLElement) {
  const { canvas: base, ctx, box, oval, line, rnd } = brush(480, 270, 'Imladris');
  const skyColor = ctx.createLinearGradient(0, 0, 0, 115);
  skyColor.addColorStop(0, '#487394');
  skyColor.addColorStop(0.52, '#ffa984');
  skyColor.addColorStop(1, '#ffecad');
  ctx.fillStyle = skyColor;
  ctx.fillRect(0, 0, 480, 270);
  for (let r = 65; r > 15; r -= 3) oval(288, 61, r, r, '#ffe79e10');
  oval(288, 61, 17, 17, '#fffacf');
  for (let j = 0; j < 90; j++) box(rnd(480), 31 + rnd(56), 12 + rnd(60), 1, '#ffedbd55');
  const ridge = Array<number>(480).fill(270);
  for (const [x, y, w] of [
    [83, 18, 119],
    [185, 42, 90],
    [234, 36, 64],
    [322, 57, 50],
    [403, 16, 96],
    [469, 24, 90],
  ] as const) {
    for (let i = -w; i <= w; i++) {
      const top = y + Math.round(Math.abs(i) * 0.97 + 3 * Math.sin(i * 0.27) + rnd(4));
      if (top >= ridge[x + i]!) continue;
      ridge[x + i] = top;
      box(x + i, top, 1, 160, i < 0 ? '#976f80' : '#615e80');
      const snow = Math.max(1, Math.floor((33 - Math.abs(i)) * (0.55 + 0.28 * Math.sin(i * 0.42))) + rnd(5));
      box(x + i, top, 1, snow, i < 0 ? '#ffe9c3' : '#d7c6ce');
    }
  }
  for (let k = 0; k < 3; k++) {
    for (let x = 0; x < 480; x++) {
      const y = 114 + k * 29 - Math.abs(x - 288) * 0.33 + 7 * Math.cos(x * 0.055 + k * 3) + rnd(6);
      box(x, y, 1, 200, ['#907485', '#545875', '#2a4156'][k]!);
      if (k) line(x, y, x, y - rnd(9), '#37465b');
    }
    const mist = ctx.createLinearGradient(0, 78 + k * 29, 0, 126 + k * 29);
    mist.addColorStop(0, '#ffcd9800');
    mist.addColorStop(1, '#ffdfa290');
    ctx.fillStyle = mist;
    ctx.fillRect(0, 78 + k * 29, 480, 52);
  }
  // Rock faces frame the Bruinen.
  function cliff(x: number, y: number, w: number) {
    for (let i = 0; i < w; i++) {
      const top = y + Math.round(4 * Math.sin(i * 0.13) + rnd(3));
      const c = ['#394157', '#535774', '#313d50', '#252f46'][Math.floor(i / 7) % 4]!;
      box(x + i, top, 1, 150, c);
      box(x + i, top, 1, rnd(24) + 3, '#827682');
      box(x + i, top, 1, rnd(6) + 2, '#aa8847');
      if (i % 11 === 0) box(x + i, top, 2, 52 + rnd(20), '#1c344499');
    }
  }
  cliff(172, 121, 99);
  cliff(302, 119, 178);
  cliff(332, 158, 148);
  cliff(404, 181, 76);
  function tree(x: number, y: number, r: number, deep = false) {
    line(x, y, x - 1, y - r * 2, '#382336', Math.max(1, Math.floor(r / 5)));
    const palette = deep ? ['#0b2132', '#173342', '#254754', '#486151'] : ['#703734', '#bc5030', '#e38035', '#ffc65c'];
    for (let j = 0; j < 35; j++) {
      const dx = rnd(r * 2) - r,
        dy = rnd(r) - r;
      oval(
        x + dx,
        y - r + dy + Math.round(((dx * dx) / r) * 0.47) - j * 0.13,
        2 + rnd(Math.ceil(r * 0.53)),
        2 + rnd(Math.ceil(r * 0.34)),
        palette[Math.floor(j / 9)]!,
      );
    }
  }
  for (let i = 0; i < 35; i++) tree(308 + rnd(170), 125 + rnd(20), 5 + rnd(11), i % 4 === 0);
  for (let i = 0; i < 17; i++) tree(170 + rnd(82), 129 + rnd(24), 7 + rnd(12), i % 3 === 0);
  const windows: { x: number; y: number }[] = [];
  function hall(x: number, y: number, w: number, h: number, spire: number) {
    const roof = y - h;
    box(x - w, roof, w * 2, h, '#c38b63');
    box(x - w, roof, w, h, '#f3d09a');
    for (let j = x - w + 2; j < x + w - 4; j += 7) {
      box(j, roof + 6, 5, h - 6, '#51334a');
      line(j, roof + 6, j + 2, roof + 3, '#634053');
      line(j + 2, roof + 3, j + 4, roof + 6, '#634053');
      box(j + 1, roof + 7, 2, h - 9, '#ed9747');
      box(j - 2, roof + 3, 1, h - 3, light);
      windows.push({ x: j + 1, y: roof + 7 });
    }
    for (let k = 0; k < 3; k++) box(x - w - 3, y + k * 2, 2 * w + 6, 2, ['#ffde98', '#9a5143', '#452a3a'][k]!);
    for (let i = -w - 6; i <= w + 6; i++) {
      const f = Math.abs(i) / (w + 6);
      const top = roof - Math.round(spire * (1 - f) ** 2 + 5 * f ** 6);
      box(x + i, top, 1, roof - top + 2, i < 0 ? '#388282' : '#1c4056');
      box(x + i, top, 1, 2, i < 0 ? '#fbd583' : '#b37a48');
      if (i % 5 === 0) box(x + i, top + 2, 1, roof - top, '#16384677');
    }
    box(x - w - 6, roof, 2 * w + 12, 2, gold);
    line(x, roof - spire - 8, x, roof - spire + 4, '#a55939');
    oval(x, roof - spire - 7, 1, 2, light);
  }
  hall(331, 120, 12, 24, 22);
  hall(402, 120, 16, 34, 32);
  hall(366, 119, 18, 49, 39);
  hall(366, 121, 29, 25, 18);
  hall(438, 146, 17, 32, 28);
  hall(373, 158, 38, 21, 24);
  hall(321, 148, 11, 17, 14);
  for (let j = 0; j < 9; j++) tree(398 + rnd(70), 159 + rnd(33), 8 + rnd(13));
  tree(336, 162, 10);
  tree(235, 166, 19);
  for (let y = 210; y < 270; y++) {
    box(0, y, 480, 1, y < 230 ? '#347580' : '#205268');
    for (let i = 0; i < 29; i++) box(185 + rnd(221), y, 1 + rnd(14), 1, rnd(4) ? '#a4dfd633' : '#fdd59244');
  }
  const falls = [
    [273, 117, 25, 215],
    [246, 142, 8, 218],
    [312, 154, 10, 212],
  ] as const;
  for (const [x, y, w, end] of falls) {
    for (let j = 0; j < w; j++) box(x + j, y, 1, end - y, ['#56b2c2', '#7ecfda', '#a7dfe0', '#d3efe3'][rnd(4)]!);
    for (let j = 0; j < 14; j++) oval(x + rnd(w + 10) - 5, end - rnd(5), 6, 3, '#c2ffef77');
  }
  const bridge = brush(480, 270, 'bridge');
  for (let x = 205; x <= 370; x++) {
    const u = (x - 287) / 82;
    const y = 165 + Math.round(13 * u * u);
    const depth = Math.floor(48 * (1 - Math.sqrt(Math.max(0, 1 - u * u))));
    bridge.box(x, y, 1, 9 + depth, '#74534e');
    bridge.box(x, y, 1, 5 + depth, '#caa375');
    bridge.box(x, y, 1, 2, '#ffde9e');
    bridge.box(x, y + 5 + depth, 1, 2, '#ffe6b1');
    bridge.box(x, y - 6, 1, 1, '#ffebc1');
    if (x % 6 === 0) bridge.box(x, y - 6, 1, 6, '#fbe09b');
  }
  for (const x of [221, 344]) {
    bridge.box(x, 169, 8, 52, '#755047');
    bridge.box(x, 169, 3, 52, '#ebc185');
    bridge.box(x, 157, 8, 12, '#ffda79');
    bridge.poly('#174356', x - 4, 157, x + 4, 146, x + 12, 157);
  }
  for (let j = 0; j < 62; j++) {
    const x = j < 34 ? rnd(232) : 374 + rnd(110);
    tree(x, Math.round(281 - Math.abs(x - 298) * 0.32 + rnd(39)), 13 + rnd(22), j % 4 !== 0);
  }
  for (let i = 0; i < 12; i++) tree(441 + rnd(66), 110 + rnd(105), 22 + rnd(20), i % 4 === 0);
  const frame = brush(480, 270, 'river');
  const { canvas } = frame;
  canvas.className = 'valley';
  canvas.setAttribute('aria-hidden', 'true');
  sky.before(canvas);
  function paint(t: number) {
    frame.ctx.drawImage(base, 0, 0);
    for (const [x, y, w, end] of falls) {
      for (let i = 0; i < w * 2; i++) {
        const f = (t * (0.55 + (i % 5) * 0.08) + i * 0.618) % 1;
        frame.box(x + ((i * 7) % w), y + (end - y - 10) * f * f, 1, 3 + (i % 8), '#ecffffb0');
        frame.box(x + (i % w) + Math.sin(i + t) * 7, end - 6 * Math.sin(f * Math.PI), 3, 2, '#dcfffdbb');
      }
    }
    for (let i = 0; i < 80; i++) {
      const f = (t * 0.36 + i * 0.731) % 1;
      frame.box(
        228 + ((i * 53) % 157) + 5 * Math.sin(i + t),
        214 + f * 54,
        2 + Math.floor(f * 10),
        1,
        i % 3 ? '#a1f2eb88' : '#ffce87aa',
      );
    }
    for (let i = 0; i < 5; i++) {
      const x = 180 + ((t * 11 + 74) % 221) - 6 * i,
        y = 56 + Math.sin(t * 0.6 + i) * 5;
      if (x < 205 || x > 340) continue;
      for (const d of [-1, 1]) frame.line(x, y, x + d * 3, y + Math.sin(t * 5 + i) * 2, '#3b3040');
    }
    windows.forEach(({ x, y }, i) => {
      if (Math.sin(t * 2 + i * 11) > 0.4) frame.box(x, y, 2, 6, '#ffed99');
    });
    frame.ctx.drawImage(bridge.canvas, 0, 0);
    for (let i = 0; i < 29; i++) {
      const f = (t * 0.12 + i * 0.618) % 1;
      const x = 185 + ((i * 73) % 300) + Math.sin(t * 2 + i) * 6 + f * 42;
      frame.box(x, 90 + (i % 6) * 12 + f * 170, 2, 1 + (i % 2), i % 3 ? '#ffd55a' : '#ed7a30');
    }
  }
  paint(0);
  let frozen = motion.matches;
  function tick() {
    if (!canvas.isConnected) return;
    const hidden = document.hidden || !canvas.getClientRects().length;
    if (!hidden) {
      if (!motion.matches) paint(performance.now() / 1000);
      else if (!frozen) paint(0);
      frozen = motion.matches;
    }
    setTimeout(tick, hidden || motion.matches ? 300 : 66);
  }
  setTimeout(tick, 66);
}
