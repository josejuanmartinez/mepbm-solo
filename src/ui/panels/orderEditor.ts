import { campNames, foundingRoom } from '../../engine/founding';
import { orderVignette } from './orderVignette';
import { layoutRect, layoutViewport } from '../fitScreen';
import type { OrderGuide } from './orderGuide';
import { repeating,repeatable,setRepeat } from '../logic/routines';
import { characterScene } from './scenery';
import { appendValues, glyphLine } from './resultLine';
import { appendAdvice } from './adviceText';
import { attachTip } from './hoverTip';
import { orderDetail } from '../logic/orderDetails';
import type { DestinationPreview } from '../map/MapView';
import { magicPills } from './magicPills';
import { familyOutcomes, type Outcome } from '../logic/outcomes';
import { armyPortrait, portrait } from './portraits';
/**
 * Order editor for the selected character: one card per order slot (2, or 3
 * for champions), an order picker grouped by category, parameter inputs
 * generated from the registry's param schema (map picking for hexes/paths,
 * dropdowns for entities), live validation and a movement route preview.
 */
import { armyFoodCapacity, commandedArmy, prospectiveArmy, willLeadCompany } from '../../engine/army';
import { nameCost, namedRanks, nameRankLimit } from '../../engine/orders/admin';
import { bestRecruit, hireCost, maxRecruit, recruitableAt, recruitCost } from '../../engine/orders/command';
import { withFee, pcProduction, pcUnderSiege, spendableGold, taxLoyaltyDelta } from '../../engine/economy';
import { darkBenefits } from '../../engine/balance';
import { buyCost, sellProceeds } from '../../engine/market';
import { availableStores, leftAfterSales } from '../../engine/stores';
import { knownArmySize } from '../../engine/intel';
import { capitalOf, pcAt, isArmyVisible, nationName } from '../../engine/state';
import { encounterReplyText, encounterTitle } from '../../engine/encounters';
import { showEncounter } from './encounter';
import { PHASES, RESOURCE_KINDS, resourceName } from '../../engine/types';
import { confirmDialog, toast } from '../modal';
import { families, familyByCode, confirmActions, type OrderFamily } from '../logic/orderFamilies';
import { anchored, transportsNeeded } from '../../engine/army';
import { attackArmyTargets } from '../../engine/orders/combat';
import { armyAllowance, evasionChance } from '../../engine/movement';
import { EDGE_NAMES, hexLabel } from '../../engine/hex';
import { ORDER_TYPE_LABELS, estimateOrder, orderTypeOf, spellCategory, validateOrder } from '../../engine/orders';
import { checkOrderSet, GROUP_ORDERS } from '../../engine/orders/validate';
import { effectiveRank, effectTargetParams, validateEffectTarget, type EffectTarget } from '../../engine/effects';
import { RANK_KINDS, type OrderEstimate } from '../../engine/types';
import type { Character, HexId, Order, OrderInfo, OrderParamSpec, OrderParamValue, Phase, PopulationCenter, RankKind, ResourceKind, RulesConfig, TroopType } from '../../engine/types';
import type { GameUi } from '../context';
import {
  canAct,
  characterOrders,
  cleanParams,
  extendPath,
  formatParamValue,
  isMovementOrder,
  type Candidate,
  isArmyMove,
  isLocalTarget,
  orderSlots,
  ordersForCharacter,
  paramCandidates,
  PHASE_CATEGORY,
  previewRoute,
  rivalCandidates,
  setCharacterOrder,
  sortCharacterOrders,
  goldTargets,
} from '../logic/orders';
import { orderedCampNames, orderName, priceFor, probeOrder, type Price } from '../logic/orderPicker';
import { autofill } from '../logic/counsel';
import { type KnownPc, knownPcAt, TERRAIN_LABELS } from '../map';
import { climateAt } from '../../engine/calendar';
import { appendFeatures } from './features';
import { pcOwnerTag, settlementHeading } from './hexInfo';
import { artUrl, hostArt } from '../art';
import { isWater, TROOP_TYPES } from '../../engine/types';
import { armySide, armyLine, TROOP_LABELS, troopTitle } from '../logic/nation';
import { type IconName, ALLIANCE_ICON, icon, PC_SIZE_ICONS, PHASE_ICONS, RESOURCE_ICONS, TROOP_ICONS } from '../icons';
import { button, h, hexLink } from './dom';
import { healthBar, rankChips, rankSymbol, RESOURCE_LABELS } from './widgets';
import { marketFactor } from '../../engine/abilities';
import { characterEffects, effectiveStealth, sumEffect } from '../../engine/effects';
import { duelValue } from '../../engine/combat';
import { armyRoster } from './armyRoster';
import { candidatePill, pillPicker, PILL_TYPES } from './pillPicker';

/** Phases whose orders belong to one skill: shown with that skill's emblem (as in the character widget). */
const ACTION_ICONS: Record<string, IconName> = {
  anchor_ships:'anchor', pick_up_ships:'anchor', build_ships:'anchor',
  steal_gold:'gold', sabotage_fortification:'burningEye', scout_pc:'tower', scout_area:'eye', recon_area:'eye',
  scout_character:'figure', guard:'shield', scout_hex:'eye', recruit:'helmet', train_troops:'swords',
  pick_up_food:'food', defend:'shield', create_army:'army', join_army:'army', influence_pc:'banner', influence_up:'banner', influence_down:'banner', improve_pc:'town',
  create_camp:'camp', fortify_pc:'fort', prentice_magery:'mage', cast_spell:'palantir', research_spell:'scroll',
};
/** Orders Autofill never picks by itself. */
const CHOICE_ONLY = new Set(['pass', 'refuse_challenges', 'guard_character']);
/** One glyph per order family for the compact order grid (the name shows on hover or focus). */
const FAMILY_ICONS: Record<string, IconName> = {
  'Manage Company':'company', 'Transfer Command':'command', 'Join Army':'banner',
  Attack:'swords', 'Refuse Challenges':'close', 'Guard Character':'shield', Pass:'hourglass', Defend:'shield', 'Conquer PC':'castle', 'Manage Troops':'army', 'Train Troops':'xp',
  'Upgrade Equipment':'helmet', 'Anchor Ships':'anchor', 'Pick Up Ships':'tCoastal', 'Build Ships':'ship',
  'Supply Army':'food', 'Challenge Character':'challenge',
  'Influence PC':'loyalty', 'Develop PC':'village', 'Manage Fortifications':'fort', 'Manage Bridge':'mounts',
  Trade:'gold', 'Transport by Caravans':'camel', 'Change Taxes':'taxes',
  Scout:'eye', 'Recon Area':'eye', 'Guard Location':'torch', Sabotage:'fail', Steal:'rare', 'Act Against Character':'blood', 'Rescue Hostage':'heart',
  'Change Relations':'flag', 'Propose Allegiance':'crown', 'Gather or Spread Intelligence':'scroll',
  'Recruit Character':'recruitChar', 'Retire Character':'skull',
  'Cast Spell':'mage', 'Study Magic':'book',
  'Find Artifact':'artifact', 'Use Artifact':'palantir', 'Manage Artifacts':'encounter', 'One Ring':'burningEye', 'Interact with Hostage':'chains',
};
/** A square order tile: the glyph, the name hidden but read aloud, and a hover/focus tip with the name and summary. */
function orderTile(glyph: IconName, name: string, cls: string, onClick: () => void, about: () => string): HTMLButtonElement {
  const tile = button(h('span', '', icon(glyph), h('span', 'qo-label', name)), cls + ' qo-tile', onClick);
  tile.setAttribute('aria-label', name);
  tile.removeAttribute('title');
  attachTip(tile, () => {
    const text = about();
    const d = text ? orderDetail(text) : null;
    const head = h('div', 'hover-tip-head', h('strong', '', name));
    if (d?.difficulty) head.append(h('span', 'oe-diff oe-diff-' + d.difficulty.toLowerCase().replace(' ', '-'), d.difficulty));
    return h('div', '', head, d?.lead ? h('div', 'hover-tip-body', d.lead) : text ? h('div', 'hover-tip-body', text) : '');
  });
  return tile;
}
const PHASE_RANK: Partial<Record<Phase, RankKind>> = { emissary: 'emissary', agent: 'agent', mage: 'mage', recruitment: 'command' };
const phaseSymbol = (phase: Phase, title?: string): HTMLElement => {
  const rank = PHASE_RANK[phase];
  if (!rank) return icon(PHASE_ICONS[phase], 'sm', title);
  const img = rankSymbol(rank, 'rank-symbol order-symbol');
  if (title) img.title = title;
  return img;
};

/** What leaving an optional parameter empty means, where "none / default" would be unclear. */
const EARLY_ORDER = 'Early order: it resolves before later orders.';
const LATER_ORDER = 'Later order: it resolves after earlier orders. Movement and scouting come late in the turn.';
function dayMark(name: 'dawn' | 'dusk', tip: string): HTMLElement {
  const el = h('span', 'order-day-mark ' + name, icon(name));
  el.title = tip;
  el.setAttribute('aria-label', tip);
  return el;
}
/** Dawn at the top, dusk at the bottom: what sits higher beside it resolves earlier in the turn. */
function timingBar(): HTMLElement {
  return h('div', 'order-day-bar', dayMark('dawn', EARLY_ORDER), h('span', 'order-day-line'), dayMark('dusk', LATER_ORDER));
}
function emptyLabel(code: string, param: string): string | undefined {
  if (code === 'train_troops' && param === 'troopType') return 'Whole Army';
  if (code === 'attack_army' && param === 'nationId') return 'All enemies at hex';
  if (param === 'tactic') return 'No change: Standard unless set before';
  return undefined;
}

const EDGE_ORDER = ['ne', 'e', 'se', 'sw', 'w', 'nw'];

/** A pointy-top hex with one side drawn thick and red (side order as engine/hex.ts: 0 = NE). */
function sideGlyph(side: string): HTMLElement {
  const k = EDGE_ORDER.indexOf(side);
  const pts = Array.from({ length: 6 }, (_, i) => [6 + 5 * Math.cos(Math.PI / 3 * i - Math.PI / 6), 6 + 5 * Math.sin(Math.PI / 3 * i - Math.PI / 6)] as const);
  const [a, b] = [pts[(k + 5) % 6]!, pts[k]!];
  const span = h('span', 'px-icon sm side-glyph');
  span.innerHTML = `<svg viewBox="0 0 12 12" aria-hidden="true"><polygon points="${pts.map((p) => p.map((n) => n.toFixed(2)).join(',')).join(' ')}" fill="#e9d6a8" stroke="#6b4a22" stroke-width="1"/>`
    + (k >= 0 ? `<line x1="${a[0].toFixed(2)}" y1="${a[1].toFixed(2)}" x2="${b[0].toFixed(2)}" y2="${b[1].toFixed(2)}" stroke="#c0392b" stroke-width="2.4" stroke-linecap="round"/>` : '') + '</svg>';
  return span;
}

/** Glyph maker for enum values that have one (troop types, hex sides), else null. */
function enumGlyph(values: readonly string[]): ((v: string) => HTMLElement) | null {
  if (values.length && values.every((v) => v in TROOP_ICONS)) return (v) => icon(TROOP_ICONS[v as keyof typeof TROOP_ICONS], 'sm');
  if (values.length && values.every((v) => EDGE_ORDER.includes(v))) return sideGlyph;
  return null;
}

/** One figure of the army's headline: glyph, value, what it is. */
const fact = (glyph: IconName, value: string, what: string, tone = '', tip = ''): HTMLElement => {
  const el = h('span', 'army-fact ' + tone, icon(glyph, 'sm'), h('b', '', value), what);
  if (tip) el.title = tip;
  return el;
};

export class OrderEditor {
  /** Show choices that cannot be used now (greyed out), e.g. spells still locked behind others. */
  private showAllChoices = false;
  /** Show unavailable orders in the dropdown (off by default). */
  private showUnavailable = false;
  private characterId: string | null = null;

  private readonly commands = h('nav', 'command-dock');
  private readonly forms = h('div', 'order-forms');
  /** Beside the slots: orders resolve in number order, so slot 1 happens earlier in the turn than slot 2. */
  private readonly dayBar = timingBar();
  private readonly ordersBody = h('div', 'orders-body', this.commands, h('div', 'order-day', this.dayBar, this.forms));

  constructor(
    private readonly el: HTMLElement,
    private readonly sidebar: HTMLElement,
    private readonly ui: GameUi,
    private readonly guide: OrderGuide,
    private readonly cycle: (direction: 'prevCharacter' | 'nextCharacter') => void,
  ) {}

  /** Switch character (cancels any pending map pick). */
  setCharacter(id: string | null): void {
    if (id !== this.characterId && this.ui.map.isPicking()) this.ui.map.cancelPick();
    if (id !== this.characterId) {
      this.ordersBody.scrollTop = 0;
      this.el.scrollTo(0, 0);
    }
    if (!id || !this.ui.state.characters[id] || !canAct(this.ui.state.characters[id])) this.guide.stop();
    this.characterId = id;
    this.render();
  }

