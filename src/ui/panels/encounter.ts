import { ENCOUNTERS, SITES, dragonEligible, encounterTitle, guardianChance, responders, siteStakes, type SiteOutcome } from '../../engine/encounters';
import { hexLabel } from '../../engine/hex';
import type { Encounter, Order } from '../../engine/types';
import { ordersAllowed } from '../../engine/rules';
import { artUrl } from '../art';
import type { GameUi } from '../context';
import { encounterScene } from './stories';
import { openModal } from '../modal';
import { h } from './dom';

/** What may happen at a site: shown as a set, never tied to a particular reply. */
const STAKES: Record<SiteOutcome, [string, string]> = {
  escape: ['\u{1F3C3}', 'escape'], nothing: ['\u2205', 'nothing'], injure: ['\u{1FA78}', 'wounds'], kill: ['\u2620', 'death'],
  combat: ['\u2694', 'a fight'], heal: ['\u271A', 'healing'], gold: ['\u{1FA99}', 'gold'], artifact: ['\u{1F48E}', 'an artifact'],
  locate: ['\u{1F9ED}', 'artifact sightings'], perceive: ['\u{1F441}', 'a far sight'], curse: ['\u{1F480}', 'a curse on a foe'],
  spell: ['\u2728', 'lore'], bonus: ['\u2B06', 'skill'], scout: ['\u{1F5FA}', 'scouting'], steal: ['\u{1F4B0}', 'theft'],
  stealitem: ['\u{1F5DD}', 'stolen relics'], spirits: ['\u{1F47B}', 'spirits'],
};

