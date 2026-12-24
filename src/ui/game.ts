import { planList } from './panels/planList';
import { applyMotif, dress } from './theme/motifs';
import { layoutRect, layoutViewport } from './fitScreen';
import { characterTip } from './panels/placeCard';
import { CouncilDock } from './panels/councilDock';
import { OrderGuide } from './panels/orderGuide';
import { roster,planning,planOrder } from './logic/deeds';
import { briefing } from './screens/briefing';
import { playTurnCard, showTurnResolution } from './screens/turnCard';
import { familyByCode } from './logic/orderFamilies';
import { councilKey, councilLevel, loadCouncilXp, resetCouncilXp, saveCouncilXp, taskXp } from './logic/councilLevel';
import { could, couldDo, nextTask } from './logic/councilTasks';
import { Adviser } from './panels/adviser';
import { SelectionVoice } from './voices';
import { bottomPages } from './panels/bottom';
import { setCharacterView, setPcView } from './panels/portraits';
import { characterSheet } from './panels/characterSheet';
import { showEncounter } from './panels/encounter';
import { openPedia } from './panels/pedia';
import { encounterTitle } from '../engine/encounters';
import { pcArchitecture } from './map/sprites';
import { nationBadge } from './heraldry';
import { knownPcAt } from './map/renderer';
import { openGameMenu, sizePanels } from './panels/settings';
import { prepareRoutines } from './logic/routines';
import './council.css';
import { playback } from './logic/stories';
import { settlementScene, councilTable } from './panels/scenery';
import { glyphLine, setNationGlyphs } from './panels/resultLine';
/**
 * Main game screen: top bar, left tabs (Nation/Characters/Armies/Intel), the
 * Canvas map, bottom panel (hex info + order editor), orders summary, end turn,
 * report viewer, save/load and keyboard shortcuts.
 */
import { generateBotOrders, generateNationOrders } from '../engine/ai';
import { allyNations, allyPlans, type AllyPlans } from './logic/allyPlans';
import { applyLetters } from '../engine/ai/requests';
import { callStatus, openAllyCall, openLetterAt, openLetterComposer, trackCalls, type CallEntry, type CallLog, type LetterHost } from './panels/letters';
import { renderStandings } from './panels/standings';
import { turnResultCards } from './logic/turnResults';
import { expectedGold, orderName, projectedEconomy } from './logic/orderPicker';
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
import { playTurnGames } from './minigames/launch';
import { RANK_KINDS, RESOURCE_KINDS, type Character, type CharacterId, type GameState, type HexId, type Order, type OrdersByNation, type ResourceKind, type RulesConfig } from '../engine/types';
import type { GameUi } from './context';
import { icon, RESOURCE_ICONS, type IconName } from './icons';
import { commandedArmy } from '../engine/army';
import { rankSymbol } from './panels/widgets';

