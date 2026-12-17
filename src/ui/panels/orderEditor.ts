/**
 * Order editor for the selected character: one card per order slot (2, or 3
 * for champions), an order picker grouped by category, parameter inputs
 * generated from the registry's param schema (map picking for hexes/paths,
 * dropdowns for entities), live validation and a movement route preview.
 */
import { hexLabel } from '../../engine/hex';
import { validateOrder } from '../../engine/orders';
import type { Character, Order, OrderInfo, OrderParamSpec, OrderParamValue } from '../../engine/types';
import type { GameUi } from '../context';
import {
  canAct,
  characterOrders,
  cleanParams,
  extendPath,
  formatParamValue,
  isMovementOrder,
  orderSlots,
  ordersForCharacter,
  paramCandidates,
  PHASE_CATEGORY,
  previewRoute,
  setCharacterOrder,
} from '../logic/orders';
import { icon, PHASE_ICONS } from '../icons';
import { button, h, hexLink } from './dom';
import { healthBar, rankChips } from './widgets';

export class OrderEditor {
  private showUnavailable = false;
  private characterId: string | null = null;

  constructor(
    private readonly el: HTMLElement,
    private readonly ui: GameUi,
  ) {}

  /** Switch character (cancels any pending map pick). */
  setCharacter(id: string | null): void {
    if (id !== this.characterId && this.ui.map.isPicking()) this.ui.map.cancelPick();
    this.characterId = id;
    this.render();
  }

  render(): void {
    const { state, rules } = this.ui;
    this.el.replaceChildren();
    const c = this.characterId ? state.characters[this.characterId] : undefined;
    if (!c || c.nationId !== state.playerNationId) {
      this.el.append(h('p', 'oe-empty', 'Select one of your characters (Characters tab, the hex panel, or N for the next one without orders) to write its orders.'));
      this.ui.map.setHighlight([]);
      return;
    }
    const army = c.armyId ? state.armies[c.armyId] : undefined;
    this.el.append(
      h(
        'div',
        'oe-head',
        h('div', 'oe-name', icon('figure', 'lg'), c.name, c.champion ? h('span', 'badge champion', 'Champion') : null, c.status !== 'active' ? h('span', 'badge', c.status) : null),
        h('div', 'oe-sub', rankChips(c), healthBar(c.health), hexLink(hexLabel(c.hex), () => this.ui.showHex(c.hex, true))),
        army ? h('div', 'oe-sub muted', icon('banner', 'sm'), `${army.commanderId === c.id ? 'Commands' : 'Travels with'} ${army.name}`) : null,
      ),
    );
    if (!canAct(c)) {
      this.el.append(h('p', 'muted', `${c.name} is ${c.status} and cannot act.`));
      this.ui.map.setHighlight([]);
      return;
    }
    const slots = orderSlots(rules, c);
    const mine = characterOrders(state.pendingOrders, c.id);
    for (let i = 0; i < Math.max(slots, mine.length); i++) this.el.append(this.slotCard(c, i, mine[i] ?? null, mine, i >= slots));

    const toggle = h('label', 'check small muted');
    const cb = h('input');
    cb.type = 'checkbox';
    cb.checked = this.showUnavailable;
    cb.addEventListener('change', () => {
      this.showUnavailable = cb.checked;
      this.render();
    });
    toggle.append(cb, ' list orders this character lacks the rank for');
    this.el.append(toggle);
    this.updatePreview(c);
  }

  // -------------------------------------------------------------------------

