
import { livingPlace } from '../pixelArt/livingPlace';
import { hexLabel } from '../../engine/hex';
import { RULES } from '../../engine/rules';
import type { GameState } from '../../engine/types';
import { ALLIANCE_LABELS } from '../logic/nation';
import { victoryConditionTexts } from '../logic/endgame';
import { abilityText } from '../../engine/abilities';
import { ivcStatus } from '../../engine/ivc';
import { h } from '../panels/dom';
import { openModal } from '../modal';
import { abilityIcon, ALLIANCE_ICON, icon, PC_SIZE_ICONS, TROOP_ICONS } from '../icons';
import { scenarioLeader } from '../../engine/data';
import { PC_SIZES, RANK_KINDS, TROOP_TYPES } from '../../engine/types';
import { portrait } from '../panels/portraits';
import { rankChips, rankSymbol } from '../panels/widgets';
import { troopTitle } from '../logic/nation';
import { ivcLine } from '../panels/ivcLine';

import profiles from '../../../data/nation-profiles.json';
import { artUrl, hostArt, nationArt } from '../art';
import './briefing.css';

/** Two columns whose rows line up: row i holds left[i] and right[i]. */
function factsGrid(leftHead: HTMLElement, rightHead: HTMLElement, left: HTMLElement[], right: HTMLElement[]): HTMLElement {
  const grid = h('div','nation-facts',leftHead,rightHead);
  if (!left.length) left = [h('div','fact','None.')];
  if (!right.length) right = [h('div','fact','None.')];
  for (let i = 0; i < Math.max(left.length, right.length); i++) grid.append(left[i] ?? h('div','fact empty'), right[i] ?? h('div','fact empty'));
  return grid;
}

const SIZE_NAMES: Record<string,string> = { camp:'Camps', village:'Villages', town:'Towns', major_town:'Major towns', city:'Cities' };
const RANK_NAMES: Record<string,string> = { command:'Commanders', agent:'Agents', emissary:'Emissaries', mage:'Mages' };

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
  const story = (profiles[year] as Record<string,string>)[id] ?? side;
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
    {name:'Nation', content:()=>[title(n.name),
      h('div','nation-sheet',
        para(story),
        factsGrid(
          h('h3','','Victory conditions ',h('small','',RULES.victory.individual.points + ' VP each')),
          h('h3','','Abilities'),
          (n.ivcs ?? []).map(c => {
            const s = ivcStatus(state,id,c);
            const cell = h('div','fact ivc ' + (s.met ? 'met' : 'unmet'),h('span','ivc-mark',s.met ? '\u2713' : '\u00b7'),ivcLine(state,id,c));
            cell.title = s.progress;
            return cell;
          }),
          (n.abilities ?? []).map(x => h('div','fact ability',icon(abilityIcon(x)),h('span','',abilityText(x, state.scenarioId)))),
        ))]},
    {name:'Scenario', content:()=>[
      title(year === 1650 ? 'After the Great Plague' : 'The Shadow returns'),
      para(year === 1650 ? 'The plague has emptied towns from Gondor to Eriador. The watch on Mordor is failing. In the north, Angmar presses the surviving kingdoms of Arnor. In the south, Gondor must choose between its eastern frontier and its exposed coast.' :
        'Sauron has returned to Mordor. His servants search for the lost Ring. Gondor guards the passes in the east, while the riders of Rohan watch the Gap and the scattered heirs of Arnor keep the northern roads.'),
      title(ALLIANCE_LABELS[n.alliance]),para(side)]},
    {name:'Victory points', content:()=>[title('How to win'),
      ...victoryConditionTexts(state).map(t => para(t + '.')),
      para('Losing your last settlement and your last army ends your campaign. An alliance can collapse below 5% of owned settlements or 20% capital coverage.'),
      title('Earning victory points'),
      para('Victory points are recalculated every turn: every nation is ranked for settlements, wealth, military strength and characters, and 1st/2nd/3rd place earn ' + RULES.victory.rankPoints.slice(0, 3).join(' / ') + ' points in each (lower places earn less). Ties share rank. Follow the standings in Nation.')]},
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
  const dialog = openModal('Realm records',page,[...(startTutorial?[{label:'Start tutorial',onClick:()=>{setTimeout(startTutorial);}}]:[]),{label:'To the map',primary:true}],{wide:true,onClose});
  dialog.root.classList.add('realm-dialog');
  // The tutorial button is a compact "?" (its name stays as tooltip and for screen readers).
  const tour=[...dialog.root.querySelectorAll<HTMLButtonElement>('.modal-foot button')].find(b=>b.textContent==='Start tutorial');
  if(tour){ tour.textContent='?'; tour.title='Start tutorial'; tour.setAttribute('aria-label','Start tutorial'); tour.classList.add('tutorial-q'); }
  dialog.root.setAttribute('aria-label',n.name + ' campaign briefing');
}