import { onSoundChange, sfx } from './sound';
import { canAct, nextInCycle, orderProgress, ordersSummary } from './logic/orders';
import { matchShortcut, type ShortcutAction } from './logic/shortcuts';
import type { SaveFile } from './logic/save';
import { MapView } from './map';
import type { DestinationPreview } from './map/MapView';
import { closeTopModal, confirmDialog, hasOpenModal, nextPaint, openModal, toast } from './modal';
import { button, factChip, h } from './panels/dom';
import { renderHexInfo } from './panels/hexInfo';
import { renderLayersPanel } from './panels/layersPanel';
import { renderLegend } from './panels/legend';
import { OrderEditor } from './panels/orderEditor';
import { renderHelp, renderOrdersSummary, renderReportViewer } from './panels/reportViews';
import { ownCharacters, renderArmiesTab, renderCharactersTab, renderIntelTab, renderNationTab, victoryObjectives } from './panels/sidebar';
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
  private readonly dock: CouncilDock;
  private readonly guide: OrderGuide;
  private readonly editor: OrderEditor;
  private readonly adviser: Adviser;
  private readonly ordersBtn: HTMLButtonElement;
  private readonly roll=h('div','roster-strip');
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
  private callLog: { turn: number; items: CallLog } = { turn: 0, items: new Map() };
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
    // The panel content is rebuilt per character; the END TURN footer stays pinned below it.
    const ordersContent = h('div', 'orders-content');
    const ordersFoot = h('div', 'orders-foot');
    const orders = h('aside', 'orders-panel', ordersContent, ordersFoot);
    orders.setAttribute('aria-label', 'Character orders');
    const table = h('div', 'map-table', h('div', 'map-row', mapHost, orders), this.bottom);
    this.ordersBtn = button('Orders', 'btn', () => this.openOrdersSummary(), 'Orders summary (O)');
    this.ordersBtn.dataset.tour = 'orders';
    this.sealBtn = button(h('span', '', icon('hourglass'), h('span', 'seal-text', 'END TURN')), 'seal-btn no-sfx', () => void this.endTurnFlow(), 'Seal the orders and end the turn (Ctrl+Enter)');
    this.sealBtn.setAttribute('aria-label', 'End turn');
    ordersFoot.append(this.sealBtn);
    this.cleanups.push(onSoundChange((on) => { if (!on) this.voice.stop(); }));
    const reportBtn = button(h('span', '', icon('scroll'), ' Report'), 'btn', () => this.openReport(), 'Latest turn dispatches (R)');
    reportBtn.dataset.tour = 'report';
    const top = h(
      'header',
      'topbar',
      button(h('span', '', icon('figure'), h('span', 'roster-label', ' Roster')), 'btn roster-toggle', () => this.toggle('left'), 'Toggle roster and nation panels (Q)'),
      this.topInfo,
      h('div', 'topbar-spacer'),
      this.autoplayBtn,
      this.ordersBtn,
      button(h('span', '', icon('book'), ' Pedia'), 'btn pedia-btn', () => openPedia(this), 'Nations, spells, artifacts, orders, troops and goods (I)'),
      reportBtn,
      button('Menu', 'btn', () => this.openMenu(), 'Realm records, save/load, sound, music and display (Esc)'),
      button(icon('menu'), 'btn icon', () => this.toggle('bottom'), 'Toggle bottom panel (E)'),
      this.gameOverPlaque,
    );
    this.gameOverPlaque.type = 'button';
    this.gameOverPlaque.title = 'The war is over: show the outcome';
    this.gameOverPlaque.addEventListener('click', () => this.openEndScreen());
    for (const t of TABS) {
      const player = this.state.nations[this.state.playerNationId];
      const symbol = t.id === 'nation' && player ? nationBadge(player.color, player.id, this.state.scenarioId) : icon(t.icon);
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
    const realm = this.state.nations[this.state.playerNationId];
    if (realm) {
      this.shell.style.setProperty('--livery', realm.color);
      const craft = this.shell.dataset.craft = pcArchitecture(this.state.scenarioId, realm.id);
      applyMotif(this.shell, realm.id, this.state.scenarioId, craft);
    }
    sizePanels(this.shell);
    root.replaceChildren(this.shell);

    this.cleanups.push(bottomPages(this.bottom));
    this.map = new MapView(mapHost);
    this.map.setState(state);
    setCharacterView((c) => characterSheet(this.state, c, this.state.playerNationId, this.rules));
    setPcView((hex) => {
      const info = h('div', 'pc-popup-info');
      renderHexInfo(info, { inspection: true, state: this.state, viewer: this.state.playerNationId, visible: this.visible(), hex, allyMarks: this.plans.marks[hex] ?? [], onSelectCharacter: (id) => this.selectCharacter(id, true), onEncounter: () => this.run('encounter') });
      const pc = knownPcAt({ state: this.state, viewer: this.state.playerNationId, visible: this.visible() }, this.state.hexes[hex]!);
      return h('div', 'living-inspection', pc ? settlementScene(this.state, pc, hex) : null, info);
    });
    // Allied hints: a stack of letters; each one opens / closes its hint on the map.
    const overview = button('Ranks & prices', 'btn standings-toggle', () => {
      this.standings.hidden = !this.standings.hidden;
      overview.setAttribute('aria-expanded', String(!this.standings.hidden));
    }, 'Toggle top nations and caravan prices');
    this.standings.hidden = true;
    overview.setAttribute('aria-expanded', 'false');
    mapHost.append(this.hintTray, this.encounterAlert, overview, this.standings);
    this.map.onHintsChange = () => this.renderHintTray();
    renderLayersPanel(layers, this.map);
    renderLegend(legend,this.state);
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
    const mode = h('select','btn atlas-mode');
    mode.setAttribute('aria-label','Map view');
    for (const name of ['Campaign','Military','Terrain','Political']) mode.add(new Option(name,name));
    mode.onchange=()=>{
      const terrain=mode.value==='Terrain', political=mode.value==='Political';
      this.map.setLayers({owners:political,pcs:!terrain,units:!terrain,allyPlans:!terrain&&!political,labels:mode.value==='Military'});
      owners.setAttribute('aria-pressed',String(political));
    };
    owners.addEventListener('click',()=>{
      mode.value=this.map.getLayers().owners?'Political':'Campaign';
      this.map.setLayers({pcs:true,units:true});
    });
    mapHost.append(legendStrip, h('div', 'atlas-controls', layersMenu, legendBtn, owners, mode));
    this.dock=new CouncilDock(mapHost, () => this.openCouncilRoom());
    this.dock.onReset = () => void this.resetCouncil();
    this.dock.setRealm(this.roll);
    this.guide=new OrderGuide(this,this.dock.guideHost,()=>this.openOrdersSummary());
    this.editor = new OrderEditor(this.editorEl, ordersContent, this, this.guide, direction => this.run(direction));
    this.adviser = new Adviser(mapHost,this,{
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
          this.voice.select(first, state.scenarioId, state.turn);
        }, 700);
      };
      t = window.setTimeout(glide, 300);
      this.cleanups.push(() => { stopped = true; clearTimeout(t); });
    }
    if (state.gameOver) this.openEndScreen();
    else if (opts.showLatestReport && state.history.length) this.openReport();
    else if (!state.history.length) {
      this.dock.prepareIntro();
      briefing(state, () => this.adviser.startTour(), () => this.dock.beacon(true));
    }
    // A loaded game opens the Council the same way, unless the player keeps it minimized.
    if (!state.gameOver && state.history.length && !this.dock.compact) {
      this.dock.prepareIntro();
      this.dock.beacon(true, false);
    }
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
      const speech = this.map.speechPosition(p,bubble.offsetWidth,bubble.offsetHeight);
      bubble.style.setProperty('--tail',speech.tail+'px');
      bubble.style.left = `${speech.left+12}px`;
      bubble.style.top = `${speech.bottom}px`;
      requestAnimationFrame(place);
    };
    place();
  }

  destroy(): void {
    this.dock.beacon(false);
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
    if (this.selectedChar !== c.id && !this.state.gameOver) this.voice.select(c, this.state.scenarioId, this.state.turn);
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
    const capacity=roster(rows);
    const current=capacity.active.find(r=>r.character.id===this.selectedChar);
    const chips=h('div','slot-chips');
    for(const r of capacity.active) {
      const bad=r.orders.some(o=>o.errors.length);
      const label=r.character.name+' '+r.orders.length+' of '+r.slots+(bad?' - invalid':'');
      const chip=button(h('b','',r.character.name),'slot-chip',()=>this.selectCharacter(r.character.id,true));
      chip.append(h('span','slot-ranks',...RANK_KINDS.filter(k=>r.character.ranks[k]>0).map(k=>rankSymbol(k))));
      characterTip(chip,this.state,r.character,this.state.playerNationId,r.orders.length+' of '+r.slots+' orders set'+(bad?', one is invalid':''));
      chip.setAttribute('aria-label',label);
      chip.setAttribute('aria-pressed',String(r===current));
      for(let j=0;j<r.slots;j++)chip.append(h('i',r.orders[j]?.errors.length?'bad':r.orders[j]?'set':''));
      chips.append(chip);
    }
    this.roll.replaceChildren(chips);
    const chosen=chips.querySelector<HTMLElement>('[aria-pressed=true]');
    if(chosen)chips.scrollTop=chosen.offsetTop-chips.clientHeight/2;
    this.renderTodo();
    this.roll.hidden=!!this.state.gameOver;
    const review = button(progress.ready + ' of ' + progress.total + ' characters ready', 'progress-review', () => this.openOrdersSummary(), 'Review orders (O)');
    const meter = h('span', 'ready-meter');
    meter.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < progress.total; i++) meter.append(h('i', i < progress.ready ? 'ready' : ''));
    review.prepend(meter);
    const notes = [];
    if (progress.missing) notes.push(progress.missing + (progress.missing === 1 ? ' unused slot' : ' unused slots'));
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
    // An encounter hangs over the map, where it cannot be missed, until it is answered.
    const encounter = this.state.encounters?.[this.state.playerNationId], reply = this.state.pendingOrders.find((o) => o.code === 'respond_encounter');
    this.encounterAlert.hidden = !encounter || !!this.state.gameOver;
    if (encounter) {
      this.encounterAlert.classList.toggle('replied', !!reply);
      this.encounterAlert.replaceChildren(icon('encounter'), h('span', '', h('b', '', `${encounterTitle(encounter)} at ${hexLabel(encounter.hex)}`),
        h('small', '', reply ? `${this.state.characters[reply.characterId]?.name ?? 'Someone'} answers. Change it?` : 'Choose who answers, and how')));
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
    this.ordersBtn.replaceChildren(icon('quill'), ' Orders');
    if (progress.complete) this.ordersBtn.append(icon('check', 'sm'));
    this.ordersBtn.classList.toggle('warn', !progress.complete);
    // Highlight End Turn once every character has at least one (valid) order; empty second slots are allowed.
    const active = rows.filter(r => canAct(r.character));
    const everyone = active.length > 0 && active.every(r => r.orders.length > 0) && !progress.invalid;
    this.sealBtn.classList.toggle('ready', everyone && !this.state.gameOver);
  }

  /** Turn whose finish dialog was offered by tabbing on ('' = not offered since orders were last incomplete). */
  private completeSeen = '';

  private readonly hintTray = h('div', 'hint-tray');
  private readonly encounterAlert = button('', 'encounter-alert', () => { const e = this.state.encounters?.[this.state.playerNationId]; if (e) this.showHex(e.hex, true); this.run('encounter'); }, 'Respond to the encounter (J)');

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

  /** Is the Allied plans list unfolded? Kept while orders change. */
  private plansOpen = false;

  private renderHintTray(): void {
    const groups = this.map.hintGroups();
    this.hintTray.replaceChildren();
    const canWrite = !this.state.gameOver && this.allies().length > 0;
    this.hintTray.hidden = groups.length === 0 && !canWrite;
    if (this.callLog.turn !== this.state.turn) this.callLog = { turn: this.state.turn, items: new Map() };
    if (canWrite) trackCalls(this, this.callLog.items);
    const requests = canWrite ? [...this.callLog.items.values()] : [];
    const calls = requests.filter((r) => callStatus(this.state, r) === 'open').map((r) => r.call);
    const answer = (entry: CallEntry): void => openAllyCall(this, entry.call, (answered) => {
      entry.declined = !answered;
      this.renderHintTray();
    });
    if (calls.length && this.announcedCalls !== this.state.turn) {
      this.announcedCalls = this.state.turn;
      const names = [...new Set(calls.map((x) => this.state.nations[x.nationId]?.name ?? x.nationId))];
      const who = names.length > 1 ? names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1] : names[0];
      setTimeout(() => toast(`${who} ask${names.length > 1 ? '' : 's'} for your help. Open the red HELP letter${calls.length > 1 ? 's' : ''} at the top of the map.`, 'info', 7000, { center: true }), 600);
    }
    if (canWrite) {
      const write = button(h('span', '', icon('quill', 'sm'), ' Write'), 'btn letter-write', () => openLetterComposer(this), 'Write to an ally: click a place on the map (or right-click any hex) to ask them to march there, bring their company or join yours');
      this.hintTray.append(write);
      for (const call of calls) {
        const nation = this.state.nations[call.nationId];
        const b = button(h('span', 'hint-letter-icon', icon('letter')), 'hint-letter call needs-you', () => answer(requests.find((r) => r.call === call)!), (nation?.name ?? '') + ' asks for your help: ' + call.text);
        b.style.setProperty('--seal', nation?.color ?? '#a33');
        b.append(h('span', 'hint-alert', '!'), h('span', 'call-ribbon', 'HELP'));
        this.hintTray.append(b);
      }
    }
    if (!groups.length && !requests.length) return;
    // An ally needs us when its move ends (or acts) where we stand or act: flicker + (!).
    const needsUs = (group: readonly { nationId: string; path: HexId[] }[]): boolean => group.some((r) =>
      r.path.some((hex) => this.plans.marks[hex]?.some((m) => m.affectsPlayer && m.nationId === r.nationId)));
    const urgent = groups.filter(needsUs).length;
    const letters = planList({
      state: this.state,
      groups,
      requests: requests.map((r) => ({ call: r.call, status: callStatus(this.state, r), open: () => answer(r) })),
      needsUs,
      isShown: (i) => this.map.isHintShown(i),
      toggle: (i) => {
        const shown = this.map.toggleHint(i);
        // Showing a plan takes the map to where that move ends.
        const path = groups[i]?.[0]?.path;
        if (shown && path) this.map.centerOn(path[path.length - 1]!);
        return shown;
      },
    });
    const toggle = button(h('span', '', icon('letter', 'sm'), ' Allied plans ', h('b', 'plan-total', String(groups.length + requests.length)), calls.length ? h('b', 'plan-urgent', calls.length === 1 ? '1 request' : `${calls.length} requests`) : null, urgent ? h('b', 'plan-urgent', `${urgent} near you`) : null), urgent ? 'hint-tray-label needs-you' : 'hint-tray-label', () => {
      this.plansOpen = !this.plansOpen;
      letters.hidden = !this.plansOpen;
      toggle.setAttribute('aria-expanded', String(this.plansOpen));
    }, 'What your allies ask of you, and what they will do this turn: who moves, where and why');
    letters.hidden = !this.plansOpen;
    toggle.setAttribute('aria-expanded', String(this.plansOpen));
    this.hintTray.append(toggle, letters);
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
    this.effectiveAllyOrders = applyLetters(this.state, this.allyOrderCache.orders, this.rules);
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

  /** Autoplay: the AI also plays the player's nation, turn after turn, until switched off. */
  private autoplay = false;
  private readonly autoplayBtn = button(h('span', '', icon('palantir', 'sm'), ' Autoplay'), 'btn autoplay-btn', () => this.setAutoplay(!this.autoplay),
    'Autoplay: the AI gives your orders and ends each turn until you switch it off');

  private setAutoplay(on: boolean): void {
    this.autoplay = on && !this.state.gameOver;
    this.autoplayBtn.classList.toggle('on', this.autoplay);
    this.autoplayBtn.setAttribute('aria-pressed', String(this.autoplay));
    toast(this.autoplay ? 'Autoplay on: the AI plays your nation. Click Autoplay again to stop after this turn.' : 'Autoplay off: you have the orders again.', 'info', 4000);
    if (this.autoplay && !this.busy) void this.endTurnFlow(true);
  }

  setPendingOrders(orders: Order[]): void {
    this.state.pendingOrders = orders;
    this.map.syncOrders(this.rules);
    this.updateAllyPlans();
    if (this.callLog.items.size) this.renderHintTray();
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

  private openCouncilRoom(): void {
    const s = this.state;
    const n = s.nations[s.playerNationId];
    if (!n) return;
    const armies = Object.values(s.armies).filter(a => a.nationId === n.id);
    const members = planning(this).progress.active.map(r => r.character);
    const objectives = victoryObjectives(this);
    // Top: the Council at its table as a full-width banner, the nation and its standing over it.
    // Below: how the war is won (short) beside this nation's own conditions.
    const banner = h('div', 'room-banner',
      councilTable(s, members, () => this.councilSpeaker),
      h('div', 'room-banner-head',
        h('h3', 'room-nation', nationBadge(n.color, n.id, s.scenarioId), h('span', '', n.name), h('small', '', 'Turn ' + s.turn)),
        h('div', 'room-roster',
          h('span', '', icon('gold', 'sm'), n.gold.toLocaleString()),
          h('span', '', icon('army', 'sm'), armies.length + ' armies'),
          h('span', 'vp', icon('crown', 'sm'), n.victoryPoints + ' VP'))));
    openModal('Council Room', h('div', 'council-room', banner, h('div', 'room-goals', ...objectives.reverse())),
      [{ label:'Close' }], { wide:true, glyph:'crown' });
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
        const r = layoutRect(p);
        pop.style.left = `${Math.max(4, Math.min(r.left, layoutViewport().width - 250))}px`;
        pop.style.top = `${r.bottom}px`;
      };
      p.addEventListener('mouseenter', place);
      p.addEventListener('focusin', place);
      p.append(pop);
      res.append(p);
    }
    const next = expectedGold(projectedEconomy(s,this.rules,this.registry), this.rules, this.registry);
    const gold = h('span', 'plaque gold-total', icon('gold'), String(n?.gold ?? 0), h('span', `gold-next ${next.gold < 0 ? 'neg' : ''}`, `→ ${next.gold}`));
    gold.tabIndex = 0;
    gold.setAttribute('aria-label', `Gold ${n?.gold ?? 0}, expected next turn ${next.gold}`);
    gold.append(this.goldPopover(gold, n?.gold ?? 0, next));
    const nation = h('span', 'plaque nation', nationBadge(n?.color ?? '#999', s.playerNationId, s.scenarioId), nationName(s, s.playerNationId));
    const visit = () => this.openCouncilRoom();
    nation.tabIndex = 0;
    nation.title = s.scenario.name + ' · Open Council Room and victory objectives';
    nation.setAttribute('role','button');
    nation.onclick = visit;
    nation.onkeydown = e => { if(e.key==='Enter'||e.key===' ') { e.preventDefault(); visit(); } };
    const { season, year } = calendar(s);
    const glyph = ({ Spring: 'spring', Summer: 'summer', Autumn: 'autumn', Winter: 'winter' } as const)[season];
    const date = h('span', 'season', icon(glyph, 'season-glyph'), String(year));
    date.dataset.season = season;
    date.title = season + ' ' + year + '. Seasons change every six turns. Local climate affects production. Map weather is decorative.';
    date.setAttribute('aria-label', season + ' ' + year);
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
    const s = projectedEconomy(this.state,this.rules,this.registry);
    const n = s.nations[s.playerNationId];
    const f = economyForecast(s, s.playerNationId, this.rules);
    const row = (label: string, v: number, onClick?: () => void): HTMLElement => {
      const inner = h('span', 'res-pop-row gold-row', h('span', 'res-pop-name', label), h('span', v < 0 ? 'neg' : v > 0 ? 'pos' : 'muted', signedText(v)));
      return onClick ? button(inner, 'res-pop-btn', onClick) : inner;
    };
    const section = (title: string, total: number, rows: HTMLElement[]): HTMLElement =>
      h('div', 'gold-sec', h('div', 'gold-sec-head', h('span', '', title), h('b', total < 0 ? 'neg' : 'pos', signedText(total))), h('div', 'res-pop-list', ...(rows.length ? rows : [h('div', 'muted small', 'Nothing.')])));
    const goldRows = (part: 'tax' | 'mined') => n ? ownedPcs(s, s.playerNationId)
      .map((pc) => { const p = pcProduction(s, pc, n.taxRate, this.rules); return { pc, g: part === 'tax' ? p.gold - p.mined : p.mined }; })
      .filter((x) => x.g > 0).sort((a, b) => b.g - a.g)
      .map((x) => row(`${x.pc.name}${x.pc.capital ? ' \u2605' : ''} (${hexLabel(x.pc.hex)})`, x.g, () => this.showHex(x.pc.hex, true))) : [];
    const UP: Record<keyof typeof f.upkeepParts, string> = { characters: 'Characters', troops: 'Troops', ships: 'Ships', fortifications: 'Fortifications', docks: 'Docks' };
    const upRows = (Object.keys(UP) as (keyof typeof UP)[]).filter((k) => f.upkeepParts[k]).map((k) => row(UP[k], -f.upkeepParts[k]));
    const orderRows = next.lines.map((l) => row(l.label, l.gold));
    const pop = h('div', 'res-pop gold-pop',
      h('div', 'res-pop-head', icon('gold'), `Gold ${now}`, h('span', next.gold < 0 ? 'neg' : 'pos', `\u2192 ${next.gold}`)),
      section(`Taxes (${n?.taxRate ?? 0}%)`, f.income - f.mined, goldRows('tax')),
      ...(f.mined ? [section('Gold mines', f.mined, goldRows('mined'))] : []),
      section('Upkeep', -f.upkeep, upRows),
      section('Orders this turn', -next.orders, orderRows));
    const place = (): void => {
      const r = layoutRect(anchor);
      pop.style.left = `${Math.max(4, Math.min(r.left, layoutViewport().width - 300))}px`;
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
    renderHexInfo(this.hexInfo, { state: this.state, viewer: this.state.playerNationId, visible: this.visible(), hex: this.hex, allyMarks: this.hex ? this.plans.marks[this.hex] ?? [] : [], onSelectCharacter: (id) => this.selectCharacter(id, true), onEncounter: () => this.run('encounter') });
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

  /** This turn's suggestions, ticked off as orders are drafted; the list keeps earlier items so progress shows. */
  private todoMemo: { turn: number; orders: Order[] } = { turn: 0, orders: [] };
  /** Open to-do items of the last render, by key: one that is done now plays its exit. */
  private todoOpen = new Map<string, HTMLElement>();
  /** To-do keys already rewarded this turn (undoing and redoing an order earns nothing). */
  private todoCredited = new Set<string>();
  private councilSpeaker: string | undefined;
  private renderTodo(): void {
    const { state, rules, registry } = this;
    if (state.gameOver) { this.dock.setTodo([]); return; }
    const { progress, realm, tasks } = planning(this);
    if (this.todoMemo.turn !== state.turn) {
      this.todoMemo = { turn: state.turn, orders: [] };
      this.todoOpen.clear();
      this.todoCredited.clear();
      this.dock.setScene(councilTable(state, progress.active.map(r => r.character), () => this.councilSpeaker));
    }
    const memo = this.todoMemo.orders;
    const pending = (o: Order) => state.pendingOrders.some(p => p.code === o.code && p.characterId === o.characterId);
    // Up to 4 open suggestions; a finished one leaves room for another, until there are no more this turn.
    for (const o of [...tasks, ...realm.flatMap(t => t.order ?? [])])
      if (!memo.some(m => m.code === o.code && m.characterId === o.characterId) && memo.filter(m => !pending(m)).length < 4 && !pending(o)) memo.push(o);
    // Detail = the action itself as glyph pills (e.g. "Recruit [troops 800]"); the counsel's prose is the hover tooltip.
    // Finished items leave the list: one that was open last render turns green and folds away (dock.celebrate).
    const open = new Map<string, HTMLElement>(), finished = new Set<string>();
    const item = (key: string, done: boolean, title: string, detail: string, action?: HTMLElement, why?: string): HTMLElement | null => {
      if (done) { finished.add(key); return null; }
      const li = h('li', 'todo-item', h('span', 'todo-mark', icon('book')),
        h('div', 'todo-text', h('strong', '', title), detail ? glyphLine('small', '', detail) : null), action ?? null);
      if (why) li.title = why;
      open.set(key, li);
      return li;
    };
    // Level 1: the basic order steps. Level 2+: harder tasks (tactics, building, then victory goals).
    const xpKey = councilKey(state.scenarioId, state.playerNationId);
    const level = councilLevel(loadCouncilXp(xpKey)).level;
    const items = [level <= 1 ? this.orderStep(progress, item, memo, finished) : this.taskStep(level, progress, item, finished)];
    for (const order of memo) {
      const info = registry.info(order.code, rules);
      const who = state.characters[order.characterId];
      if (!info || !who) continue;
      const done = pending(order);
      const tip = realm.find(t => t.order?.code === order.code && t.order.characterId === order.characterId);
      // A plan with amounts ("Recruit 800 levies") says more than the order's own phrase.
      const plan = tip ? tip.plan ?? (tip.action === 'plan' ? tip.button : '') : '';
      items.push(item('order:' + order.characterId + ':' + order.code, done, /\d/.test(plan) ? could(who.name, plan) : couldDo(who.name, order.code, familyByCode.get(order.code)?.name ?? orderName(info)), '',
        button('Show me how', 'btn primary', () => { this.dock.show(); this.guide.start(order.characterId, order); }), tip?.body));
    }
    for (const tip of realm.filter(t => !t.order && t.target).slice(0, 2)) {
      const target = tip.target!;
      items.push(item('tip:' + tip.title, false, tip.title.startsWith('Feed ') ? could('We', tip.title) : tip.title, '', button(tip.button, 'btn', () =>
        tip.action === 'select' ? this.selectCharacter(target, true) : this.showHex(target, true)), tip.body));
    }
    const next = memo.find(o => !state.pendingOrders.some(p => p.code === o.code && p.characterId === o.characterId));
    this.councilSpeaker = next?.characterId ?? progress.unfinished[0];
    let cheers = 0, earned = 0;
    for (const [key, li] of this.todoOpen) if (finished.has(key) && !open.has(key)) {
      this.dock.celebrate(li); cheers++;
      // Harder tasks are worth more: tier 2 = 2, tier 3 = 3, victory goals = 4; the rest 1.
      if (!this.todoCredited.has(key)) { this.todoCredited.add(key); earned += taskXp(key); }
    }
    if (earned && !this.autoplay) saveCouncilXp(xpKey, loadCouncilXp(xpKey) + earned); // the AI's moves earn the player nothing
    const leveled = this.dock.setXp(loadCouncilXp(xpKey));
    if (leveled) sfx('fanfare'); else if (cheers) sfx('done');
    this.todoOpen = open;
    this.dock.setTodo(items.filter((x): x is HTMLElement => !!x));
  }

  /** One task from the Council's tier for this level; when none fits, "Finish all turn orders". */
  private taskStep(level: number, progress: ReturnType<typeof roster>,
    item: (key: string, done: boolean, title: string, detail: string, action?: HTMLElement, why?: string) => HTMLElement | null,
    finished: Set<string>): HTMLElement | null {
    const { task, finished: done } = nextTask(this.state, level, (codes, extra) => planOrder(this, codes, extra));
    for (const id of done) finished.add(id);
    if (!task || !task.order) {
      if (progress.complete) finished.add('step:all');
      return item('step:all', progress.complete, 'Some characters could still take orders', progress.used + ' of ' + progress.slots + ' set',
        button('Next', 'btn', () => this.run('nextIdle'), 'Next character without orders'));
    }
    const order = task.order;
    if (task.action === 'letter') return item(task.id, false, could('We', task.title), '',
      button('Write letter', 'btn primary', () => document.querySelector<HTMLButtonElement>('.letter-write')?.click()));
    const who = this.state.characters[order.characterId];
    return item(task.id, false, could(who?.name ?? 'We', task.title), '',
      button('Show me how', 'btn primary', () => { this.dock.show(); this.guide.start(order.characterId, order); }));
  }

  /** The orders checklist, basic to advanced, one step at a time: one order to a commander, then two,
   *  then two to a mage, an emissary and an agent, then every slot. Roles nobody has are skipped. */
  private orderStep(progress: ReturnType<typeof roster>,
    item: (key: string, done: boolean, title: string, detail: string, action?: HTMLElement, why?: string) => HTMLElement | null,
    memo: Order[], finished: Set<string>): HTMLElement | null {
    const kinds = ['command', 'mage', 'emissary', 'agent'] as const;
    const main = (r: (typeof progress.active)[number]) => kinds.reduce((a, k) => r.character.ranks[k] > r.character.ranks[a] ? k : a, kinds[0]);
    const pool = (k: (typeof kinds)[number]) => {
      const lead = progress.active.filter(r => main(r) === k);
      return (lead.length ? lead : progress.active.filter(r => r.character.ranks[k] > 0))
        .sort((a, b) => b.character.ranks[k] - a.character.ranks[k]);
    };
    const steps = ([['command', 1], ['command', 2], ['mage', 2], ['emissary', 2], ['agent', 2]] as const)
      .map(([k, n]) => ({ k, n, rows: pool(k) })).filter(s => s.rows.length);
    const at = steps.findIndex(s => !s.rows.some(r => r.orders.length >= Math.min(s.n, r.slots)));
    steps.forEach((s, i) => { if (at < 0 || i < at) finished.add('step:' + s.k + s.n); });
    if (at < 0 || progress.complete)
      return item('step:all', progress.complete, 'Some characters could still take orders', progress.used + ' of ' + progress.slots + ' set',
        button('Next', 'btn', () => this.run('nextIdle'), 'Next character without orders'));
    const s = steps[at]!;
    // Prefer whoever is closest to finishing the step (e.g. the commander who already has 1 order).
    const free = s.rows.filter(r => r.orders.length < r.slots).sort((a, b) => b.orders.length - a.orders.length);
    const pending = (o: Order) => this.state.pendingOrders.some(p => p.code === o.code && p.characterId === o.characterId);
    // Walk through a suggested order for one of them when there is one; otherwise just pick the character.
    const target = free[0] ?? s.rows[0]!;
    // Only an order of this step's own kind (a command order for "a commander"), for that same character.
    const kindOf = (o: Order) => this.registry.info(o.code, this.rules)?.requiredRank?.kind;
    const order = memo.find(o => !pending(o) && o.characterId === target.character.id && kindOf(o) === s.k);
    const who = target;
    return item('step:' + s.k + s.n, false, could(who.character.name, 'take ' + s.n + ' order' + (s.n > 1 ? 's' : '')), '',
      button('Show me how', 'btn primary', () => {
        this.dock.show();
        this.guide.start(who.character.id, order, s.k);
      }));
  }

  /** Council level back to 1 for this nation and scenario (asks first); the to-do list starts over. */
  private async resetCouncil(): Promise<void> {
    const nation = this.state.nations[this.state.playerNationId]?.name ?? 'this nation';
    if (!await confirmDialog('Reset Council level', `Start the Council over at level 1 for ${nation} in ${this.state.scenarioId}? Other nations and scenarios keep their levels.`, 'Reset', 'Cancel')) return;
    resetCouncilXp(councilKey(this.state.scenarioId, this.state.playerNationId));
    this.dock.resetLevel();
    this.renderTodo();
  }

  private openMenu(): void {
    openGameMenu(this.shell, {
      briefing: () => briefing(this.state, () => this.adviser.startTour()),
      save: () => this.openSaveMenu(),
      help: () => this.openHelp(),
      quit: () => void this.quit(),
      resetCouncil: () => void this.resetCouncil(),
    });
  }

  private openOrdersSummary(): void {
    const body = h('div', 'summary-wrap');
    const m = openModal('Orders summary', body, [{ label: 'Close' }], { wide: true, glyph: 'quill' });
    const draw = (): void => {
      const r = renderOrdersSummary(body, this, (id) => {
        m.close();
        this.selectCharacter(id, true);
      });
      const progress = orderProgress(ordersSummary(this.state, this.registry, this.rules));
      const head = h('div', 'fact-row',
        factChip('check', `${progress.ready}/${progress.total}`, 'ready', progress.complete ? 'good' : ''),
        progress.missing ? factChip('quill', progress.missing, progress.missing === 1 ? 'unused slot' : 'unused slots', 'warn') : null,
        r.idle ? factChip('figure', r.idle, 'without orders', 'warn') : null,
        r.issues ? factChip('fail', r.issues, r.issues === 1 ? 'order with problems' : 'orders with problems', 'bad') : null);
      const cash = expectedGold(projectedEconomy(this.state,this.rules,this.registry),this.rules,this.registry);
      body.prepend(head,h('div','review-cash'+(cash.gold<0?' deficit':''),
        h('span','','Income after upkeep ',h('b','',cash.net.toLocaleString())),
        h('span','','Net order cost ',h('b','',cash.orders.toLocaleString())),
        h('span','',icon('gold'),'Projected treasury ',h('b','',cash.gold.toLocaleString())),
        cash.gold<0?h('span','','Shortfall. Review spending before sealing.'):null));
    };
    draw();
  }

  private openHelp(): void {
    openModal('Keyboard shortcuts', renderHelp(), undefined, { wide: true, glyph: 'help' });
  }

  private openSaveMenu(): void {
    openSaveMenu({ state: this.state, ...(this.opts.difficulty ? { difficulty: this.opts.difficulty } : {}), onLoad: (f) => this.opts.onLoad(f) });
  }

  private async quit(): Promise<void> {
    if (await confirmDialog('Leave game?', 'Return to the title screen. The game was autosaved after the last turn; orders written this turn are kept only if you save.', 'Leave', 'Cancel', 'castle')) {
      this.opts.onQuit();
    }
  }

  /** Show the report viewer (latest turn by default). */
  openReport(index = this.state.history.length - 1, closeLabel = 'Close'): void {
    this.reportEl?.remove();
    if (closeLabel === 'Close') sfx('open');
    const el = dress(h('div', 'report-screen'));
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

  async endTurnFlow(auto = false): Promise<void> {
    if (this.busy || this.state.gameOver) return;
    if (auto && !this.autoplay) return;
    if (this.map.isPicking()) this.map.cancelPick();
    if (auto) this.setPendingOrders(generateNationOrders(this.state, this.state.playerNationId, { rules: this.rules, registry: this.registry }));
    const rows = ordersSummary(this.state, this.registry, this.rules);
    const progress = orderProgress(rows);
    const forecast=expectedGold(projectedEconomy(this.state,this.rules,this.registry),this.rules,this.registry);
    const msg = h(
      'div', '',
      h('div','review-cash'+(forecast.gold<0?' deficit':''),h('span','',icon('gold'),'Projected treasury ',h('b','',forecast.gold.toLocaleString())),forecast.gold<0?h('span','','Review spending before sealing.'):null),
      progress.complete
        ? h('div', 'finish-ready-msg', icon('check'), h('span', '', `All ${progress.total} characters ready. Seal turn ${this.state.turn}?`))
        : h('p', '', 'Finish turn ' + this.state.turn + ' with the current orders?'),
      progress.missing ? h('p', 'warn', progress.missing + (progress.missing === 1 ? ' slot will remain empty.' : ' slots will remain empty.')) : null,
      progress.invalid ? h('p', 'warn', progress.invalid + (progress.invalid === 1 ? ' invalid order may fail.' : ' invalid orders may fail.')) : null,
      this.state.encounters?.[this.state.playerNationId] && !this.state.pendingOrders.some((o) => o.code === 'respond_encounter')
        ? h('p', 'warn', 'No encounter response. Your party will withdraw.') : null,
    );
    if (auto) { /* autoplay seals without asking */ }
    else if(progress.missing || progress.invalid) {
      const {idle,slots,used}=roster(rows);
      msg.prepend(h('div','fact-row',factChip('quill',used+' of '+slots,'slots assigned','warn'),idle?factChip('figure',idle,'without orders','warn'):null),
        h('p','','Use both slots where possible and check extra champion slots. Unused actions are lost this turn.'));
      const seal=await new Promise<boolean>(resolve=>{
        openModal('Orders outstanding',msg,[
          {label:'Continue planning',primary:true,onClick:()=>{
            const id=progress.unfinished[0];
            if(id)this.selectCharacter(id,true);
          }},
          {label:'Review orders',onClick:()=>this.openOrdersSummary()},
          {label:'Seal orders',danger:true,onClick:()=>{resolve(true);}},
        ],{glyph:'hourglass',onClose:()=>resolve(false)});
      });
      if(!seal)return;
    } else if (!(await confirmDialog('End turn', msg, 'Seal orders', 'Cancel', 'hourglass'))) return;
    this.busy = true;
    this.adviser.root.hidden = true;
    sfx('seal');
    const seal = playback()==='fast' ? null : showTurnResolution(this.state);
    try {
      await nextPaint();
      await seal?.ready;
      // Finish the fade before synchronous turn resolution can stall it.
      await seal?.hide();
      // Minigames of the sealed orders: their bonus must be known before the turn resolves. A broken one never stops the turn.
      if (!auto) await playTurnGames(this, rows).catch((e) => console.error(e));
      await nextPaint();
      // Allies follow the plans shown during the turn.
      const bots = applyLetters(this.state, { ...generateBotOrders(this.state), ...(this.allyOrderCache?.turn === this.state.turn ? this.effectiveAllyOrders : {}) });
      const res = endTurn(this.state, bots, { rules: this.rules, registry: this.registry });
      const before = this.state;
      this.state = res.state;
      const stopped = prepareRoutines(this.state,this.rules,this.registry);
      if (stopped.length) toast('Routine stopped. Check orders for ' + stopped.join(', '),'info',12000);
      setNationGlyphs(this.state);
      this.map.setState(this.state);
      // The panels show the new turn (health, orders) while the results play.
      this.refresh();
      autosave(this.state, this.opts.difficulty);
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
      if (this.autoplay) this.setAutoplay(false);
      return;
    } finally {
      await seal?.hide();
      this.busy = false;
      this.adviser.root.hidden = !this.adviser.root.classList.contains('touring');
    }
    renderStandings(this.standings, this.state, this.rules); // now settled: animate the rank changes
    if (this.state.gameOver) {
      this.setAutoplay(false);
      this.openEndScreen();
      return;
    }
    sfx('fanfare');
    await playTurnCard(document.body, this.state);
    if (this.autoplay) {
      // Next turn after a short breath, so the new map can be seen; offers wait for the player.
      this.selectTurnCharacter();
      setTimeout(() => { if (this.autoplay && !hasOpenModal()) void this.endTurnFlow(true); else if (this.autoplay) this.setAutoplay(false); }, 1500);
      return;
    }
    toast('Press R for the dispatches.', 'info', 3000);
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
        this.openMenu();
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
      case 'pedia':
        openPedia(this);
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
