import type { Character } from '../engine/types';
import { unitLook } from './map/sprites';
import { characterArt, femalePortrait } from './art';
import { duckMusic } from './music';
import { soundEnabled } from './sound';
import { hush, talk } from './panels/speaking';
import quoteData from './voiceQuotes.json';

export type Bank = 'human' | 'lady' | 'dunedain' | 'dwarf' | 'elf' | 'elfmaid' | 'elflord' | 'beorning'
  | 'wildman' | 'easterling' | 'southron' | 'orc' | 'nazgul' | 'saruman';

/** A people's short lines: public/voices/<bank>-<i>.mp3 says VOICE_LINES[bank][i]. */
export const VOICE_LINES = quoteData.lines as Record<Bank, readonly string[]>;

/** Named characters' own quotes (public/voices/q/<slug>.mp3), keyed by character name. */
export const VOICE_QUOTES = quoteData.quotes as Record<string, { voice: Bank; text: string }>;

export function quoteSlug(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

const elfLords = ['Elrond', 'Thranduil', 'Cirdan', 'Celeborn'];

export function voiceBank(c: Character, scenario: string): Bank {
  const quote = VOICE_QUOTES[c.name];
  if (quote) return quote.voice;
  const look = unitLook(c.nationId, scenario, c);
  if (look === 'shade') return 'nazgul';
  if (c.name === 'Saruman the White') return 'saruman';
  if (elfLords.includes(c.name)) return 'elflord';
  const late = scenario.endsWith('2950');
  const n = Number(c.nationId.slice(1));
  const elf = n === 9 || n === 10 || (late && n === 5) || look === 'elf';
  if (femalePortrait(c)) return elf ? 'elfmaid' : 'lady';
  if (elf) return 'elf';
  if (n === 8) return 'dwarf';
  if (n === 1) return 'beorning';
  if (late ? n === 4 : n === 4 || n === 5) return 'dunedain';
  if ((n >= 11 && n <= 20) || look === 'orc' || look === 'hero:Gothmog') return 'orc';
  if (n === 21 || (!late && n === 22)) return 'southron';
  if (n === 22 || n === 25) return 'easterling';
  if (n === 23 || (!late && n === 24)) return 'wildman';
  return 'human';
}

/** One channel per game. Let rapid roster navigation settle before speaking. */
export class SelectionVoice {
  private timer?: number;
  private current?: HTMLAudioElement;
  private last = new Map<Bank, number>();
  /** "turn|characterId" of quotes already spoken: a quote plays on the first selection each turn. */
  private quoted = new Set<string>();
  /** Called when a line starts playing, to show it on the map. */
  onLine?: (c: Character, text: string) => void;

  private speaker?: string;

  stop() {
    window.clearTimeout(this.timer);
    this.current?.pause();
    this.current = undefined;
    if (this.speaker) hush(this.speaker);
    this.speaker = undefined;
  }

  select(c: Character, scenario: string, turn: number) {
    this.stop();
    if (c.status === 'captive') return;
    const bank = voiceBank(c, scenario);
    this.timer = window.setTimeout(() => {
      if (document.hidden) return;
      let text: string, file: string;
      const quote = VOICE_QUOTES[c.name];
      const key = turn + '|' + c.id;
      if (quote && !this.quoted.has(key)) {
        this.quoted.add(key);
        text = quote.text;
        file = 'q/' + quoteSlug(c.name);
      } else {
        const count = VOICE_LINES[bank].length;
        const previous = this.last.get(bank);
        const line = previous === undefined ? Math.floor(Math.random() * count)
          : (previous + 1 + Math.floor(Math.random() * (count - 1))) % count;
        this.last.set(bank, line);
        text = VOICE_LINES[bank][line]!;
        file = bank + '-' + line;
      }
      // the bubble shows even with sound off or when the browser blocks playback
      this.onLine?.(c, text);
      // the portrait talks for as long as the line plays (or roughly as long as it would, when silent)
      const face = characterArt(c, scenario);
      this.speaker = face;
      talk(face, performance.now() + 300 + text.length * 45);
      if (!soundEnabled()) return;
      const clip = new Audio(import.meta.env.BASE_URL + 'voices/' + file + '.mp3');
      this.current = clip;
      clip.volume = .65;
      clip.addEventListener('loadedmetadata', () => {
        if (this.current === clip && Number.isFinite(clip.duration)) {
          talk(face, performance.now() + clip.duration * 1000);
          duckMusic(clip.duration + 0.2);
        }
      });
      clip.addEventListener('ended', () => { if (this.current === clip) hush(face); });
      // A browser may block playback until the first user gesture.
      void clip.play().catch(() => {});
    }, 140);
  }
}
