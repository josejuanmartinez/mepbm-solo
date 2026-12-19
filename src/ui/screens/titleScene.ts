// Render the valley once on a fixed pixel grid. Text stays at native resolution.
function renderValley(sky: HTMLElement) {
  const source = new Image();
  source.onload = () => {
    if (!sky.isConnected) return;
    const canvas = document.createElement('canvas');
    const w = canvas.width = 640;
    const h = canvas.height = Math.round(w * source.naturalHeight / source.naturalWidth);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(source, 0, 0, w, h);
    const pixels = ctx.getImageData(0, 0, w, h);
    const bayer = [0,8,2,10,12,4,14,6,3,11,1,9,15,7,13,5];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const offset = (bayer[(y % 4) * 4 + x % 4]! - 7.5) * .75;
      const i = (y * w + x) * 4;
      for (let c = i; c < i + 3; c++) pixels.data[c] = Math.round((pixels.data[c]! + offset) / 16) * 16;
    }
    ctx.putImageData(pixels, 0, 0);
    canvas.className = 'valley';
    canvas.setAttribute('aria-hidden', 'true');
    sky.before(canvas);
  };
  source.src = import.meta.env.BASE_URL + 'art/valley.webp';
}

﻿/** A light breeze of pollen in the foreground. CSS stops animating with the screen. */
export function startTitleScene(sky: HTMLElement): void {
  renderValley(sky);
  for (let i = 0; i < 50; i++) {
    const mote = document.createElement('i');
    mote.style.left = Math.random() * 100 + '%';
    mote.style.top = 40 + Math.random() * 68 + '%';
    mote.style.animationDuration = 7 + Math.random() * 11 + 's';
    mote.style.animationDelay = -Math.random() * 18 + 's';
    sky.append(mote);
  }
}