  private locationPanel(c: Character, pc: KnownPc | null): HTMLElement {
    const { state } = this.ui;
    const viewer = state.playerNationId;
    const hex = state.hexes[c.hex]!;
    const inspect = button('Inspect hex', 'btn small inspect-location', () => this.ui.showHex(c.hex, true));
    const heading = h('header', 'panel-heading', icon('flag'), h('h3', '', pc ? 'PC' : 'Hex'),
      h('span', 'location-id', hexLabel(c.hex)), inspect);
    const body = h('div', 'location-body');
    const panel = h('section', 'location-panel', heading, body);
    const terrain = h('div', 'location-terrain', TERRAIN_LABELS[hex.terrain], ' / ', climateAt(state, hex).name);
    if (!pc) {
      body.append(terrain);
      if (hex.label) body.append(h('div', 'hex-region', hex.label));
      appendFeatures(body, hex,state.scenarioId);
      return panel;
    }
    const owner = pc.ownerKnown ? pcOwnerTag(state, pc.nationId) : 'Unknown owner';
    body.append(settlementHeading(state, pc, c.hex), h('div', 'location-owner', owner, terrain));
    const out = h('div', 'loc-summary');
    const chip = (...parts: (string | Node)[]) => out.append(h('span', 'loc-chip', ...parts));
    const live = hex.pcId ? state.pcs[hex.pcId] : undefined;
    const own = live && live.nationId === viewer && pc.live;
    const saved = state.intel[viewer]?.[hex.id]?.pc;
    const intel = saved && (!pc.live || (saved.id === live?.id && saved.nationId === live.nationId)) ? saved : undefined;
    const loyalty = own ? live.loyalty : intel?.surveyedTurn ? intel.loyalty : undefined;
    if (loyalty !== undefined) chip(icon('loyalty', 'sm'), 'Loyalty ' + loyalty);
    // Each good as <store> +<production> (foreign PCs: last surveyed production only).
    const income = own ? pcProduction(state, live, state.nations[viewer]!.taxRate, this.ui.rules) : undefined;
    const made = income?.resources ?? intel?.output?.resources;
    for (const k of RESOURCE_KINDS) {
      const n = own ? live.stores?.[k] ?? 0 : undefined;
      const p = made?.[k] ?? 0;
      if (!n && !p) continue;
      const c = h('span', 'loc-chip', icon(RESOURCE_ICONS[k], 'sm'), n !== undefined ? String(n) : '', p ? h('small', 'loc-prod', '+' + p) : '');
      c.title = `${k}: ${n !== undefined ? n + ' stored, ' : ''}+${p} produced per turn`;
      out.append(c);
    }
    if (income?.gold) {
      chip(icon('gold', 'sm'), h('small', 'loc-prod', '+' + income.gold));
      (out.lastElementChild as HTMLElement).title = `gold: ${income.gold - income.mined} from taxes${income.mined ? `, ${income.mined} from the mine` : ''}`;
    }
    if (pc.docks) chip(icon('anchor', 'sm'), pc.docks === 'port' ? 'Port' : 'Harbor');
    const site = Object.values(state.pcs).find((p) => p.hex === hex.id);
    if (site && this.ui.visible()[hex.id] && pcUnderSiege(state, site, this.ui.rules)) chip(icon('swords', 'sm'), 'Besieged');
    body.append(out);
    if (hex.label) body.append(h('div', 'hex-region', hex.label));
    appendFeatures(body, hex,state.scenarioId);
    return panel;
  }

  render(): void {
    const { state, rules } = this.ui;
    this.el.replaceChildren();
    this.sidebar.replaceChildren();
    this.commands.replaceChildren();
    this.commands.setAttribute('aria-label', 'Quick orders');
    this.forms.replaceChildren();
    const c = this.characterId ? state.characters[this.characterId] : undefined;
    if (!c || c.nationId !== state.playerNationId) {
      this.ui.map.setHighlight([]);
      this.ui.map.setGuardSides(null);
      return;
    }
    const army = commandedArmy(state, c);
    const hex = state.hexes[c.hex]!;
    const visible = this.ui.visible();
    const pc = knownPcAt({ state, viewer: state.playerNationId, visible }, hex);
    const prev = button('\u2190', 'btn cycle-prev', () => this.cycle('prevCharacter'), 'Previous character (Shift+Tab or Left)');
    const next = button('\u2192', 'btn cycle-next', () => this.cycle('nextCharacter'), 'Next character (Tab or Right)');
    prev.setAttribute('aria-label', 'Previous character');
    next.setAttribute('aria-label', 'Next character');
    const ranks = rankChips(c, state);
    const stealth = effectiveStealth(state, c);
    const chip = h('span', 'rank', icon('stealth', 'rank-symbol', 'Stealth'), String(c.stealth),
      stealth !== c.stealth ? h('b', 'rank-boost', ` (${stealth})`) : null);
    chip.title = `Stealth ${stealth} (base ${c.stealth}). Helps agent orders and hostage escapes. Reduces detection by scouts and settlements. Attempting an order raises your risk this turn.`;
    const challenge = c.challenge + sumEffect(characterEffects(state, c), 'challengeBonus');
    const swords = h('span', 'rank', icon('challenge', 'rank-symbol', 'Challenge'), String(c.challenge),
      challenge !== c.challenge ? h('b', 'rank-boost', ` (${challenge})`) : null);
    swords.title = `Challenge ${challenge} (base ${c.challenge}). Duel value ${Number(duelValue(state, c, rules).toFixed(2))} including combat artifacts, command, agent skill and health.`;
    ranks.append(h('span', 'profile-stats', chip, swords));
    const head = h(
        'div',
        'oe-head',
        h('div', 'cycle-portrait', portrait(c, state.scenarioId,true,state.playerNationId), healthBar(c.health)),
        characterScene(state, c, pc),
        h('div', 'oe-name', c.name, c.champion ? h('span', 'badge champion', 'Champion') : null, c.status !== 'active' ? h('span', 'badge', c.status) : null),
        h('div', 'oe-sub', ranks),
        this.attachmentLine(c),
        magicPills(state, c, this.ui.rules, c.nationId === state.playerNationId ? (id) => {
          // a free choice, no order needed
          c.weaponId = id;
          this.ui.setPendingOrders([...state.pendingOrders]);
        } : undefined),
    );
    const present = Object.values(state.armies).filter(a => a.hex === c.hex && a !== army && isArmyVisible(a, c.nationId, visible));
    const profile = h('section', 'character-profile',
      h('header', 'panel-heading', icon('figure'), h('h3', '', 'Character'), h('div', 'cycle-arrows', prev, Object.assign(h('kbd', 'cycle-key', 'TAB'), { title: 'Tab: next character\nShift+Tab: previous character' }), next)),
      h('div', 'profile-body', head));
    const forces = h('div', 'local-forces');
    if (army) {
      const painting = artUrl('hosts', hostArt(state.scenarioId, c.nationId));
      forces.style.setProperty('--host-painting', 'url("' + new URL(painting, document.baseURI).href + '")');
    }
    const forceTitle = army ? 'Army' : 'Armies at hex';
    const forcesPanel = h('section', 'forces-panel',
      h('header', 'panel-heading', icon('army'), h('h3', '', forceTitle)), forces);
    const ordersHead = h('header', 'panel-heading', icon('quill'), h('h3', '', 'Orders'));
    if (!state.gameOver) {
      const banner=h('div','active-officer',portrait(c,state.scenarioId,true,state.playerNationId),h('div','',h('small','','ISSUING ORDERS'),h('strong','',c.name)));
      banner.style.setProperty('--flag',state.nations[c.nationId]!.color);
      this.sidebar.append(banner,ordersHead,this.ordersBody);
    }
    this.el.append(profile);
    if (army || present.length) this.el.append(forcesPanel);
    this.el.append(this.locationPanel(c, pc));
    if (army) {
      const line = armyLine(state, army, rules);
      const starving = line.foodTurns !== null && line.foodTurns < 1;
      const facts = h('div','army-facts',
        fact('army', line.total.toLocaleString('en-US'), 'troops'),
        fact('boot', String(armyAllowance(state,army,[],false,rules)), 'MP', '', 'Movement points per turn'),
        fact('flag', String(army.morale), '', army.morale < 30 ? 'bad' : army.morale >= 60 ? 'good' : '', 'Morale'),
        fact('food', army.food.toLocaleString('en-US'), line.foodTurns === null ? '' : `${line.foodTurns} turn${line.foodTurns === 1 ? '' : 's'}`, starving ? 'bad' : '', 'Food carried, and how long it lasts'));
      const named = h('strong','',army.name);
      named.title = army.name;
      const panel = h('section', 'field-army',
        h('div','army-head', armyPortrait(state, army, visible), h('div','army-title',
          h('div','army-role', icon(ALLIANCE_ICON[armySide(state, army.nationId)], 'sm'), army.commanderId === c.id ? 'Commands' : 'Travels with', named),
          facts)),
        armyRoster(state, army, rules));
      const shore = anchored(state,army);
      if (army.navy) facts.append(fact('anchor', `${army.navy.warships} / ${army.navy.transports}`, 'ships', '', 'Warships / transports sailing with the army'));
      if (shore.warships || shore.transports) facts.append(fact('anchor', `${shore.warships} / ${shore.transports}`, 'anchored', '', 'Warships / transports anchored here'));
      if (army.navy || shore.transports) facts.append(fact('anchor', String(transportsNeeded(army,rules)), 'needed', '', 'Transports needed to carry the whole army'));
      if (army.dragon) facts.append(fact('swords', army.dragon.name, `to turn ${army.dragon.throughTurn}`, 'good', 'A dragon fights with this army'));
      // Travelling with someone else's army: the card leads to its commander.
      const leader = army.commanderId !== c.id && army.nationId === state.playerNationId ? state.characters[army.commanderId] : undefined;
      if (leader) {
        panel.classList.add('pickable');
        panel.title = `Select ${leader.name}, its commander`;
        panel.addEventListener('click', () => this.ui.selectCharacter(leader.id, true));
      }
      forces.append(panel);
    }
    for (const other of present) {
      const own = other.nationId === c.nationId;
      const cmd = state.characters[other.commanderId];
      const size = knownArmySize(state, c.nationId, other, rules);
      const count = size ? (size.exact ? '' : '~') + size.troops + (size.turn < state.turn ? ' (T' + size.turn + ')' : '') : '?';
      const source = own && cmd ? cmd.name : nationName(state, other.nationId);
      const label = h('span', 'host-caption', icon(ALLIANCE_ICON[armySide(state, other.nationId)], 'sm'),
        h('span', 'host-name', other.name), h('span', 'host-leader', source), icon('army', 'sm'), count);
      const row = own && cmd ? button(label, 'nearby-host', () => this.ui.selectCharacter(cmd.id, true))
        : h('div', 'nearby-host', label);
      row.title = other.name + ' / ' + source + ' / ' + (size ? count + ' troops' : 'Size unknown');
      forces.append(row);
    }
    if (state.gameOver) return;
    if (!canAct(c)) {
      this.forms.append(h('p', 'muted', `${c.name} is ${c.status} and cannot act.`));
      this.ui.map.setHighlight([]);
      this.ui.map.setGuardSides(null);
      return;
    }
    const slots = orderSlots(rules, c);
    const mine = characterOrders(state.pendingOrders, c.id);
    if (c.companyLeaderId) {
      const leader = state.characters[c.companyLeaderId];
      const members = Object.values(state.characters).filter(m => m.companyLeaderId === c.companyLeaderId && m.id !== c.companyLeaderId);
      head.append(h('div', 'company-note', 'Company of ' + leader?.name, h('div','', members.map(m => m.name).join(', '))));
    }
    ordersHead.append(h('span', 'slot-count', mine.length + '/' + slots + ' slots'));
    if(state.interruptedOrders?.[c.id]) {
      const warning=button('Repeat stopped - dismiss','repeat-stop',()=>{
        delete state.interruptedOrders?.[c.id];this.render();
      },state.interruptedOrders[c.id]!.join(', '));
      this.sidebar.insertBefore(warning,this.ordersBody);
    }
    this.renderQuickOrders(c, mine, ordersHead);
    for (let i = 0; i < Math.max(slots, mine.length); i++) this.forms.append(this.slotCard(c, i, mine[i] ?? null, mine, i >= slots));

    this.updatePreview(c);
    this.guide.update(c.id,this.forms);
  }

  // -------------------------------------------------------------------------

  private taxImpact(c: Character, rate: number) {
    const { state, rules } = this.ui;
    const nation = state.nations[c.nationId]!;
    const raw = taxLoyaltyDelta(rate, rules);
    const loyalty = raw < 0 && darkBenefits(state, c.nationId) ? Math.round(raw * rules.economy.balancedDarkTaxLoyaltyFactorPercent / 100) : raw;
    const pcs = Object.values(state.pcs).filter((p) => p.nationId === c.nationId);
    const income = (r: number) => pcs.reduce((sum, p) => sum + pcProduction(state, p, r, rules).gold, 0);
    const gold = income(rate) - income(nation.taxRate);
    const signed = (n: number) => (n > 0 ? '+' : n < 0 ? '\u2212' : '\u00b1') + Math.abs(n).toLocaleString();
    return { loyalty, gold, signed };
  }

