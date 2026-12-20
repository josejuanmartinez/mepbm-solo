import { Adviser } from './panels/adviser';
import { SelectionVoice } from './voices';
import { bottomPages } from './panels/bottom';
import { setCharacterView, setPcView } from './panels/portraits';
import { characterSheet } from './panels/characterSheet';
import { showEncounter } from './panels/encounter';
import { encounterTitle } from '../engine/encounters';
import { nationShield } from './heraldry';
import { knownPcAt } from './map/renderer';
import { playback } from './logic/stories';
import { settlementScene, courtScene } from './panels/scenery';
import { setNationGlyphs } from './panels/resultLine';
/**
 * Main game screen: top bar, left tabs (Nation/Characters/Armies/Intel), the
 * Canvas map, bottom panel (hex info + order editor), orders summary, end turn,
 * report viewer, save/load and keyboard shortcuts.
 */
import { generateBotOrders, generateNationOrders } from '../engine/ai';
import { allyNations, allyPlans, type AllyPlans } from './logic/allyPlans';
import { applyLetters } from '../engine/ai/requests';
import { callKey, openAllyCall, openLetterAt, openLetterComposer, pendingCalls, type LetterHost } from './panels/letters';
import { renderStandings } from './panels/standings';
import { turnResultCards } from './logic/turnResults';
import { expectedGold } from './logic/orderPicker';
import { promptOffers } from './panels/offers';
import { getDefaultRegistry, type OrderRegistry } from '../engine/orders';
import { RULES } from '../engine/rules';
import { capitalOf, isCharacterVisible, nationName, type HexSet } from '../engine/state';
import { hexLabel } from '../engine/hex';
import { economyForecast, storesByPc } from './logic/nation';
import { ownedPcs, pcProduction } from '../engine/economy';
import { playScenes } from './replay';
import { replayScenes } from './logic/replay';
import { calendar } from '../engine/calendar';
import { endTurn } from '../engine/turn';
import { RANK_KINDS, RESOURCE_KINDS, type Character, type CharacterId, type GameState, type HexId, type Order, type OrdersByNation, type ResourceKind, type RulesConfig } from '../engine/types';
import type { GameUi } from './context';
import { icon, RESOURCE_ICONS, type IconName } from './icons';
import { commandedArmy } from '../engine/army';
import { rankSymbol } from './panels/widgets';
import { onSoundChange, setSoundEnabled, sfx, soundEnabled } from './sound';
import { canAct, nextInCycle, orderProgress, ordersSummary } from './logic/orders';
import { matchShortcut, type ShortcutAction } from './logic/shortcuts';
import type { SaveFile } from './logic/save';
import { MapView } from './map';
import type { DestinationPreview } from './map/MapView';
import { closeTopModal, confirmDialog, hasOpenModal, nextPaint, openModal, showTurnResolution, toast } from './modal';
import { button, h } from './panels/dom';
import { renderHexInfo } from './panels/hexInfo';
import { renderLayersPanel } from './panels/layersPanel';
import { renderLegend } from './panels/legend';
import { OrderEditor } from './panels/orderEditor';
import { renderHelp, renderOrdersSummary, renderReportViewer } from './panels/reportViews';
import { ownCharacters, renderArmiesTab, renderCharactersTab, renderIntelTab, renderNationTab } from './panels/sidebar';
import { autosave, openSaveMenu } from './saveMenu';
import { showEndScreen } from './screens/endScreen';

type Tab = 'nation' | 'characters' | 'armies' | 'intel';
const TABS: { id: Tab; label: string; icon: IconName }[] = [
  { id: 'nation', label: 'Nation', icon: 'shield' },
  { id: 'characters', label: 'Characters', icon: 'figure' },
  { id: 'armies', label: 'Armies', icon: 'banner' },
  { id: 'intel', label: 'Intel', icon: 'eye' },
];

const RESOURCE_TITLES: Record<ResourceKind, string> = { food: 'Food', timber: 'Timber', ore: 'Ore', mounts: 'Mounts', leather: 'Leather', rare: 'Mithril' };
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const signedText = (v: number): string => (v > 0 ? '+' : v < 0 ? '\u2212' : '\u00b1') + Math.abs(v);

export interface GameScreenOptions {
  difficulty?: string;
  /** Called to go back to the title screen. */
  onQuit(): void;
  /** Called when a save is loaded from the in-game menu. */
  onLoad(file: SaveFile): void;
  /** Show the latest report right away (e.g. after loading). */
  showLatestReport?: boolean;
}

export class GameScreen implements GameUi, LetterHost {
  state: GameState;
  readonly map: MapView;
  readonly rules: RulesConfig = RULES;
  readonly registry: OrderRegistry = getDefaultRegistry();

  private tab: Tab = 'characters';
  private selectedChar: CharacterId | null = null;
  private lastCharacter: CharacterId | null = null;
  private readonly voice = new SelectionVoice();
  private readonly cycleBar = h('div', 'cycle-bar');
  private readonly orderSection = h('section', 'panel-sec');
  private readonly hexSection = h('section', 'panel-sec');
  private hex: HexId | null = null;
  private busy = false;
  private readonly cleanups: (() => void)[] = [];

  private readonly shell: HTMLElement;
  private readonly topInfo = h('div', 'topbar-info');
  private readonly tabBar = h('nav', 'tab-bar');
  private readonly tabBody = h('div', 'tab-body');
  private readonly left = h('aside', 'left-panel');
  private readonly bottom = h('aside', 'bottom-panel');
  private readonly hexInfo = h('div', 'hex-info');
  private readonly hexChars = h('div', 'hex-chars');
  private readonly editorEl = h('div', 'order-editor');
  private readonly editor: OrderEditor;
  private readonly adviser: Adviser;
  private readonly ordersBtn: HTMLButtonElement;
  private readonly sealBtn: HTMLButtonElement;
  private reportEl: HTMLElement | null = null;
  private closeEnd: (() => void) | null = null;
  private readonly gameOverPlaque = h('button', 'plaque game-over no-sfx');
  /** Allied bots' orders for the current turn (computed once per turn) and what they mean on the map. */
  private allyOrderCache: { turn: number; orders: OrdersByNation } | null = null;
  plans: AllyPlans = { routes: [], marks: {} };
  /** Ally orders with the player's accepted letters applied (what the allies will really do). */
  private effectiveAllyOrders: OrdersByNation = {};
  /** Ally calls for help the player answered or turned down this turn. */
  private dismissedCalls = { turn: 0, keys: new Set<string>() };
  /** Turn whose calls for help were already announced with a toast. */
  private announcedCalls = -1;
  private readonly standings = h('div', 'standings');
  /** Allegiance offers already shown this session. */
  private shownOffers = new Set<string>();

