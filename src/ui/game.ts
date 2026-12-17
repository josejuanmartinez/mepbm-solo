/**
 * Main game screen: top bar, left tabs (Nation/Characters/Armies/Intel), the
 * Canvas map, right panel (hex info + order editor), orders summary, end turn,
 * report viewer, save/load and keyboard shortcuts.
 */
import { generateBotOrders } from '../engine/ai';
import { getDefaultRegistry, type OrderRegistry } from '../engine/orders';
import { RULES } from '../engine/rules';
import { capitalOf, isCharacterVisible, nationName, type HexSet } from '../engine/state';
import { endTurn } from '../engine/turn';
import { RESOURCE_KINDS, type CharacterId, type GameState, type HexId, type Order, type ResourceKind, type RulesConfig } from '../engine/types';
import type { GameUi } from './context';
import { icon, RESOURCE_ICONS, type IconName } from './icons';
import { onSoundChange, setSoundEnabled, sfx, soundEnabled } from './sound';
import { charactersWithoutOrders, nextInCycle, ordersSummary } from './logic/orders';
import { matchShortcut, type ShortcutAction } from './logic/shortcuts';
import type { SaveFile } from './logic/save';
import { MapView } from './map';
import { closeTopModal, confirmDialog, hasOpenModal, nextPaint, openModal, showTurnResolution, toast } from './modal';
import { button, h, swatch } from './panels/dom';
import { renderHexInfo } from './panels/hexInfo';
import { renderLayersPanel } from './panels/layersPanel';
import { renderLegend } from './panels/legend';
import { OrderEditor } from './panels/orderEditor';
import { renderHelp, renderOrdersSummary, renderReportViewer } from './panels/reportViews';
import { ownCharacters, renderArmiesTab, renderCharactersTab, renderIntelTab, renderNationTab } from './panels/sidebar';
import { autosave, openSaveMenu } from './saveMenu';

type Tab = 'nation' | 'characters' | 'armies' | 'intel';
const TABS: { id: Tab; label: string; icon: IconName }[] = [
  { id: 'nation', label: 'Nation', icon: 'shield' },
  { id: 'characters', label: 'Characters', icon: 'figure' },
  { id: 'armies', label: 'Armies', icon: 'banner' },
  { id: 'intel', label: 'Intel', icon: 'eye' },
];

const RESOURCE_TITLES: Record<ResourceKind, string> = { food: 'Food', timber: 'Timber', ore: 'Ore', mounts: 'Mounts', leather: 'Leather', rare: 'Rare metal' };
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

export interface GameScreenOptions {
  difficulty?: string;
  /** Called to go back to the title screen. */
  onQuit(): void;
  /** Called when a save is loaded from the in-game menu. */
  onLoad(file: SaveFile): void;
  /** Show the latest report right away (e.g. after loading). */
  showLatestReport?: boolean;
}

export class GameScreen implements GameUi {
  state: GameState;
  readonly map: MapView;
  readonly rules: RulesConfig = RULES;
  readonly registry: OrderRegistry = getDefaultRegistry();

  private tab: Tab = 'characters';
  private selectedChar: CharacterId | null = null;
  private hex: HexId | null = null;
  private busy = false;
  private readonly cleanups: (() => void)[] = [];

  private readonly shell: HTMLElement;
  private readonly topInfo = h('div', 'topbar-info');
  private readonly tabBar = h('nav', 'tab-bar');
  private readonly tabBody = h('div', 'tab-body');
  private readonly left = h('aside', 'left-panel');
  private readonly right = h('aside', 'right-panel');
  private readonly hexInfo = h('div', 'hex-info');
  private readonly hexChars = h('div', 'hex-chars');
  private readonly editorEl = h('div', 'order-editor');
  private readonly editor: OrderEditor;
  private readonly ordersBtn: HTMLButtonElement;
  private readonly sealBtn: HTMLButtonElement;
  private reportEl: HTMLElement | null = null;