  private renderQuickOrders(c: Character, mine: Order[], heading: HTMLElement): void {
    const { state, rules, registry } = this.ui;
    const bar = h('div', 'quick-orders qo-grid');
    // Use command as it will stand when movement resolves.
    // A commander disbanding the army this turn moves alone.
    const army = prospectiveArmy(state, c);
    const company = willLeadCompany(state,c);
    const move = army ? 'move_army' : company ? 'move_company' : 'move_character';
    const name = army ? 'Move Army' : company ? 'Move Company' : 'Move Character';
    const full = mine.length >= orderSlots(rules,c);
    const usedTypes = new Set(mine.map(o => orderTypeOf(state, registry, o)));
    // Orders are kept sorted by number, so find a movement order by code, not by slot.
    const slotOf = (code: string): number => characterOrders(this.ui.state.pendingOrders, c.id).findIndex(o => o.code === code);
    const issue = async (code: string, label: string, manual: boolean) => {
      const existing = characterOrders(this.ui.state.pendingOrders, c.id).find(o => isMovementOrder(o.code));
      if (existing && existing.code === 'force_march' && code === 'move_army') code = existing.code;
      const created = !existing || existing.code !== code;
      if (created) {
        const at = existing ? characterOrders(this.ui.state.pendingOrders, c.id).indexOf(existing) : mine.length;
        this.write(c, at, { characterId:c.id, code, params:{} });
      }
      if (manual) {
        await this.buildPath(c, code, 'path', []);
      } else {
        let prompt = label + ' | Choose destination | Esc cancels';
        while (this.characterId === c.id) {
          const hex = await this.ui.map.pickHex(prompt);
          if (!hex || this.characterId !== c.id) break;
          const error = this.update(c, slotOf(code), {destination:hex,path:undefined});
          if (!error) break;
          prompt = error + ' | Choose another destination';
        }
      }
      const now = characterOrders(this.ui.state.pendingOrders, c.id).find(o => o.code === code);
      if (created && now && !now.params.destination && !(Array.isArray(now.params.path) && now.params.path.length)) this.write(c, slotOf(code), null);
    };
    const current = mine.find(o => isMovementOrder(o.code));
    const reason = full && !current ? 'Clear an order slot first' :
      !army && isWater(state.hexes[c.hex]?.terrain) ? 'Cannot leave at sea' : '';
    // One Move tile: an army that can sail (navy or anchored transports) gets the sea route as extra choices.
    const canSail = !!army && (!!army.navy || anchored(state, army).transports > 0);
    const first = orderTile('boot', 'Move', 'quick-order move-first', () => {
      if (!army) return void issue(move, name, false);
      bar.replaceChildren(
        button('Destination','btn primary',()=>void issue(move, name, false),'Choose the quickest route'),
        button('Draw path','btn',()=>void issue(move, name, true),'Choose each step'),
        ...(canSail ? [
          button('Sail: destination','btn',()=>void issue('move_navy','Move Navy',false),'Move by sea with the fleet'),
          button('Sail: draw path','btn',()=>void issue('move_navy','Move Navy',true),'Choose each sea step'),
        ] : []),
        ...(attackArmyTargets({ state, rules }, army, '').length && !isWater(state.hexes[c.hex]?.terrain) ? [
          button('Flee if beaten','btn',()=>void issue('move_character','Flee',false),'The commander gets away alone, but only if the army is gone after the battle'),
        ] : []),
        button('Cancel','btn',()=>this.render()));
    }, () => reason || (current ? 'Change movement order. ' : '') + (registry.describe(move, state, rules) ?? '') +
      (canSail ? ' By sea: ' + (registry.describe('move_navy', state, rules) ?? 'sail with transports') : ''));
    if (reason) first.disabled=true;
    // Every order this character can give now, one button per family (no dropdown), listed in the order
    // they resolve: earliest at the top (dawn), latest at the bottom (dusk), under their phase.
    // A button fills the next free slot with the family's first playable form; the slot's form buttons switch it.
    const entries: { seq: number; phase: Phase; el: HTMLElement }[] = [];
    const moveInfo = registry.info(move, rules);
    entries.push({ seq: moveInfo?.sequence ?? Number.MAX_SAFE_INTEGER, phase: moveInfo?.phase ?? 'movement', el: first });
    const flush = () => {
      let phase: Phase | '' = '';
      let tiles: HTMLElement | null = null;
      const at = (x: Phase) => PHASES.indexOf(x);
      // Each phase is a small group (header + its tiles); groups sit side by side and wrap.
      for (const e of entries.sort((a, b) => at(a.phase) - at(b.phase) || a.seq - b.seq)) {
        if (e.phase !== phase || !tiles) {
          phase = e.phase;
          tiles = h('div', 'qo-tiles');
          bar.append(h('div', 'qo-group', h('div', 'quick-section', PHASE_CATEGORY[phase]), tiles));
        }
        tiles.append(e.el);
      }
      this.commands.append(h('div', 'order-day quick-day', timingBar(), bar));
    };
    const shortcuts = new Set<string>();
    const picks: { code: string; params: Order['params']; type: string }[] = [];
    if (full) return; // Both slots used: no order tiles until one is cleared (X).
    const pc = pcAt(state, c.hex);
    const playable = new Map(ordersForCharacter(c, registry, rules, true, state).flatMap(x => x.orders)
      .filter(o => !o.unavailable).map(o => [o.info.code, o.info] as const));
    for (const family of families) {
      if (family.modes.move_army || shortcuts.has(family.name)) continue;
      const codes = Object.keys(family.modes);
      // Raise influence at our own PC, lower it anywhere else.
      if (family.modes.influence_up && pc?.nationId !== c.nationId) codes.reverse();
      let pick: { code: string; info: OrderInfo; params: Order['params'] } | null = null;
      for (const code of codes) {
        const info = playable.get(code);
        // 990 must fill every slot, so it may be picked again.
        if (!info || (code !== 'one_ring' && mine.some(o => o.code === code))) continue;
        // Hire Army, Join Army, Create Company and Join Company exclude each other (engine GROUP_ORDERS).
        if (GROUP_ORDERS.includes(code) && mine.some(o => o.code !== code && GROUP_ORDERS.includes(o.code))) continue;
        if (info.type !== 'misc' && code !== 'cast_spell' && usedTypes.has(info.type)) continue;
        // Combat resolves before movement: with no hostile army in the hex now, Attack can only waste a slot.
        if (code === 'attack_army' && (!army || !attackArmyTargets({ state, rules }, army, '').length)) continue;
        const probe = probeOrder(this.candCtx(c,code),rules,registry,info,this.defaultParams(c,info),usedTypes);
        if (probe.reason) continue;
        pick = { code, info, params: probe.params };
        break;
      }
      if (!pick) continue;
      const { code, info, params } = pick;
      shortcuts.add(family.name);
      const rank = info.requiredRank?.kind ?? 'misc';
      const key = orderTile(FAMILY_ICONS[family.name] ?? ACTION_ICONS[code] ?? (rank === 'misc' ? 'quill' : rank), family.name, 'quick-order', () =>
        this.write(c,mine.length,{characterId:c.id,code,params}), () => registry.describe(code,state,rules) ?? info.description);
      key.dataset.skill = rank;
      key.dataset.family = family.name;
      entries.push({ seq: info.sequence, phase: info.phase, el: key });
      if (!CHOICE_ONLY.has(code)) picks.push({ code, params, type: orderTypeOf(state, registry, { code, params }) });
    }
    flush();
    this.renderReissue(c, heading);
    // Autofill: the adviser's advice first, then the shortcuts (never movement); never spends gold we cannot spare.
    const reasons=new Map<string,string>();
    const chosen = autofill(state, rules, registry, c.id, picks, Math.min(2, orderSlots(rules, c) - mine.length),reasons);
    if (chosen.length) {
      const explain = (order:Order) => orderName(registry.info(order.code,rules)!)+' - '+(reasons.get(order.code) ?? registry.describe(order.code,state,rules) ?? registry.info(order.code,rules)!.description);
      const names = chosen.map(explain).join('\n');
      const auto = button(h('span', '', icon('quill', 'sm'), ' Autofill'), 'btn small autofill', async () => {
        const fresh = autofill(this.ui.state, rules, registry, c.id, picks, Math.min(2, orderSlots(rules, c) - mine.length));
        const tax = fresh.find(p => p.code === 'set_tax');
        if (!tax && fresh.some(o=>['market_sell','nation_sell','market_buy','recruit'].includes(o.code))) {
          const preview=h('div','',...fresh.map(o=>h('p','',explain(o))));
          if (!await confirmDialog('Review spending and trade',preview,'Add orders','Cancel','gold') || !auto.isConnected) return;
        }
        if (tax) {
          const rate = Number(tax.params.rate);
          const current = this.ui.state.nations[c.nationId]!.taxRate;
          const { gold, loyalty, signed } = this.taxImpact(c, rate);
          const reason = rate > current ? 'Raise revenue to cover upkeep.' : 'Ease taxes to help settlement loyalty.';
          const preview = h('div', '',
            ...fresh.map(o=>h('p','',explain(o))),
            h('p', '', reason + ' National tax would change from ' + current + '% to ' + rate + '%.'),
            h('p', '', 'Estimated income change per turn: ' + signed(gold) + ' gold.'),
            h('p', '', 'Tax effect on each settlement at ' + rate + '%: ' + signed(loyalty) + ' loyalty per turn.'));
          if (!await confirmDialog('Review Autofill', preview, 'Add orders', 'Cancel', 'taxes') || !auto.isConnected) return;
        }
        this.ui.map.cancelPick();
        this.ui.setPendingOrders(sortCharacterOrders([...this.ui.state.pendingOrders, ...fresh], c.id, registry));
      }, 'Fill the empty slots with: ' + names);
      auto.setAttribute('aria-description', names);
      heading.append(auto);
    }
  }

  /** Give the character the orders of last turn again, as far as they still hold and slots are free. */
  private renderReissue(c: Character, heading: HTMLElement): void {
    const { state, rules, registry } = this.ui;
    const last = (state.lastOrders ?? []).filter((o) => o.characterId === c.id);
    if (!last.length) return;
    const label = (o: Order) => { const info = registry.info(o.code, rules); return info ? orderName(info) : o.code; };
    const again = button(h('span', '', '\u21bb'), 'btn small reissue', () => {
      let pending = [...this.ui.state.pendingOrders];
      const lost: string[] = [];
      let added = 0;
      for (const { why: _why, ...o } of last) {
        const order: Order = structuredClone(o), own = pending.filter((x) => x.characterId === c.id);
        const at = { ...state, pendingOrders: pending };
        const wrong = own.length >= orderSlots(rules, c) || validateOrder(at, c.nationId, order, { rules, registry }).length > 0 ||
          checkOrderSet(at, c.nationId, [...own, order], { rules, registry }).at(-1)!.errors.length > 0;
        if (wrong) lost.push(label(o)); else { pending = [...pending, order]; added++; }
      }
      if (lost.length) toast(`Not possible now: ${lost.join(', ')}.`, 'info');
      if (!added) return;
      this.ui.map.cancelPick();
      this.ui.setPendingOrders(sortCharacterOrders(pending, c.id, registry));
    }, 'Repeat last turn\'s orders\n' + last.map(label).join('\n'));
    again.setAttribute('aria-label', 'Repeat last turn\'s orders');
    heading.append(again);
  }

  /** Where the character travels: with an army or a company, and what that means for movement. */
  private attachmentLine(c: Character): HTMLElement | null {
    const { state } = this.ui;
    const army = c.armyId ? state.armies[c.armyId] : undefined;
    if (army) {
      const cmdr = state.characters[army.commanderId];
      // The explanation goes in the tooltip: the line must stay short beside spells and artifacts.
      const own = army.commanderId === c.id;
      const line = own
        ? h('div', 'oe-attached', icon('army', 'sm'), h('span', '', 'Commands ', h('b', '', army.name)))
        : h('div', 'oe-attached', icon('army', 'sm'), h('span', '', 'Travels with ', h('b', '', army.name), cmdr ? ` (${cmdr.name})` : ''));
      line.title = own ? 'The army marches only on its own movement orders.' : 'Moves with the army unless given Move Character or Leave Army.';
      return line;
    }
    const lead = c.companyLeaderId ? state.characters[c.companyLeaderId] : undefined;
    if (lead) return h('div', 'oe-attached', icon('figure', 'sm'), h('span', '', lead.id === c.id ? 'Leads a company: Move Company takes every member along.' : `In the company of ${lead.name}: moves with it unless given Leave Company.`));
    return null;
  }

  private estimateCache = new Map<string, OrderEstimate | null>();
  /** Odds and risk of an order as things stand, cached per turn. */
  private estimateOf(order: Order, mine: Order[]): OrderEstimate | null {
    const { state, rules, registry } = this.ui;
    const key = state.turn + '|' + JSON.stringify(order) + '|' + mine.length + '|' + JSON.stringify(state.feats ?? {});
    if (!this.estimateCache.has(key)) {
      if (this.estimateCache.size > 400) this.estimateCache.clear();
      this.estimateCache.set(key, estimateOrder(state, state.playerNationId, order, { rules, registry, siblings: mine, knownArmy: (a) => isArmyVisible(a, state.playerNationId, this.ui.visible()) }));
    }
    return this.estimateCache.get(key)!;
  }

  /** Skull when death is a real risk, blood drop for wounds (or a slight chance of death). */
  private riskBadge(order: Order, est: OrderEstimate | null, secondSpell = false): HTMLElement | null {
    const g = this.ui.rules.agent.guard;
    // A guard only fights if an enemy agent comes: show the odds of that fight going wrong.
    const guard = order.code === 'guard';
    const death = guard ? g.guardKillPercent : est?.death ?? 0;
    const wound = guard ? Math.round(((100 - g.guardKillPercent) * g.guardInjurePercent) / 100) : est?.wound ?? 0;
    const capture = guard ? 0 : est?.capture ?? 0;
    if (death + wound + capture <= 0 && !secondSpell) return null;
    const el = h('span', 'oe-risk');
    if (secondSpell) {
      // The second spell of a turn always costs the caster health.
      const [lo, hi] = this.ui.rules.magic.secondSpellHealth;
      const p = h('span', 'oo-pill loss risk', icon('blood', 'sm'), h('b', '', `\u2212${lo}\u2013${hi}`));
      p.title = `Second spell this turn: the caster loses ${lo}-${hi} health`;
      el.append(p);
    }
    const pill = (name: 'skull' | 'chains' | 'blood', pct: number, what: string) => {
      if (pct <= 0) return;
      const p = h('span', 'oo-pill loss risk', icon(name, 'sm'), h('b', '', pct + '%'));
      p.title = what + ': ' + pct + '%';
      el.append(p);
    };
    pill('skull', death, 'Killed');
    pill('chains', capture, 'Taken captive');
    pill('blood', wound, 'Wounded');
    el.title = guard ? 'Risk if an enemy agent comes' : 'Risk to the character';
    return el;
  }

