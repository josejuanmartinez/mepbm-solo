import { artUrl } from './art';

// Banner painting and vertical focal point in the original 1:2 artwork.
type Device = [string, number];
const devices: Record<string, Device> = {
  n01: ['bear', .385], n02: ['elk', .45], n03: ['redsun', .47],
  n04: ['brokenstartower', .38], n05: ['whitegreentree', .44],
  n06: ['bluewhitetree', .42], n07: ['swans', .49], n08: ['greydwarven', .41],
  n09: ['browntree', .41], n10: ['whitestarwings', .4],
  n20: ['sauronthedarkeye', .22], n21: ['bluemoon', .46],
  n22: ['mumakil', .36], n23: ['wolfman', .37], n24: ['hillmen', .3],
  n25: ['ovatha', .39],
};
// Runeboard character portraits. Frame the face inside the shield's upper studs.
const nazgul: Record<string, [string, number, number, number]> = {
  // portrait, left, top, square size
  n11: ['murazor', -12, 6, 124],
  n12: ['khamul', -22, 8, 128],
  n13: ['dendradwar', -26, 9, 148],
  n14: ['jiindur', -10, 4, 120],
  n15: ['akhorahil', -15, 9, 130],
  n16: ['hoarmurath', -22, 1, 132],
  n17: ['adunaphel', -17, 1, 132],
  n18: ['rentheunclean', -10, 7, 130],
  n19: ['uvatha', -13, 6, 166],
};
const late: Record<string, Device> = {
  n03: ['greenhorse', .355], n04: ['greenbowssword', .45], n05: ['elvenleaf', .42],
  n22: ['desertwarbanner', .38], n24: ['sarumanthewhitehand', .22],
};

const frames = {
  free: 'M50 5 Q69 16 94 11 L92 53 Q89 88 50 112 Q11 88 8 53 L6 11 Q31 16 50 5Z',
  dark: 'M50 4 L75 17 L96 5 L91 48 L96 43 L84 78 L77 76 L50 114 L23 76 L16 78 L4 43 L9 48 L4 5 L25 17Z',
  neutral: 'M50 5 L83 10 L95 22 L90 70 L70 97 L50 111 L30 97 L10 70 L5 22 L17 10Z',
};

// Arthedain: a silver northern star over an open crown on midnight blue.
function northernCrown(id: string): string {
  const star = 'M0 -12L2 -3L8 -8L4 -1L12 0L4 2L8 8L2 4L0 14L-2 4L-8 8L-4 2L-12 0L-4 -1L-8 -8L-2 -3Z';
  return `<rect width="100" height="118" fill="#102849"/>
    <path d="M50 0V110L5 65V0" fill="#1e4974"/>
    <path d="${star}" transform="translate(50 39) scale(1.48)" fill="#fffbea" stroke="#92cde9" stroke-width=".8"/>
    ${[[-26,34],[-22,45],[-14,52],[14,52],[22,45],[26,34]].map(([x,y]) =>
      `<path d="${star}" transform="translate(${50+x!} ${y}) scale(.36)" fill="#fffbea"/>`).join('')}
    <path d="M26 54L39 65L41 56L50 64L59 56L61 65L74 54L67 76H33Z" fill="url(#${id}rim)" stroke="#ffda71" stroke-width="1.8"/>
    <path d="M34 79H66M39 83H61" stroke="#ffe49a" stroke-width="3"/>
    <path d="M45 71L50 66L55 71L50 76Z" fill="#0077a9" stroke="#fff2b0"/>`;
}

