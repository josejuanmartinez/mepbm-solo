import { h, button } from './dom';
import { icon, type IconName } from '../icons';
import { openModal } from '../modal';
import { playbackOptions } from './stories';
import { soundEnabled, setSoundEnabled } from '../sound';
import { musicEnabled, setMusicEnabled, musicLevel, setMusicLevel } from '../music';
import { motion } from '../logic/motion';

export function sizePanels(shell: HTMLElement, value?: string) {
  try {
    if (value) localStorage.setItem('mepbm.size', value);
    else value = localStorage.getItem('mepbm.size') ?? '100';
  } catch { /* session only */ }
  shell.dataset.size = value === '90' || value === '115' ? value : '100';
}

export interface MenuActions {
  briefing: () => void;
  save: () => void;
  help: () => void;
  quit: () => void;
  resetCouncil: () => void;
}

/** The game menu: realm records, save/load, shortcuts, main menu, and every setting (sound, music, display). */
export function openGameMenu(shell: HTMLElement, actions: MenuActions) {
  const body = h('div', 'game-menu');
  let close = () => {};
  const label = (glyph: IconName, text: string) => h('span', '', icon(glyph), text);
  const act = (fn: () => void) => () => { close(); fn(); };
  body.append(h('div', 'menu-actions',
    button(label('book', 'Realm records'), 'btn', act(actions.briefing), 'Your nation, its objectives and how to win'),
    button(label('chest', 'Save / load'), 'btn', act(actions.save), 'Ctrl+S'),
    button(label('help', 'Keyboard shortcuts'), 'btn', act(actions.help), '?'),
    button(label('castle', 'Main menu'), 'btn', act(actions.quit), 'Back to the title screen (Esc)'),
    button(label('eraser', 'Reset Council level'), 'btn', act(actions.resetCouncil), 'Start the Council over at level 1 for this nation and scenario'),
  ));
  const check = (label: string, on: boolean, set: (on: boolean) => void) => {
    const input = h('input');
    input.type = 'checkbox';
    input.checked = on;
    input.onchange = () => set(input.checked);
    return h('label', 'menu-line', label, input);
  };
  const volume = h('input');
  volume.type = 'range';
  volume.value = String(musicLevel());
  const level = h('output', '', volume.value + '%');
  const fill = () => { level.value = volume.value + '%'; volume.style.setProperty('--fill', level.value); };
  fill();
  volume.oninput = () => { setMusicLevel(volume.valueAsNumber); fill(); };
  const size = h('select', 'input');
  for (const value of ['90', '100', '115']) size.add(new Option(value + '%', value));
  size.value = shell.dataset.size ?? '100';
  size.onchange = () => sizePanels(shell, size.value);
  const movement = h('select', 'input');
  for (const [label, value] of [['System', 'system'], ['On', 'on'], ['Reduced', 'off']] as const) movement.add(new Option(label, value));
  movement.value = motion.mode;
  movement.onchange = () => motion.set(movement.value);
  body.append(
    h('h3', '', icon('soundOn'), 'Sound'),
    check('Music', musicEnabled(), setMusicEnabled),
    h('label', 'menu-line', 'Music volume', volume, level),
    check('Sound effects and voices', soundEnabled(), setSoundEnabled),
    h('h3', '', icon('palantir'), 'Display'),
    h('label', 'menu-line', 'Panel size', size),
    h('label', 'menu-line', 'Map motion', movement),
    playbackOptions(),
  );
  const dialog = openModal('Menu', body, [{ label: 'Close', primary: true }], { glyph: 'menu' });
  dialog.root.classList.add('menu-window');
  close = () => dialog.close();
}