  private slotCard(c: Character, slot: number, order: Order | null, mine: Order[], extra: boolean): HTMLElement {
    const { state, rules, registry } = this.ui;
    const card = h('div', `oe-slot${order ? '' : ' empty'}${extra ? ' extra' : ''}`);
    const current = order && registry.info(order.code, rules);
    const family = order && familyByCode.get(order.code);
    const used = mine.filter((_, i) => i !== slot);
    // Availability belongs to each underlying order, including its type and slot limits.
    const options = () => {
      // The choice replaces this slot's order, so what that order sells or spends is free again.
      const without = order ? { ...state, pendingOrders: state.pendingOrders.filter((o) => o !== order) } : state;
      const byCode = new Map(ordersForCharacter(c,registry,rules,true,state)
        .flatMap(g => g.orders).map(o => [o.info.code,o]));
      return (group: OrderFamily) => Object.keys(group.modes).flatMap(code => {
        const entry = byCode.get(code);
        if (!entry) return [];
        const { info, unavailable } = entry;
        const duplicate = !registry.get(code)?.allowDuplicate && used.some(o =>
          o.code === code || (isArmyMove(o.code) && isArmyMove(code)));
        const clash = info.type !== 'misc' && used.find(o => orderTypeOf(state, registry, o) === info.type);
        const reason = unavailable || (duplicate ? 'Already ordered in another slot' : undefined) ||
          (clash ? 'Only one ' + ORDER_TYPE_LABELS[info.type] + ' order per turn (' + orderName(registry.info(clash.code,rules)!) + ' is set)' : undefined);
        const defaults = this.defaultParams(c,info,without);
        const probe = reason ? { params: defaults, reason } : probeOrder({ ...this.candCtx(c,code), state: without },rules,registry,info,defaults,new Set(used.map(o => orderTypeOf(state,registry,o))));
        return [{ info, code, ...probe }];
      });
    };
    const select = button(h('span', 'order-label', family?.name ?? (current ? orderName(current) : order?.code ?? 'Choose order')), 'input oe-select', () => {
      if (menu.matches(':popover-open')) return menu.hidePopover();
      const bounds = layoutRect(select), view = layoutViewport();
      const width = Math.min(390, view.width - 16);
      menu.style.width = width + 'px';
      menu.style.left = Math.max(8, Math.min(bounds.right - width, view.width - width - 8)) + 'px';
      menu.style.top = Math.max(8, Math.min(bounds.bottom + 3, view.height - Math.min(550, view.height - 16) - 8)) + 'px';
      menu.replaceChildren();
      const list = h('div', 'order-list');
      const hint = h('div', 'order-hint');
      hint.setAttribute('aria-live', 'polite');
      const unhide = h('input');
      unhide.type = 'checkbox';
      unhide.checked = this.showUnavailable;
      const unhideLabel = h('label', 'check small order-unhide', unhide, ' Show unavailable orders');
      menu.append(unhideLabel, list, hint);
      let pendingHeader: HTMLElement | null = null;
      const riskQueue: { label: HTMLElement; order: Order }[] = [];
      /** `family`: every mode's info (pills show what the whole group can bring) and, when the modes cost differently, a per-mode price line. */
      const add = (name: string, code: string, params: Order['params'], reason?: string, info?: OrderInfo,
        family?: { infos: OrderInfo[]; prices: { name: string; price: Price }[] }) => {
        if (reason && !this.showUnavailable) return;
        if (pendingHeader) {
          list.append(pendingHeader);
          pendingHeader = null;
        }
        const outs: Outcome[] = info ? familyOutcomes(state, c, family?.infos ?? [info], rules) : [];
        const label = h('span', 'order-label', name);
        if (outs.length) {
          // One pill per effect: icon first, then the amount; green for gains, red for losses.
          const o = h('span', 'order-outcome');
          o.title = outs.map((x) => x.title).join('\n');
          for (const x of outs) {
            // Ranges read "+1 to +5", never "+1-5" (which looks like a subtraction).
            const t = x.text.replace(/([+\u2212-]?)(\d+)\s*[\u2013-]\s*[+\u2212-]?(\d+)/g, (_m, sg: string, lo: string, hi: string) => `${sg}${lo} to ${sg}${hi}`);
            const tone = x.tone ? ' ' + x.tone : /(^|\s)\+\d/.test(t) ? ' gain' : /(^|\s)[-\u2212]\d/.test(t) ? ' loss' : '';
            o.append(h('span', 'oo-pill' + tone, icon(x.icon, 'sm'), t ? h('b', '', t) : null));
          }
          label.append(o);
        }
        if (info && !reason && (info.phase === 'agent' || RISKY_CODES.has(code))) riskQueue.push({ label, order: { characterId: c.id, code, params } });
        const row = button(label, 'order-option', () => {
          if (reason) return;
          menu.hidePopover();
          select.focus();
          if (code !== order?.code) choose(code, params);
        });
        row.setAttribute('role', 'menuitem');
        row.dataset.code = code;
        if (code && order?.code === code) row.classList.add('current');
        if (reason) {
          row.setAttribute('aria-disabled', 'true');
          row.setAttribute('aria-description', reason);
          row.title = reason;
        }
        // A group whose modes cost differently shows no single price on its row: the hint lists each mode's.
        const priceKey = (pr: Price) => JSON.stringify(Object.entries(pr).filter(([, v]) => v).sort());
        const mixed = !!family && new Set(family.prices.map((m) => priceKey(m.price))).size > 1;
        const cost = info && !mixed && priceFor(this.candCtx(c, code), rules, info, params);
        const variable = (family?.infos.map((i) => i.code) ?? [code]).some((k) => VARIABLE_COST.has(k));
        if (cost) row.append(priceIcons(cost, variable));
        const modeCosts = mixed ? family!.prices.map((m) => {
          const parts = Object.entries(m.price).filter(([, v]) => v).map(([k, v]) => `${v!.toLocaleString()} ${k}`);
          return `${m.name}: ${parts.length ? parts.join(', ') : 'free'}`;
        }).join(' · ') : '';
        const explain = () => {
          hint.classList.toggle('blocked', !!reason);
          hint.replaceChildren(glyphLine('span', '', reason || (variable ? 'Starting cost shown. Changes with your choices.' : (info ? this.ui.registry.describe(code, this.ui.state, rules) ?? info.description : 'Clear this slot.'))));
          if (!reason && outs.length) hint.append(h('span', 'order-outcome', ' Outcome: ' + outs.map((x) => x.title).join('; ') + '.'));
          if (!reason && modeCosts) hint.append(h('span', 'order-outcome', ' Costs: ' + modeCosts + (variable ? ' (starting costs)' : '') + '.'));
        };
        row.addEventListener('mouseenter', explain);
        row.addEventListener('focus', explain);
        list.append(row);
      };
      const choices = options();
      const fill = (): void => {
      riskQueue.length = 0;
      list.replaceChildren();
      pendingHeader = null;
      const suggested=card.classList.contains('guided-slot')?this.guide.suggestion:undefined;
      if(suggested){
        const group=familyByCode.get(suggested.code)!;
        const mode=Object.keys(group.modes).length>1?' / '+group.modes[suggested.code]:'';
        pendingHeader=h('div','order-group','Council suggestion');
        add(group.name+mode,suggested.code,suggested.params,undefined,registry.info(suggested.code,rules));
        list.lastElementChild?.classList.add('guided-choice');
      }
      add('No order', '', {});
      let section = '';
      for (const group of families) {
        // The suggested family is pinned above the list with the recommended mode and parameters.
        if (suggested && familyByCode.get(suggested.code)===group) continue;
        const modes = choices(group);
        const eligible = modes.filter(m => !m.reason);
        const preferred = group.modes.influence_up && pcAt(state,c.hex)?.nationId !== c.nationId
          ? 'influence_down' : undefined;
        const mode = eligible.find(m => m.code === order?.code) ??
          eligible.find(m => m.code === preferred) ?? eligible[0] ?? modes[0];
        if (!mode || (mode.reason && !this.showUnavailable)) continue;
        if (section !== group.section) {
          section = group.section;
          pendingHeader = h('div','order-group',section);
        }
        add(group.name,mode.code,mode.params,mode.reason,mode.info,{
          infos: modes.map(m => m.info),
          prices: modes.map(m => ({ name: group.modes[m.code] ?? m.code, price: priceFor(this.candCtx(c,m.code),rules,m.info,m.params) })),
        });
      }
      pendingHeader = null;
      };
      fill();
      // Risk to the character is a dry run per order: fill those pills in after the menu opens.
      const drain = (): void => {
        const job = riskQueue.shift();
        if (!job || !menu.isConnected) return;
        const others = mine.filter((_, i) => i !== slot);
        const pills = this.riskBadge(job.order, job.order.code === 'guard' ? null : this.estimateOf(job.order, [...others, job.order]));
        if (pills && job.label.isConnected) job.label.append(pills);
        setTimeout(drain, 0);
      };
      setTimeout(drain, 30);
      unhide.addEventListener('change', () => {
        this.showUnavailable = unhide.checked;
        fill();
        setTimeout(drain, 30);
      });
      menu.showPopover();
      // The description goes beside the menu: on the left unless there is no room there.
      menu.classList.toggle('hint-right', menu.getBoundingClientRect().left < 320);
      select.setAttribute('aria-expanded', 'true');
      (list.querySelector<HTMLButtonElement>('.current') ?? list.querySelector('button'))?.focus();
    });
    select.setAttribute('aria-haspopup', 'menu');
    select.setAttribute('aria-expanded', 'false');
    if (current && order) select.append(priceIcons(priceFor(this.candCtx(c, order.code), rules, current, order.params)));
    const menu = h('div', 'order-menu');
    menu.popover = 'auto';
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', 'Choose order');
    menu.addEventListener('toggle', () => select.setAttribute('aria-expanded', String(menu.matches(':popover-open'))));
    menu.addEventListener('keydown', e => {
      e.stopPropagation();
      const rows = Array.from(menu.querySelectorAll('button'));
      const i = rows.indexOf(document.activeElement as HTMLButtonElement);
      const index = ({ ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: rows.length - 1 } as Record<string, number>)[e.key];
      if (index !== undefined) {
        e.preventDefault();
        rows[(index + rows.length) % rows.length]?.focus();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        menu.hidePopover();
        select.focus();
      }
    });
    card.append(menu);
    const choose = async (code: string, params: Order['params']) => {
      const warning = confirmActions[code];
      if (warning && !await confirmDialog(familyByCode.get(code)!.modes[code]!,warning,'Issue Order')) return;
      if (!code) return this.write(c, slot, null);
      const info = registry.info(code, rules);
      if (!info) return;
      if (order && isArmyMove(order.code) && isArmyMove(code)) {
        const next = { ...order, code, params: cleanParams({ ...order.params, forcedMarch: undefined }) };
        const preview = previewRoute(state, c, next, rules);
        if (preview?.error || preview?.outOfPoints) {
          card.querySelector('.march-warning')?.remove();
          card.append(h('div', 'oe-route warn march-warning', preview.error || (preview.hungry && `The army ${preview.hungry}.`) || `Shorten the route to ${preview.allowance} MP before switching.`));
          return;
        }
        return this.write(c, slot, next);
      }
      this.write(c, slot, { characterId: c.id, code, params });
    };
    const clear = button(icon('close'), 'btn small icon', () => this.write(c, slot, null), 'Clear this order');
    clear.hidden = !order;
    clear.disabled = !order;
    const phase = order ? registry.info(order.code, rules)?.phase : undefined;
    const phaseEl = phase ? h('span', 'oe-phase', phaseSymbol(phase, `${PHASE_CATEGORY[phase]} phase`)) : null;
    const est = order ? this.estimateOf(order, mine) : null;
    const oddsEl = est?.chance == null ? null : h('span', 'oo-pill oe-chance', icon('check', 'sm'), h('b', '', est.chance + '% success'));
    if (oddsEl) {
      oddsEl.style.setProperty('--hue', String(Math.round(est!.chance! * 1.2)));
      oddsEl.title = `Chance of success\nAbout ${est!.chance}% with the character, place and target as they stand now.`;
    }
    const riskEl = order ? this.riskBadge(order, est, order.code === 'cast_spell' && mine.slice(0, slot).some((o) => o.code === 'cast_spell')) : null;
    const repeat=order && repeatable(order) ? button('\u21bb','btn repeat-order',async()=>{
      const active=repeating(state,order);
      if(!active && state.routines?.[c.id] && state.routines[c.id]!.role!=='Repeat' &&
        !await confirmDialog('Switch to repeat','Replace this automatic role with this order?', 'Replace role')) return;
      setRepeat(state,order,!active);
      this.render();
    }) : null;
    if(repeat && order) {
      const active=repeating(state,order);
      repeat.setAttribute('aria-pressed',String(active));
      repeat.title=active?'Stop repeating this order':'Repeat this order every turn';
      repeat.setAttribute('aria-label',repeat.title);
    }
    // No dropdown: an empty slot is filled from the shortcut buttons above; a set one shows its name (forms switch below).
    const title = order ? h('span', 'input oe-select oe-static', ...Array.from(select.childNodes)) :
      h('span', 'oe-empty-note', 'Free slot: pick an order above');
    const no = h('span', 'oe-slot-no', `${slot + 1}`);
    const slots = Math.max(orderSlots(rules, c), mine.length);
    if (slots > 1 && slot === 0) no.title = EARLY_ORDER;
    else if (slots > 1 && slot === slots - 1) no.title = LATER_ORDER;
    const scene = family ? orderVignette(state, c, family.section, order!.code) : null;
    card.append(h('div', 'oe-slot-head' + (scene ? ' oe-scene' : ''), scene, no, phaseEl, title, repeat, clear));
    if (oddsEl || riskEl) card.append(h('div', 'oe-odds', oddsEl, riskEl));
    if (extra) card.append(h('div', 'oe-errors', h('div', 'err', 'More orders than this character may give — remove one.')));
    if (!order) return card;

    const info = registry.info(order.code, rules);
    if (!info) {
      card.append(h('div', 'oe-errors', h('div', 'err', `Unknown order "${order.code}"`)));
      return card;
    }
    if (family && Object.keys(family.modes).length > 1) {
      const modes = h('div','oe-modes');
      modes.setAttribute('role','group');
      modes.setAttribute('aria-label',family.name);
      for (const choice of options()(family)) {
        const {code,reason,params} = choice;
        const selected = order.code === code;
        if (!selected && reason && family.modes.move_army && !this.showUnavailable) continue;
        const item = button(family.modes[code]!, 'btn small', () => {
          if (selected) return;
          // Carry a shared target only when the new form accepts it.
          for (const spec of choice.info.params) {
            if (!['characterId','pcId','nationId','troopType','resource','hostageId'].includes(spec.name)) continue;
            const value = order.params[spec.name];
            if (value && paramCandidates(this.candCtx(c,code),spec)?.some(x => !x.unavailable && x.value === value))
              params[spec.name] = value;
          }
          void choose(code, params);
        },reason ?? choice.info.description);
        item.dataset.code = code;
        item.setAttribute('aria-pressed',String(selected));
        item.disabled = !selected && !!reason;
        if (confirmActions[code]) item.classList.add('danger');
        modes.append(item);
      }
      card.append(modes);
    }
    const here = pcAt(state,c.hex);
    const note = (text: string) => card.append(h('div','oe-route warn',text));
    if (order.code === 'influence_up' && here?.nationId !== c.nationId)
      note('Requires your nation to own this PC when influence resolves. Allied ownership does not qualify.');
    if (order.code === 'influence_down' && here?.nationId === c.nationId)
      note('Requires a foreign or independent PC when influence resolves.');
    if (order.code === 'set_tax') {
      // The pills for the chosen rate: loyalty per turn in every PC and the change in tax income.
      const rate = Number(order.params.rate);
      const nation = state.nations[c.nationId];
      if (nation && Number.isFinite(rate)) {
        const { loyalty, gold, signed } = this.taxImpact(c, rate);
        const pill = (name: 'loyalty' | 'gold', n: number, title: string) => {
          const el = h('span', 'oo-pill' + (n > 0 ? ' gain' : n < 0 ? ' loss' : ''), icon(name, 'sm'), h('b', '', signed(n)));
          el.title = title;
          return el;
        };
        card.append(h('div', 'oe-odds',
          pill('loyalty', loyalty, `At ${rate}% tax every PC's loyalty changes by ${signed(loyalty)} each turn (none at ${rules.production.defaultTaxRate}%)`),
          pill('gold', gold, `Tax income ${signed(gold)} gold per turn compared with the current ${nation.taxRate}%`)));
      }
    }
    if (order.code === 'move_character' && commandedArmy(state, c))
      note(c.name + ' flees alone, only if the army is gone after the battle. If it survives, everyone stays.');
    else if (order.code === 'move_character' && (c.armyId || c.companyLeaderId))
      note('Moving alone leaves your ' + (c.armyId ? 'army' : 'company') + '.');
    if (isArmyMove(order.code)) {
      const army = prospectiveArmy(state,c);
      if (army) {
        if (order.code === 'move_navy') {
          const m = rules.movement;
          card.append(h('div','small','One transport carries ' + m.transportCapacity + ' infantry or ' + m.cavalryCapacity +
            ' cavalry. Missing transports are collected here automatically. Open sea has a ' + m.seaRiskPercent + '% risk per hex of storms or pirates.'));
        }
        const chance = evasionChance(effectiveRank(state,c,'command'),army);
        card.append(h('div','small', 'Evasive travel costs double. ' + chance +
          '% chance to pass each blocked hex. Cannot evade a guarded exit from your starting hex.'));
      }
    }
    if (order.code === 'scout_area' || order.code === 'recon_area') card.append(h('div','small','Patrol this hex and its neighbours (radius 1).'));
    if (order.code === 'scout_hex') card.append(h('div','small','Inspect the PC and armies here. No characters.'));
    if (order.code === 'scout_character') card.append(h('div','small','Search only for foreign characters here.'));
    if (order.code === 'transfer_command') card.append(h('div','small',
      c.companyLeaderId === c.id ? 'Transfer your company and all its members.' : 'Transfer your army. You remain with it.'));
    if (order.code === 'nation_transport' || order.code === 'caravan_transport') {
      const {amount,resource,fromPcId,pcId,percent} = order.params;
      const stocks = this.transportStocks(c,order);
      let fees = 0, delivered = 0;
      for (const stock of stocks) {
        const n = order.code === 'nation_transport' ? Math.floor(stock*Number(percent)/100) : Number(amount);
        if (!n || n > stock) continue;
        const quote = withFee(n,stock,rules.economy.transport.feePercent);
        fees += quote.fee;
        delivered += quote.delivered;
      }
      if (resource && pcId && (fromPcId || percent) && delivered)
        card.append(h('div','small', 'Estimated delivery ' + fmt(delivered) + ' ? Fee ' + fmt(fees)));
    }
    if (order.code === 'disband_army') note('All remaining troops, ships and baggage will be lost.');
    if (order.code === 'disband_troops' || order.code === 'transfer_troops') {
      const army = commandedArmy(state,c);
      const stacks = h('div','oe-modes');
      if (army) for (const type of TROOP_TYPES) {
        const count = army.troops[type]?.count ?? 0;
        if (!count) continue;
        const all = button(h('span','',icon(TROOP_ICONS[type],'sm'), ' ' + fmt(count) + ' To 0'), 'btn small',
          () => this.update(c,slot,{troopType:type,count}), family!.modes[order.code] + ' all ' + TROOP_LABELS[type]);
        all.setAttribute('aria-label',TROOP_LABELS[type] + ' To 0');
        stacks.append(all);
      }
      card.append(stacks,h('div','small','One troop type per order. An army with no troops or ships dissolves.'));
    }
    card.append(orderDetailsCard(registry.describe(order.code, state, rules) ?? info.description, rules));
    let errors = validateOrder(state, state.playerNationId, order, { rules, registry });
    // Nothing to sell: say why, rather than that zero is too small an amount.
    if (order.code === 'market_sell' && !Number(order.params.amount) && order.params.resource) {
      errors = validateOrder(state, state.playerNationId, { ...order, params: { ...order.params, amount: 1 } }, { rules, registry });
      const at = state.pendingOrders.indexOf(order), here = pcAt(state, c.hex), k = order.params.resource as ResourceKind;
      const was = here && leftAfterSales(state, here, k, at < 0 ? undefined : order);
      errors = [was && was.left <= 0 ? `No ${resourceName(k)} left to sell here${was.sellers.length ? ': ' + was.sellers.join(' and ') + ' already sells it' : ''}.` : 'Choose how much to sell.'];
    }
    const form = h('div', 'oe-params');
    for (const spec of info.params) {
      if (order.code === 'cast_spell' && spec.name !== 'spellId' && spec.name !== 'practice') {
        // Only the targets this spell reads; none when just practising it.
        const spell = this.ui.state.spells[String(order.params.spellId)];
        if (order.params.practice === true || !spell || !spell.effects.some((e) => effectTargetParams(e).includes(spec.name))) continue;
      }
      // Classes this character may not teach here are left out.
      if (order.code === 'name_character' && (RANK_KINDS as readonly string[]).includes(spec.name) && nameRankLimit(state, c, spec.name as RankKind, rules) < 10) continue;
      if (order.code === 'name_character' && (spec.name === 'rank' || (order.params.rank && spec.name !== 'pcId'))) continue;
      if (spec.name === 'foodTo') { const pick = this.foodChoice(c, slot, order); if (pick) form.append(pick); continue; }
      if (spec.name !== 'forcedMarch') form.append(this.paramField(c, slot, order, spec));
    }
    if (order.code === 'respond_encounter') {
      const event = state.encounters?.[state.playerNationId];
      const price = priceFor(this.candCtx(c, order.code), rules, info, order.params);
      const reply = h('div', 'oe-reply', icon('encounter'), h('div', '', h('small', 'muted', event ? `${encounterTitle(event)}, ${hexLabel(event.hex)}` : 'Encounter'),
        h('b', '', encounterReplyText(state, event, order.params, rules))), price.gold ? priceIcons(price) : null);
      if (event) reply.append(button('Change reply', 'btn small', () => showEncounter(this.ui, () => this.render())));
      card.append(reply);
    } else if (info.params.length) card.append(form);
    if (order.code === 'name_character') {
      const { ranks } = namedRanks(state, c, order.params, rules);
      card.append(h('div', 'oe-route', 'New character: ', ...RANK_KINDS.filter((k) => ranks[k] > 0).flatMap((k) => [icon(k, 'sm', k), `${ranks[k]} `]),
        'for ', icon('gold', 'sm', 'gold'), fmt(nameCost(state, c, order.params, rules))));
    }

    if (isMovementOrder(order.code)) {
      const p = previewRoute(state, c, order, rules);
      if (!p) card.append(h('div', 'oe-route', this.initialBudget(c, order)));
      if (p && !p.error) {
        const last = p.reachable[p.reachable.length - 1];
        const meter = h('progress', 'march-meter');
        meter.max = p.allowance;
        meter.value = p.usedCost;
        meter.setAttribute('aria-label', 'Movement points used');
        card.append(
          h(
            'div',
            `oe-route${p.outOfPoints ? ' warn' : ''}`,
            `Route ${p.route.length - 1} ${p.route.length === 2 ? 'hex' : 'hexes'} · ${fmt(p.fullCost)} of ${fmt(p.allowance)} movement points`,
            meter, // per-hex costs are drawn on the map path
            p.hungry ? h('div', '', 'The army ' + p.hungry + '.') : null,
            p.outOfPoints && last ? h('div', '', p.hungry ? 'Stops at ' : 'Out of points: stops at ', hexLink(hexLabel(last), () => this.ui.showHex(last, true))) : null,
            p.outOfPoints && !last && !p.hungry ? h('div', '', 'Cannot afford even the first step.') : null,
          ),
        );
      }
    }

    card.append(
      errors.length
        ? h('div', 'oe-errors', ...errors.map((e) => glyphLine('div', 'err', e)))
        : h('div', 'oe-ok', icon('check', 'sm'), 'Order valid'),
    );
    if (errors.length && current) {
      const buy = this.buyMissingButton(c, order, current, mine);
      if (buy) card.append(buy);
    }
    return card;
  }

