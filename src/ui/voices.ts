import type { Character } from '../engine/types';
import { unitLook } from './map/sprites';
import { femalePortrait } from './art';
import { soundEnabled } from './sound';

type Bank = 'captain' | 'scout' | 'lady' | 'elf' | 'starlight' | 'dwarf' | 'orc' | 'shadow';

export function voiceBank(c: Character, scenario: string): Bank {
  const look = unitLook(c.nationId, scenario, c);
  if (look === 'shade') return 'shadow';
  const elf = ['n09','n10'].includes(c.nationId) || (scenario.endsWith('2950') && c.nationId === 'n05')
    || ['Elladan','Elrohir'].includes(c.name);
  if (femalePortrait(c)) return elf ? 'starlight' : 'lady';
  if (elf) return 'elf';
  if (c.nationId === 'n08') return 'dwarf';
  if (look === 'orc' || look === 'hero:Gothmog') return 'orc';
  if (look === 'ranger') return 'scout';
  return c.id.charCodeAt(c.id.length - 1) % 2 ? 'captain' : 'scout';
}

/** What each clip says (shown in a speech bubble while it plays). */
export const VOICE_LINES: Record<Bank, readonly string[]> = {
  captain: ['Yes?', 'I listen!', 'Your orders?', 'At your command!'],
  dwarf: ['Aye!', 'Speak up!', 'My axe is ready!', "Aye, I'm here!"],
  elf: ['I hear you!', 'Speak, friend!', 'I am here!', 'What do you see?'],
  lady: ['Yes?', 'I am ready!', 'What news?', 'You called?'],
  orc: ['What?', 'Give the word!', "I'm listening!", 'Who do we fight?'],
  scout: ['Ready!', 'What news?', "I'm listening!", 'Lead on!'],
  shadow: ['Speak!', 'I hear you!', 'Your will!', 'I wait your command!'],
  starlight: ['I listen!', 'Speak, friend!', 'I am here!', 'What news?'],
};

/** One channel per game. Let rapid roster navigation settle before speaking. */
export class SelectionVoice {
  private timer?: number;
  private current?: HTMLAudioElement;
  private last = new Map<Bank, number>();
  /** Called when a line starts playing, to show it on the map. */
  onLine?: (c: Character, text: string) => void;

  stop() {
    window.clearTimeout(this.timer);
    this.current?.pause();
    this.current = undefined;
  }

  select(c: Character, scenario: string) {
    this.stop();
    if (c.status === 'captive') return;
    const bank = voiceBank(c, scenario);
    this.timer = window.setTimeout(() => {
      if (document.hidden) return;
      const previous = this.last.get(bank);
      const line = previous === undefined ? Math.floor(Math.random()*4)
        : (previous + 1 + Math.floor(Math.random()*3)) % 4;
      this.last.set(bank, line);
      // the bubble shows even with sound off or when the browser blocks playback
      this.onLine?.(c, VOICE_LINES[bank][line]!);
      if (!soundEnabled()) return;
      const clip = new Audio(import.meta.env.BASE_URL + 'voices/' + bank + '-' + line + '.mp3');
      this.current = clip;
      clip.volume = .65;
      // A browser may block playback until the first user gesture.
      void clip.play().catch(() => {});
    }, 140);
  }
}