  private slotCard(c: Character, slot: number, order: Order | null, mine: Order[], extra: boolean): HTMLElement {
    const { state, rules, registry } = this.ui;
    const card = h('div', `oe-slot${order ? '' : ' empty'}${extra ? ' extra' : ''}`);
    const select = h('select', 'input oe-select');
    select.append(new Option('— no order —', ''));
    const usedElsewhere = new Set(mine.filter((_, i) => i !== slot).map((o) => o.code));
    for (const g of ordersForCharacter(c, registry, rules, this.showUnavailable)) {
      const og = h('optgroup');
      og.label = g.label;
      for (const ch of g.orders) {
        const info = ch.info;
        const dup = usedElsewhere.has(info.code) && !registry.get(info.code)?.allowDuplicate;
        const label = `${info.numericCode !== undefined ? `${info.numericCode} · ` : ''}${info.name}${info.costGold ? ` (${info.costGold} gold)` : ''}${ch.unavailable ? ` — ${ch.unavailable}` : dup ? ' — already ordered' : ''}`;
        const opt = new Option(label, info.code);
        opt.disabled = (!!ch.unavailable || dup) && info.code !== order?.code;
        og.append(opt);
      }
      select.append(og);
    }
    if (order && !registry.get(order.code)) select.append(new Option(`${order.code} (unknown)`, order.code));
    select.value = order?.code ?? '';
    select.addEventListener('change', () => {
      const code = select.value;
      if (!code) return this.write(c, slot, null);
      const info = registry.info(code, rules);
      if (!info) return;
      this.write(c, slot, { characterId: c.id, code, params: this.defaultParams(c, info) });
    });
    const clear = button(icon('close'), 'btn small icon', () => this.write(c, slot, null), 'Clear this order');
    clear.disabled = !order;
    const phase = order ? registry.info(order.code, rules)?.phase : undefined;
    const phaseEl = phase ? h('span', 'oe-phase', icon(PHASE_ICONS[phase], '', `${PHASE_CATEGORY[phase]} phase`)) : null;
    card.append(h('div', 'oe-slot-head', h('span', 'oe-slot-no', `${slot + 1}`), phaseEl, select, clear));
    if (extra) card.append(h('div', 'oe-errors', h('div', 'err', 'More orders than this character may give — remove one.')));
    if (!order) return card;

    const info = registry.info(order.code, rules);
    if (!info) {
      card.append(h('div', 'oe-errors', h('div', 'err', `Unknown order "${order.code}"`)));
      return card;
    }
    card.append(h('div', 'oe-desc muted small', info.description));
    const form = h('div', 'oe-params');
    for (const spec of info.params) form.append(this.paramField(c, slot, order, spec));
    if (info.params.length) card.append(form);

    if (isMovementOrder(order.code)) {
      const p = previewRoute(state, c, order, rules);
      if (p && !p.error) {
        const last = p.reachable[p.reachable.length - 1];
        card.append(
          h(
            'div',
            `oe-route${p.outOfPoints ? ' warn' : ''}`,
            `Route ${p.route.length - 1} hexes · ${fmt(p.fullCost)} of ${fmt(p.allowance)} movement points`,
            p.outOfPoints && last ? h('div', '', 'Out of points: stops at ', hexLink(hexLabel(last), () => this.ui.showHex(last, true))) : null,
            p.outOfPoints && !last ? h('div', '', 'Cannot afford even the first step.') : null,
          ),
        );
      }
    }

    const errors = validateOrder(state, state.playerNationId, order, { rules, registry });
    card.append(
      errors.length
        ? h('div', 'oe-errors', ...errors.map((e) => h('div', 'err', e)))
        : h('div', 'oe-ok', icon('check', 'sm'), `Order valid${info.costGold ? ` · costs ${info.costGold}` : ''}`, info.costGold ? icon('gold', 'sm') : null),
    );
    return card;
  }

  private defaultParams(c: Character, info: OrderInfo): Record<string, OrderParamValue> {
    const out: Record<string, OrderParamValue> = {};
    for (const spec of info.params) {
      if (spec.optional) continue;
      if (spec.type === 'enum' && spec.values?.length) out[spec.name] = spec.values[0]!;
      else if (spec.type === 'number') out[spec.name] = spec.min !== undefined && spec.min > 0 ? spec.min : spec.max !== undefined && spec.max < 0 ? spec.max : 0;
      else if (spec.type === 'boolean') out[spec.name] = false;
      else {
        const cands = paramCandidates(this.candCtx(c, info.code), spec);
        if (cands && cands.length === 1) out[spec.name] = cands[0]!.value;
      }
    }
    if (info.code === 'set_tax') out.rate = this.ui.state.nations[c.nationId]?.taxRate ?? 0;
    return out;
  }