  private defaultParams(c: Character, info: OrderInfo, state = this.ui.state): Record<string, OrderParamValue> {
    const out: Record<string, OrderParamValue> = {};
    for (const spec of info.params) {
      // Rulebook 230-255: battle orders, Defend included, name the tactic to fight with.
      if (spec.name === 'tactic') out.tactic = commandedArmy(state, c)?.tactic ?? this.ui.rules.combat.tactics.default;
      if (spec.optional) continue;
      if (spec.type === 'enum' && spec.values?.length) out[spec.name] = paramCandidates(this.candCtx(c, info.code), spec)?.[0]?.value ?? spec.values[0]!;
      else if (spec.type === 'number') out[spec.name] = spec.min !== undefined && spec.min > 0 ? spec.min : spec.max !== undefined && spec.max < 0 ? spec.max : 0;
      else if (spec.type === 'boolean') out[spec.name] = false;
      else {
        const cands = paramCandidates(this.candCtx(c, info.code), spec)?.filter((x) => !x.context);
        if (cands && (cands.length === 1 || (info.code === 'attack_army' && cands.length > 0))) out[spec.name] = cands[0]!.value;
      }
    }
    if (info.code === 'anchor_ships' || info.code === 'pick_up_ships') {
      const army = commandedArmy(this.ui.state,c);
      const ships = army && (info.code === 'anchor_ships' ? army.navy : anchored(this.ui.state,army));
      if (ships) Object.assign(out, ships);
    }
    if (info.code === 'set_tax') out.rate = this.ui.state.nations[c.nationId]?.taxRate ?? 0;
    if (info.code === 'market_sell') {
      // Sell everything of the best-stocked product held at this PC.
      const here = pcAt(this.ui.state, c.hex);
      const left = (k: ResourceKind): number => here?.nationId === c.nationId ? leftAfterSales(state, here, k).left : 0;
      const k = RESOURCE_KINDS.reduce((b, r) => (left(r) > left(b) ? r : b), RESOURCE_KINDS[0]);
      Object.assign(out, { resource: k, amount: left(k) });
    }
    if (info.code === 'nation_sell' || info.code === 'nation_transport') out.percent = 100;
    if (info.code === 'caravan_transport') {
      const here = pcAt(this.ui.state,c.hex);
      if (here?.nationId === c.nationId) out.fromPcId = here.id;
    }
    if (info.code === 'pick_up_food') {
      // All the food in the stores here, as far as the army can carry it.
      const army = commandedArmy(this.ui.state, c);
      if (army) {
        const stock = availableStores(this.ui.state, c.nationId, army.hex, 'food', this.ui.rules);
        const room = Math.max(0, armyFoodCapacity(army, this.ui.rules) - army.food);
        const n = Math.min(stock, room);
        if (n > 0) out.amount = n;
      }
    }
    if (info.code === 'recruit' || info.code === 'create_army') {
      const lim = this.recruitLimits(c, undefined, info.code === 'create_army');
      const best = lim && bestRecruit(this.ui.state, c.nationId, lim.pc, this.ui.rules, lim.gold, lim.raised);
      if (info.code === 'create_army' && lim?.pc.stores?.food) out.food = lim.pc.stores.food; // the army takes what it can carry
      if (best) Object.assign(out, best);
      else if (lim) {
        // Nothing affordable: still propose what the PC can raise, so the order shows what to buy.
        const t = (typeof out.troopType === 'string' ? out.troopType : 'heavyInf') as TroopType;
        const cap = recruitableAt(this.ui.rules, lim.pc, lim.raised);
        if (cap > 0) Object.assign(out, { troopType: t, count: cap });
      }
    }
    return out;
  }

