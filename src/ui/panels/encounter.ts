import { ENCOUNTERS, SITES, dragonChance, dragonEligible, encounterReplyText, encounterTitle, guardianChance, responders, siteStakes, type SiteDef, type SiteOutcome } from '../../engine/encounters';
import { hexLabel } from '../../engine/hex';
import { dragonMood, featKey, featOf, type DragonMood, type FeatKind, type HintKind } from '../../engine/minigames';
import { ordersAllowed } from '../../engine/rules';
import type { Character, Encounter, GameState, Order } from '../../engine/types';
import { artUrl } from '../art';
import type { GameUi } from '../context';
import { icon, type IconName } from '../icons';
import { playGame, type Game } from '../minigames/arena';
import { glintGame, guardianGame, hintsFor, pairsGame, trailGame } from '../minigames/hints';
import { keepFeat } from '../minigames/launch';
import { openModal, toast } from '../modal';
import { button, h } from './dom';
import { characterPill } from './pillPicker';

/** What may happen at a site: shown as a set, never tied to a particular reply. */
const STAKES: Record<SiteOutcome, [string, string]> = {
  escape: ['\u{1F3C3}', 'escape'], nothing: ['\u2205', 'nothing'], injure: ['\u{1FA78}', 'wounds'], kill: ['\u2620', 'death'],
  combat: ['\u2694', 'a fight'], heal: ['\u271A', 'healing'], gold: ['\u{1FA99}', 'gold'], artifact: ['\u{1F48E}', 'an artifact'],
  locate: ['\u{1F9ED}', 'artifact sightings'], perceive: ['\u{1F441}', 'a far sight'], curse: ['\u{1F480}', 'a curse on a foe'],
  spell: ['\u2728', 'lore'], bonus: ['\u2B06', 'skill'], scout: ['\u{1F5FA}', 'scouting'], steal: ['\u{1F4B0}', 'theft'],
  stealitem: ['\u{1F5DD}', 'stolen relics'], spirits: ['\u{1F47B}', 'spirits'],
};
const stakePills = (site: SiteDef) => h('div', 'encounter-stakes', h('span', 'muted small', 'What may come of it:'),
  ...siteStakes(site).map((k) => h('span', 'stake-pill', STAKES[k][0] + ' ' + STAKES[k][1])));

/** One thing the party can do: a card to click. */
interface Reply { params: Order['params']; label: string; note?: string; glyph: IconName; group?: string; /** Ruled out by a hint. */ bad?: string }

/** The glyph that suits a site option, from its words. */
const VERBS: [RegExp, IconName][] = [
  [/flee|leave|run|escape|withdraw/i, 'boot'], [/attack|fight|challenge|kill|destroy|bash|slay|smash/i, 'swords'], [/say|name|tell|speak|story|ask|call|greet|invoke|allegiance|sing|answer/i, 'emissary'],
  [/take|steal|gold|treasure|offer|give|pay/i, 'gold'], [/enter|explore|open|climb|go |follow|cross/i, 'torch'], [/search|look|examine|watch|dig|investigate/i, 'eye'],
  [/swim|drink|heal|sleep|rest|sit|clear/i, 'heart'], [/rune|spell|magic|read/i, 'mage'], [/wait|hide|sneak/i, 'stealth'], [/bow|apolog|kneel|help/i, 'loyalty'],
];
const verbGlyph = (label: string): IconName => VERBS.find(([re]) => re.test(label))?.[1] ?? 'encounter';

/** What each part of the dragon gives away. Eyes and hoard are plain; claws and breath fit two moods. */
const SIGNS: { part: string; glyph: IconName; tell: Record<DragonMood, string> }[] = [
  { part: 'Its eyes', glyph: 'eye', tell: { proud: 'It is admiring its own reflection in a shield.', greedy: 'It is looking at your purse. Only at your purse.', sleepy: 'One eyelid is shut. The other is losing the fight.' } },
  { part: 'Its hoard', glyph: 'gold', tell: { proud: 'The gold is stacked to show off its best side.', greedy: 'It is counting coins, and starting again when it loses its place.', sleepy: 'The hoard has been pushed into the shape of a pillow.' } },
  { part: 'Its claws', glyph: 'swords', tell: { proud: 'The claws are polished and neatly crossed.', greedy: 'The claws are curled round something. Or just curled.', sleepy: 'The claws are curled round something. Or just curled.' } },
  { part: 'Its breath', glyph: 'torch', tell: { proud: 'Slow, deep and rather theatrical.', greedy: 'Quick little puffs. Something has its attention.', sleepy: 'Slow, deep and rather theatrical.' } },
];
const LOOKS = 2;
const bits = (n: number) => SIGNS.map((_, i) => i).filter((i) => n & (1 << i));

