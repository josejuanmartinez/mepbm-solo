import { willLeadCompany } from '../../engine/army';
/**
 * Letters to and from allies (DOM). The engine side is engine/ai/requests.ts.
 *  - openLetterAt / openLetterComposer: a widget pinned beside a hex (right-click a hex, or Write
 *    then pick one); the player writes to an ally ("march here", "move your company
 *    here", "join my company with an agent/emissary/mage/captain"); the answer arrives at once.
 *  - openAllyCall: an ally asks the player for help; one click sets the helper's orders.
 *  - openLetterBook: this turn's letters and replies.
 */
import { allyCalls, answerAnyone, answerLetter, lettersLeft, type AllyCall } from '../../engine/ai/requests';
import { hexLabel } from '../../engine/hex';
import { capitalOf, isPcSecret, nationName } from '../../engine/state';
import { nationSide } from '../../engine/odds';
import { ordersAllowed } from '../../engine/rules';
import { courtableNeutrals, courtLettersLeft, giftablePcs, previewCourt, sendCourt } from '../../engine/diplomacy';
import { RESOURCE_KINDS, type CourtOffer, type ResourceKind } from '../../engine/types';
import { ALLIANCE_ICON, PC_SIZE_ICONS, RESOURCE_ICONS } from '../icons';
const RESOURCE_TITLES: Record<ResourceKind, string> = { food: 'Food', timber: 'Timber', ore: 'Ore', mounts: 'Mounts', leather: 'Leather', rare: 'Mithril' };
import { COMPANY_CLASSES, LETTER_KINDS, type AllyLetter, type CompanyClass, type GameState, type HexId, type LetterKind, type NationId, type Order, type OrdersByNation, type RulesConfig } from '../../engine/types';
import { nationBadge } from '../heraldry';
import { icon, type IconName } from '../icons';
import type { MapView } from '../map';
import { courtScene } from './scenery';
import { neutralProgressChart } from './neutralChart';
import { openModal, toast } from '../modal';
import { speechBubble } from './speech';
import { button, h } from './dom';

export interface LetterHost {
  state: GameState;
  readonly rules: RulesConfig;
  readonly map: MapView;
  /** Allied nations and their planned orders this turn (letters already applied). */
  allies(): NationId[];
  allyOrders(): OrdersByNation;
  /** Recompute ally plans after a letter changed them. */
  lettersChanged(): void;
  setPendingOrders(orders: Order[]): void;
  /** Currently selected hex (default destination). */
  currentHex(): HexId | null;
}

const KIND_LABEL: Record<LetterKind, string> = {
  move_army: 'March an army to a place',
  move_company: 'Move your company to a place',
  join_company: 'Join my company with a character',
  send_gold: 'Send gold to our treasury',
  court: 'Gifts to win a neutral over',
  stop_theft: 'Stop stealing our gold',
  send_curse: 'Send your curses to a place',
  send_agent: 'Send your agents to a place',
  send_emissary: 'Send your emissaries to a settlement',
};
const KIND_SHORT: Record<LetterKind, string> = { move_army: 'March an army here', move_company: 'Bring your company here', join_company: 'Join my company', send_gold: 'Send us gold', send_curse: 'Send your curses here', send_agent: 'Send your agents here', send_emissary: 'Send your emissaries here', court: 'Court with gifts', stop_theft: 'Stop stealing' };
const KIND_GLYPH: Record<LetterKind, IconName> = { move_army: 'army', move_company: 'boot', join_company: 'figure', send_gold: 'gold', send_curse: 'skull', send_agent: 'agent', send_emissary: 'emissary', court: 'chest', stop_theft: 'fail' };
const CLASS_LABEL: Record<CompanyClass, string> = { agent: 'Agent', emissary: 'Emissary', mage: 'Mage', command: 'Captain' };

/** The player's company commanders (formed, or forming in this turn's orders). */
function myCommanders(state: GameState) {
  const me = state.playerNationId;
  return Object.values(state.characters).filter((c) => c.nationId === me && (c.status === 'active' || c.status === 'hidden') &&
    willLeadCompany(state,c));
}