  /** Where a character's army recruits, with the gold and recruits other pending orders leave. */
  /** Most troops of `type` this character's army can recruit now (other pending orders counted); null if it cannot recruit. */
  private recruitMax(c: Character, order: Order, type: TroopType): number | null {
    const lim = this.recruitLimits(c, order, order.code === 'create_army');
    return lim ? maxRecruit(this.ui.state, c.nationId, lim.pc, type, this.ui.rules, lim.gold, lim.raised) : null;
  }

  /** For a troop type in the Recruit/Hire list: how many the stores and treasury allow now, and the cost of one troop. */
  private recruitNote(c: Character, order: Order, type: TroopType): HTMLElement {
    const { state, rules } = this.ui;
    const max = this.recruitMax(c, order, type);
    const cap = this.recruitCap(c, order);
    const unit = order.code === 'create_army' ? hireCost(state, rules, type, 1) : recruitCost(state, rules, type, 1);
    const each = priceIcons(unit);
    each.classList.add('unit-price');
    const note = h('span', 'recruit-note', h('b', max ? '' : 'none', max === null ? '' : max ? `max ${fmt(max)}` : 'insufficient resources'), each);
    note.title = `${max === null ? 'Cannot recruit here.' : `With the stores here and the treasury: at most ${fmt(max)} (this PC can raise ${fmt(cap)} this turn).`}\nCost per troop shown.`;
    return note;
  }

  /** Most troops the PC itself can raise this turn (recruits only, ignoring gold and materials). */
  private recruitCap(c: Character, order: Order): number {
    const lim = this.recruitLimits(c, order, order.code === 'create_army');
    return lim ? recruitableAt(this.ui.rules, lim.pc, lim.raised) : 0;
  }

  /** One product in a resource list: glyph, name and (for sales) the revenue range, (for buys) the unit price. */
  private resourceChoice(c: Character, order: Order, k: ResourceKind | 'gold'): HTMLElement {
    // Transport by Caravans also offers gold, which is not a stored product.
    const { state, rules } = this.ui;
    const me = c.nationId;
    /** "up to N": the most this order can move or trade, and where that limit comes from. */
    const upTo = (n: number, where: string): HTMLElement => {
      const b = h('b', 'up-to' + (n > 0 ? '' : ' none'), n > 0 ? ` max ${fmt(n)}` : ' none available');
      b.title = `Most allowed: ${fmt(n)} (${where})`;
      return b;
    };
    if (k === 'gold') {
      return h('span','res-choice', icon('gold','sm'),' Gold',upTo(state.nations[me]!.gold,'treasury before fees'));
    }
    const el = h('span', 'res-choice', icon(RESOURCE_ICONS[k], 'sm'), ' ' + RESOURCE_LABELS[k]);
    if (order.code === 'nation_transport') {
      const dest = String(order.params.pcId ?? '');
      const total = Object.values(state.pcs).filter((p) => p.nationId === me && p.id !== dest && !pcUnderSiege(state, p, rules))
        .reduce((sum, p) => sum + (p.stores?.[k] ?? 0), 0);
      el.append(upTo(total, 'all your other population centres not under siege'));
    } else if (order.code === 'caravan_transport') {
      const from = state.pcs[String(order.params.fromPcId ?? '')];
      if (from) el.append(upTo(from.stores?.[k] ?? 0, `stores of ${from.name}`));
    } else if (order.code === 'market_buy') {
      const limit = this.quantityLimit(c,{...order,params:{...order.params,resource:k}});
      el.append(upTo(limit ?? 0, 'treasury and caravan stock'));
    }
    const f = marketFactor(state, me, order.code === 'market_buy' ? 'buy' : 'sell');
    let note = '';
    if (order.code === 'market_sell' || order.code === 'nation_sell') {
      // What is left to sell after the sales ordered before this one.
      const left = (pc: PopulationCenter): number => leftAfterSales(state, pc, k, order).left;
      const here = pcAt(state, c.hex);
      const qty = order.code === 'nation_sell'
        ? Object.values(state.pcs).filter((p) => p.nationId === me).reduce((s, p) => s + left(p), 0)
        : here?.nationId === me ? left(here) : 0;
      const pct = order.code === 'nation_sell' ? Math.max(1, Math.min(100, Number(order.params.percent ?? 100))) : 100;
      // From what this order sells now (amount or percent) up to selling all of it.
      const now = order.code === 'nation_sell' ? Math.floor((qty * pct) / 100)
        : order.params.resource === k ? Math.min(qty, Number(order.params.amount ?? qty)) : qty;
      const lo = Math.floor(sellProceeds(rules, state.market, k, now) * f);
      const hi = Math.floor(sellProceeds(rules, state.market, k, qty) * f);
      el.append(upTo(qty, order.code === 'nation_sell' ? 'all your population centres' : 'stores of this population centre'));
      note = qty <= 0 ? '' : lo === hi ? ` (${fmt(hi)} gold)` : ` (${fmt(lo)}\u2013${fmt(hi)} gold)`;
    } else if (order.code === 'market_buy') {
      const each = h('span', 'each-price', icon('gold', 'sm'), ` ${fmt(Math.ceil(buyCost(state.market, k, 1) * f))} each`);
      each.title = 'Gold per unit';
      el.append(each);
    }
    if (note) el.append(h('span', 'muted small', note));
    return el;
  }

  private recruitLimits(c: Character, except?: Order, hire = false): { pc: PopulationCenter; gold: number; raised: number } | null {
    const { state, rules, registry } = this.ui;
    const army = hire ? undefined : commandedArmy(state, c);
    const pc = hire ? pcAt(state, c.hex) : army && pcAt(state, army.hex);
    if (!pc || pc.nationId !== c.nationId) return null;
    let gold = spendableGold(state, c.nationId, rules) - (hire ? rules.command.hireArmy.gold : 0);
    let raised = 0;
    for (const o of state.pendingOrders) {
      if (o === except || (except && o.characterId === except.characterId && o.code === except.code && o.params === except.params)) continue;
      const oc = state.characters[o.characterId];
      const info = registry.info(o.code, rules);
      if (!oc || !info || o.code === 'market_sell') continue;
      gold -= priceFor(this.candCtx(oc, o.code), rules, info, o.params).gold ?? 0;
      const at = o.code === 'recruit' ? commandedArmy(state, oc)?.hex : o.code === 'create_army' ? oc.hex : undefined;
      if (at === pc.hex) raised += Number(o.params.count ?? 0);
    }
    return { pc, gold, raised };
  }

  private candCtx(c: Character, orderCode: string) {
    return { state: this.ui.state, nationId: this.ui.state.playerNationId, character: c, visible: this.ui.visible(), orderCode, rules: this.ui.rules };
  }

  /** Set or clear a slot; the character's orders are then kept sorted by order number (execution order). */
  /**
   * Goods an order lacks at the character's PC, bought from the caravans in free order slots
   * (Purchase from Caravans, 315, runs before recruiting and hiring). Null when nothing is
   * missing, there are not enough free slots, or the treasury (shared by all PCs) cannot pay.
   */
  private buyMissingButton(c: Character, order: Order, info: OrderInfo, mine: Order[]): HTMLElement | null {
    const { state, rules } = this.ui;
    const pc = pcAt(state, c.hex);
    if (!pc || pc.nationId !== c.nationId) return null;
    const cost = priceFor(this.candCtx(c, order.code), rules, info, order.params);
    const missing: { k: ResourceKind; n: number }[] = [];
    for (const k of RESOURCE_KINDS) {
      const need = (cost[k] ?? 0) - availableStores(state, c.nationId, c.hex, k, rules);
      if (need > 0) missing.push({ k, n: need });
    }
    if (!missing.length) return null;
    const free = orderSlots(rules, c) - mine.length;
    const gold = missing.reduce((sum, m) => sum + buyCost(state.market, m.k, m.n), 0);
    const left = spendableGold(state, c.nationId, this.ui.rules) - (cost.gold ?? 0);
    const what = missing.map((m) => `${fmt(m.n)} ${m.k}`).join(', ');
    const stocked = missing.every((m) => state.market.stock[m.k] >= m.n);
    const reason = free < missing.length ? `needs ${missing.length} free order slot${missing.length > 1 ? 's' : ''}` : !stocked ? 'the caravans do not carry that much' : gold > left ? `costs ${fmt(gold)} gold, treasury has ${fmt(Math.max(0, left))} after this order` : '';
    const btn = button(h('span', '', icon('gold', 'sm'), ` Buy ${what} (${fmt(gold)} gold)`), 'btn small oe-buy-missing', () => {
      let at = mine.length;
      for (const m of missing) this.write(c, at++, { characterId: c.id, code: 'market_buy', params: { resource: m.k, amount: m.n } }, false);
    }, reason || 'Purchase from Caravans in the free order slot(s): bought before recruiting, so this order can use them this turn');
    btn.disabled = !!reason;
    return h('div', 'oe-buy-row', btn, reason ? h('span', 'muted small', ' ' + reason) : null);
  }

  private write(c: Character, slot: number, order: Order | null, cancelPick = true): void {
    if (cancelPick) this.ui.map.cancelPick();
    const state=this.ui.state;
    const previous=characterOrders(state.pendingOrders,c.id)[slot];
    if(previous && repeating(state,previous)){
      setRepeat(state,previous,false);
      if(order && order.code===previous.code) setRepeat(state,order,true);
    }
    const next = setCharacterOrder(state.pendingOrders, c.id, slot, order);
    const sorted = sortCharacterOrders(next, c.id, this.ui.registry);
    this.ui.setPendingOrders(sorted);
    if (order && cancelPick && this.characterId === c.id) {
      const index = characterOrders(sorted, c.id).findIndex(o => o.code === order.code);
      const card = this.forms.children[index];
      if (card && !this.guide.suggestion && this.ordersBody.scrollHeight > this.ordersBody.clientHeight) {
        card.scrollIntoView({ block: 'start' });
      }
    }
  }

  private update(c: Character, slot: number, patch: Record<string, OrderParamValue | undefined>): string {
    const cur = characterOrders(this.ui.state.pendingOrders, c.id)[slot];
    if (!cur) return 'Order removed';
    if (typeof patch.resource === 'string' && patch.resource !== 'food') patch = { ...patch, foodTo: undefined };
    // Sell: a new product defaults to all of it stored at this PC.
    if (cur.code === 'market_sell' && typeof patch.resource === 'string' && patch.amount === undefined) {
      const here = pcAt(this.ui.state, c.hex);
      patch = { ...patch, amount: here ? leftAfterSales(this.ui.state, here, patch.resource as ResourceKind, cur).left : 0 };
    }
    // Gold leaves from our capital and arrives at theirs: put both ends right when gold is chosen.
    if (cur.code === 'caravan_transport' && patch.resource === 'gold') {
      const { state } = this.ui, home = capitalOf(state, c.nationId);
      const to = state.pcs[String(cur.params.pcId)]?.nationId;
      const dest = to && to !== c.nationId ? capitalOf(state, to) : undefined;
      patch = { ...patch, fromPcId: home?.id, pcId: dest?.id };
    }
    // Recruit: a new troop type resets the count to the most that can be raised of it; when gold or
    // materials are short, to what the PC can raise, so the order shows what to buy.
    if ((cur.code === 'recruit' || cur.code === 'create_army') && typeof patch.troopType === 'string' && patch.count === undefined) {
      const max = this.recruitMax(c, cur, patch.troopType as TroopType);
      if (max !== null) patch = { ...patch, count: Math.max(1, max || this.recruitCap(c, cur)) };
    }
    const next = { ...cur, params: cleanParams({ ...cur.params, ...patch }) };
    if (isMovementOrder(cur.code)) {
      const p = previewRoute(this.ui.state, c, next, this.ui.rules);
      if (p?.error || p?.outOfPoints) {
        const reason = p.error || (p.hungry && `The army ${p.hungry}.`) || `Needs ${fmt(p.fullCost)} MP / ${fmt(p.allowance)} max`;
        this.forms.querySelector('.march-warning')?.remove();
        const notice = h('div', 'oe-route warn march-warning', reason);
        notice.role = 'alert';
        this.forms.querySelectorAll('.oe-slot')[slot]?.append(notice);
        return reason;
      }
    }
    this.write(c, slot, next, false);
    return '';
  }