  private candCtx(c: Character, orderCode: string) {
    return { state: this.ui.state, nationId: this.ui.state.playerNationId, character: c, visible: this.ui.visible(), orderCode };
  }

  private write(c: Character, slot: number, order: Order | null): void {
    this.ui.setPendingOrders(setCharacterOrder(this.ui.state.pendingOrders, c.id, slot, order));
  }

  private update(c: Character, slot: number, patch: Record<string, OrderParamValue | undefined>): void {
    const cur = characterOrders(this.ui.state.pendingOrders, c.id)[slot];
    if (!cur) return;
    this.write(c, slot, { ...cur, params: cleanParams({ ...cur.params, ...patch }) });
  }

  private paramField(c: Character, slot: number, order: Order, spec: OrderParamSpec): HTMLElement {
    const { state } = this.ui;
    const label = `${spec.label ?? spec.name}${spec.optional ? '' : ' *'}`;
    const value = order.params[spec.name];
    const field = h('div', 'oe-field', h('span', 'field-label', label));
    const move = isMovementOrder(order.code);
    switch (spec.type) {
      case 'hexId': {
        const shown = typeof value === 'string' && value ? hexLink(hexLabel(value), () => this.ui.showHex(value, true)) : h('span', 'muted', 'none');
        const pick = button('Pick on map', 'btn small', async () => {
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
        const build = button(path.length ? 'Extend path' : 'Draw path', 'btn small', () => void this.buildPath(c, slot, order.code, spec.name, path));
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
        inp.step = spec.integer ? '1' : 'any';
        inp.value = typeof value === 'number' ? String(value) : '';
        inp.addEventListener('change', () => this.update(c, slot, { [spec.name]: inp.value === '' ? undefined : Number(inp.value) }));
        field.append(inp);
        break;
      }
      case 'boolean': {
        const cb = h('input');
        cb.type = 'checkbox';
        cb.checked = value === true;
        cb.addEventListener('change', () => this.update(c, slot, { [spec.name]: cb.checked ? true : spec.optional ? undefined : false }));
        field.append(cb);
        break;
      }
      case 'string': {
        const inp = h('input', 'input');
        inp.value = typeof value === 'string' ? value : '';
        inp.addEventListener('change', () => this.update(c, slot, { [spec.name]: inp.value }));
        field.append(inp);
        break;
      }
      default: {
        const cands = paramCandidates(this.candCtx(c, order.code), spec) ?? [];
        const sel = h('select', 'input');
        sel.append(new Option(spec.optional ? '— none / default —' : '— choose —', ''));
        for (const cand of cands) sel.append(new Option(cand.label, cand.value));
        if (typeof value === 'string' && value && !cands.some((x) => x.value === value)) sel.append(new Option(formatParamValue(state, spec, value), value));
        sel.value = typeof value === 'string' ? value : '';
        sel.addEventListener('change', () => this.update(c, slot, { [spec.name]: sel.value || undefined }));
        field.append(sel);
        if (!cands.length && spec.type !== 'enum') field.append(h('span', 'muted small', 'no known candidates'));
      }
    }
    return field;
  }

  private async buildPath(c: Character, slot: number, code: string, name: string, start: string[]): Promise<void> {
    let path = [...start];
    for (;;) {
      const hex = await this.ui.map.pickHex(`${c.name}: click the next hex of the path (${path.length} so far) — Esc to finish`);
      if (!hex || this.characterId !== c.id) return;
      path = extendPath(this.ui.state, c, code, path, hex, this.ui.rules);
      this.update(c, slot, isMovementOrder(code) ? { [name]: path, destination: undefined } : { [name]: path });
    }
  }

  /** Highlight the route of the selected character's movement order. */
  private updatePreview(c: Character): void {
    const { state, rules } = this.ui;
    const move = characterOrders(state.pendingOrders, c.id).find((o) => isMovementOrder(o.code));
    const p = move ? previewRoute(state, c, move, rules) : null;
    if (!p || p.route.length < 2) {
      this.ui.map.setHighlight([]);
      return;
    }
    this.ui.map.setHighlight(p.route);
  }
}

const fmt = (n: number): string => (Number.isInteger(n) ? String(n) : n.toFixed(1));