/** "Write" without a place: pick the hex on the map, then open the letter beside it. */
/** Neutrals the player may court (only Free Peoples / Dark Servants players). */
function neutralsFor(state: GameState): NationId[] {
  return nationSide(state, state.playerNationId) ? courtableNeutrals(state) : [];
}

export function openLetterComposer(host: LetterHost): void {
  if (!host.allies().length && !neutralsFor(host.state).length) {
    toast('You have no allies to write to yet.', 'info');
    return;
  }
  void host.map.pickHex('Click the place your letter is about (Esc to cancel)').then((hex) => {
    if (hex) openLetterAt(host, hex);
  });
}

function placeName(state: GameState, hex: HexId): string {
  const pcId = state.hexes[hex]?.pcId;
  const pc = pcId ? state.pcs[pcId] : undefined;
  return pc ? `${pc.name} (${hexLabel(hex)})` : hexLabel(hex);
}

/** The settlement at `hex`, if we know of it. */
function placePc(host: LetterHost, hex: HexId) {
  const pc = host.state.pcs[host.state.hexes[hex]?.pcId ?? ''];
  return pc && !isPcSecret(host.state, pc, host.state.playerNationId) ? pc : undefined;
}

/** A letter's words with the face of whoever writes them. */
function voice(state: GameState, nationId: NationId, characterId: string | undefined, text: string): HTMLElement {
  const c = characterId ? state.characters[characterId] : undefined;
  const said = text.replace(/^[^:.]+: /, '');
  return speechBubble(state, nationId, said.charAt(0).toUpperCase() + said.slice(1), undefined, c?.nationId === nationId && c.status !== 'dead' ? c : undefined);
}

/** Heading of one part of the letter: To, Ask, Your letter. */
function step(n: number, title: string, ...more: (HTMLElement | null)[]): HTMLElement {
  return h('div', 'letter-step', h('span', 'letter-step-no', String(n)), h('span', '', title), ...more);
}