/** Same wrong answers every time the window opens. */
const byHash = (key: string) => (a: string, b: string): number => {
  const f = (s: string) => { let n = 5381; for (const c of key + s) n = (Math.imul(n, 33) ^ c.charCodeAt(0)) >>> 0; return n; };
  return f(a) - f(b);
};
const HARM = new Set<string>(['kill', 'injure']);
const cap = (s: string) => s[0]!.toUpperCase() + s.slice(1);

/** Every reply open to `c`, with what the hints have ruled out. */
export function encounterReplies(state: GameState, event: Encounter, c: Character | undefined, rules: GameUi['rules']): Reply[] {
  const id = state.playerNationId, r = rules.encounters, out: Reply[] = [];
  const hints = (kind: HintKind) => hintsFor(featOf(state, featKey(kind, event.hex)) ?? 0, rules.minigames.hints);
  const sort = byHash(event.hex + event.index);
  switch (event.stage) {
    case 'trail':
      out.push({ params: { response: 'investigate' }, label: 'Follow the trail', note: 'Reveals the place next turn. Someone must stay in this hex.', glyph: 'boot' });
      break;
    case 'site': {
      const site = SITES[event.index]!, nation = state.nations[id]!, side = nation.committedAlliance ?? nation.alliance, n = hints('site');
      const omen = site.options.filter((o) => HARM.has(o[side === 'free' || side === 'dark' ? side : 'neutral'])).map((o) => o.label).sort(sort).slice(0, n);
      site.options.forEach((o, i) => out.push({ params: { response: 'choose', option: i }, label: cap(o.label), glyph: verbGlyph(o.label), ...(omen.includes(o.label) ? { bad: 'This ends badly' } : {}) }));
      if (site.word) {
        const wrong = site.word.choices.filter((w) => w !== site.word!.answer).sort(sort).slice(0, n);
        for (const w of [...site.word.choices].sort()) out.push({ params: { response: 'say', word: w }, label: `\u201c${w}\u201d`, glyph: 'emissary', group: 'Or say a word', ...(wrong.includes(w) ? { bad: 'Not this word' } : {}) });
      }
      break;
    }
    case 'riddle': {
      const riddle = ENCOUNTERS.riddles[event.index]!, right = new Set(riddle.answers.map((a) => a.toLowerCase()));
      const wrong = riddle.choices.filter((w) => !right.has(w.toLowerCase())).sort(sort).slice(0, hints('riddle'));
      for (const w of [...riddle.choices].sort()) out.push({ params: { response: 'answer', answer: w }, label: cap(w), glyph: 'book', ...(wrong.includes(w) ? { bad: 'Not the answer' } : {}) });
      break;
    }
    case 'guardian':
      out.push({ params: { response: 'fight' }, label: 'Face the spirit', note: `${c ? guardianChance(c, rules, state) : 0}% to drive it off. Failure costs up to ${r.injury} health.`, glyph: 'swords' });
      break;
    case 'dragon': {
      const army = Object.values(state.armies).some((a) => a.nationId === id && !a.dragon);
      const odds = (what: 'recruit' | 'offer' | 'fight') => (c ? dragonChance(state, c, event, what, rules, false) : 0);
      if (army && dragonEligible(state, id, event.index)) {
        out.push({ params: { response: 'recruit' }, label: 'Bow and flatter it', note: `${odds('recruit')}% or better: it flies with your army for ${r.dragonTurns} turns`, glyph: 'loyalty' });
        if (state.nations[id]!.gold >= r.dragonOfferGold) out.push({ params: { response: 'offer' }, label: `Offer ${r.dragonOfferGold.toLocaleString('en-US')} gold`, note: `${odds('offer')}% or better: it flies with your army for ${r.dragonTurns} turns`, glyph: 'gold' });
      }
      out.push({ params: { response: 'fight' }, label: 'Fight for its treasure', note: `${odds('fight')}% or better to win ${(r.treasure * 4).toLocaleString('en-US')} gold. Failure costs up to ${r.injury} health.`, glyph: 'swords' });
      break;
    }
  }
  out.push({ params: { response: 'flee' }, label: 'Withdraw', note: 'Leave it be.', glyph: 'close' });
  return out;
}

