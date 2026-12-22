import type { ReportCategory, ReportEntry } from '../../engine/types';
import type { IconName } from '../icons';
import { TROOP_LABELS } from './nation';

const kinds: Record<ReportCategory, [string, IconName]> = {
  movement: ['Movement','boot'], combat: ['Combat','swords'], intel: ['Intelligence','eye'],
  economy: ['Economy','gold'], event: ['News','scroll'], order: ['Orders','quill'],
  diplomacy: ['Diplomacy','banner'], magic: ['Magic','mage'], rumour: ['Rumour','scroll'],
};

export type ResultSource = Pick<ReportEntry, 'text'> & Partial<ReportEntry>;

export function peopleSummary(e: ResultSource): string {
  const d = e.data;
  if (Array.isArray(d?.companyIds)) {
    const n = d.companyIds.length;
    if (e.orderCode === 'disband_company') return n + ' released';
    if (e.orderCode === 'leave_company') return (n - 1) + ' remaining';
    if (n === 1 && e.orderCode === 'create_company') return 'No companions joined';
    return n + ' in company';
  }
  if (Array.isArray(d?.spottedIds)) {
    const n = d.spottedIds.length;
    return n + (n === 1 ? ' character spotted' : ' characters spotted');
  }
  if (Array.isArray(d?.spottedArmies)) {
    const n = d.spottedArmies.length;
    if (!n) return 'No foreign armies spotted';
    return n + (n === 1 ? ' foreign army' : ' foreign armies') +
      (typeof d.estimatedTroops === 'number' ? ' / ~' + d.estimatedTroops + ' troops' : '');
  }
  return '';
}

/** Keep unfamiliar dispatches intact. Only split recognised engine message formats. */
export function resultLine(e: ResultSource, fallback?: string) {
  let [title, symbol] = kinds[e.category ?? 'event'];
  if (fallback) title = fallback;
  if (e.data?.encounter) { title = 'Encounter'; symbol = 'encounter'; }
  if (e.data?.duel) { title = 'Challenge'; symbol = 'challenge'; }
  if (e.data?.pcFall) { title = 'Settlement'; symbol = 'castle'; }
  let who = '', detail = e.text, cost = '', status = e.success === false ? 'Failed' : e.success ? 'Success' : '';
  if (e.data?.naval) { title = 'Naval battle'; symbol = 'anchor'; }
  if (e.data?.battle) title = 'Battle';
  if (e.data?.assault) title = 'Assault';
  if (e.data?.agentCaught) title = 'Agent caught';
  if (e.data?.sighting) title = 'Army sighted';
  if (e.data?.received) title = 'Delivery';
  if (e.data?.artifactsDropped) title = 'Artifacts left behind';
  if (typeof e.data?.won === 'boolean' && (e.data.battle || e.data.assault)) status = e.data.won ? 'Victory' : 'Defeat';
  if (e.data?.capitalLost) status = 'Capital lost';
  if (e.data?.insolvent) status = 'Shortfall';
  const order = /^([^:\n]+): (.+?) \u2014 (.+)$/s.exec(detail);
  if (order) {
    who = order[1]!;
    title = order[2]!.replace(/ failed$/i, '');
    detail = order[3]!;
  }
  const xp = /^(.+?) gains experience: (.+)/.exec(detail);
  if (xp) {
    who = xp[1]!; title = 'Experience'; symbol = 'xp'; detail = xp[2]!.replace(/^\w/, ch => ch.toUpperCase());
  }
  const heal = /^([^;]+?) is healed \((\d+) -> (\d+) health\)(.*)$/.exec(detail);
  if (heal) {
    const gain = Number(heal[3]) - Number(heal[2]);
    symbol = 'mage';
    const [spell, target] = heal[1]!.split(': ');
    if (target) title = spell!;
    const name = target ?? spell;
    detail = (name === who ? '' : name + ' / ') + 'Health ' + heal[2] + (gain ? ' -> ' + heal[3] : '') + heal[4];
    if (!gain && !detail.includes(';') && e.success !== false) status = 'No change';
  }
  const recruit = /^(\d+) (\w+) recruited at (.+?) into (.+) for ([\d,]+ gold[^.]*)\.(.*)$/s.exec(detail);
  if (recruit) {
    symbol = 'army';
    detail = '+' + recruit[1] + ' ' + recruit[2] + ' at ' + recruit[3] + ': ' + recruit[4] + recruit[6];
    cost = recruit[5]!;
  }
  if (/^Studied magic and gained \d+ mage ranks?\.$/.test(detail)) {
    symbol = 'scroll';
    const gain = detail.match(/\d+/)![0];
    detail = '+' + gain + (gain === '1' ? ' Mage rank' : ' Mage ranks');
  }
  if (detail.includes(' sets out toward ')) {
    symbol = 'boot';
    detail = detail.replace(' sets out toward ', ' \u2192 ').replace(' (see movement results).', '');
    if (e.success) status = 'Departed';
  }
  detail = detail.replace(/\b(heavyCav|lightCav|heavyInf|lightInf)\b/g, k => TROOP_LABELS[k as keyof typeof TROOP_LABELS].toLowerCase())
    .replace(/\bw\//g, 'with ').replace(/\b(\d+) -> (\d+)\b/g, '$1 \u2192 $2');
  detail = detail.replace(/(\d{4}) > (?=\d{4})/g, '$1 \u2192 ');
  const tone = ['Failed', 'Defeat', 'Capital lost', 'Shortfall'].includes(status) ? 'failure'
    : ['Success', 'Victory', 'Departed'].includes(status) ? 'success' : 'neutral';
  return { who, title, symbol, detail, cost, status, tone };
}
