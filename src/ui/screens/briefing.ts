
import { livingPlace } from '../pixelArt/livingPlace';
import { hexLabel } from '../../engine/hex';
import { RULES } from '../../engine/rules';
import type { GameState, IndividualVictoryCondition, VpKey } from '../../engine/types';
import { ALLIANCE_LABELS } from '../logic/nation';
import { VP_LABELS, victoryConditionShort, victoryConditionTexts, victoryRows } from '../logic/endgame';
import { ivcStatus } from '../../engine/ivc';
import { nationSide } from '../../engine/odds';
import { h } from '../panels/dom';
import { openModal } from '../modal';
import { ALLIANCE_ICON, icon, PC_SIZE_ICONS, TROOP_ICONS, type IconName } from '../icons';
import { scenarioLeader } from '../../engine/data';
import { PC_SIZES, RANK_KINDS, TROOP_TYPES } from '../../engine/types';
import { portrait } from '../panels/portraits';
import { rankChips, rankSymbol } from '../panels/widgets';
import { troopTitle } from '../logic/nation';
import { ivcGlyph, ivcLine } from '../panels/ivcLine';

import { nationStory } from '../logic/nationStory';
import { abilityCard } from '../panels/abilityCard';
import { artUrl, hostArt, nationArt } from '../art';
import './briefing.css';

const SIZE_NAMES: Record<string,string> = { camp:'Camps', village:'Villages', town:'Towns', major_town:'Major towns', city:'Cities' };
const RANK_NAMES: Record<string,string> = { command:'Commanders', agent:'Agents', emissary:'Emissaries', mage:'Mages' };

/** A victory condition as a tile: its glyph, the goal, and how it stands now. */
function goalTile(state: GameState, id: string, c: IndividualVictoryCondition): HTMLElement {
  const s = ivcStatus(state, id, c);
  return h('div', 'realm-tile goal ' + (s.met ? 'met' : 'unmet'),
    h('span', 'tile-glyph', icon(ivcGlyph(c))),
    h('span', 'tile-text', ivcLine(state, id, c)),
    h('span', 'goal-now', s.met ? '\u2713 ' : '', s.progress));
}

const VP_AREAS: Partial<Record<VpKey, [IconName, string]>> = {
  pcs: ['town', 'number, size, capital'],
  economy: ['gold', 'gold in the treasury'],
  military: ['army', 'troops in all armies'],
  characters: ['figure', 'sum of all their ranks'],
  artifacts: ['chest', 'artifacts carried'],
};