  constructor(
    root: HTMLElement,
    state: GameState,
    private readonly opts: GameScreenOptions,
  ) {
    this.state = state;
    const mapHost = h('div', 'map-host');
    this.ordersBtn = button('Orders', 'btn', () => this.openOrdersSummary(), 'Orders summary (O)');
    this.sealBtn = button(h('span', '', icon('hourglass'), h('span', 'seal-text', 'END TURN')), 'seal-btn no-sfx', () => void this.endTurnFlow(), 'Seal the orders and end the turn (Ctrl+Enter)');
    this.sealBtn.setAttribute('aria-label', 'End turn');
    const soundBtn = button(icon(soundEnabled() ? 'soundOn' : 'soundOff'), 'btn icon', () => setSoundEnabled(!soundEnabled()), 'Sound effects on/off');
    this.cleanups.push(onSoundChange((on) => soundBtn.replaceChildren(icon(on ? 'soundOn' : 'soundOff'))));
    const top = h(
      'header',
      'topbar',
      button(icon('menu'), 'btn icon', () => this.toggle('left'), 'Toggle left panel (Q)'),
      h('div', 'brand', 'Solo PBM'),
      this.topInfo,
      h('div', 'topbar-spacer'),
      this.ordersBtn,
      button(h('span', '', icon('scroll'), ' Report'), 'btn', () => this.openReport(), 'Latest turn dispatches (R)'),
      button(icon('chest'), 'btn icon', () => this.openSaveMenu(), 'Save / load (Ctrl+S)'),
      soundBtn,
      button(icon('help'), 'btn icon', () => this.openHelp(), 'Keyboard shortcuts (?)'),
      button('Menu', 'btn', () => void this.quit(), 'Back to the title screen'),
      button(icon('menu'), 'btn icon', () => this.toggle('right'), 'Toggle right panel (E)'),
      this.sealBtn,
    );
    for (const t of TABS) {
      const b = button(h('span', 'tab-inner', icon(t.icon), h('span', 'tab-label', t.label)), 'tab', () => this.setTab(t.id), `${t.label} (${TABS.indexOf(t) + 1})`);
      b.dataset.tab = t.id;
      this.tabBar.append(b);
    }
    this.left.append(this.tabBar, this.tabBody);
    const layers = h('div', 'layers');
    const legend = h('div', 'legend');
    const details = (title: string, body: HTMLElement): HTMLDetailsElement => h('details', 'panel-sec', h('summary', '', title), body);
    this.right.append(
      h('section', 'panel-sec', h('h2', '', icon('quill', 'lg'), 'Orders'), this.editorEl),
      h('section', 'panel-sec', h('h2', '', icon('eye', 'lg'), 'Hex'), this.hexInfo, this.hexChars),
      details('Map layers', layers),
      details('Legend', legend),
    );
    this.shell = h('div', 'app-shell game', top, h('main', 'game-main', this.left, mapHost, this.right));
    root.replaceChildren(this.shell);

    this.map = new MapView(mapHost);
    this.map.setState(state);
    renderLayersPanel(layers, this.map);
    renderLegend(legend);
    this.editor = new OrderEditor(this.editorEl, this);
    this.cleanups.push(this.map.onHexClick((hex) => this.showHex(hex, false)));

    const onKey = (e: KeyboardEvent): void => this.onKey(e);
    window.addEventListener('keydown', onKey);
    this.cleanups.push(() => window.removeEventListener('keydown', onKey));

    const cap = capitalOf(state, state.playerNationId);
    if (cap) {
      this.map.centerOn(cap.hex, 40);
      this.map.select(cap.hex);
    }
    this.hex = cap?.hex ?? null;
    this.refresh();
    if (opts.showLatestReport && state.history.length) this.openReport();
  }

  destroy(): void {
    for (const c of this.cleanups) c();
    this.map.destroy();
    this.reportEl?.remove();
  }

  // ----------------------------------------------------------------- GameUi

  visible(): HexSet {
    return this.map.getVisible();
  }

  selectedCharacterId(): CharacterId | null {
    return this.selectedChar;
  }

  selectCharacter(id: CharacterId | null, centre = false): void {
    this.selectedChar = id;
    const c = id ? this.state.characters[id] : undefined;
    if (c && centre) {
      this.map.centerOn(c.hex);
      this.map.select(c.hex);
      this.hex = c.hex;
      this.renderHex();
    }
    this.editor.setCharacter(id);
    if (this.tab === 'characters') this.renderTab();
    this.renderHexChars();
  }

  showHex(hex: HexId, centre = false): void {
    this.hex = hex;
    if (centre) this.map.centerOn(hex, Math.max(this.map.getCamera().zoom, 30));
    this.map.select(hex);
    this.renderHex();
  }

  setPendingOrders(orders: Order[]): void {
    this.state.pendingOrders = orders;
    this.editor.render();
    if (this.tab === 'characters') this.renderTab();
    this.renderTop();
  }

  // ----------------------------------------------------------------- rendering

  private refresh(): void {
    this.renderTop();
    this.renderTab();
    this.renderHex();
    this.editor.setCharacter(this.selectedChar && this.state.characters[this.selectedChar]?.status !== 'dead' ? this.selectedChar : null);
  }

