import type { Alliance } from './types';

export const PALETTE: Record<Alliance, string[]> = {
  free: ['#00864b','#ff9c18','#b9ed28','#1e45d1','#ed4689','#f7f5e1','#12c9e8','#8739d7','#ffd629','#075363'],
  dark: ['#a90024','#bd5b12','#591582','#e825a0','#1b1925','#86c9ff','#857300','#ff4727','#268780','#eba0e7'],
  neutral: ['#0088ae','#ffbe38','#684229','#9c76ff','#9be365'],
};

const OLD: Record<Alliance, string[]> = {
  free: ['#3b6fd4', '#4fa3e0', '#2e9e6a', '#7cc35a', '#d9b43a', '#f0d878', '#5fc9b8', '#8a9ef0', '#b7d7f5', '#e8e8e0'],
  dark: ['#b3261e', '#e0533a', '#7a1f4f', '#a645b5', '#5a2a82', '#3a3a3a', '#8c5a2b', '#d1408a', '#6e0e0e', '#c97a2b'],
  neutral: ['#9c8f6e', '#6f7f6a', '#b0a090', '#5f8f9f', '#a8784f', '#8f8f5a', '#7d6b8f', '#c0b080'],
};

/** Upgrade the original 25 campaign colours without changing custom liveries. */
export function livery(n: { id: string; alliance: Alliance; color: string }) {
  const offset = { free: 1, dark: 11, neutral: 21 }[n.alliance];
  const i = Number(n.id.slice(1)) - offset;
  return OLD[n.alliance][i] === n.color ? PALETTE[n.alliance][i] ?? n.color : n.color;
}