const ordinal = (n: number): string => n + (n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');

/** A slot: glyph and title; the explanation shows on hover. */
function tile(glyph: IconName, what: string, detail: string, now: string | null = null, cls = ''): HTMLElement {
  const el = h('div', 'realm-tile ' + cls,
    h('span', 'tile-glyph', icon(glyph)),
    h('span', 'tile-text', h('span', 'tile-what', what)),
    now ? h('span', 'goal-now', now) : null);
  if (detail) el.title = `${what}\n${detail[0]!.toUpperCase()}${detail.slice(1)}.`;
  return el;
}

/** The Victory points tab: how the war ends, what earns points each turn, what loses the campaign. */
function victorySheet(state: GameState, id: string): HTMLElement {
  const v = RULES.victory;
  const full = victoryConditionTexts(state);
  const head = (glyph: IconName, text: string, note: string) => h('h3', 'sheet-head', icon(glyph, 'sm'), h('span', '', text), h('small', '', note));
  const ways = victoryConditionShort(state).map((c, i) => {
    const el = tile(c.glyph, c.text, c.detail ?? '', null, c.glyph === 'skull' ? '' : 'span');
    el.title = [c.text, (full[i] ?? '') + '.', c.detail].filter(Boolean).join('\n');
    return el;
  });
  const areas = victoryRows(state, id, RULES).flatMap((r) => {
    const area = VP_AREAS[r.key];
    return area ? [tile(area[0], r.key === 'pcs' ? 'Settlements' : VP_LABELS[r.key], area[1], r.rank ? ordinal(r.rank) + ', ' + r.last + ' VP' : 'unranked')] : [];
  });
  const medals = v.rankPoints.slice(0, 3).map((p, i) => h('span', 'vp-medal m' + (i + 1), h('b', '', ordinal(i + 1)), String(p) + ' VP'));
  const last = v.rankPoints[v.rankPoints.length - 1] ?? 0;
  const scale = h('div', 'vp-scale', h('span', 'vp-scale-label', 'In each area:'), ...medals, h('span', 'vp-medal', h('b', '', 'Last'), last + ' VP'));
  scale.title = 'Points by place\nCounted afresh each turn, not added up. Equal nations share a place.';
  return h('div', 'nation-sheet',
    head('crown', 'How the war ends', 'Whichever comes first'),
    h('div', 'realm-tiles pair', ...ways),
    head('banner', 'Points every turn', 'Your place now'),
    h('div', 'realm-tiles pair', ...areas),
    scale,
    head('xp', 'Bonus at the end', 'See the Nation tab'),
    h('div', 'realm-tiles goals', tile('scroll', 'Your objectives', 'Each one that is met when the war ends', '+' + v.individual.points + ' VP each')),
    head('skull', 'How you lose', 'Any one of these'),
    h('div', 'realm-tiles pair',
      tile('command', 'No commander left', 'Your nation falls', null, 'loss'),
      tile('city', 'No major town or city', 'Your nation falls', null, 'loss'),
      tile('flag', 'No settlement and no army', 'Your nation is eliminated', null, 'loss'),
      nationSide(state, id) ? tile('shield', 'Your alliance collapses', `Under ${v.allianceCollapse.pcsPercent}% of settlements, or ${v.allianceCollapse.capitalsPercent}% of its capitals`, null, 'loss') : null));
}

/** Leader card plus what the realm holds: settlements by size, characters by class, troops by type. */
function realmSummary(state: GameState, id: string): HTMLElement {
  const pcs = Object.values(state.pcs).filter(p => p.nationId === id);
  const chars = Object.values(state.characters).filter(c => c.nationId === id && c.status === 'active');
  const armies = Object.values(state.armies).filter(x => x.nationId === id);
  const lead0 = scenarioLeader(state.scenarioId, id);
  const lead = (lead0 && state.characters[lead0.id]) ?? lead0 ?? chars.slice().sort((x, y) => (y.ranks.command + y.ranks.agent + y.ranks.emissary + y.ranks.mage) - (x.ranks.command + x.ranks.agent + x.ranks.emissary + x.ranks.mage))[0];
  const chip = (glyph: HTMLElement, n: number, tip: string) => { const el = h('span','rs-chip',glyph,h('b','',String(n))); el.title = tip; return el; };
  const row = (label: string, total: number, ...chips: HTMLElement[]) => h('div','rs-row',h('span','rs-label',h('b','',String(total)),' ',label),h('span','rs-chips',...chips));
  const sizes = PC_SIZES.map(z => [z, pcs.filter(p => p.size === z).length] as const).filter(([,n]) => n).reverse();
  const classes = RANK_KINDS.map(k => [k, chars.filter(c => c.ranks[k] > 0).length] as const).filter(([,n]) => n);
  const troops = TROOP_TYPES.map(t => [t, armies.reduce((sum, x) => sum + (x.troops[t]?.count ?? 0), 0)] as const).filter(([,n]) => n);
  const troopTotal = troops.reduce((sum, [,n]) => sum + n, 0);
  return h('div','realm-summary',
    lead ? h('div','rs-leader',portrait(lead,state.scenarioId,false),h('div','rs-leader-text',h('small','','Leader'),h('strong','',lead.name),rankChips(lead))) : null,
    h('div','rs-rows',
      row('Settlements', pcs.length, ...sizes.map(([z,n]) => chip(icon(PC_SIZE_ICONS[z],'sm'), n, SIZE_NAMES[z]!))),
      row('Characters', chars.length, ...classes.map(([k,n]) => chip(rankSymbol(k), n, RANK_NAMES[k] + ' (a character may hold several classes)'))),
      row(armies.length === 1 ? 'Army' : 'Armies', armies.length, ...troops.map(([t,n]) => chip(icon(TROOP_ICONS[t],'sm'), n, troopTitle(t)))),
      troopTotal ? h('div','rs-foot', troopTotal.toLocaleString() + ' troops under arms') : null));
}

/** The realm records: nation, objectives, how to win. Opens at a new campaign, and from the Menu. */
export function briefing(state: GameState, startTutorial?: () => void, onClose?: () => void) {
  const id = state.playerNationId, n = state.nations[id]!;
  const year = state.scenarioId.endsWith('1650') ? 1650 : 2950;
  const capital = Object.values(state.pcs).find(p => p.capital && p.nationId === id);
  const side = {
    free: 'Keep the realms of the West united. Defend their capitals and break the power of the Dark Servants.',
    dark: 'You serve the Shadow. Divide the Free People and take their strongholds before their armies can unite.',
    neutral: 'You stand apart from the two great alliances. Choose your friends carefully. Until you commit, neither side can win on your behalf.',
  }[n.alliance];
  const story = nationStory(state.scenarioId, id) ?? { lead: side, rest: '' };
  const hero = h('div','realm-view',
    h('div','realm-era','THIRD AGE   /   ' + year),
    h('div','realm-banner',
      h('h1','',n.name), h('span','realm-side',icon(ALLIANCE_ICON[n.alliance]),' ',ALLIANCE_LABELS[n.alliance])));
  if (capital) hero.prepend(livingPlace(nationArt(capital,state.scenarioId,state.hexes[capital.hex]?.terrain)));
  else hero.style.backgroundImage = 'url("' + artUrl('hosts',hostArt(state.scenarioId,id)) + '")';
  const left = h('aside','realm-cover',hero,
    h('div','realm-seat',capital ? capital.name + '  /  ' + hexLabel(capital.hex) : 'No capital'),
    realmSummary(state, id));
  const tabs = h('div','realm-tabs');
  const copy = h('article','realm-copy');
  const page = h('div','war-intro',left,h('section','realm-page',tabs,copy));
  page.style.setProperty('--livery',n.color);
  const title = (text:string) => h('h2','',text);
  const para = (text:string) => h('p','',text);
  const chapters = [
    {name:'Nation', content:()=>[
      h('div','nation-sheet',
        h('p','story-lead',story.lead),
        h('h3','sheet-head',icon('crown','sm'),h('span','','Your objectives'),h('small','',RULES.victory.individual.points + ' VP each if met at the end')),
        h('div','realm-tiles goals',...((n.ivcs ?? []).map(c => goalTile(state,id,c)))),
        h('h3','sheet-head',icon('xp','sm'),h('span','','Special abilities'),h('small','','Hover for the rule')),
        (n.abilities ?? []).length ? h('div','realm-tiles',...(n.abilities ?? []).map(x => abilityCard(x, state.scenarioId))) : h('p','','None.'),
        )]},
    {name:'Scenario', content:()=>[
      title(year === 1650 ? 'After the Great Plague' : 'The Shadow returns'),
      para(year === 1650 ? 'The plague has emptied towns from Gondor to Eriador. The watch on Mordor is failing. In the north, Angmar presses the surviving kingdoms of Arnor. In the south, Gondor must choose between its eastern frontier and its exposed coast.' :
        'Sauron has returned to Mordor. His servants search for the lost Ring. Gondor guards the passes in the east, while the riders of Rohan watch the Gap and the scattered heirs of Arnor keep the northern roads.'),
      title(ALLIANCE_LABELS[n.alliance]),para(side),
      ...(story.rest ? [title(n.name),para(story.lead + ' ' + story.rest)] : [])]},
    {name:'Victory points', content:()=>[victorySheet(state, id)]},
  ];
  for (const chapter of chapters) {
    const button = h('button','',chapter.name);
    button.onclick = () => {
      for (const tab of tabs.children) tab.setAttribute('aria-pressed',String(tab === button));
      copy.replaceChildren(...chapter.content());
      copy.scrollTop = 0;
    };
    tabs.append(button);
  }
  tabs.querySelector('button')!.click();
  const dialog = openModal('Realm records',page,[...(startTutorial?[{label:'?',onClick:()=>{setTimeout(startTutorial);}}]:[]),{label:'Start',primary:true}],{wide:true,onClose});
  dialog.root.classList.add('realm-dialog');
  // The tutorial button is a compact "?" (its name stays as tooltip and for screen readers).
  const tour=[...dialog.root.querySelectorAll<HTMLButtonElement>('.modal-foot button')].find(b=>b.textContent==='?');
  if(tour){ tour.title='Start tutorial'; tour.setAttribute('aria-label','Start tutorial'); tour.classList.add('tutorial-q'); }
  dialog.root.removeAttribute('aria-labelledby');
  dialog.root.setAttribute('aria-label',n.name + ' campaign briefing');
}