  /** Food bought or sent where this character's army stands (or will stand after its march): into the baggage or into the stores. */
  private foodChoice(c: Character, slot: number, order: Order): HTMLElement | null {
    const { state, rules } = this.ui, army = c.armyId ? state.armies[c.armyId] : undefined;
    const dest = order.code === 'market_buy' ? pcAt(state, c.hex) : state.pcs[String(order.params.pcId)];
    if (!army || !dest || order.params.resource !== 'food') return null;
    const leader = state.characters[army.commanderId] ?? c;
    const march = order.code === 'market_buy' ? undefined : state.pendingOrders.find((o) => o.characterId === leader.id && isArmyMove(o.code));
    const ends = (march && previewRoute(state, leader, march, rules)?.reachable.at(-1)) ?? army.hex;
    if (ends !== dest.hex) return null;
    const now = order.params.foodTo ?? (order.code === 'market_buy' ? 'army' : 'pc'), room = Math.max(0, armyFoodCapacity(army, rules) - army.food);
    const choice = (to: 'army' | 'pc', glyph: IconName, label: string, tip: string) => {
      const b = button(h('span', '', icon(glyph, 'sm'), ' ' + label), 'btn small' + (now === to ? ' primary' : ''), () => this.update(c, slot, { foodTo: to }), tip);
      b.setAttribute('aria-pressed', String(now === to));
      return b;
    };
    return h('div', 'oe-field', h('span', 'field-label', 'Food goes to'), h('span', 'oe-input-row oe-food-to',
      choice('army', 'army', `${leader.name}'s army (room ${fmt(room)})`, 'Into the baggage. What does not fit goes to the stores of ' + dest.name + '.'),
      choice('pc', PC_SIZE_ICONS[dest.size], 'Stores of ' + dest.name, 'Kept at the population centre')));
  }

  private transportStocks(c: Character, order: Order): number[] {
    const { state, rules } = this.ui;
    const k = order.params.resource as ResourceKind | 'gold';
    if (k === 'gold') return [state.nations[c.nationId]!.gold];
    return Object.values(state.pcs).filter(pc => pc.nationId === c.nationId &&
      (order.code === 'nation_transport' ? pc.id !== order.params.pcId : pc.id === order.params.fromPcId)
      && !pcUnderSiege(state,pc,rules)).map(pc => leftAfterSales(state, pc, k).left);
  }

  private quantityLimit(c: Character, order: Order): number | undefined {
    const { state, rules } = this.ui;
    const k = order.params.resource as ResourceKind;
    if (order.code === 'caravan_transport') return this.transportStocks(c,order)[0];
    if (order.code === 'market_sell') {
      const here = pcAt(state, c.hex);
      return here ? leftAfterSales(state, here, k, order).left : 0;
    }
    if (order.code === 'pick_up_food') {
      const army = commandedArmy(state,c);
      return army && Math.min(availableStores(state,c.nationId,army.hex,'food',rules), armyFoodCapacity(army,rules)-army.food);
    }
    if (order.code !== 'market_buy' || !k) return undefined;
    const gold = spendableGold(state,c.nationId,rules);
    const factor = marketFactor(state,c.nationId,'buy');
    let lo = 0, hi = state.market.stock[k];
    while (lo < hi) {
      const mid = Math.ceil((lo+hi)/2);
      if (Math.ceil(buyCost(state.market,k,mid)*factor) <= gold) lo = mid;
      else hi = mid-1;
    }
    return lo;
  }

  private paramField(c: Character, slot: number, order: Order, spec: OrderParamSpec): HTMLElement {
    const { state } = this.ui;
    const label = `${spec.label ?? spec.name}${spec.optional ? '' : ' *'}`;
    const value = order.params[spec.name];
    // A yes/no choice is one line, and its whole line ticks the box.
    const field: HTMLElement = h(spec.type === 'boolean' ? 'label' : 'div', 'oe-field' + (spec.type === 'boolean' ? ' oe-check' : ''), h('span', 'field-label', label));
    const move = isMovementOrder(order.code);
    switch (spec.type) {
      case 'hexId': {
        const shown = typeof value === 'string' && value ? hexLink(hexLabel(value), () => this.ui.showHex(value, true)) : h('span', 'muted', 'none');
        const pick = button('Pick on map', 'btn small oe-pick-map', async () => {
          const hex = await this.ui.map.pickHex(`${c.name}: click the ${spec.label ?? 'hex'} (Esc to cancel)`);
          if (!hex || this.characterId !== c.id) return;
          this.update(c, slot, move ? { [spec.name]: hex, path: undefined } : { [spec.name]: hex });
        });
        const clr = button(icon('close'), 'btn small icon', () => this.update(c, slot, { [spec.name]: undefined }), 'Clear');
        clr.disabled = value === undefined;
        field.append(h('span', 'oe-input-row', shown, pick, clr));
        break;
      }
      case 'hexPath': {
        const path = Array.isArray(value) ? (value as string[]) : [];
        const shown = path.length ? h('span', 'path-text', path.map(hexLabel).join(' › ')) : h('span', 'muted', 'none');
        const build = button(path.length ? 'Extend path' : 'Draw path', 'btn small', () => void this.buildPath(c, order.code, spec.name, path));
        const undo = button('↶', 'btn small icon', () => this.update(c, slot, { [spec.name]: path.slice(0, -1) }), 'Remove last hex');
        undo.disabled = path.length === 0;
        const clr = button(icon('close'), 'btn small icon', () => this.update(c, slot, { [spec.name]: undefined }), 'Clear');
        clr.disabled = path.length === 0;
        field.append(h('span', 'oe-input-row', build, undo, clr), shown);
        break;
      }
      case 'number': {
        const inp = h('input', 'input num');
        inp.type = 'number';
        if (spec.min !== undefined) inp.min = String(spec.min);
        if (spec.max !== undefined) inp.max = String(spec.max);
        if (order.code === 'name_character' && (RANK_KINDS as readonly string[]).includes(spec.name))
          inp.max = String(Math.floor(nameRankLimit(this.ui.state, c, spec.name as RankKind, this.ui.rules) / 10) * 10);
        inp.step = order.code === 'name_character' ? '10' : spec.integer ? '1' : 'any';
        inp.value = typeof value === 'number' ? String(value) : '';
        inp.addEventListener('change', () => this.update(c, slot, { [spec.name]: inp.value === '' ? undefined : Number(inp.value) }));
        const numRow = h('span', 'oe-input-row oe-number');
        const span = (): number => inp.max === '' ? Number.MAX_SAFE_INTEGER : Number(inp.max);
        const nudge = (sign: number) => () => {
          const top = span(), step = Math.max(Number(inp.step) || 1, top <= 100 || top === Number.MAX_SAFE_INTEGER ? 1 : top <= 1000 ? 10 : 100);
          const now = Number(inp.value) || 0, next = sign > 0 ? Math.floor(now / step + 1) * step : Math.ceil(now / step - 1) * step;
          this.update(c, slot, { [spec.name]: Math.min(top, Math.max(spec.min ?? 0, next)) });
        };
        const what = spec.label ?? spec.name;
        numRow.append(button('\u2212', 'btn small oe-nudge', nudge(-1), 'Less: ' + what), inp, button('+', 'btn small oe-nudge', nudge(1), 'More: ' + what));
        field.append(numRow);
        const limit = spec.name === 'amount' ? this.quantityLimit(c,order) : spec.name === 'percent' ? 100 : undefined;
        if (limit !== undefined) inp.max = String(Math.max(0, limit));
        if (limit === 0) numRow.append(h('span', 'muted small', 'none left'));
        if (limit && limit > 0) numRow.append(button('Max ' + fmt(limit),'btn small',
          () => this.update(c,slot,{[spec.name]:limit})));
        // Recruit count: show (and offer) the most of the chosen troop type that can be raised.
        const max = (order.code === 'recruit' || order.code === 'create_army') && spec.name === 'count' && typeof order.params.troopType === 'string'
          ? this.recruitMax(c, order, order.params.troopType as TroopType) : null;
        if (max !== null) {
          const cap = this.recruitCap(c, order);
          inp.max = String(Math.max(1, cap));
          if (max > 0) {
            // What we can pay for now, and (when gold or materials are the limit) what the PC could raise.
            const useMax = button(max < cap ? `Afford ${fmt(max)}` : `Max ${fmt(max)}`, 'btn small', () => this.update(c, slot, { [spec.name]: max }),
              max < cap ? 'As many as our gold and materials pay for' : 'Recruit as many as possible');
            useMax.disabled = value === max;
            numRow.append(useMax);
            if (max < cap) {
              const useCap = button(`PC max ${fmt(cap)}`, 'btn small', () => this.update(c, slot, { [spec.name]: cap }), 'The most this population centre can raise this turn; buy the missing materials below');
              useCap.disabled = value === cap;
              numRow.append(useCap);
            }
          } else {
            if (cap > 0) {
              const useCap = button(`PC max ${fmt(cap)}`, 'btn small', () => this.update(c, slot, { [spec.name]: cap }), 'The most this population centre can raise this turn; buy the missing materials below');
              useCap.disabled = value === cap;
              numRow.append(useCap, h('span', 'muted small', ' materials short'));
            } else numRow.append(h('span', 'muted small', 'none can be raised here'));
          }
        }
        // A slider only where the real ceiling is known.
        const top = Number(inp.max), floor = Number(inp.min) || 0;
        if (top > floor + 1 && order.code !== 'name_character') {
          const slide = h('input', 'oe-slide');
          slide.type = 'range';
          slide.min = String(floor);
          slide.max = String(top);
          slide.step = inp.step === 'any' ? '1' : inp.step;
          slide.value = inp.value || String(floor);
          slide.setAttribute('aria-label', what);
          const fill = () => slide.style.setProperty('--fill', ((Number(slide.value) - floor) / (top - floor)) * 100 + '%');
          fill();
          slide.addEventListener('input', () => { inp.value = slide.value; fill(); });
          slide.addEventListener('change', () => this.update(c, slot, { [spec.name]: Number(slide.value) }));
          field.append(slide);
        }
        break;
      }
      case 'boolean': {
        const cb = h('input');
        cb.type = 'checkbox';
        cb.checked = value === true;
        cb.setAttribute('aria-label',spec.label ?? spec.name);
        cb.addEventListener('change', () => {
          if (this.update(c, slot, { [spec.name]: cb.checked ? true : spec.optional ? undefined : false })) cb.checked = value === true;
        });
        field.prepend(cb);
        break;
      }
      case 'string': {
        const inp = h('input', 'input');
        inp.value = typeof value === 'string' ? value : '';
        inp.addEventListener('change', () => this.update(c, slot, { [spec.name]: inp.value.trim() }));
        field.append(inp);
        if (order.code === 'create_camp') {
          inp.maxLength = 17;
          const others = campNames(state, c.nationId, orderedCampNames(state, c.id));
          const next = others[(others.indexOf(inp.value) + 1) % others.length]!;
          const room = foundingRoom(state, c.nationId, this.ui.rules);
          const left = h('span', 'muted small', `${room.founded} of ${room.limit} founded`);
          left.title = `A nation may found ${this.ui.rules.emissary.camp.maxNew} new settlements, plus one for each of its own it has lost${room.lost ? ` (${room.lost} so far)` : ''}.`;
          field.append(button('Another name', 'btn small', () => this.update(c, slot, { [spec.name]: next }), `Our people suggest ${next}`), left);
        }
        break;
      }
      default: {
        let cands = paramCandidates(this.candCtx(c, order.code), spec) ?? [];
        // Cast Spell: offer only the targets this spell accepts (e.g. own characters in range for a heal).
        const spell = order.code === 'cast_spell' ? this.ui.state.spells[String(order.params.spellId)] : undefined;
        if (spell && spec.type === 'characterId' && spell.effects.some((e) => e.type === 'lore')) cands = rivalCandidates(state, c.nationId, cands);
        if (spell) cands = cands.filter((x) => spell.effects.every((e) => !effectTargetParams(e).includes(spec.name) ||
          validateEffectTarget(this.ui.state, this.ui.rules, c, e, { [spec.name]: x.value } as EffectTarget).length === 0));
        // Two spells a turn only from different families: the family already cast is locked.
        if (order.code === 'cast_spell' && spec.type === 'spellId') {
          const others = characterOrders(state.pendingOrders, c.id).filter((o, i) => i !== slot && o.code === 'cast_spell');
          const used = new Set(others.map((o) => state.spells[String(o.params.spellId)]).filter((x) => !!x).map((x) => spellCategory(x!)));
          cands = cands.map((x) => {
            const sp = state.spells[x.value];
            return sp && used.has(spellCategory(sp)) && !x.unavailable ? { ...x, unavailable: `a ${spellCategory(sp)} spell is already cast this turn` } : x;
          });
        }
        if (order.code === 'caravan_transport' && order.params.resource === 'gold' && spec.type === 'pcId') cands = goldTargets(state, c.nationId, spec.name, cands);
        // A population centre order acts where the character stands: there is only one candidate, so no list.
        if (spec.type === 'pcId' && isLocalTarget(order.code, spec)) {
          const here = cands[0];
          if (here && value !== here.value) queueMicrotask(() => this.update(c, slot, { [spec.name]: here.value }));
          field.append(h('span', here ? 'local-target' : 'muted small', here ? 'Here: ' + here.label : 'No population centre here'));
          break;
        }
        // Choices that cannot be used now are hidden unless "Show all" is ticked; then they are greyed out.
        const locked = cands.filter((x) => x.unavailable);
        const shown = this.showAllChoices ? cands.filter((x) => !x.context || cands.some((y) => y.group === x.group && !y.context))
          : withTreeParents(cands, (x) => !x.context && (!x.unavailable || x.value === value));
        // Products: a glyph per resource and, for sales, what selling would bring in.
        if (spec.type === 'enum' && spec.name === 'resource') {
          field.append(pillPicker({ cands: shown, value: typeof value === 'string' ? value : '', optional: !!spec.optional, emptyLabel: emptyLabel(order.code, spec.name),
            render: (cand) => this.resourceChoice(c, order, cand.value as ResourceKind | 'gold'),
            onPick: (v) => this.update(c, slot, { [spec.name]: v || undefined }) }));
          break;
        }
        // Troop types get their glyph, hex sides a little hex with the side marked.
        const glyph = spec.type === 'enum' ? enumGlyph(spec.values ?? []) : null;
        if (glyph) {
          field.append(pillPicker({ cands: shown, value: typeof value === 'string' ? value : '', optional: !!spec.optional, emptyLabel: emptyLabel(order.code, spec.name),
            render: (cand) => {
              const el = h('span', 'res-choice', glyph(cand.value), ' ' + cand.label);
              if (cand.value in TROOP_ICONS) el.title = troopTitle(cand.value as TroopType, this.ui.rules);
              if (spec.name === 'troopType' && (order.code === 'recruit' || order.code === 'create_army')) el.append(this.recruitNote(c, order, cand.value as TroopType));
              return el;
            },
            onPick: (v) => this.update(c, slot, { [spec.name]: v || undefined }) }));
          break;
        }
        if (PILL_TYPES.has(spec.type)) {
          if (locked.length) {
            const toggle = h('label', 'oe-show-all small');
            const cb = h('input');
            cb.type = 'checkbox';
            cb.checked = this.showAllChoices;
            cb.onchange = () => { this.showAllChoices = cb.checked; this.render(); };
            toggle.append(cb, ` Show all (${locked.length} locked)`);
            field.append(toggle);
          }
          field.append(pillPicker({ cands: shown, value: typeof value === 'string' ? value : '', optional: !!spec.optional, emptyLabel: emptyLabel(order.code, spec.name),
            render: (cand) => candidatePill(state, this.ui.rules, c, spec, cand),
            onPick: (v) => this.update(c, slot, { [spec.name]: v || undefined }) }));
          const chosenP = cands.find((x) => x.value === value);
          if (chosenP?.unavailable) field.append(h('div', 'oe-locked-why', 'Not available yet: ' + chosenP.unavailable));
          if (!cands.length) field.append(h('span', 'muted small', 'no known candidates'));
          break;
        }
        const sel = h('select', 'input');
        sel.append(new Option(spec.optional ? `— ${emptyLabel(order.code, spec.name) ?? 'none / default'} —` : '— choose —', ''));
        let group: HTMLOptGroupElement | null = null;
        for (const cand of shown) {
          if (cand.heading && group?.label !== cand.heading) { group = h('optgroup'); group.label = cand.heading; sel.append(group); }
          const indent = cand.depth ? '\u00a0\u00a0'.repeat(cand.depth) + '\u2514 ' : '';
          const opt = new Option(indent + cand.label + (cand.unavailable ? ' \u2014 locked' : ''), cand.value);
          if ((cand.unavailable && cand.value !== value) || cand.context) opt.disabled = true;
          if (cand.unavailable) opt.title = cand.unavailable;
          (group ?? sel).append(opt);
        }
        if (locked.length) {
          const toggle = h('label', 'oe-show-all small');
          const cb = h('input');
          cb.type = 'checkbox';
          cb.checked = this.showAllChoices;
          cb.onchange = () => { this.showAllChoices = cb.checked; this.render(); };
          toggle.append(cb, ` Show all (${locked.length} locked)`);
          field.append(toggle);
        }
        const chosen = cands.find((x) => x.value === value);
        if (chosen?.unavailable) queueMicrotask(() => field.append(h('div', 'oe-locked-why', 'Not available yet: ' + chosen.unavailable)));
        if (typeof value === 'string' && value && !cands.some((x) => x.value === value)) sel.append(new Option(formatParamValue(state, spec, value), value));
        sel.value = typeof value === 'string' ? value : '';
        sel.addEventListener('change', () => this.update(c, slot, { [spec.name]: sel.value || undefined }));
        field.append(sel);
        if (!cands.length && spec.type !== 'enum') field.append(h('span', 'muted small', 'no known candidates'));
      }
    }
    return field;
  }