let serial = 0;
export function shieldSvg(color: string, nation: string, scenario: string): string {
  const field = /^#[0-9a-f]{6}$/i.test(color) ? color : '#8a7650';
  const id = 'arms' + serial++;
  const [name, focal] = deviceFor(nation, scenario) ?? devices.n04!;
  const portrait = nazgul[nation];
  const n = Number(nation.slice(1));
  const side = n <= 10 ? 'free' : n <= 20 ? 'dark' : 'neutral';
  const rim = frames[side];
  const metal = side === 'dark' ? ['#fff0cf','#bf8562','#42282a','#95615a']
    : side === 'neutral' ? ['#fff5b5','#df9557','#652e14','#ae6935']
    : ['#fffad1','#ffcf69','#744119','#ad6b27'];
  const bezel = 'translate(50 57) scale(.86) translate(-50 -57)';
  const studs = side === 'dark' ? [[11,16],[89,16],[17,65],[83,65]] : [[13,21],[87,21],[15,63],[85,63]];
  return `<svg viewBox="0 0 100 118" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <defs>
      <clipPath id="${id}"><path transform="${bezel}" d="${rim}"/></clipPath>
      <linearGradient id="${id}rim" x1="20%" y1="0%" x2="77%" y2="100%">
        ${[0,1,2,1,0,3,2,1,0].map((k,i) => `<stop offset="${i/8}" stop-color="${metal[k]}"/>`).join('')}
      </linearGradient>
      <radialGradient id="${id}shade" cx="46%" cy="40%" r="57%">
        <stop offset=".44" stop-color="#130d09" stop-opacity="0"/>
        <stop offset="1" stop-color="#0e0703" stop-opacity=".82"/>
      </radialGradient>
    </defs>
    <path d="${rim}" stroke="#20100b" stroke-width="4" fill="url(#${id}rim)" stroke-linejoin="round"/>
    <path d="${rim}" transform="translate(2 2) scale(.96)" fill="none" stroke="${metal[0]}" stroke-width="1.25"/>
    <g clip-path="url(#${id})">
      <rect width="100" height="118" fill="${field}"/>
      ${portrait ? `<image style="image-rendering:pixelated" href="${artUrl('faces', portrait[0])}" x="${portrait[1]}" y="${portrait[2]}" width="${portrait[3]}" height="${portrait[3]}"/>` :
        nation === 'n04' && !scenario.endsWith('2950') ? northernCrown(id) :
        // A wider copy underneath fills any transparent banner edges, so the field colour never shows as a strip.
        `<image style="image-rendering:pixelated" href="${artUrl('arms', 'banner' + name)}" x="-12" y="${51 - 190 * focal}" width="124" height="190" preserveAspectRatio="none"/>
        <image style="image-rendering:pixelated" href="${artUrl('arms', 'banner' + name)}" x="7" y="${51 - 154 * focal}" width="86" height="154" preserveAspectRatio="none"/>`}
      <path d="${rim}" fill="url(#${id}shade)"/>
    </g>
    <path d="${rim}" transform="${bezel}" fill="none" stroke="#1b100b" stroke-width="3"/>
    <path d="${rim}" transform="translate(50 57) scale(.821) translate(-50 -57)" fill="none" stroke="${metal[1]}" stroke-width="1.4"/>
    ${studs.map(([x,y]) => `<circle cx="${x}" cy="${y}" r="2.6" fill="${metal[0]}" stroke="#482311" stroke-width="1.4"/>`).join('')}
    <path d="M37 11L50 1L63 11L50 20ZM42 101L50 92L58 101L50 113Z" fill="url(#${id}rim)" stroke="#341709" stroke-width="2"/>
    <path d="M42 11L50 5L58 11L50 16Z" fill="${field}" stroke="#23100a" stroke-width="1.6"/>
    <path d="M43 11L50 6L53 8Z" fill="white" opacity=".8"/>
  </svg>`;
}

export function nationShield(color: string, nation: string, scenario: string): HTMLElement {
  const el = document.createElement('span');
  el.className = 'nation-shield';
  el.innerHTML = shieldSvg(color, nation, scenario);
  return el;
}

function deviceFor(nation: string, scenario: string) {
  return (scenario.endsWith('2950') && late[nation]) || devices[nation];
}

// Crop each tall banner around its emblem. Arthedain has a hand-drawn device.
export function nationLogo(nation: string, scenario: string) {
  const portrait = nazgul[nation];
  if (portrait) return { url: artUrl('faces', portrait[0]), position: .5 };
  if (nation === 'n04' && !scenario.endsWith('2950')) {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100">' +
      northernCrown('logo').replace('url(#logorim)', '#ffd365') + '</svg>';
    return { url: 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg), position: 0 };
  }
  const device = deviceFor(nation, scenario);
  if (!device) return;
  const [name, focal] = device;
  return { url: artUrl('arms', 'banner' + name), position: Math.max(0, 2 * focal - .5) };
}