  private renderTop(): void {
    const s = this.state;
    const n = s.nations[s.playerNationId];
    const idle = charactersWithoutOrders(s).length;
    const res = h('div', 'res-row');
    for (const k of RESOURCE_KINDS) {
      const p = h('span', 'plaque res', icon(RESOURCE_ICONS[k]), String(n?.resources[k] ?? 0));
      p.title = `${RESOURCE_TITLES[k]}: ${n?.resources[k] ?? 0} in stock`;
      res.append(p);
    }
    const gold = h('span', 'plaque gold-total', icon('gold'), String(n?.gold ?? 0));
    gold.title = `Gold in the treasury`;
    const nation = h('span', 'plaque nation', swatch(n?.color ?? '#999'), nationName(s, s.playerNationId));
    nation.title = s.scenario.name;
    this.topInfo.replaceChildren(nation, h('span', 'plaque turn', `Turn ${s.turn}`), gold, res);
    this.ordersBtn.replaceChildren(icon('quill'), idle ? ` Orders · ${idle} idle` : ' Orders ');
    if (!idle) this.ordersBtn.append(icon('check', 'sm'));
    this.ordersBtn.classList.toggle('warn', idle > 0);
    this.sealBtn.classList.toggle('ready', idle === 0 && !s.gameOver);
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
    renderHexInfo(this.hexInfo, { state: this.state, viewer: this.state.playerNationId, visible: this.visible(), hex: this.hex });
    this.renderHexChars();
  }

  /** Own characters in the shown hex as quick-select buttons. */
  private renderHexChars(): void {
    this.hexChars.replaceChildren();
    if (!this.hex) return;
    const mine = Object.values(this.state.characters).filter(
      (c) => c.hex === this.hex && c.nationId === this.state.playerNationId && c.status !== 'dead' && isCharacterVisible(c, this.state.playerNationId, this.visible()),
    );
    if (!mine.length) return;
    const row = h('div', 'chip-row', h('span', 'muted small', 'Give orders: '));
    for (const c of mine) row.append(button(h('span', '', icon('quill', 'sm'), ` ${c.name}`), `chip${c.id === this.selectedChar ? ' active' : ''}`, () => this.selectCharacter(c.id)));
    this.hexChars.append(row);
  }

  private toggle(side: 'left' | 'right'): void {
    this.shell.classList.toggle(`hide-${side}`);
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
      const head = h('div', 'summary-head muted', `${r.idle} character(s) without orders · ${r.issues} order(s) with problems`);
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

  async endTurnFlow(): Promise<void> {
    if (this.busy || this.state.gameOver) return;
    if (this.map.isPicking()) this.map.cancelPick();
    const rows = ordersSummary(this.state, this.registry, this.rules);
    const idle = rows.filter((r) => r.warnings.includes('no orders')).length;
    const invalid = rows.reduce((n, r) => n + r.orders.filter((o) => o.errors.length).length, 0);
    const msg = h(
      'div',
      '',
      h('p', '', `End turn ${this.state.turn} and resolve all orders?`),
      h('p', 'muted', `${this.state.pendingOrders.length} order(s) written.`),
      idle ? h('p', 'warn', `${idle} character(s) have no orders.`) : null,
      invalid ? h('p', 'warn', `${invalid} order(s) currently fail validation and will probably fail.`) : null,
    );
    if (!(await confirmDialog('End turn', msg, 'Seal orders'))) return;
    this.busy = true;
    sfx('seal');
    const hide = showTurnResolution(this.state.turn);
    try {
      await nextPaint();
      await sleep(700); // let the seal stamp land before the (blocking) resolution
      await nextPaint();
      const bots = generateBotOrders(this.state);
      const res = endTurn(this.state, bots, { rules: this.rules, registry: this.registry });
      this.state = res.state;
      this.map.setState(this.state);
      autosave(this.state, this.opts.difficulty);
      this.refresh();
    } catch (e) {
      console.error(e);
      toast(`Turn resolution failed: ${e instanceof Error ? e.message : String(e)}`, 'error', 8000);
      return;
    } finally {
      hide();
      this.busy = false;
    }
    sfx('fanfare');
    this.openReport(this.state.history.length - 1, `Continue to turn ${this.state.turn}`);
  }

  // ----------------------------------------------------------------- keys

  private onKey(e: KeyboardEvent): void {
    const t = e.target;
    const typing = t instanceof HTMLElement && (t.isContentEditable || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement || (t instanceof HTMLInputElement && t.type !== 'checkbox' && t.type !== 'radio'));
    const action = matchShortcut(e);
    if (!action) return;
    if (action === 'close') {
      if (this.map.isPicking()) return; // MapView cancels the pick
      if (closeTopModal()) e.preventDefault();
      else if (this.reportEl) {
        this.reportEl.remove();
        this.reportEl = null;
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
      case 'nextIdle': {
        const id = nextInCycle(charactersWithoutOrders(this.state), this.selectedChar);
        if (id) this.selectCharacter(id, true);
        else toast('Every character has orders.', 'ok');
        break;
      }
      case 'nextCharacter':
      case 'prevCharacter': {
        const ids = ownCharacters(this).map((c) => c.id);
        if (!ids.length) break;
        const i = this.selectedChar ? ids.indexOf(this.selectedChar) : -1;
        const j = action === 'nextCharacter' ? (i + 1) % ids.length : (i - 1 + ids.length) % ids.length;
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
        this.toggle('right');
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