/** The letter widget, pinned beside `hex`: the hex is where the ally is asked to go. */
export function openLetterAt(host: LetterHost, hex: HexId): void {
  const { state, rules } = host;
  const allies = host.allies();
  const neutrals = neutralsFor(state);
  if (!allies.length && !neutrals.length) {
    toast('You have no allies to write to yet.', 'info');
    return;
  }
  const card = h('div', 'letter-card');
  card.tabIndex = -1;
  let close = (): void => {};
  const onKey = (e: KeyboardEvent): void => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  const closeBtn = button('\u00d7', 'letter-close', () => close(), 'Close');
  const head = h('div', 'letter-card-head', icon('quill', 'sm'), h('strong', '', placeName(state, hex)), closeBtn);

  const ANY = '*';
  /** An ally's id, or ANY: every ally reads it and whoever can help answers. */
  let to: string = allies.length ? ANY : neutrals[0]!;
  // The letter's hex: one of our (non-capital) PCs there becomes the default gift to a neutral.
  const herePc = state.hexes[hex]?.pcId;
  const offer: CourtOffer = { gold: 2000, resources: {}, ...(herePc && giftablePcs(state, state.playerNationId).includes(herePc) ? { pcId: herePc } : {}) };
  const anyLeft = (): boolean => allies.some((id) => lettersLeft(state, id, rules) > 0);
  let kind: LetterKind = 'move_army';
  const leaders = myCommanders(state).sort((x, y) => Number(y.hex === hex) - Number(x.hex === hex));
  let leaderId = leaders[0]?.id ?? '';
  let charClass: CompanyClass = 'agent';
  let amount = 5000;

  const body = h('div', 'letter-card-body');
  const render = (): void => {
    const toRow = h('div', 'letter-allies');
    const any = button(h('span', '', icon('letter', 'sm'), ' All my allies'), 'letter-ally letter-anyone' + (to === ANY ? ' on' : ''), () => { to = ANY; render(); }, 'Every ally reads it; whoever can help answers');
    any.disabled = !anyLeft();
    if (allies.length) toRow.append(any);
    for (const id of allies) {
      const n = state.nations[id]!;
      const left = lettersLeft(state, id, rules);
      const b = button(nationBadge(n.color, id, state.scenarioId), 'letter-ally' + (id === to ? ' on' : ''), () => { to = id; render(); },
        `${n.name}: ${left} letter${left === 1 ? '' : 's'} left this turn`);
      b.setAttribute('aria-label',n.name);
      b.disabled = left <= 0;
      toRow.append(b);
    }
    // Neutrals on a row of their own: a letter to them carries gifts, not a request.
    const neutralRow = h('div', 'letter-allies letter-neutrals');
    if (neutrals.length) {
      neutralRow.append(h('span', 'letter-sep', 'Neutrals'));
      for (const id of neutrals) {
        const n = state.nations[id]!;
        const left = courtLettersLeft(state, id, rules);
        const b = button(nationBadge(n.color, id, state.scenarioId), 'letter-ally neutral' + (id === to ? ' on' : ''), () => { to = id; render(); },
          `${n.name} (neutral): court them with gifts. ${left} letter${left === 1 ? '' : 's'} left this turn`);
        b.setAttribute('aria-label',n.name);
        b.disabled = left <= 0;
        neutralRow.append(b);
      }
      neutralRow.append(button(h('span', '', icon('scroll', 'sm'), ' Progress'), 'btn small letter-progress', () => {
        const chart = neutralProgressChart(state, rules);
        if (chart) openModal('Winning the neutrals', chart, [{ label: 'Close' }], { wide: true, glyph: 'emissary' });
      }, 'How close each neutral is to joining our side or the rival side, turn by turn'));
    }
    // Badges alone say little: the chosen reader is named, with the letters they still take this turn.
    const reading = to === ANY ? null : state.nations[to];
    const readerLeft = to === ANY ? 0 : neutrals.includes(to) ? courtLettersLeft(state, to, rules) : lettersLeft(state, to, rules);
    const toHead = step(1, 'To', reading ? h('b', 'letter-reader', reading.name) : null,
      reading ? h('small', '', `${readerLeft} letter${readerLeft === 1 ? '' : 's'} left`) : h('small', '', 'whoever can help answers'));
    const rows = neutrals.length ? [toHead, toRow, neutralRow] : [toHead, toRow];
    if (neutrals.includes(to)) {
      body.replaceChildren(...rows, courtPanel(host, to, offer, render, (l) => showReplyIn(body, host, l, render)));
      return;
    }
    const kinds = h('div', 'letter-kinds');
    const sided = nationSide(state, state.playerNationId) !== null;
    // The promise binds one nation, so it needs a named ally.
    if (kind === 'stop_theft' && (to === ANY || !sided)) kind = 'move_army';
    const hasPc = !!placePc(host, hex);
    for (const k of LETTER_KINDS) {
      if (k === 'stop_theft' && (to === ANY || !sided)) continue;
      if (k === 'send_emissary' && !hasPc) continue;
      if (k === 'court') continue; // neutrals only, picked by their badge
      if (k === 'send_gold' && !sided) continue; // only Free Peoples and Dark Servants pool their gold
      kinds.append(button(h('span', 'letter-kind', icon(KIND_GLYPH[k]), h('span', '', KIND_SHORT[k])), 'letter-kind-btn' + (k === kind ? ' on' : ''), () => { kind = k; render(); }));
    }
    const extra = h('div', 'letter-extra');
    if (kind === 'join_company') {
      if (!leaders.length) extra.append(h('p', 'muted small', 'You have no company commander. Give a character Create Company first.'));
      else {
        const leaderSel = h('select', '');
        for (const c of leaders) {
          const opt = h('option', '', `${c.name} (${hexLabel(c.hex)})`);
          opt.value = c.id;
          opt.selected = c.id === leaderId;
          leaderSel.append(opt);
        }
        leaderSel.onchange = () => { leaderId = leaderSel.value; render(); };
        const classSel = h('select', '');
        for (const k of COMPANY_CLASSES) {
          const opt = h('option', '', CLASS_LABEL[k]);
          opt.value = k;
          opt.selected = k === charClass;
          classSel.append(opt);
        }
        classSel.onchange = () => { charClass = classSel.value as CompanyClass; render(); };
        extra.append(h('label', 'letter-row', 'Send a ', classSel, ' to ', leaderSel));
      }
    }
    if (kind === 'send_gold') {
      const inp = h('input', '');
      inp.type = 'number';
      inp.min = '1000';
      inp.step = '1000';
      inp.value = String(amount);
      inp.onchange = () => { amount = Math.max(0, Math.floor(Number(inp.value) || 0)); render(); };
      const mine = state.nations[state.playerNationId];
      extra.append(h('label', 'letter-row', 'Gold: ', inp), h('p', 'muted small', `Our treasury: ${mine?.gold ?? 0}. Caravans keep a tenth.`));
    }
    const leader = state.characters[leaderId];
    const capital = capitalOf(state, state.playerNationId);
    const where = kind === 'join_company' ? leader?.hex : kind === 'send_gold' || kind === 'stop_theft' ? capital?.hex : hex;
    const toName = to === ANY ? 'all our allies' : nationName(state, to);
    const left = to === ANY ? (anyLeft() ? 1 : 0) : lettersLeft(state, to, rules);
    const preview = h('p', 'letter-preview',
      kind === 'move_army' ? `To ${toName}: we ask that one of your hosts march to ${placeName(state, hex)} this turn.`
        : kind === 'move_company' ? `To ${toName}: we ask that your company travel to ${placeName(state, hex)} this turn.`
          : kind === 'send_gold' ? `To ${toName}: our treasury runs thin. We ask ${amount} gold, sent by caravan to ${capital ? placeName(state, capital.hex) : 'our capital'}.`
          : kind === 'send_curse' ? `To ${toName}: enemies walk at ${placeName(state, hex)}. Send a mage to lay your curses on them.`
          : kind === 'send_agent' ? `To ${toName}: there is quiet work to be done at ${placeName(state, hex)}. Send us an agent.`
          : kind === 'send_emissary' ? `To ${toName}: the people of ${placeName(state, hex)} may yet be swayed. Send an emissary to them.`
          : kind === 'stop_theft' ? `To ${toName}: your agents have had their hands in our treasury. As sworn allies, we ask you to stop for ${rules.agent.steal.allyStopTurns} turns.`
          : leader ? `To ${toName}: ${leader.name} leads a company at ${placeName(state, leader.hex)}. Send us your best ${CLASS_LABEL[charClass].toLowerCase()} to join it.`
            : `To ${toName}: ...`);
    const send = button(h('span', '', icon('letter', 'sm'), ' Send'), 'btn primary letter-send', () => {
      if (left <= 0) return toast(`No more letters to ${toName} this turn.`, 'error');
      if (!where) return toast(kind === 'join_company' ? 'Choose a company commander first.' : 'You have no capital to write from.', 'error');
      const req = { kind, hex: where, ...(kind === 'join_company' && leader ? { leaderId: leader.id, charClass } : {}), ...(kind === 'send_gold' ? { amount } : {}) };
      const reply = to === ANY ? answerAnyone(state, host.allyOrders(), allies, req, rules) : answerLetter(state, host.allyOrders()[to] ?? [], { ...req, to }, rules);
      if (!reply) return toast('No more letters to anyone this turn.', 'error');
      (state.letters ??= []).push(reply);
      host.lettersChanged();
      showReplyIn(body, host, reply, render);
    });
    send.disabled = !where || left <= 0;
    body.replaceChildren(...rows, step(2, 'Ask them to'), kinds, extra, step(3, 'Your letter'), preview, h('div', 'letter-actions', h('span', 'muted small', 'Allies answer at once.'), send));
  };
  render();
  card.append(head, body);
  card.addEventListener('keydown', onKey);
  card.addEventListener('pointerdown', (e) => e.stopPropagation());
  const remove = host.map.anchorAt(hex, card);
  close = () => { remove(); };
  card.focus({ preventScroll: true });
}