export function showEncounter(ui: GameUi, refresh: () => void): void {
  const { state, rules } = ui;
  const id = state.playerNationId;
  const event = state.encounters?.[id];
  if (!event) return;
  const options = responders(state, id, event);
  const who = { value: options.some((c) => c.id === event.characterId) ? event.characterId : options[0]?.id ?? '' };
  const army = h('select', 'input');
  for (const a of Object.values(state.armies)) if (a.nationId === id && !a.dragon) army.append(new Option(a.name, a.id));
  if (event.armyId) army.value = event.armyId;

  let picked: Order['params'] | null = null;
  const set = state.pendingOrders.find((o) => o.code === 'respond_encounter');
  if (set) {
    const { armyId, ...rest } = set.params;
    picked = rest;
    if (armyId) army.value = String(armyId);
    who.value = set.characterId;
  }
  const same = (a: Order['params'], b: Order['params'] | null) => !!b && ['response', 'option', 'word', 'answer'].every((k) => String(a[k] ?? '') === String(b[k] ?? ''));

  const site = event.stage === 'site' ? SITES[event.index]! : null, name = encounterTitle(event);
  const picture = site ? site.art : event.stage === 'riddle' ? 'hoodedfigure' : event.stage === 'guardian' ? 'barrowwight'
    : event.stage === 'dragon' ? (['Scatha', 'Lamthanc'].includes(name) ? name.toLowerCase() : 'smaugathome') : 'thelonelywanderer';
  const story = site ? site.story : event.stage === 'riddle' ? ENCOUNTERS.riddles[event.index]!.clue
    : event.stage === 'trail' ? 'Fresh footprints lead off the road.'
    : event.stage === 'guardian' ? 'A restless spirit coils around a hidden hoard. Drive it off to claim the artifact.'
    : dragonEligible(state, id, event.index)
      ? (army.length ? `${name} could fly with your army (+${rules.encounters.dragonStrength.toLocaleString('en-US')} battle strength).` : `${name} would need an army without a dragon to fly with.`)
      : `${name} will not serve your allegiance in this campaign.`;
  const image = h('img', 'encounter-image');
  image.alt = name;
  image.src = artUrl('events', picture);
  const party = h('div', 'encounter-party'), hint = h('div', 'encounter-hint'), chosen = h('p', 'encounter-chosen'), list = h('div', 'encounter-replies'), note = h('p', 'warn');
  const armyField = h('label', 'field', 'Army for the dragon', army);

  /** The game that helps with this encounter. */
  const help = (): { kind: HintKind | FeatKind; who: string; label: string; game: () => Game } | null => {
    const most = rules.minigames.hints, c = state.characters[who.value];
    switch (event.stage) {
      case 'riddle': return { kind: 'riddle', who: event.hex, label: 'Work the lock for a hint', game: () => pairsGame(most) };
      case 'site': return { kind: 'site', who: event.hex, label: 'Look around for warning signs', game: () => glintGame(image.src, most) };
      case 'trail': return { kind: 'trail', who: event.hex, label: 'Follow the prints now', game: trailGame };
      case 'guardian': return c ? { kind: 'guardian', who: c.id, label: 'Test its guard', game: () => guardianGame(state, c, rules.minigames.guardian) } : null;
      default: return null;
    }
  };
  /** Has this character a slot for the reply (the one already set gives way)? */
  const free = (c: Character): boolean => ui.state.pendingOrders.filter((o) => o.characterId === c.id && o.code !== 'respond_encounter').length < ordersAllowed(ui.rules, c);
  const drawHint = () => {
    hint.replaceChildren();
    if (event.stage === 'dragon') {
      const key = featKey('signs', event.hex), seen = featOf(state, key) ?? 0, looked = bits(seen);
      hint.append(h('div', 'encounter-ask', `Read its mood. You can risk ${LOOKS} looks:`), h('div', 'encounter-signs', ...SIGNS.map((s, i) => {
        const on = looked.includes(i);
        const b = button(h('span', '', icon(s.glyph), h('b', '', s.part), on ? h('small', '', s.tell[dragonMood(event)]) : null), 'encounter-sign' + (on ? ' seen' : ''), () => { keepFeat(state, key, seen | (1 << i)); drawHint(); });
        b.disabled = on || looked.length >= LOOKS;
        return b;
      })), h('small', 'muted', `A reply that suits its mood does better (+${rules.minigames.dragon}%): flatter a proud dragon, pay a greedy one, attack a sleepy one.`));
      return;
    }
    const game = help();
    if (!game) return;
    const key = featKey(game.kind, game.who), score = featOf(state, key);
    if (score === undefined) {
      hint.append(button(h('span', '', icon('help'), h('b', '', game.label), h('small', '', 'A short game. Losing costs nothing.')), 'mg-tile-play', async () => {
        const got = await playGame(game.game(), `${state.scenarioId}|${state.rngState}|${key}`);
        if (got === null || ui.state !== state) return;
        keepFeat(state, key, got);
        draw();
        // Do not keep a reply the hint has just ruled out.
        if (encounterReplies(state, event, state.characters[who.value], rules).some((r) => r.bad && same(r.params, picked))) { picked = null; draw(); }
      }));
    } else if (event.stage === 'trail' && score > .6) {
      const end = SITES[event.index]!;
      hint.append(h('div', 'encounter-ask', 'The trail ends at: ', h('b', '', end.title)), h('p', 'small', end.story), stakePills(end));
    }
  };
  const draw = () => {
    party.replaceChildren(...options.map((c) => {
      const busy = !free(c), b = button(h('span', '', characterPill(state, c, id), busy ? h('small', 'warn', 'no free order slot') : null), 'encounter-reply' + (c.id === who.value ? ' on' : ''), () => { who.value = c.id; note.textContent = ''; draw(); });
      b.setAttribute('aria-pressed', String(c.id === who.value));
      b.dataset.who = c.id;
      return b;
    }));
    drawHint();
    list.replaceChildren();
    let group = '';
    for (const r of encounterReplies(state, event, state.characters[who.value], rules)) {
      if ((r.group ?? '') !== group && r.group) list.append(h('div', 'encounter-ask', r.group));
      group = r.group ?? '';
      const on = same(r.params, picked);
      const b = button(h('span', '', icon(r.glyph), h('span', '', h('b', '', r.label), r.bad || r.note ? h('small', '', r.bad ?? r.note) : null)), 'encounter-reply' + (on ? ' on' : '') + (r.bad ? ' bad' : '') + (r.group ? ' word' : ''), () => { picked = r.params; note.textContent = ''; draw(); });
      b.setAttribute('aria-pressed', String(on));
      b.dataset.reply = String(r.params.answer ?? r.params.word ?? r.params.option ?? r.params.response);
      list.append(b);
    }
    const withArmy = picked && (picked.response === 'recruit' || picked.response === 'offer') && army.value ? { ...picked, armyId: army.value } : picked;
    chosen.replaceChildren(...(withArmy ? ['Your order: ', h('b', '', encounterReplyText(state, event, withArmy, rules))] : ['Pick a reply; it becomes an order for this turn.']));
    armyField.hidden = !(army.length > 1 && (picked?.response === 'recruit' || picked?.response === 'offer'));
  };
  army.onchange = draw;
  draw();
  const content = h('div', 'encounter-card', h('div', 'encounter-top', image, h('div', '',
      h('p', event.stage === 'riddle' ? 'encounter-riddle' : '', story), site ? stakePills(site) : null, hint)),
    h('div', 'encounter-ask', 'Who answers? ', h('small', 'muted', options.length > 1 ? 'It takes one of their order slots.' : `Only ${options[0]?.name ?? 'nobody'} is in this hex and free to act. It takes one of their order slots.`)), party,
    h('div', 'encounter-ask', event.stage === 'riddle' ? 'Your answer:' : 'What do you do?'), list, armyField, chosen,
    h('small', 'muted', 'No reply means withdraw.'), note);
  openModal(name + ' - ' + hexLabel(event.hex), content, [
    { label: 'Close' },
    { label: 'Give this order', primary: true, onClick() {
      if (!picked || !who.value) { note.textContent = 'Choose what to do first.'; return false; }
      const params: Order['params'] = { ...picked };
      if (params.response === 'recruit' || params.response === 'offer') {
        if (!army.value) return false;
        params.armyId = army.value;
      }
      const ch = ui.state.characters[who.value]!;
      const rest = ui.state.pendingOrders.filter((o) => o.code !== 'respond_encounter');
      if (!free(ch)) {
        note.textContent = `${ch.name} has no free order slot: clear one of their orders first.`;
        return false;
      }
      ui.setPendingOrders([...rest, { characterId: ch.id, code: 'respond_encounter', params }]);
      toast(`${ch.name}: ${encounterReplyText(state, event, params, ui.rules)}. The outcome comes with the turn report.`, 'ok');
      refresh();
    } },
  ], { glyph: 'encounter', wide: true });
}
