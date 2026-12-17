/**
 * Game-screen keyboard shortcuts (pure table + matcher). Map keys (WASD/arrows
 * pan, +/- zoom, C capital, F fit, Esc cancel pick) are handled by MapView.
 */
export type ShortcutAction =
  | 'help'
  | 'endTurn'
  | 'nextIdle'
  | 'prevCharacter'
  | 'nextCharacter'
  | 'ordersSummary'
  | 'report'
  | 'toggleLeft'
  | 'toggleRight'
  | 'tabNation'
  | 'tabCharacters'
  | 'tabArmies'
  | 'tabIntel'
  | 'save'
  | 'close';

export interface Shortcut {
  action: ShortcutAction;
  /** Key as shown in the help overlay. */
  keys: string;
  description: string;
  match(e: KeyLike): boolean;
}

export interface KeyLike {
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
}

const plain = (k: string) => (e: KeyLike): boolean => !e.ctrlKey && !e.metaKey && !e.altKey && (e.key.length === 1 ? e.key.toLowerCase() : e.key) === k;

export const SHORTCUTS: readonly Shortcut[] = [
  { action: 'help', keys: '?', description: 'Show / hide this help', match: (e) => !e.ctrlKey && !e.metaKey && e.key === '?' },
  { action: 'endTurn', keys: 'Ctrl+Enter', description: 'End turn (asks for confirmation)', match: (e) => !!(e.ctrlKey || e.metaKey) && e.key === 'Enter' },
  { action: 'nextIdle', keys: 'N', description: 'Next character without orders', match: plain('n') },
  { action: 'nextCharacter', keys: ']', description: 'Next character', match: plain(']') },
  { action: 'prevCharacter', keys: '[', description: 'Previous character', match: plain('[') },
  { action: 'ordersSummary', keys: 'O', description: 'Orders summary (turn sheet)', match: plain('o') },
  { action: 'report', keys: 'R', description: 'Latest turn report', match: plain('r') },
  { action: 'toggleLeft', keys: 'Q', description: 'Toggle left panel', match: plain('q') },
  { action: 'toggleRight', keys: 'E', description: 'Toggle right panel', match: plain('e') },
  { action: 'tabNation', keys: '1', description: 'Nation tab', match: plain('1') },
  { action: 'tabCharacters', keys: '2', description: 'Characters tab', match: plain('2') },
  { action: 'tabArmies', keys: '3', description: 'Armies tab', match: plain('3') },
  { action: 'tabIntel', keys: '4', description: 'Intel tab', match: plain('4') },
  { action: 'save', keys: 'Ctrl+S', description: 'Save / load menu', match: (e) => !!(e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 's' },
  { action: 'close', keys: 'Esc', description: 'Close dialog / cancel hex picking', match: plain('Escape') },
];

export const MAP_SHORTCUTS: readonly { keys: string; description: string }[] = [
  { keys: 'W A S D / arrows', description: 'Pan the map' },
  { keys: '+ / −, wheel', description: 'Zoom' },
  { keys: 'C / Home', description: 'Centre on capital' },
  { keys: 'F', description: 'Fit whole map' },
];

export function matchShortcut(e: KeyLike): ShortcutAction | null {
  for (const s of SHORTCUTS) if (s.match(e)) return s.action;
  return null;
}