/** Diplomacy panel for courting a neutral: gifts, and how convinced they are before/after. */
function courtPanel(host: LetterHost, to: NationId, offer: CourtOffer, again: () => void, done: (l: AllyLetter) => void): HTMLElement {
  const { state, rules } = host;
  const me = state.nations[state.playerNationId]!;
  const n = state.nations[to]!;
  const p = previewCourt(state, state.playerNationId, to, offer, rules);
  const num = (value: number, max: number, set: (v: number) => void): HTMLInputElement => {
    const inp = h('input', 'court-num');
    inp.type = 'number';
    inp.min = '0';
    inp.max = String(max);
    inp.value = String(value);
    inp.onchange = () => { set(Math.max(0, Math.min(max, Math.floor(Number(inp.value) || 0)))); again(); };
    return inp;
  };
  const freeGold = me.gold;
  const gifts = h('div', 'court-gifts',
    h('label', 'court-gift', icon('gold', 'sm'), num(offer.gold, freeGold, (v) => { offer.gold = v; }), h('small', 'muted', `/ ${freeGold}`)));
  for (const k of RESOURCE_KINDS as readonly ResourceKind[]) {
    const have = me.resources[k] ?? 0;
    if (!have) continue;
    const lab = h('label', 'court-gift', icon(RESOURCE_ICONS[k], 'sm'), num(offer.resources[k] ?? 0, have, (v) => { offer.resources[k] = v; }), h('small', 'muted', `/ ${have}`));
    lab.title = RESOURCE_TITLES[k];
    gifts.append(lab);
  }
  // A population center of ours (never the capital) can be part of the gift.
  const pcs = giftablePcs(state, state.playerNationId);
  if (offer.pcId && !pcs.includes(offer.pcId)) delete offer.pcId;
  const pcSel = h('select', 'court-pc');
  pcSel.append(new Option('No population center', ''));
  for (const id of pcs) {
    const pc = state.pcs[id]!;
    pcSel.append(new Option(`${pc.name} (${pc.size.replace('_', ' ')}, ${hexLabel(pc.hex)}) \u2248 ${rules.letters.court.pcValueBySize[pc.size]} gold`, id));
  }
  pcSel.value = offer.pcId ?? '';
  pcSel.onchange = () => { if (pcSel.value) offer.pcId = pcSel.value; else delete offer.pcId; again(); };
  const pcRow = h('label', 'court-gift court-pc-row', icon(PC_SIZE_ICONS.town, 'sm'), pcSel);
  pcRow.title = 'Give them one of our population centers (not the capital)';
  if (pcs.length) gifts.append(pcRow);
  const side = p.side === 'dark' ? 'Dark Servants' : 'Free Peoples';
  const rivalSide = p.side === 'dark' ? 'Free Peoples' : 'Dark Servants';
  const bar = h('div', 'court-bar');
  const fill = h('div', 'court-fill');
  fill.style.width = `${p.before}%`;
  const gain = h('div', 'court-gain');
  gain.style.left = `${p.before}%`;
  gain.style.width = `${Math.max(0, p.after - p.before)}%`;
  const rival = h('div', 'court-rival');
  rival.style.left = `${p.rival}%`;
  rival.title = `${rivalSide}: ${p.rival}%`;
  bar.append(fill, gain, rival);
  const margin = rules.emissary.diplomacy.commitMargin;
  const meter = h('div', 'court-meter',
    h('div', 'court-meter-head', h('span', '', icon(ALLIANCE_ICON[p.side ?? 'free'], 'sm'), ` Won over to our side (${side})`), h('b', '', p.after > p.before ? `${p.before}% \u2192 ${p.after}%` : `${p.before}%`)),
    bar,
    h('div', 'court-rival-line', icon(ALLIANCE_ICON[p.side === 'dark' ? 'free' : 'dark'], 'sm'), h('span', '', `The rival ${rivalSide} are courting them too: ${p.rival}% (red mark).`)),
    h('div', 'muted small', `They join whichever side first reaches 100% while leading the other by ${margin} points.`));
  const send = button(h('span', '', icon('letter', 'sm'), ` Send gifts (${p.value} gold value)`), 'btn primary letter-send', () => {
    const l = sendCourt(state, to, offer, rules);
    (state.letters ??= []).push(l);
    host.lettersChanged();
    done(l);
  }, p.blocked || `+${p.gain} toward the ${side}`);
  send.disabled = !!p.blocked;
  return h('div', 'court-panel', courtScene(state,to,state.playerNationId),
    h('p', 'letter-preview', `To ${n.name}: in friendship, we send these gifts and ask that you stand with the ${side}.`),
    step(2, 'Your gifts'), gifts, step(3, 'What it changes'), meter,
    h('div', 'letter-actions', h('span', p.blocked ? 'neg small' : 'muted small', p.blocked || 'The gifts are handed over at once, whether or not they join.'), send));
}

