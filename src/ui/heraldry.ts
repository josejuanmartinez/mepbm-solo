import { darkEye } from './pixelArt/darkEye';
import { artUrl } from './art';

const devices: Record<string, string> = {
  n01: 'bear',
  n02: 'northmenFish',
  n03: 'redsun',
  n04: 'brokenstartower',
  n05: 'cardolanTower',
  n06: 'bluewhitetree',
  n07: 'swans',
  n08: 'greydwarven',
  n09: 'browntree',
  n10: 'whitestarwings',
  n20: 'sauronthedarkeye',
  n21: 'bluemoon',
  n22: 'haradSerpent',
  n23: 'wolfman',
  n24: 'hillmen',
  n25: 'khandCamel', // Easterlings in both scenarios: the Khand camel
};
import { wraiths } from './pixelArt/portrait';
const nazgul = (nation: string) => wraiths[Number(nation.slice(1)) - 11];
const late: Record<string, string> = {
  n03: 'greenhorse',
  n04: 'greenbowssword',
  n05: 'elvenleaf',
  n22: 'rhunSun',
  n24: 'sarumanthewhitehand',
};

// Arthedain: a silver northern star over an open crown on midnight blue.
function northernCrown(): string {
  const star = 'M0 -12L2 -3L8 -8L4 -1L12 0L4 2L8 8L2 4L0 14L-2 4L-8 8L-4 2L-12 0L-4 -1L-8 -8L-2 -3Z';
  return `<rect width="100" height="118" fill="#102849"/>
    <path d="M50 0V110L5 65V0" fill="#1e4974"/>
    <path d="${star}" transform="translate(50 39) scale(1.48)" fill="#fffbea" stroke="#92cde9" stroke-width=".8"/>
    ${[
      [-26, 34],
      [-22, 45],
      [-14, 52],
      [14, 52],
      [22, 45],
      [26, 34],
    ]
      .map(([x, y]) => `<path d="${star}" transform="translate(${50 + x!} ${y}) scale(.36)" fill="#fffbea"/>`)
      .join('')}
    <path d="M26 54L39 65L41 56L50 64L59 56L61 65L74 54L67 76H33Z" fill="#ffd365" stroke="#ffda71" stroke-width="1.8"/>
    <path d="M34 79H66M39 83H61" stroke="#ffe49a" stroke-width="3"/>
    <path d="M45 71L50 66L55 71L50 76Z" fill="#0077a9" stroke="#fff2b0"/>`;
}

function deviceFor(nation: string, scenario: string) {
  return (scenario.endsWith('2950') && late[nation]) || devices[nation];
}

/** The round nation badge the city labels use: the nation's arms in a gold-ringed disc. */
export function nationBadge(color: string, nation: string, scenario: string): HTMLElement {
  const el = document.createElement('span');
  el.className = 'nation-badge';
  el.style.setProperty('--nation', color);
  const logo = nationLogo(nation, scenario, color);
  if (logo) {
    const img = document.createElement('img');
    img.alt = '';
    img.src = logo.url;
    img.style.objectPosition = '50% ' + logo.position * 100 + '%';
    el.append(img);
  }
  return el;
}

// Crop off the transparent margin for small circular map and report glyphs.
const eyes = new Map<string,string>();
export function nationLogo(nation: string, scenario: string, color='#f49533') {
  if (nazgul(nation) || nation==='n20') {
    const key=nation+color;
    let url=eyes.get(key);
    if (!url) {
      const glyph=document.createElement('canvas');
      glyph.width=glyph.height=48;
      const ctx=glyph.getContext('2d')!;
      ctx.fillStyle='#180e1c';
      ctx.fillRect(0,0,48,48);
      ctx.drawImage(darkEye(nation,color),-4,-7);
      url=glyph.toDataURL();
      eyes.set(key,url);
    }
    return {url,position:.5};
  }
  if (nation === 'n04' && !scenario.endsWith('2950')) {
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100">' +
      northernCrown() +
      '</svg>';
    return { url: 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg), position: 0 };
  }
  const device = deviceFor(nation, scenario);
  if (!device) return;
  const name = device;
  return { url: artUrl('arms', name), position: 0 };
}