  constructor(
    root: HTMLElement,
    state: GameState,
    private readonly opts: GameScreenOptions,
  ) {
    this.voice.onLine = (c, text) => this.speak(c, text);
    this.state = state;
    setNationGlyphs(state);
    const mapHost = h('div', 'map-host');
    const orders = h('aside', 'orders-panel');
    orders.setAttribute('aria-label', 'Character orders');
    const table = h('div', 'map-table', h('div', 'map-row', mapHost, orders), this.bottom);
    this.ordersBtn = button('Orders', 'btn', () => this.openOrdersSummary(), 'Orders summary (O)');
    this.ordersBtn.dataset.tour = 'orders';
    this.sealBtn = button(h('span', '', icon('hourglass'), h('span', 'seal-text', 'END TURN')), 'seal-btn no-sfx', () => void this.endTurnFlow(), 'Seal the orders and end the turn (Ctrl+Enter)');
    this.sealBtn.setAttribute('aria-label', 'End turn');
    const soundBtn = button(icon(soundEnabled() ? 'soundOn' : 'soundOff'), 'btn icon', () => setSoundEnabled(!soundEnabled()), 'Sound effects on/off');
    this.cleanups.push(onSoundChange((on) => {
      if (!on) this.voice.stop();
      soundBtn.replaceChildren(icon(on ? 'soundOn' : 'soundOff'));
    }));
    const reportBtn = button(h('span', '', icon('scroll'), ' Report'), 'btn', () => this.openReport(), 'Latest turn dispatches (R)');
    reportBtn.dataset.tour = 'report';
    const top = h(
      'header',
      'topbar',
      button(h('span', '', icon('figure'), h('span', 'roster-label', ' Roster')), 'btn roster-toggle', () => this.toggle('left'), 'Toggle roster and nation panels (Q)'),
      this.topInfo,
      h('div', 'topbar-spacer'),
      this.ordersBtn,
      reportBtn,
      button(icon('chest'), 'btn icon', () => this.openSaveMenu(), 'Save / load (Ctrl+S)'),
      soundBtn,
      button(icon('help'), 'btn icon', () => this.openHelp(), 'Keyboard shortcuts (?)'),
      button('Menu', 'btn', () => void this.quit(), 'Back to the title screen (Esc)'),
      button(icon('menu'), 'btn icon', () => this.toggle('bottom'), 'Toggle bottom panel (E)'),
      this.gameOverPlaque,
      this.sealBtn,
    );
    this.gameOverPlaque.type = 'button';
    this.gameOverPlaque.title = 'The war is over: show the outcome';
    this.gameOverPlaque.addEventListener('click', () => this.openEndScreen());
    for (const t of TABS) {
      const player = this.state.nations[this.state.playerNationId];
      const symbol = t.id === 'nation' && player ? nationShield(player.color, player.id, this.state.scenarioId) : icon(t.icon);
      const b = button(h('span', 'tab-inner', symbol, h('span', 'tab-label', t.label)), 'tab', () => this.setTab(t.id), `${t.label} (${TABS.indexOf(t) + 1})`);
      b.dataset.tab = t.id;
      this.tabBar.append(b);
    }
    this.left.append(this.tabBar, this.tabBody);
    const layers = h('div', 'layers');
    const legend = h('div', 'legend');
    this.orderSection.append(this.editorEl);
    this.hexSection.classList.add('hex-panel');
    this.hexSection.append(this.hexInfo);
    this.bottom.setAttribute('aria-label', 'Character, army and location');
    this.bottom.append(
      this.cycleBar, this.orderSection, this.hexSection,
    );
    this.shell = h('div', 'app-shell game hide-left', top, h('main', 'game-main', this.left, table));
    root.replaceChildren(this.shell);

    this.cleanups.push(bottomPages(this.bottom));
    this.map = new MapView(mapHost);
    this.map.setState(state);
    setCharacterView((c) => characterSheet(this.state, c, this.state.playerNationId, this.rules));
    setPcView((hex) => {
      const info = h('div', 'pc-popup-info');
      renderHexInfo(info, { inspection: true, state: this.state, viewer: this.state.playerNationId, visible: this.visible(), hex, allyMarks: this.plans.marks[hex] ?? [], onSelectCharacter: (id) => this.selectCharacter(id, true) });
      const pc = knownPcAt({ state: this.state, viewer: this.state.playerNationId, visible: this.visible() }, this.state.hexes[hex]!);
      return h('div', 'living-inspection', pc ? settlementScene(this.state, pc, hex) : null, info);
    });
    // Allied hints: a stack of letters; each one opens / closes its hint on the map.
    mapHost.append(this.hintTray, this.standings);
    this.map.onHintsChange = () => this.renderHintTray();
    renderLayersPanel(layers, this.map);
    renderLegend(legend);
    // Layers: a small menu that opens on hover or focus. Legend: its own horizontal strip along the map's foot.
    const layersMenu = h('div', 'layers-menu',
      button(h('span', '', icon('eye', 'sm'), ' Layers'), 'btn atlas-btn', () => layersMenu.classList.toggle('open'), 'Map layers'),
      h('div', 'layers-pop', layers));
    layersMenu.addEventListener('mouseleave', () => layersMenu.classList.remove('open'));
    const legendStrip = h('section', 'legend-strip', button(icon('close', 'sm'), 'btn small icon legend-close', () => toggleLegend(false), 'Close the legend'), legend);
    legendStrip.hidden = true;
    const legendBtn = button(h('span', '', icon('scroll', 'sm'), ' Legend'), 'btn atlas-btn', () => toggleLegend(legendStrip.hidden !== false), 'Map legend');
    legendBtn.setAttribute('aria-pressed', 'false');
    const toggleLegend = (on: boolean): void => {
      legendStrip.hidden = !on;
      legendBtn.setAttribute('aria-pressed', String(on));
    };
    const owners = button(h('span', '', icon('shield', 'sm'), ' Owners'), 'btn owners-btn', () => {
      const on = !this.map.getLayers().owners;
      this.map.setLayers({ owners: on });
      owners.setAttribute('aria-pressed', String(on));
    }, 'Show settlement owners in place of units');
    owners.setAttribute('aria-pressed', 'false');
    mapHost.append(legendStrip, h('div', 'atlas-controls', layersMenu, legendBtn, owners));
    this.editor = new OrderEditor(this.editorEl, orders, this, direction => this.run(direction));
    this.adviser = new Adviser(mapHost,this,{
      expenses: () => this.topInfo.querySelector<HTMLElement>('.gold-total')?.focus(),
      choose: () => {
        const input = orders.querySelector<HTMLButtonElement>('.oe-slot.empty .oe-select');
        input?.scrollIntoView({block:'nearest'});
        input?.click();
      },
      fix: code => {
        const mine = this.state.pendingOrders.filter(o => o.characterId === this.selectedChar);
        const slot = orders.querySelectorAll<HTMLElement>('.oe-slot')[mine.findIndex(o => o.code === code)];
        slot?.scrollIntoView({block:'nearest'});
        const pick = slot?.querySelector<HTMLButtonElement>('.oe-pick-map');
        if (pick) pick.click();
        else slot?.querySelector<HTMLElement>('.oe-params input,.oe-params select,.oe-select')?.focus();
      },
      encounter: () => showEncounter(this, () => this.renderProgress()),
      review: () => this.openOrdersSummary(),
      openTab: (tab) => this.setTab(tab),
      showPanel: (side) => this.shell.classList.remove(`hide-${side}`),
      alliedPlans: (open) => this.tourAlliedPlans(open),
      letter: (hex) => {
        // Guided tour: show the letter card at a place, or close it (null).
        document.querySelector<HTMLButtonElement>('.letter-card .letter-close')?.click();
        if (hex && this.allies().length) openLetterAt(this, hex);
      },
    });
    this.cleanups.push(() => this.adviser.destroy());
    this.map.destinationPreview = (from, to, banner) =>
      this.busy || this.reportEl || hasOpenModal() ? null : this.editor.previewDestination(from, to, banner);
    this.cleanups.push(this.map.onHexClick((hex) => { this.map.unanchor(); this.showHex(hex, false); }));
    this.cleanups.push(this.map.onHexContext((hex, move) => this.hexMenu(hex, move)));
    this.cleanups.push(this.map.onVisibilityChange(() => this.refresh()));

    const onKey = (e: KeyboardEvent): void => this.onKey(e);
    window.addEventListener('keydown', onKey);
    this.cleanups.push(() => window.removeEventListener('keydown', onKey));

    const openZoom = mapHost.clientWidth >= 650 ? 56 : 49;
    this.focusTurnStart(openZoom);
    this.refresh();
    if (this.selectedChar) this.selectCharacter(this.selectedChar);
    // Opening shot: the capital first, then a glide to the first character, who answers the call.
    const cap = capitalOf(state, state.playerNationId);
    const first = this.selectedChar ? state.characters[this.selectedChar] : undefined;
    // It waits until the briefing (or any other dialog) is closed: the glide must be seen and heard.
    if (cap && first && !state.gameOver) {
      this.map.centerOn(cap.hex, openZoom);
      let t = 0, stopped = false;
      const glide = (): void => {
        if (stopped) return;
        if (document.querySelector('.overlay, .modal-backdrop')) { t = window.setTimeout(glide, 250); return; }
        t = window.setTimeout(() => {
          if (stopped || this.selectedChar !== first.id) return;
          this.map.centerOn(first.hex, openZoom, 1200);
          this.voice.select(first, state.scenarioId);
        }, 700);
      };
      t = window.setTimeout(glide, 300);
      this.cleanups.push(() => { stopped = true; clearTimeout(t); });
    }
    if (state.gameOver) this.openEndScreen();
    else if (opts.showLatestReport && state.history.length) this.openReport();
    if (!state.gameOver) this.promptOffers();
  }