/** The answer, shown inside the letter widget. */
function showReplyIn(body: HTMLElement, host: LetterHost, l: AllyLetter, again: () => void): void {
  const n = host.state.nations[l.to];
  body.replaceChildren(
    n ? courtScene(host.state, l.to, host.state.playerNationId, l.accepted) : document.createTextNode(''),
    h('div', `letter-reply ${l.accepted ? 'yes' : 'no'}`,
      h('div', 'letter-head', n ? nationBadge(n.color, n.id, host.state.scenarioId) : null, h('strong', '', nationName(host.state, l.to)),
        h('span', `letter-verdict ${l.accepted ? 'yes' : 'no'}`, l.kind === 'court' ? (l.accepted ? 'Gift accepted' : 'Refused') : l.accepted ? 'Agreed' : 'Declined')),
      voice(host.state, l.to, l.characterId, l.reply),
      l.kind === 'court' && l.accepted ? h('p', 'court-result', `Convinced: ${l.convinced ?? 0}%`) : null),
    h('div', 'letter-actions', button('Write another', 'btn', again)),
  );
}

/** The ally's answer, sealed in its colour. */
export function showReply(host: LetterHost, l: AllyLetter): void {
  const n = host.state.nations[l.to];
  const body = h('div', `letter-reply ${l.accepted ? 'yes' : 'no'}`,
    h('div', 'letter-head', n ? nationBadge(n.color, n.id, host.state.scenarioId) : null, h('strong', '', `Reply from ${nationName(host.state, l.to)}`),
      h('span', `letter-verdict ${l.accepted ? 'yes' : 'no'}`, l.kind === 'court' ? (l.accepted ? 'Gift accepted' : 'Refused') : l.accepted ? 'Agreed' : 'Declined')),
    voice(host.state, l.to, l.characterId, l.reply));
  if (n) body.prepend(courtScene(host.state,l.to,host.state.playerNationId,l.accepted));
  openModal('A letter arrives', body, [{ label: 'Close', primary: true }], { glyph: 'letter' });
  if (l.accepted && l.path && l.path.length) host.map.centerOn(l.path[l.path.length - 1]!);
}

