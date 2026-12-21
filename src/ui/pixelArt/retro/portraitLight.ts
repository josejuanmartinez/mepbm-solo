import { bayer, mix, rgb, type RGB } from './stage';

export type Backdrop = 'forest' | 'golden' | 'peaks' | 'desert' | 'ember' | 'sorcery' | 'sea' | 'steppe' | 'frost' | 'halls';
interface Set { sky: string; far: string; near: string; key: string; rim: string; glow: string }
export const sets: Record<Backdrop, Set> = {
  forest: { sky: '#143034 #1f4a46 #3b7058 #7ea468 #dcd488', far: '#1f4840', near: '#0e2626', key: '#fff0b8', rim: '#c8e878', glow: '#fff2a8' },
  golden: { sky: '#4a2a4c #8c4a50 #cf8040 #f6c04c #fff4a8', far: '#a85e2c', near: '#4c2820', key: '#fff0b0', rim: '#ffe070', glow: '#fff6c0' },
  peaks: { sky: '#24366c #41619a #7c9cc4 #c4c8d8 #ffe6cc', far: '#5a6c98', near: '#26304e', key: '#fff2dc', rim: '#bfe2ff', glow: '#ffffff' },
  desert: { sky: '#3a2a66 #8a4478 #dc6a58 #fbb256 #fff0ac', far: '#b45a48', near: '#5e2a38', key: '#ffe8b0', rim: '#ffb860', glow: '#fff2b8' },
  ember: { sky: '#100a16 #2e1020 #6a1f24 #c04826 #ffa64c', far: '#3a1822', near: '#12090f', key: '#ffd0a0', rim: '#ff6a2c', glow: '#ff8a34' },
  sorcery: { sky: '#0c0a22 #1f1746 #44297a #8448a8 #e890d0', far: '#2c1c50', near: '#0e0a20', key: '#f4dcff', rim: '#c67cff', glow: '#ffe8ff' },
  sea: { sky: '#1f4c86 #3c7cb4 #78b4d0 #c8dcd0 #fff0c0', far: '#2f7c94', near: '#1a4666', key: '#fff4d4', rim: '#c4f4ff', glow: '#fffbe0' },
  steppe: { sky: '#33447c #6a6ca0 #b48ca0 #ecb888 #fff0b8', far: '#8c8450', near: '#4c4a2c', key: '#fff0c4', rim: '#ffe49c', glow: '#fff4c4' },
  frost: { sky: '#060c22 #0c2244 #164a68 #3a8488 #a8e8c0', far: '#28466c', near: '#0c1a34', key: '#dcecff', rim: '#8cf0f0', glow: '#ffffff' },
  halls: { sky: '#120e1a #221c2c #3a3040 #5c4a4c #8a6c58', far: '#2c2634', near: '#0e0b14', key: '#ffe2a8', rim: '#ffb84c', glow: '#ffc860' },
};
const SIZE = 112;

export function backdrop(kind: Backdrop, seed: number): RGB[] {
  const set = sets[kind], stops = set.sky.split(' ').map(rgb), far = rgb(set.far), near = rgb(set.near), glow = rgb(set.glow), rim = rgb(set.rim);
  const out: RGB[] = new Array(SIZE * SIZE);
  const night = kind === 'frost' || kind === 'sorcery' || kind === 'ember', sunX = 84 + (seed % 14), sunY = 22 + (seed % 9);
  const step = (v: number, x: number, y: number) => Math.floor(v + (bayer(x, y) + 0.5) / 16);
  const profile = (x: number, k: number) => {
    const u = x + (seed % 61) * k;
    if (kind === 'forest' || kind === 'golden') return 34 + k * 14 + Math.abs(((u * (3 - k)) % 13) - 6) * 2.3 + Math.sin(u * 0.3) * 4;
    if (kind === 'sea' || kind === 'steppe') return k === 2 ? 70 + Math.sin(u * 0.06) * 5 : 60 + Math.sin(u * 0.09) * 4;
    if (kind === 'desert') return 50 + k * 9 - Math.abs(Math.sin(u * 0.045)) * 12;
    return 26 + k * 13 + Math.min(Math.abs((u % 46) - 23) * 1.25, Math.abs((u % 31) - 15) * 1.1 + 9) + Math.sin(u) * 1.2;
  };
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const halo = Math.max(0, 1 - Math.hypot(x - sunX, y - sunY) / 46);
    let c = stops[Math.max(0, Math.min(stops.length - 1, step((y / 74) * (stops.length - 1) + halo * 1.1, x, y)))]!;
    const d = Math.hypot(x - sunX, y - sunY);
    if (kind === 'halls') {
      // Torchlit pillars.
      const p = (x + (seed % 20)) % 34;
      c = stops[Math.max(0, Math.min(4, step((p < 11 ? 2.4 - p * 0.16 : 0.7) + Math.max(0, 1 - Math.hypot(p - 22, (y - 40) * 0.6) / 24) * 2.6, x, y)))]!;
      if (p > 20 && p < 24 && y > 32 && y < 44) c = y < 40 ? glow : near;
    } else {
      if (d < 11) c = kind === 'frost' || kind === 'sorcery' ? (Math.hypot(x - sunX + 4, y - sunY + 2) < 9 ? c : glow) : glow;
      else if (night && (x * 31 + y * 57 + seed) % 211 === 0) c = glow;
      else if (d < 15 && bayer(x, y) < 6) c = glow;
      if (Math.sin(x * 0.05 + y * 0.9 + seed) + Math.sin(x * 0.11 - y * 0.5) > 1.62 && y < 50) c = mix(c, stops[4]!, 0.45);
      if (kind === 'frost' && Math.abs(y - 20 - Math.sin(x * 0.08) * 8) < 7 && bayer(x, y) < 7) c = rim;
      const a = profile(x, 1), b = profile(x, 2);
      if (y > a) c = mix(far, stops[3]!, Math.max(0, bayer(x, y) < (y - a) * 0.55 ? 0.38 : (kind === 'peaks' || kind === 'frost') && y < a + 9 - (x % 5) ? 0.85 : 0));
      if (y > b) c = mix(near, far, y < b + 1.5 ? 0.9 : bayer(x, y) > (y - b) * 0.9 + 4 ? 0.4 : 0);
      if (kind === 'sea' && y > 64) c = bayer(x, y) < 5 + Math.sin(y * 1.7 + x * 0.12) * 5 ? mix(far, stops[3]!, 0.35) : mix(near, far, 0.5);
    }
    out[y * SIZE + x] = c;
  }
  return out;
}