  /** Speech bubble over a character while their voice line plays; follows the camera. */
  private speak(c: Character, text: string): void {
    if (this.adviser?.root.classList.contains('touring')) return; // the tour's bubble has the floor
    document.querySelector('.voice-bubble')?.remove();
    const bubble = document.createElement('div');
    bubble.className = 'voice-bubble';
    bubble.textContent = text;
    document.body.append(bubble);
    const until = performance.now() + 2200;
    const place = (): void => {
      const p = this.map.hexClientPoint(c.hex);
      if (!bubble.isConnected) return;
      if (!p || performance.now() > until || this.selectedChar !== c.id) { bubble.remove(); return; }
      const inside = p.x > p.rect.left && p.x < p.rect.right && p.y > p.rect.top && p.y < p.rect.bottom;
      bubble.style.visibility = inside ? 'visible' : 'hidden';
      bubble.style.left = `${p.x}px`;
      // above the figure, clear of its name tag
      bubble.style.top = `${p.y - p.radius * 0.75}px`;
      requestAnimationFrame(place);
    };
    place();
  }

  destroy(): void {
    document.querySelector('.voice-bubble')?.remove();
    this.voice.stop();
    for (const c of this.cleanups) c();
    this.map.destroy();
    this.reportEl?.remove();
    this.closeEnd?.();
  }

  /** The campaign is over: show the end screen (victory / defeat, rankings, stats). */
  openEndScreen(): void {
    this.closeEnd?.();
    this.reportEl?.remove();
    this.reportEl = null;
    const close = showEndScreen(this.state, {
      onReport: () => this.openReport(),
      onKeepViewing: () => toast('The war is over. You can still explore the map, the reports and the intel.', 'info', 5000),
      onTitle: () => this.opts.onQuit(),
    });
    this.closeEnd = (): void => {
      close();
      this.closeEnd = null;
    };
  }

  // ----------------------------------------------------------------- GameUi

  visible(): HexSet {
    return this.map.getVisible();
  }

  selectedCharacterId(): CharacterId | null {
    return this.selectedChar;
  }

  selectCharacter(id: CharacterId | null, centre = false): void {
    const c = id ? this.state.characters[id] : undefined;
    if (!c || c.nationId !== this.state.playerNationId || c.status === 'dead') {
      if (this.hex) this.showHex(this.hex);
      return;
    }
    if (this.selectedChar !== c.id && !this.state.gameOver) this.voice.select(c, this.state.scenarioId);
    this.lastCharacter = this.selectedChar = c.id;
    this.hex = c.hex;
    if (centre) this.map.centerOn(c.hex);
    this.map.select(c.hex, c.id);
    this.shell.classList.remove('hide-bottom');
    this.renderFocus();
    if (this.tab === 'characters') {
      this.renderTab();
      this.tabBody.querySelector('.selected')?.scrollIntoView({ block: 'nearest' });
    }
  }

  showHex(hex: HexId, centre = false): void {
    this.voice.stop();
    this.selectedChar = null;
    this.hex = hex;
    if (centre) this.map.centerOn(hex, Math.max(this.map.getCamera().zoom, 30));
    this.map.select(hex);
    this.shell.classList.remove('hide-bottom');
    this.renderFocus();
    if (this.tab === 'characters') this.renderTab();
  }