/** This turn's letters and replies. */
export function openLetterBook(host: LetterHost): void {
  const list = (host.state.letters ?? []).filter((l) => l.turn === host.state.turn).reverse();
  const body = h('div', 'letter-book');
  if (!list.length) body.append(h('p', 'muted', 'No letters sent this turn.'));
  for (const l of list) {
    body.append(h('div', `letter-entry ${l.accepted ? 'yes' : 'no'}`,
      h('div', 'letter-head', h('strong', '', nationName(host.state, l.to)), h('span', '', ' - ' + KIND_LABEL[l.kind] + ' (' + hexLabel(l.hex) + ')'),
        h('span', `letter-verdict ${l.accepted ? 'yes' : 'no'}`, l.kind === 'court' ? (l.accepted ? 'Gift accepted' : 'Refused') : l.accepted ? 'Agreed' : 'Declined')),
      voice(host.state, l.to, l.characterId, l.reply)));
  }
  openModal('Letters to allies', body, [
    { label: 'Write a letter', primary: true, onClick: () => { setTimeout(() => openLetterComposer(host), 0); return true; } },
    { label: 'Close' },
  ], { glyph: 'letter' });
}

/** An ally's request of this turn: kept until the turn ends, so one put aside can still be answered. */
export interface CallEntry { call: AllyCall; declined: boolean }
export type CallLog = Map<string, CallEntry>;
export type CallStatus = 'open' | 'declined' | 'answered';