export function showEncounter(ui: GameUi, refresh: () => void): void {
  const { state, rules } = ui;
  const id = state.playerNationId;
  const event = state.encounters?.[id];
  if (!event) return;
  const options = responders(state, id, event);
  const who = h('select', 'input');
  for (const c of options) who.append(new Option(c.name, c.id));
  if (options.some(c => c.id === event.characterId)) who.value = event.characterId;

  const response = h('select', 'input');
  const add = (value: Encounter['response'], text: string) => response.append(new Option(text, value));
  const army = h('select', 'input');
  const answer = h('select', 'input');
  const choice = h('select', 'input');
  const word = h('select', 'input');
  const stakes = h('div', 'encounter-stakes');
  const description = h('p');
  let picture = 'thelonelywanderer';
  switch (event.stage) {
    case 'trail':
      description.textContent = 'Fresh footprints lead off the road. Investigate to reveal the site next turn. Leave someone in this hex to respond.';
      add('investigate', 'Investigate the trail');
      break;
    case 'site': {
      const site = SITES[event.index]!;
      description.textContent = site.story;
      picture = site.art;
      site.options.forEach((o, i) => choice.append(new Option(o.label[0]!.toUpperCase() + o.label.slice(1), String(i))));
      if (event.option !== undefined) choice.value = String(event.option);
      add('choose', 'Act');
      if (site.word) {
        for (const w of [...site.word.choices].sort()) word.append(new Option(w, w));
        if (event.word) word.value = event.word;
        add('say', 'Say a word');
      }
      stakes.append(h('span', 'muted small', 'What may come of it:'),
        ...siteStakes(site).map((k) => h('span', 'stake-pill', STAKES[k][0] + ' ' + STAKES[k][1])));
      break;
    }
    case 'riddle':
      description.textContent = ENCOUNTERS.riddles[event.index]!.clue;
      for (const w of [...((ENCOUNTERS.riddles[event.index] as { choices?: string[] }).choices ?? [])].sort()) answer.append(new Option(w, w));
      if (event.answer) answer.value = event.answer;
      add('answer', 'Answer for an artifact');
      picture = 'hoodedfigure';
      break;
    case 'guardian':
      description.textContent = 'A restless spirit coils around a hidden hoard. Drive it off to claim the artifact.';
      add('fight', 'Face the spirit');
      picture = 'barrowwight';
      break;
    case 'dragon': {
      const name = encounterTitle(event);
      picture = ['Scatha','Lamthanc'].includes(name) ? name.toLowerCase() : 'smaugathome';
      for (const a of Object.values(state.armies)) if (a.nationId === id && !a.dragon) army.append(new Option(a.name, a.id));
      if (event.armyId) army.value = event.armyId;
      if (army.length && dragonEligible(state, id, event.index)) {
        const r = rules.encounters;
        description.textContent = name + ' could fly with your army (+' + r.dragonStrength + ' battle strength) for ' + r.dragonTurns + ' turns.';
        add('recruit', 'Act meek (' + r.dragonMeekChance + '%)');
        if (state.nations[id]!.gold >= r.dragonOfferGold) add('offer', 'Offer ' + r.dragonOfferGold + ' gold (' + r.dragonOfferChance + '%)');
      } else description.textContent = name + (dragonEligible(state, id, event.index) ? ' needs an army without a dragon.' : ' will not serve your allegiance in this campaign.');
      add('fight', 'Fight for treasure');
      break;
    }
  }
  add('flee', 'Withdraw');
  const set = ui.state.pendingOrders.find((o) => o.code === 'respond_encounter');
  if (set) {
    response.value = String(set.params.response ?? '');
    if (set.params.option !== undefined) choice.value = String(set.params.option);
    if (set.params.word) word.value = String(set.params.word);
    if (set.params.answer) answer.value = String(set.params.answer);
    who.value = set.characterId;
  }
  const image = h('img', 'encounter-image');
  image.alt = '';
  image.src = artUrl('events', picture);
  const stage = h('div','encounter-stage');
  const fields = h('div', 'encounter-fields');
  const draw = () => {
    stage.replaceChildren(encounterScene(state,event.hex,state.characters[who.value],event.stage,encounterTitle(event)));
    fields.replaceChildren();
    if (response.value === 'answer') fields.append(h('label', 'field', 'Your answer', answer));
    if (response.value === 'choose') fields.append(h('label', 'field', 'What to do', choice));
    if (response.value === 'say') fields.append(h('label', 'field', 'The word', word));
    if (response.value === 'recruit' || response.value === 'offer') fields.append(h('label', 'field', 'Army', army));
    if (response.value === 'fight' && event.stage === 'guardian') {
      const c = state.characters[who.value];
      fields.append(h('p', '', (c ? guardianChance(c, rules) : 0) + '% chance to drive it off. Failure costs up to ' + rules.encounters.injury + ' health.'));
    } else if (response.value === 'fight' && event.stage === 'dragon') {
      const r = rules.encounters;
      const chance = Math.min(100, r.guardChance + (state.characters[who.value]?.ranks.command ?? 0));
      fields.append(h('p', '', chance + '% chance to win ' + r.treasure + ' gold. Failure costs up to ' + r.injury + ' health.'));
    }
  };
  response.onchange = who.onchange = draw;
  draw();
  const note = h('p', 'warn');
  const content = h('div', 'encounter-card', stage, h('details','',h('summary','','Encounter artwork'),image), description, stakes, h('label', 'field', 'Responder', who),
    h('label', 'field', 'Response', response), fields,
    h('small', 'muted', 'Sets an Investigate Encounter order for the responder (it uses one of their order slots). No reply means withdraw.'), note);
  openModal(encounterTitle(event) + ' - ' + hexLabel(event.hex), content, [
    { label: 'Close' },
    { label: 'Set response', primary: true, onClick() {
      if (!who.value || !response.value || ((response.value === 'recruit' || response.value === 'offer') && !army.value)) return false;
      if (response.value === 'answer' && !answer.value) return false;
      const params: Order['params'] = { response: response.value };
      if (response.value === 'answer') params.answer = answer.value;
      if (response.value === 'choose') params.option = Number(choice.value);
      if (response.value === 'say') params.word = word.value;
      if (response.value === 'recruit' || response.value === 'offer') params.armyId = army.value;
      const ch = ui.state.characters[who.value]!;
      const rest = ui.state.pendingOrders.filter((o) => o.code !== 'respond_encounter');
      if (rest.filter((o) => o.characterId === ch.id).length >= ordersAllowed(ui.rules, ch)) {
        note.textContent = `${ch.name} has no free order slot: clear one of their orders first.`;
        return false;
      }
      ui.setPendingOrders([...rest, { characterId: ch.id, code: 'respond_encounter', params }]);
      refresh();
    } },
  ]);
}