  private focusTurnStart(zoom?: number): void {
    this.voice.stop();
    const state = this.state;
    const available = ownCharacters(this).filter(canAct);
    const unfinished = orderProgress(ordersSummary(state, this.registry, this.rules)).unfinished;
    const preferred = available.find(c => c.id === this.lastCharacter);
    // A new turn opens on the first character still waiting for orders.
    const first = available.find(c => c.id === unfinished[0]) ?? preferred ?? available[0];
    this.selectedChar = this.lastCharacter = state.gameOver ? null : first?.id ?? null;
    this.hex = this.selectedChar ? state.characters[this.selectedChar]!.hex : capitalOf(state, state.playerNationId)?.hex ?? null;
    if (this.hex) this.map.centerOn(this.hex, zoom);
    this.map.select(this.hex, this.selectedChar);
  }

  private renderFocus(): void {
    this.orderSection.hidden = !this.selectedChar;
    this.hexSection.hidden = !!this.selectedChar;
    this.editor.setCharacter(this.selectedChar);
    if (!this.selectedChar) this.renderHex();
    this.renderProgress();
  }

  private renderProgress(): void {
    const rows = ordersSummary(this.state, this.registry, this.rules);
    const progress = orderProgress(rows);
    this.adviser.update(rows,this.hex);
    const review = button(progress.ready + ' of ' + progress.total + ' characters ready', 'progress-review', () => this.openOrdersSummary(), 'Review orders (O)');
    const meter = h('span', 'ready-meter');
    meter.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < progress.total; i++) meter.append(h('i', i < progress.ready ? 'ready' : ''));
    review.prepend(meter);
    const notes = [];
    if (progress.missing) notes.push(progress.missing + (progress.missing === 1 ? ' order left' : ' orders left'));
    if (progress.invalid) notes.push(progress.invalid + ' invalid');
    const status = h('div', 'cycle-status', review, h('span', '', notes.join(' / ')));
    status.setAttribute('aria-live', 'polite');
    if (progress.unfinished.length) status.append(button('Next unfinished (N)', 'link-btn', () => this.run('nextIdle'), 'Next unfinished character'));
    const expand = button(this.bottom.classList.contains('expanded') ? 'Shrink' : 'Expand', 'link-btn expand-panel', () => {
      const expanded = this.bottom.classList.toggle('expanded');
      expand.textContent = expanded ? 'Shrink' : 'Expand';
      expand.setAttribute('aria-expanded', String(expanded));
    }, 'Change the height of the bottom panel');
    expand.setAttribute('aria-expanded', String(this.bottom.classList.contains('expanded')));
    this.cycleBar.replaceChildren(status, expand);
    const encounter = this.state.encounters?.[this.state.playerNationId];
    if (encounter && !this.state.gameOver) {
      const replied = this.state.pendingOrders.some((o) => o.code === 'respond_encounter');
      const label = (replied ? 'Reply set' : 'Encounter') + ' - ' + encounterTitle(encounter);
      this.cycleBar.append(button(label, 'btn encounter-btn ' + (replied ? '' : 'primary'), () => this.run('encounter'), 'Respond to encounter (J)'));
    }
    const hexHeading = this.hexInfo.querySelector('.hex-summary > h3');
    hexHeading?.querySelector('.return-character')?.remove();
    if (hexHeading && !this.selectedChar && !this.state.gameOver && progress.total) {
      const last = this.lastCharacter && this.state.characters[this.lastCharacter];
      const resume = last && canAct(last) && last.nationId === this.state.playerNationId ? last : rows.find(r => canAct(r.character))?.character;
      if (resume) hexHeading.append(button('\u2190 ' + resume.name, 'btn return-character', () => this.selectCharacter(resume.id, true), 'Return to character'));
    }
    // Orders no longer complete: the finish dialog may be offered again (see nextCharacter).
    if (!progress.complete) this.completeSeen = '';
    this.ordersBtn.replaceChildren(icon('quill'), ' Orders ' + progress.ready + '/' + progress.total);
    if (progress.complete) this.ordersBtn.append(icon('check', 'sm'));
    this.ordersBtn.classList.toggle('warn', !progress.complete);
    this.sealBtn.classList.toggle('ready', progress.complete && !this.state.gameOver);
  }

  /** Turn whose finish dialog was offered by tabbing on ('' = not offered since orders were last incomplete). */
  private completeSeen = '';

  private readonly hintTray = h('div', 'hint-tray');

  // ----------------------------------------------------------------- letters (LetterHost)

  allies(): string[] {
    return allyNations(this.state);
  }

  allyOrders(): OrdersByNation {
    return this.effectiveAllyOrders;
  }

  lettersChanged(): void {
    this.updateAllyPlans();
    this.renderHintTray();
  }

  /** Right-click menu beside a hex: move the selected unit there (if possible) and write a letter about it. */
  private hexMenu(hex: HexId, move?: DestinationPreview): void {
    const canWrite = !this.state.gameOver && this.allies().length > 0;
    if (!move) {
      if (canWrite) openLetterAt(this, hex);
      return;
    }
    const menu = h('div', 'hex-menu');
    let close = (): void => {};
    menu.append(button(h('span', '', icon('boot', 'sm'), ' Move here'), 'hex-menu-item', () => { close(); move.commit?.(); }, move.message));
    if (canWrite) menu.append(button(h('span', '', icon('quill', 'sm'), ' Write a letter'), 'hex-menu-item', () => openLetterAt(this, hex), 'Ask an ally to come to this hex'));
    menu.tabIndex = -1;
    menu.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } });
    close = this.map.anchorAt(hex, menu);
    menu.focus({ preventScroll: true });
  }

  currentHex(): HexId | null {
    return this.hex;
  }

  /** Guided tour: unfold the allied plans and open the first letter (open), or put them back as they were. */
  private tourPlans: { unfolded: boolean; opened: boolean } | null = null;
  private tourAlliedPlans(open: boolean): void {
    const list = this.hintTray.querySelector<HTMLElement>('.hint-letters');
    const toggle = this.hintTray.querySelector<HTMLButtonElement>('.hint-tray-label');
    const first = list?.querySelector<HTMLButtonElement>('.hint-letter');
    if (open) {
      if (!list || !toggle || !first || this.tourPlans) return;
      this.tourPlans = { unfolded: list.hidden === true, opened: !first.classList.contains('open') };
      if (list.hidden) toggle.click();
      if (!first.classList.contains('open')) first.click();
      return;
    }
    const was = this.tourPlans;
    this.tourPlans = null;
    if (!was) return;
    if (was.opened && first?.classList.contains('open')) first.click();
    if (was.unfolded && list && !list.hidden) toggle?.click();
  }

  private renderHintTray(): void {
    const groups = this.map.hintGroups();
    this.hintTray.replaceChildren();
    const canWrite = !this.state.gameOver && this.allies().length > 0;
    this.hintTray.hidden = groups.length === 0 && !canWrite;
    if (this.dismissedCalls.turn !== this.state.turn) this.dismissedCalls = { turn: this.state.turn, keys: new Set() };
    const calls = canWrite ? pendingCalls(this, this.dismissedCalls.keys) : [];
    if (calls.length && this.announcedCalls !== this.state.turn) {
      this.announcedCalls = this.state.turn;
      const names = [...new Set(calls.map((x) => this.state.nations[x.nationId]?.name ?? x.nationId))];
      const who = names.length > 1 ? names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1] : names[0];
      setTimeout(() => toast(`${who} ask${names.length > 1 ? '' : 's'} for your help. Open the red HELP letter${calls.length > 1 ? 's' : ''} at the top of the map.`, 'info', 7000), 600);
    }
    if (canWrite) {
      const write = button(h('span', '', icon('quill', 'sm'), ' Write'), 'btn letter-write', () => openLetterComposer(this), 'Write to an ally: click a place on the map (or right-click any hex) to ask them to march there, bring their company or join yours');
      this.hintTray.append(write);
      for (const call of calls) {
        const nation = this.state.nations[call.nationId];
        const b = button(h('span', 'hint-letter-icon', icon('letter')), 'hint-letter call needs-you', () => openAllyCall(this, call, () => {
          this.dismissedCalls.keys.add(callKey(call));
          this.renderHintTray();
        }), (nation?.name ?? '') + ' asks for your help: ' + call.text);
        b.style.setProperty('--seal', nation?.color ?? '#a33');
        b.append(h('span', 'hint-alert', '!'), h('span', 'call-ribbon', 'HELP'));
        this.hintTray.append(b);
      }
    }
    if (!groups.length) return;
    // An ally needs us when its move ends (or acts) where we stand or act: flicker + (!).
    const needsUs = (group: readonly { nationId: string; path: HexId[] }[]): boolean => group.some((r) =>
      r.path.some((hex) => this.plans.marks[hex]?.some((m) => m.affectsPlayer && m.nationId === r.nationId)));
    const urgent = groups.filter(needsUs).length;
    const letters = h('div', 'hint-letters');
    const toggle = button(h('span', '', icon('letter', 'sm'), ' Allied plans (' + groups.length + ')', urgent ? h('span', 'hint-alert', ' (!)') : null), urgent ? 'hint-tray-label needs-you' : 'hint-tray-label', () => {
      letters.hidden = !letters.hidden;
      toggle.setAttribute('aria-expanded', String(!letters.hidden));
    });
    letters.hidden = urgent === 0;
    toggle.setAttribute('aria-expanded', String(urgent > 0));
    this.hintTray.append(toggle, letters);
    groups.forEach((group, i) => {
      const lead = group[0]!;
      const nation = this.state.nations[lead.nationId];
      const nations = [...new Set(group.map((r) => r.nationId))];
      const reply = group.find((r) => r.reply);
      const letter = button(h('span', 'hint-letter-icon', icon('letter')), reply ? 'hint-letter reply' : 'hint-letter', () => {
        const open = this.map.toggleHint(i);
        letter.classList.toggle('open', open);
        // Opening a letter takes the map to where that move ends.
        if (open) this.map.centerOn(lead.path[lead.path.length - 1]!);
      }, nations.map((id) => this.state.nations[id]?.name ?? id).join(' + ') + ': ' + this.map.hintText(group, lead));
      letter.style.setProperty('--seal', nation?.color ?? '#a33');
      if (reply) {
        // An answer to our letter: marked with a ribbon; its old route is drawn faded under the new one.
        letter.append(h('span', 'reply-ribbon', 'RE'));
        letter.title = 'Answer to your letter: ' + reply.reply + '\n' + letter.title;
      }
      if (needsUs(group)) {
        letter.classList.add('needs-you');
        letter.append(h('span', 'hint-alert', '(!)'));
        letter.title = 'Your ally needs you here. ' + letter.title;
      }
      if (nations.length > 1) letter.append(h('span', 'hint-count', String(nations.length)));
      letter.classList.toggle('open', this.map.isHintShown(i));
      letter.setAttribute('aria-pressed', String(this.map.isHintShown(i)));
      letter.addEventListener('click', () => letter.setAttribute('aria-pressed', String(this.map.isHintShown(i))));
      letters.append(letter);
    });
  }

  /** Recompute the allies' planned routes and letters (their orders are generated once per turn). */
  private updateAllyPlans(): void {
    if (this.state.gameOver) {
      this.plans = { routes: [], marks: {} };
      this.map.setAllyPlans(null);
      return;
    }
    if (this.allyOrderCache?.turn !== this.state.turn) {
      const orders: OrdersByNation = {};
      try {
        for (const id of allyNations(this.state)) orders[id] = generateNationOrders(this.state, id, { rules: this.rules, registry: this.registry });
      } catch (e) {
        console.error(e);
      }
      this.allyOrderCache = { turn: this.state.turn, orders };
    }
    this.effectiveAllyOrders = applyLetters(this.state, this.allyOrderCache.orders);
    this.plans = allyPlans(this.state, this.effectiveAllyOrders, this.rules, this.registry);
    for (const l of this.state.letters ?? []) {
      if (l.turn !== this.state.turn || !l.accepted || !l.characterId) continue;
      for (const r of this.plans.routes) {
        if (r.characterId !== l.characterId) continue;
        r.reply = l.reply;
        if (l.previousPath && l.previousPath.length > 1) r.previous = l.previousPath;
      }
    }
    this.map.setAllyPlans(this.plans);
  }

  setPendingOrders(orders: Order[]): void {
    this.state.pendingOrders = orders;
    this.map.syncOrders(this.rules);
    this.updateAllyPlans();
    this.renderTop();
    this.editor.render();
    this.renderProgress();
    if (this.tab === 'characters') this.renderTab();
  }

  // ----------------------------------------------------------------- rendering

  private refresh(): void {
    this.updateAllyPlans();
    this.renderHintTray();
    renderStandings(this.standings, this.state, this.rules, !this.busy);
    this.renderTop();
    this.renderTab();
    this.renderFocus();
  }

  private renderTop(): void {
    const s = this.state;
    const n = s.nations[s.playerNationId];
    const res = h('div', 'res-row');
    const stores = storesByPc(s, s.playerNationId, this.rules);
    for (const k of RESOURCE_KINDS) {
      // The total of all PC stores; hovering lists where it is kept and next turn's change at each PC.
      const total = n?.resources[k] ?? 0;
      const change = stores.reduce((sum, r) => sum + r.change[k], 0);
      const p = h('span', 'plaque res', icon(RESOURCE_ICONS[k]), String(total));
      p.tabIndex = 0;
      p.setAttribute('aria-label', `${RESOURCE_TITLES[k]}: ${total} stored in ${stores.length} population centres, ${signedText(change)} next turn`);
      const pop = h('div', 'res-pop', h('div', 'res-pop-head', icon(RESOURCE_ICONS[k]), `${RESOURCE_TITLES[k]} ${total}`, h('span', change < 0 ? 'neg' : 'pos', signedText(change) + '/turn')));
      const list = h('div', 'res-pop-list');
      for (const r of stores) {
        if (!r.stores[k] && !r.change[k]) continue;
        const line = button(h('span', 'res-pop-row', h('span', 'res-pop-name', r.pc.name + (r.pc.capital ? ' \u2605' : '')), h('small', '', hexLabel(r.pc.hex)),
          h('b', '', String(r.stores[k])), h('span', r.change[k] < 0 ? 'neg' : 'pos', '(' + signedText(r.change[k]) + ')')), 'res-pop-btn', () => this.showHex(r.pc.hex, true));
        list.append(line);
      }
      if (!list.childElementCount) list.append(h('div', 'muted small', 'None stored.'));
      pop.append(list);
      // The top bar scrolls horizontally (clipping overflow), so the popover is fixed-positioned.
      const place = (): void => {
        const r = p.getBoundingClientRect();
        pop.style.left = `${Math.max(4, Math.min(r.left, window.innerWidth - 250))}px`;
        pop.style.top = `${r.bottom}px`;
      };
      p.addEventListener('mouseenter', place);
      p.addEventListener('focusin', place);
      p.append(pop);
      res.append(p);
    }
    const next = expectedGold(s, this.rules, this.registry);
    const gold = h('span', 'plaque gold-total', icon('gold'), String(n?.gold ?? 0), h('span', `gold-next ${next.gold < 0 ? 'neg' : ''}`, `→ ${next.gold}`));
    gold.tabIndex = 0;
    gold.setAttribute('aria-label', `Gold ${n?.gold ?? 0}, expected next turn ${next.gold}`);
    gold.append(this.goldPopover(gold, n?.gold ?? 0, next));
    const nation = h('span', 'plaque nation', nationShield(n?.color ?? '#999', s.playerNationId, s.scenarioId), nationName(s, s.playerNationId));
    const visit = () => {
      if (!n) return;
      const armies = Object.values(s.armies).filter(a => a.nationId === n.id);
      openModal(n.name, h('div','living-inspection',courtScene(s,n.id),
        h('div','scene-roster',h('span','',n.gold+' gold'), h('span','',armies.length+' armies'), h('span','',n.victoryPoints+' victory points'))),
        [{ label:'Close' }], { wide:true });
    };
    nation.tabIndex = 0;
    nation.title = s.scenario.name + ' · Visit the throne room';
    nation.setAttribute('role','button');
    nation.onclick = visit;
    nation.onkeydown = e => { if(e.key==='Enter'||e.key===' ') { e.preventDefault(); visit(); } };
    const { season, year } = calendar(s);
    const date = h('span', 'season', season + ' ' + year);
    date.dataset.season = season;
    date.title = 'Seasons change every six turns. Local climate affects production. Map weather is decorative.';
    this.topInfo.replaceChildren(nation, h('span', 'plaque turn', h('strong', '', 'Turn ' + s.turn), date), gold, res);
    this.sealBtn.hidden = !!s.gameOver;
    this.gameOverPlaque.hidden = !s.gameOver;
    if (s.gameOver) {
      const outcome = s.gameOver.playerOutcome ?? 'draw';
      this.gameOverPlaque.className = `plaque game-over no-sfx ${outcome}`;
      this.gameOverPlaque.replaceChildren(icon(outcome === 'victory' ? 'crown' : outcome === 'defeat' ? 'swords' : 'flag'), outcome === 'victory' ? 'Victory' : outcome === 'defeat' ? 'Defeat' : 'Stalemate');
    }
  }

  /** Hover breakdown of the treasury: tax per PC, upkeep by item and every pending order's gold. */
  private goldPopover(anchor: HTMLElement, now: number, next: ReturnType<typeof expectedGold>): HTMLElement {
    const s = this.state;
    const n = s.nations[s.playerNationId];
    const f = economyForecast(s, s.playerNationId, this.rules);
    const row = (label: string, v: number, onClick?: () => void): HTMLElement => {
      const inner = h('span', 'res-pop-row gold-row', h('span', 'res-pop-name', label), h('span', v < 0 ? 'neg' : v > 0 ? 'pos' : 'muted', signedText(v)));
      return onClick ? button(inner, 'res-pop-btn', onClick) : inner;
    };
    const section = (title: string, total: number, rows: HTMLElement[]): HTMLElement =>
      h('div', 'gold-sec', h('div', 'gold-sec-head', h('span', '', title), h('b', total < 0 ? 'neg' : 'pos', signedText(total))), h('div', 'res-pop-list', ...(rows.length ? rows : [h('div', 'muted small', 'Nothing.')])));
    const taxRows = n ? ownedPcs(s, s.playerNationId)
      .map((pc) => ({ pc, g: pcProduction(s, pc, n.taxRate, this.rules).gold }))
      .filter((x) => x.g > 0).sort((a, b) => b.g - a.g)
      .map((x) => row(`${x.pc.name}${x.pc.capital ? ' \u2605' : ''} (${hexLabel(x.pc.hex)})`, x.g, () => this.showHex(x.pc.hex, true))) : [];
    const UP: Record<keyof typeof f.upkeepParts, string> = { characters: 'Characters', troops: 'Troops', ships: 'Ships', fortifications: 'Fortifications', docks: 'Docks' };
    const upRows = (Object.keys(UP) as (keyof typeof UP)[]).filter((k) => f.upkeepParts[k]).map((k) => row(UP[k], -f.upkeepParts[k]));
    const orderRows = next.lines.map((l) => row(l.label, l.gold));
    const pop = h('div', 'res-pop gold-pop',
      h('div', 'res-pop-head', icon('gold'), `Gold ${now}`, h('span', next.gold < 0 ? 'neg' : 'pos', `\u2192 ${next.gold}`)),
      section(`Taxes (${n?.taxRate ?? 0}%)`, f.income, taxRows),
      section('Upkeep', -f.upkeep, upRows),
      section('Orders this turn', -next.orders, orderRows));
    const place = (): void => {
      const r = anchor.getBoundingClientRect();
      pop.style.left = `${Math.max(4, Math.min(r.left, window.innerWidth - 300))}px`;
      pop.style.top = `${r.bottom}px`;
    };
    anchor.addEventListener('mouseenter', place);
    anchor.addEventListener('focusin', place);
    return pop;
  }

  private setTab(t: Tab): void {
    this.tab = t;
    if (this.shell.classList.contains('hide-left')) this.shell.classList.remove('hide-left');
    this.renderTab();
  }

  private renderTab(): void {
    for (const b of this.tabBar.querySelectorAll<HTMLButtonElement>('.tab')) b.classList.toggle('active', b.dataset.tab === this.tab);
    const scroll = this.tabBody.scrollTop;
    if (this.tab === 'nation') renderNationTab(this.tabBody, this);
    else if (this.tab === 'characters') renderCharactersTab(this.tabBody, this);
    else if (this.tab === 'armies') renderArmiesTab(this.tabBody, this);
    else renderIntelTab(this.tabBody, this);
    this.tabBody.scrollTop = scroll;
  }

  private renderHex(): void {
    renderHexInfo(this.hexInfo, { state: this.state, viewer: this.state.playerNationId, visible: this.visible(), hex: this.hex, allyMarks: this.hex ? this.plans.marks[this.hex] ?? [] : [], onSelectCharacter: (id) => this.selectCharacter(id, true) });
    const summary = h('div', 'hex-summary', h('h3', '', 'Hex'));
    for (const item of Array.from(this.hexInfo.children)) {
      if (!item.classList.contains('info-sec')) summary.append(item);
    }
    summary.append(this.hexChars);
    this.hexInfo.prepend(summary);
    this.renderHexChars();
  }

  private renderHexChars(): void {
    this.hexChars.replaceChildren();
    if (!this.hex) return;
    const mine = Object.values(this.state.characters).filter(
      (c) => c.hex === this.hex && c.nationId === this.state.playerNationId && c.status !== 'dead' && isCharacterVisible(c, this.state.playerNationId, this.visible()),
    );
    if (!mine.length) return;
    const row = h('div', 'chip-row', h('span', 'muted small', 'Give orders: '));
    for (const c of mine) {
      // Class glyphs (every rank the character has) and an army flag for commanders.
      const ranks = RANK_KINDS.filter((k) => c.ranks[k] > 0);
      const army = commandedArmy(this.state, c);
      const glyphs = h('span', 'chip-glyphs', ...ranks.map((k) => rankSymbol(k)), army ? icon('army', 'sm') : null);
      const tip = ranks.map((k) => `${k} ${c.ranks[k]}`).join(', ') + (army ? ` | commands ${army.name}` : '');
      const chip = button(h('span', '', glyphs, ` ${c.name}`), `chip${c.id === this.selectedChar ? ' active' : ''}${army ? ' commander' : ''}`, () => this.selectCharacter(c.id), `${c.name}: ${tip}`);
      row.append(chip);
    }
    this.hexChars.append(row);
  }

  private toggle(side: 'left' | 'bottom'): void {
    const hidden = this.shell.classList.toggle(`hide-${side}`);
    if (side === 'left' && !hidden) this.tabBody.querySelector('.selected')?.scrollIntoView({ block: 'nearest' });
  }

  // ----------------------------------------------------------------- dialogs

  private openOrdersSummary(): void {
    const body = h('div', 'summary-wrap');
    const m = openModal('Orders summary', body, [{ label: 'Close' }], { wide: true });
    const draw = (): void => {
      const r = renderOrdersSummary(body, this, (id) => {
        m.close();
        this.selectCharacter(id, true);
      });
      const progress = orderProgress(ordersSummary(this.state, this.registry, this.rules));
      const head = h('div', 'summary-head muted', `${progress.ready}/${progress.total} ready | ${progress.missing} missing | ${r.idle} without orders · ${r.issues} order(s) with problems`);
      body.prepend(head);
    };
    draw();
  }

  private openHelp(): void {
    openModal('Keyboard shortcuts', renderHelp());
  }

  private openSaveMenu(): void {
    openSaveMenu({ state: this.state, ...(this.opts.difficulty ? { difficulty: this.opts.difficulty } : {}), onLoad: (f) => this.opts.onLoad(f) });
  }

  private async quit(): Promise<void> {
    if (await confirmDialog('Leave game?', 'Return to the title screen. The game was autosaved after the last turn; orders written this turn are kept only if you save.', 'Leave')) {
      this.opts.onQuit();
    }
  }

  /** Show the report viewer (latest turn by default). */
  openReport(index = this.state.history.length - 1, closeLabel = 'Close'): void {
    this.reportEl?.remove();
    if (closeLabel === 'Close') sfx('open');
    const el = h('div', 'report-screen');
    this.reportEl = el;
    const close = (): void => {
      el.remove();
      if (this.reportEl === el) this.reportEl = null;
    };
    renderReportViewer(el, this, {
      history: this.state.history,
      index,
      closeLabel,
      onClose: close,
      onHex: (hex) => {
        close();
        this.showHex(hex, true);
      },
    });
    document.body.append(el);
  }

  // ----------------------------------------------------------------- end turn

  /** Show allegiance offers waiting for our answer. */
  promptOffers(): void {
    promptOffers(this.state, this.rules, this.shownOffers, () => {
      autosave(this.state, this.opts.difficulty);
      this.refresh();
    });
  }

  async endTurnFlow(): Promise<void> {
    if (this.busy || this.state.gameOver) return;
    if (this.map.isPicking()) this.map.cancelPick();
    const rows = ordersSummary(this.state, this.registry, this.rules);
    const progress = orderProgress(rows);
    const msg = h(
      'div', '',
      progress.complete
        ? h('div', 'finish-ready-msg', icon('check'), h('span', '', `All ${progress.total} orders set. Seal turn ${this.state.turn}?`))
        : h('p', '', 'Finish turn ' + this.state.turn + ' with the current orders?'),
      progress.missing ? h('p', 'warn', progress.missing + (progress.missing === 1 ? ' slot will remain empty.' : ' slots will remain empty.')) : null,
      progress.invalid ? h('p', 'warn', progress.invalid + (progress.invalid === 1 ? ' invalid order may fail.' : ' invalid orders may fail.')) : null,
      this.state.encounters?.[this.state.playerNationId] && !this.state.pendingOrders.some((o) => o.code === 'respond_encounter')
        ? h('p', 'warn', 'No encounter response. Your party will withdraw.') : null,
      h('p', 'muted', 'The AI will play the other nations.'),
    );
    if (!(await confirmDialog('End turn', msg, 'Seal orders'))) return;
    this.busy = true;
    this.adviser.root.hidden = true;
    sfx('seal');
    const hide = playback()==='fast' ? () => {} : showTurnResolution(this.state.turn);
    try {
      await nextPaint();
      if (playback()!=='fast') await sleep(700); // let the seal stamp land before the (blocking) resolution
      await nextPaint();
      // Allies follow the plans shown during the turn.
      const bots = applyLetters(this.state, { ...generateBotOrders(this.state), ...(this.allyOrderCache?.turn === this.state.turn ? this.effectiveAllyOrders : {}) });
      const res = endTurn(this.state, bots, { rules: this.rules, registry: this.registry });
      const before = this.state;
      this.state = res.state;
      setNationGlyphs(this.state);
      this.map.setState(this.state);
      autosave(this.state, this.opts.difficulty);
      hide();
      try {
        const cards = turnResultCards(before, this.state, res.reports[this.state.playerNationId], this.registry, this.rules);
        await playScenes(this.map, this.shell.querySelector<HTMLElement>('.map-host')!, replayScenes(before, this.state, res.reports, cards), this.state);
      } catch (e) {
        console.error(e);
        toast('Playback interrupted. Press R for the dispatches.', 'info');
      }
      this.focusTurnStart();
      this.refresh();
    } catch (e) {
      console.error(e);
      toast(`Turn resolution failed: ${e instanceof Error ? e.message : String(e)}`, 'error', 8000);
      return;
    } finally {
      hide();
      this.busy = false;
      this.adviser.root.hidden = false;
    }
    renderStandings(this.standings, this.state, this.rules); // now settled: animate the rank changes
    if (this.state.gameOver) {
      this.openEndScreen();
      return;
    }
    sfx('fanfare');
    toast('Turn ' + this.state.turn + ' begins. Press R for dispatches.', 'info');
    this.promptOffers();
    this.selectTurnCharacter();
  }

  /** Make sure a new turn always opens with a character selected (playback clicks may have cleared it). */
  private selectTurnCharacter(): void {
    if (this.state.gameOver) return;
    const id = this.selectedChar ?? this.lastCharacter;
    const c = id ? this.state.characters[id] : undefined;
    if (c && c.nationId === this.state.playerNationId && canAct(c)) this.selectCharacter(c.id, true);
    else {
      this.focusTurnStart();
      if (this.selectedChar) this.selectCharacter(this.selectedChar, true);
    }
  }

  // ----------------------------------------------------------------- keys

  private onKey(e: KeyboardEvent): void {
    const t = e.target;
    const typing = t instanceof HTMLElement && (t.isContentEditable || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement || (t instanceof HTMLInputElement && t.type !== 'checkbox' && t.type !== 'radio'));
    const action = matchShortcut(e);
    if (!action || this.busy || e.defaultPrevented || document.querySelector('.story-dialog[open]')) return;
    if (this.map.isMovingUnit()) return;
    const cycling = action === 'nextCharacter' || action === 'prevCharacter' || action === 'nextIdle';
    if (action === 'encounter' && (this.reportEl || this.map.isPicking())) return;
    if (cycling && (this.reportEl || this.map.isPicking() || t instanceof HTMLInputElement || t instanceof HTMLSelectElement || typing)) return;
    if (cycling && !hasOpenModal() && e.repeat) {
      e.preventDefault();
      return;
    }
    if (document.querySelector('.end-screen')) {
      // the end screen is modal: Esc = keep viewing the map, other shortcuts wait
      if (action === 'close') {
        e.preventDefault();
        this.closeEnd?.();
      }
      return;
    }
    if (action === 'close') {
      if (this.map.isPicking()) return; // MapView cancels the pick
      if (document.querySelector(':popover-open')) return; // the browser closes the open popover
      if (closeTopModal()) e.preventDefault();
      else if (this.reportEl) {
        this.reportEl.remove();
        this.reportEl = null;
      } else if (!this.busy && !typing) {
        // nothing left to close: Esc opens the menu
        e.preventDefault();
        void this.quit();
      }
      return;
    }
    if (typing && action !== 'endTurn' && action !== 'save') return;
    if (hasOpenModal() && action !== 'help') return;
    e.preventDefault();
    this.run(action);
  }

  private run(action: ShortcutAction): void {
    switch (action) {
      case 'help':
        if (!closeTopModal()) this.openHelp();
        break;
      case 'endTurn':
        void this.endTurnFlow();
        break;
      case 'encounter':
        if (this.state.encounters?.[this.state.playerNationId] && !this.state.gameOver) {
          showEncounter(this, () => this.renderProgress());
        } else toast('No pending encounter.', 'info');
        break;
      case 'nextIdle': {
        const progress = orderProgress(ordersSummary(this.state, this.registry, this.rules));
        const id = nextInCycle(progress.unfinished, this.lastCharacter);
        if (id) this.selectCharacter(id, true);
        else if (progress.complete) void this.endTurnFlow();
        else toast('No characters available for orders.', 'info');
        break;
      }
      case 'nextCharacter':
      case 'prevCharacter': {
        const ids = ownCharacters(this).filter(canAct).map(c => c.id);
        if (!ids.length) break;
        // Tabbing on once every order is set: offer to finish the turn (once; then Tab cycles as usual).
        const key = `${this.state.turn}`;
        const progress = orderProgress(ordersSummary(this.state, this.registry, this.rules));
        if (progress.complete && progress.total > 0 && !this.state.gameOver && this.completeSeen !== key) {
          this.completeSeen = key;
          void this.endTurnFlow();
          break;
        }
        const i = this.lastCharacter ? ids.indexOf(this.lastCharacter) : -1;
        const j = action === 'nextCharacter' ? (i + 1) % ids.length : (Math.max(0, i) - 1 + ids.length) % ids.length;
        this.selectCharacter(ids[j]!, true);
        break;
      }
      case 'ordersSummary':
        this.openOrdersSummary();
        break;
      case 'report':
        if (this.reportEl) {
          this.reportEl.remove();
          this.reportEl = null;
        } else this.openReport();
        break;
      case 'toggleLeft':
        this.toggle('left');
        break;
      case 'toggleRight':
        this.toggle('bottom');
        break;
      case 'tabNation':
        this.setTab('nation');
        break;
      case 'tabCharacters':
        this.setTab('characters');
        break;
      case 'tabArmies':
        this.setTab('armies');
        break;
      case 'tabIntel':
        this.setTab('intel');
        break;
      case 'save':
        this.openSaveMenu();
        break;
      case 'close':
        break;
    }
  }
}
