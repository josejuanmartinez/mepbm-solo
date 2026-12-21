import type { ReportEntry } from '../../engine/types';

type Result = Partial<ReportEntry>;
export type Playback = 'cinematic' | 'standard' | 'fast';
export type Story = 'naval' | 'journey' | 'season' | 'encounter' | 'capture' | 'escape' | 'diplomacy' | 'spell' | 'theft' | 'infiltration'
  | 'kidnap' | 'execution' | 'influence' | 'recruit' | 'hero' | 'treasure' | 'construction' | 'trade' | 'scout' | 'training' | 'company';

export function storyOf(e: Result): Story | undefined {
  const d=e.data, code=e.orderCode ?? '';
  if (e.combat || d?.observed || e.category==='rumour') return;
  if (d?.naval) return 'naval';
  if (Array.isArray(d?.path) && d.path.length>1) return 'journey';
  if (d?.received && d.resource && e.category==='economy') return 'trade';
  if (d?.newSeason) return 'season';
  if (d?.sceneStage) return 'encounter';
  if (d?.pcFall) return 'capture';
  if (d?.escaped) return 'escape';
  if (d?.executed) return 'execution';
  if (d?.find==='artifact') return 'treasure';
  if (d?.commitment || d?.committed || d?.ransomDemand) return 'diplomacy';
  if (e.category==='diplomacy') return 'diplomacy';
  if (code==='respond_encounter' || !code) return;
  if (/^(create|join|leave|disband)_company$/.test(code) && e.success && Array.isArray(d?.companyIds)) return 'company';
  if (code==='assassinate' || code.startsWith('sabotage')) return 'infiltration';
  if (code==='kidnap') return 'kidnap';
  if (code==='execute_hostage') return 'execution';
  if (code==='rescue'||code==='release_hostage') return 'escape';
  if (code.startsWith('steal_')) return 'theft';
  if (/spell|magery|scrying|hiding_artifact/.test(code)) return 'spell';
  if (/^influence|threaten|rumours/.test(code)) return 'influence';
  if (/ransom|allegiance|relations/.test(code)) return 'diplomacy';
  if (code==='name_character'||code==='recruit_character') return 'hero';
  if (/^recruit$|create_army|equip_troops/.test(code)) return 'recruit';
  if (/find_artifact|pick_up_artifact/.test(code)) return 'treasure';
  if (/fortify|improve_pc|build_|create_camp/.test(code)) return 'construction';
  if (/market_|transport|nation_sell/.test(code)) return 'trade';
  if (/^scout|uncover_secrets|^guard$/.test(code)) return 'scout';
  if (/^train/.test(code)) return 'training';
  return;
}

export function autoStory(e:Result,mode:Playback) {
  const kind=storyOf(e);
  if (!kind || kind==='journey' || mode==='fast') return false;
  return mode==='cinematic' || ['season','encounter','capture','escape','execution','kidnap','hero'].includes(kind)
    || (kind==='treasure' && e.success!==false) || !!e.data?.commitment || e.orderCode==='assassinate';
}

const storageKey='mepbm.playback';

let mode:Playback='cinematic';
try {
  const saved = localStorage.getItem(storageKey);
  if (saved==='standard' || saved==='fast') mode=saved;
} catch { /* Session only */ }
export function playback() { return mode; }
export function setPlayback(value:Playback) {
  mode=value;
  try { localStorage.setItem(storageKey,mode); } catch { /* Keep the session preference. */ }
}