  private initialBudget(c: Character, order: Order): string {
    const { state, rules } = this.ui;
    const army = isArmyMove(order.code) && prospectiveArmy(state, c);
    const points = order.code === 'move_navy' ? rules.movement.navyPoints : army ? armyAllowance(state, army, [], order.code === 'force_march' || order.params.forcedMarch === true, rules) : rules.movement.characterPoints;
    return `0 / ${fmt(points)} MP`;
  }

  private async buildPath(c: Character, code: string, name: string, start: string[]): Promise<void> {
    let path = [...start];
    let warning = '';
    this.ui.map.centerOn(path.at(-1) ?? c.hex);
    for (;;) {
      const mine = characterOrders(this.ui.state.pendingOrders, c.id);
      const slot = mine.findIndex(o => o.code === code);
      const cur = mine[slot];
      if (!cur) return;
      const p = previewRoute(this.ui.state, c, cur, this.ui.rules);
      const budget = p && !p.error ? `${fmt(p.fullCost)} / ${fmt(p.allowance)} MP` : this.initialBudget(c, cur);
      const hex = await this.ui.map.pickHex(`${warning || budget} | Click next hex | Esc finishes`);
      if (!hex || this.characterId !== c.id) return;
      const candidate = extendPath(this.ui.state, c, code, path, hex, this.ui.rules);
      if (candidate === path) continue;
      warning = this.update(c, slot, isMovementOrder(code) ? { [name]: candidate, destination: undefined } : { [name]: candidate });
      if (!warning) path = candidate;
    }
  }

  /** Highlight the route of the selected character's movement order. */
  /** Keep hovering entirely speculative. Only a valid drop writes an order. */
  previewDestination(from: HexId, to: HexId, banner: boolean): DestinationPreview | null {
    const { state, rules, registry } = this.ui;
    if (state.gameOver) return null;
    const here = Object.values(state.characters).filter(c =>
      c.hex === from && c.nationId === state.playerNationId && canAct(c) && (!banner || commandedArmy(state, c)));
    const c = here.find(c => c.id === this.characterId) ?? here.find(c => commandedArmy(state, c)) ?? here[0];
    if (!c) return null;
    const army = prospectiveArmy(state, c);
    const leads = willLeadCompany(state,c);
    const sailing = army && (isWater(state.hexes[from]?.terrain) || isWater(state.hexes[to]?.terrain));
    const code = sailing ? 'move_navy' : army ? 'move_army' : leads ? 'move_company' : 'move_character';
    const label = (sailing ? 'Move Navy' : army ? 'Move Army' : leads ? 'Move Company' : 'Move Character') + ' | ' + c.name;
    const mine = characterOrders(state.pendingOrders, c.id);
    const index = mine.findIndex(o => isMovementOrder(o.code));
    const slot = index < 0 ? mine.length : index;
    if (slot >= orderSlots(rules, c)) return { message: label + ' | Clear an order slot first' };
    if (!army && isWater(state.hexes[from]?.terrain)) return { message: label + ' | Cannot leave at sea' };
    if (to === from) return { message: label + ' | Drag to destination | Esc cancels' };
    const previous = mine[slot];
    const params = previous && (previous.code === code || (army && isArmyMove(previous.code))) ? previous.params : {};
    let order: Order = { characterId: c.id, code, params: cleanParams({ ...params, destination: to, path: undefined }) };
    let route = previewRoute(state, c, order, rules);
    let target = label + ' | ' + hexLabel(to) + ' | ';
    if (!route || route.error) return { message: target + (route?.error || 'No route') };
    // Out of normal movement but a forced march gets there: offer Force March Army (orange path).
    let forcedFrom: number | undefined;
    if (army && order.code !== 'move_navy' && route.outOfPoints) {
      const normal = route.allowance;
      const forcedOrder: Order = { ...order, code: 'force_march', params: cleanParams({ ...order.params, forcedMarch: undefined }) };
      const forced = previewRoute(state, c, forcedOrder, rules);
      if (forced && !forced.error && !forced.outOfPoints) {
        order = forcedOrder;
        route = forced;
        forcedFrom = forced.costs.filter((x) => x <= normal).length;
        target = 'Forced march | ' + c.name + ' | ' + hexLabel(to) + ' | ';
      }
    }
    const cost = fmt(route.fullCost) + ' / ' + fmt(route.allowance) + ' MP';
    const error = route.hungry ? 'The army ' + route.hungry : route.outOfPoints ? 'Out of range ' + cost : validateOrder(state, c.nationId, order, { rules, registry })[0];
    if (error) return { message: target + error, path: route.route, costs: route.costs, army: !!army, forcedFrom };
    const pending = state.pendingOrders;
    return {
      message: target + cost + (previous ? ' | Release to change move' : ' | Release to move'),
      path: route.route, costs: route.costs, army: !!army, forcedFrom,
      commit: () => {
        if (state !== this.ui.state || pending !== state.pendingOrders || c.hex !== from) return;
        this.ui.selectCharacter(c.id);
        this.write(c, slot, order);
      },
    };
  }

  private updatePreview(c: Character): void {
    const { state, rules } = this.ui;
    // Stand and Defend: show the three guarded sides on the map.
    const stand = characterOrders(state.pendingOrders, c.id).find((o) => o.code === 'stand_and_defend');
    const standArmy = stand && commandedArmy(state, c);
    const d = stand ? EDGE_NAMES.indexOf(String(stand.params.side ?? '').toUpperCase() as (typeof EDGE_NAMES)[number]) : -1;
    this.ui.map.setGuardSides(standArmy && d >= 0 ? { hex: standArmy.hex, sides: [(d + 5) % 6, d, (d + 1) % 6] } : null);
    const move = characterOrders(state.pendingOrders, c.id).find((o) =>
      isMovementOrder(o.code) && (o.params.destination || (Array.isArray(o.params.path) && o.params.path.length)));
    const p = move ? previewRoute(state, c, move, rules) : null;
    if (!p || !p.reachable.length) {
      this.ui.map.setHighlight([]);
      return;
    }
    this.ui.map.setHighlight([p.route[0]!, ...p.reachable], p.costs, isArmyMove(move!.code));
  }
}

const fmt = (n: number): string => (Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100));

/** Non-agent orders that can hurt the character who gives them. */
const RISKY_CODES = new Set(['challenge']);

/** Orders whose price depends on the parameters chosen (the menu shows a starting cost). */
const VARIABLE_COST = new Set(['cast_spell','market_buy','market_sell','nation_sell','recruit','create_army','build_ships','train_troops','equip_troops','caravan_transport','nation_transport','pick_up_food','drop_food','offer_ransom']);

function priceIcons(price: Price, variable = false): HTMLElement {
  const box = h('span', 'order-price');
  const icons = { ...RESOURCE_ICONS, gold: 'gold', health: 'heart' } as const;
  for (const key of Object.keys(icons) as (keyof Price)[]) {
    const value = price[key];
    if (!value) continue;
    const pill = h('span', 'oo-pill cost', icon(icons[key], 'sm'), h('b', '', '\u2212' + value.toLocaleString()));
    pill.title = `Costs ${value.toLocaleString()} ${key}${variable ? ' (starting cost; changes with your choices)' : ''}`;
    box.append(pill);
  }
  if (variable && box.childElementCount) box.prepend(h('small', '', 'from'));
  return box;
}

/**
 * Filter a candidate tree but keep, for every kept entry, one entry at each shallower depth of its
 * group (preferring known/context ones), so an indented choice is never shown under another family.
 */
function withTreeParents(cands: Candidate[], keep: (c: Candidate) => boolean): Candidate[] {
  const out = new Set(cands.filter(keep));
  for (const c of [...out]) {
    if (!c.group || !c.depth) continue;
    for (let d = 0; d < c.depth; d++) {
      const level = cands.filter((x) => x.group === c.group && x.depth === d);
      if (!level.length || level.some((x) => out.has(x))) continue;
      out.add(level.find((x) => x.context) ?? level[0]!);
    }
  }
  return cands.filter((c) => out.has(c));
}

/** "Order details": difficulty chip, the lead sentence, then one glyph row per fact (terms carry tooltips). */
export function orderDetailsCard(text: string, rules: RulesConfig): HTMLElement {
  const d = orderDetail(text);
  const seen = new Set<number>();
  const summary = h('summary', '', 'Order details');
  if (d.difficulty) summary.append(h('span', 'oe-diff oe-diff-' + d.difficulty.toLowerCase().replace(' ', '-'), d.difficulty));
  const body = h('div', 'oe-desc small', appendAdvice(h('p', 'oe-lead'), d.lead, rules, seen));
  if (d.points.length) body.append(h('ul', 'oe-points', ...d.points.map((p) => h('li', '', icon(p.glyph, 'sm'), appendAdvice(h('span'), p.text, rules, seen)))));
  for (const row of d.rows) { const line = h('div', 'glyph-row-line'); appendValues(line, row, true); body.append(line); }
  return h('details', 'oe-description', summary, body);
}