/** Adds this turn's requests to the log and brings those not yet answered up to date. */
export function trackCalls(host: LetterHost, log: CallLog): void {
  for (const call of allyCalls(host.state, host.allyOrders(), host.allies(), host.rules)) {
    const key = `${call.nationId}|${call.kind}|${call.allyCharacterId}`, seen = log.get(key);
    if (!seen) log.set(key, { call, declined: false });
    else if (callStatus(host.state, seen) !== 'answered') seen.call = call;
  }
}

/** Answered while the orders it asked for stand in our order sheet. */
export function callStatus(state: GameState, { call, declined }: CallEntry): CallStatus {
  const done = call.orders.every((o) => state.pendingOrders.some((p) => p.characterId === o.characterId && p.code === o.code
    && ['pcId', 'resource', 'destination'].every((k) => o.params[k] === undefined || p.params[k] === o.params[k])));
  return done ? 'answered' : declined ? 'declined' : 'open';
}

/** What an ally asks for, in a few words. */
export function callSummary(state: GameState, call: AllyCall): string {
  const p = call.orders.at(-1)?.params ?? {}, thing = p.resource === 'rare' ? 'mithril' : String(p.resource ?? '');
  switch (call.kind) {
    case 'aid': return `Asks for ${String(p.amount)} ${thing}`;
    case 'buyout': return `Buyout: buy ${String(p.amount)} ${thing} together`;
    case 'army': return `Asks ${state.characters[call.helperId]?.name ?? 'our army'} to march to ${hexLabel(call.hex)}`;
    case 'company': return `Asks ${state.characters[call.helperId]?.name ?? 'one of ours'} to join a company at ${hexLabel(call.hex)}`;
  }
}

/** An ally's call for help: answering replaces the helper's orders this turn. */
export function openAllyCall(host: LetterHost, call: AllyCall, onDone: (answered: boolean) => void): void {
  const { state } = host;
  const n = state.nations[call.nationId];
  const helper = state.characters[call.helperId];
  const adds = call.kind === 'buyout' || call.kind === 'aid';
  const body = h('div', 'letter-reply call',
    h('div', 'letter-head', n ? nationBadge(n.color, n.id, state.scenarioId) : null, h('strong', '', `${nationName(state, call.nationId)} asks for your help`)),
    voice(state, call.nationId, call.allyCharacterId, call.text),
    h('p', 'muted small', adds
      ? `Answering adds a ${call.kind === 'aid' ? 'Transport by Caravans' : 'Buy at Market'} order for ${helper?.name ?? 'your character'}.`
      : `Answering sets ${helper?.name ?? 'your character'}'s orders this turn: ${call.orders.map((o) => o.code.replace(/_/g, ' ')).join(', ')}.`));
  host.map.centerOn(call.hex);
  openModal(call.kind === 'buyout' ? 'A trade pact' : call.kind === 'aid' ? 'A plea for aid' : 'A call to arms', body, [
    { label: 'Later' },
    { label: 'Not this time', onClick: () => { onDone(false); return true; } },
    {
      label: call.kind === 'buyout' ? 'We buy' : call.kind === 'aid' ? 'We send it' : 'We come', primary: true, onClick: () => {
        const taken = state.pendingOrders.filter((o) => o.characterId === call.helperId).length;
        if (adds && helper && taken + call.orders.length > ordersAllowed(host.rules, helper)) {
          toast(`${helper.name} has no free order slot. Clear one of their orders, then answer from Allied plans.`, 'error');
          return false;
        }
        host.setPendingOrders(adds ? [...state.pendingOrders, ...call.orders] : [...state.pendingOrders.filter((o) => o.characterId !== call.helperId), ...call.orders]);
        toast(`${helper?.name ?? 'Your character'} answers the call of ${nationName(state, call.nationId)}.`, 'ok');
        onDone(true);
        return true;
      },
    },
  ], { glyph: adds ? 'gold' : 'banner' });
}
