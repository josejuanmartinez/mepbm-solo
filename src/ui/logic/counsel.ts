import { RESOURCE_KINDS, resourceName, type ResourceKind, type TroopType } from '../../engine/types';
import { marketFactor } from '../../engine/abilities';
import { sellProceeds } from '../../engine/market';
import { bestRecruit, recruitCost } from '../../engine/orders/command';
import { spendableGold } from '../../engine/economy';
import { knownSpells } from '../../engine/effects';
import { armyFoodCapacity, armyFoodNeed, commandedArmy } from '../../engine/army';
import { expectedGold, projectedEconomy } from './orderPicker';
import { distanceIds, hexLabel } from '../../engine/hex';
import { orderTypeOf, validateOrders, type OrderRegistry } from '../../engine/orders';
import { availableStores } from '../../engine/stores';
import { relationToward } from '../../engine/movement';
import { armyTroopCount } from '../../engine/state';
import type { GameState, Order, RulesConfig } from '../../engine/types';
import type { IconName } from '../icons';
import { canAct, characterOrders, isMovementOrder, orderProgress, ordersSummary, type SummaryRow } from './orders';

export interface Counsel {
  glyph: IconName;
  title: string;
  body: string;
  button: string;
  action: 'focus' | 'expenses' | 'choose' | 'review' | 'encounter' | 'select' | 'show' | 'plan' | 'fix';
  target?: string;
  order?: Order;
  /** The suggested order as a short label ("Recruit 800 levies"), kept when `button` becomes "Show <name>". */
  plan?: string;
}

const UNIT: Record<TroopType,string> = {heavyCav:'heavy cavalry',lightCav:'light cavalry',heavyInf:'heavy infantry',
  lightInf:'light infantry',archers:'archers',levies:'levies'};
/** Hostile sightings this close to a town, and this many turns old at most, count as threats. */
const THREAT_RADIUS = 2;
const THREAT_STALE = 1;

/** Drop repeated advice (same order, or same action on the same target); keep two at most. */
function unique(tips: Counsel[]): Counsel[] {
  const seen = new Set<string>();
  return tips.filter(tip => {
    const key = tip.order?.code ?? tip.action+tip.target;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0,2);
}

// The same checks run again on click. Never overwrite another order.
export function canPlan(state: GameState, rules: RulesConfig, registry: OrderRegistry, order: Order) {
  const c = state.characters[order.characterId];
  if (!c || c.nationId !== state.playerNationId || !canAct(c)) return false;
  const mine = characterOrders(state.pendingOrders,c.id);
  if (mine.some(o => o.code === order.code)) return false;
  return validateOrders(state,c.nationId,[...mine,order],{rules,registry}).every(check => !check.errors.length);
}

// Use the bot's reserve horizons, but only the player's own holdings and reports.
export function counsel(state: GameState, rules: RulesConfig, registry: OrderRegistry, rows: SummaryRow[],
  selected: string | null, hex: string | null, strategy: boolean): Counsel[] {
  const tips: Counsel[] = [];
  const me = state.playerNationId;
  const active = rows.filter(r => r.character.nationId === me && canAct(r.character));
  const row = active.find(r => r.character.id === selected);
  const c = row?.character;
  const progress = orderProgress(active);
  const other = active.find(r => r !== row && r.orders.length < r.slots);
  const homes = Object.values(state.pcs).filter(p => p.nationId===me);
  const here = homes.find(p => p.hex === (c?.hex ?? hex));
  const army = c && commandedArmy(state,c);
  const spare = row && row.orders.length < row.slots;
  function suggest(glyph: IconName, title: string, body: string, button: string, code: string, params: Order['params'] = {}) {
    if (!c || !spare) return;
    const order = {characterId:c.id,code,params};
    if (canPlan(state,rules,registry,order)) tips.push({glyph,title,body,button,action:'plan',order});
  }

  if (!strategy) {
    const error = row?.orders.find(o => o.errors.length);
    if (error) {
      const route = isMovementOrder(error.order.code) && !error.order.params.destination && !error.order.params.path;
      tips.push({glyph:route?'boot':'fail',title:route?'Where to?':'Check this order',
        body:route?'Pick a destination to preview the route.':error.errors[0]!,
        button:route?'Pick on map':'Edit order',action:'fix',target:error.order.code});
    }
    if (state.encounters?.[me] && !state.pendingOrders.some(o => o.code==='respond_encounter'))
      tips.push({glyph:'encounter',title:'Encounter',body:'Choose a reply before sealing.',button:'Respond',action:'encounter'});
    if (active.length && !progress.invalid && !progress.missing)
      tips.push({glyph:'check',title:'Ready to seal',body:'Check your plans one last time.',button:'Review orders',action:'review'});


    if (army) {
      const need = armyFoodNeed(army,rules);
      const shortage = need*rules.ai.foodReserveTurns-army.food;
      if (need && shortage>0) {
        const turns = Math.floor(army.food/need);
        const body = army.name+' has '+turns+(turns===1?' turn':' turns')+' of food.';
        const amount = Math.min(shortage, armyFoodCapacity(army,rules)-army.food,
          availableStores(state,me,army.hex,'food',rules));
        if (here && amount>0) suggest('food','Low rations',body,'Load '+amount+' food','pick_up_food',{amount});
        else {
          const supply = homes.filter(p => p.hex!==army.hex && (p.stores?.food ?? 0)>0)
            .sort((a,b) => distanceIds(army.hex,a.hex)-distanceIds(army.hex,b.hex))[0];
          if (supply) tips.push({glyph:'food',title:'Resupply nearby',body,button:'Show '+supply.name,action:'show',target:supply.hex});
        }
      }
    }
  }

  const { net, gold: projected } = expectedGold(projectedEconomy(state,rules,registry),rules,registry);
  const reserve = Math.max(0,-net)*rules.ai.reserveTurns + rules.ai.minReserveGold;
  const budget = Math.min(projected,spendableGold(state,me,rules)) - reserve;
  const localOrders = (pcHex:string) => state.pendingOrders.filter(o => state.characters[o.characterId]?.hex === pcHex);
  const pending = (...codes: string[]) => state.pendingOrders.some(o => codes.includes(o.code));

  /** Armies are named after their troops ("... footmen with hand axes"); a suggestion says whose army it is instead. */
  const hostOf = (a: { commanderId: string }) => (state.characters[a.commanderId]?.name ?? 'our captain') + "'s army";

  // Realm advice follows the bot's economy (src/engine/ai/bot.ts planTax/planSelling), in its
  // order of urgency: cover a shortfall, meet threats, feed armies, keep loyalty, then expand.
  function realm(): Counsel[] {
    const out: Counsel[] = [];
    const nation = state.nations[me]!;
    const capital = homes.find(p => p.capital);
    // The selected character first, then everyone else with a free slot.
    const actors = [row,...active.filter(r => r!==row)]
      .filter((r): r is SummaryRow => !!r && r.orders.length<r.slots);
    // Plan directly for the selected character; otherwise select whoever can do it. The advice
    // stays in this tab, so after the jump the same tip comes back as a one-click order.
    function offer(at: string | undefined, make: (r: SummaryRow) => Order | undefined,
      tip: (order: Order) => Pick<Counsel,'glyph'|'title'|'body'|'button'>): boolean {
      if (!at) return false;
      for (const r of actors) {
        if (r.character.hex!==at) continue;
        const order = make(r);
        if (!order || !canPlan(state,rules,registry,order)) continue;
        const t = tip(order);
        if (r===row) out.push({...t,action:'plan',order});
        else out.push({...t,body:t.body+' '+r.character.name+' can '+t.button.toLowerCase()+'.',
          plan:t.button,button:'Show '+r.character.name,action:'focus',target:r.character.id,order});
        return true;
      }
      return false;
    }
    const order = (r: SummaryRow, code: string, params: Order['params']): Order => ({characterId:r.character.id,code,params});
    const avgLoyalty = homes.length ? Math.round(homes.reduce((sum,p) => sum+p.loyalty,0)/homes.length) : 100;
    const lo = Math.max(rules.ai.tax.min,rules.economy.minTaxRate);

    // --- Economy -------------------------------------------------------------------------------
    if ((projected<0 || projected+net*rules.ai.reserveTurns<0) && (projected<0 || !pending('market_sell','nation_sell','set_tax'))) {
      const target = projected<0 ? -projected : -net;
      const factor = marketFactor(state,me,'sell');
      const proceeds = (resource: ResourceKind, amount: number) =>
        Math.floor(sellProceeds(rules,state.market,resource,amount)*factor);
      const foodKeep = Math.max(rules.ai.resourceKeep*10, Object.values(state.armies)
        .filter(a => a.nationId===me).reduce((sum,a) => sum+armyFoodNeed(a,rules),0)*rules.ai.foodReserveTurns*3);
      const keepOf = (resource: ResourceKind) => resource==='food' ? foodKeep : rules.ai.resourceKeep;
      const unsold = RESOURCE_KINDS.filter(k => !state.pendingOrders.some(o =>
        ['market_sell','nation_sell'].includes(o.code) && o.params.resource===k));
      // Smallest n in 1..max with enough(n); max itself must be enough.
      const least = (max: number, enough: (n: number) => boolean) => {
        let low = 1, high = max;
        while (low<high) { const mid = Math.floor((low+high)/2); if (enough(mid)) high = mid; else low = mid+1; }
        return low;
      };
      const turns = net<0 ? Math.max(0,Math.floor(Math.max(0,projected)/-net)) : 0;
      const runsDry = net<0 && projected+net*rules.ai.reserveTurns<0;
      // Upkeep above income is the normal state of a realm: sales and taxes cover it every turn.
      let warning = projected<0 ? 'We may fall short by '+(-projected)+' gold next turn.'
        : runsDry ? 'Upkeep runs '+(-net)+' gold over income; reserves last '+turns+(turns===1?' turn.':' turns.')
        : 'Upkeep runs '+(-net)+' gold over income.';
      const said = () => { const w = warning; warning = ''; return w ? w+' ' : ''; };
      let covered = false;

      // 1. One local sale that closes the gap, keeping each store's reserve.
      for (const seller of actors) {
        const pc = homes.find(p => p.hex===seller.character.hex);
        if (!pc || localOrders(pc.hex).some(o => ['market_sell','recruit','transport','nation_transport'].includes(o.code))) continue;
        const best = unsold.flatMap(resource => {
          const surplus = availableStores(state,me,pc.hex,resource,rules)-keepOf(resource);
          if (surplus<=0 || proceeds(resource,surplus)<target) return [];
          const amount = least(surplus,n => proceeds(resource,n)>=target);
          return [{resource,amount,share:amount/surplus}];
        }).sort((a,b) => a.share-b.share)[0];
        if (best && offer(pc.hex,r => r===seller ? order(r,'market_sell',{resource:best.resource,amount:best.amount}) : undefined,
          o => ({glyph:'gold',title:'Sell surplus goods',body:said()+'Raises about '+proceeds(best.resource,best.amount)+' gold.',
            button:'Sell '+o.params.amount+' '+resourceName(best.resource)}))) { covered = true; break; }
      }

      // 2. A nationwide sale from the capital when no single store can cover it.
      if (!covered && capital) {
        const best = unsold.flatMap(resource => {
          const stocks = homes.map(p => p.stores?.[resource] ?? 0);
          const total = stocks.reduce((a,b) => a+b,0);
          const max = total>0 ? Math.floor((total-keepOf(resource))*100/total) : 0;
          const sold = (pct: number) => stocks.reduce((sum,st) => sum+Math.floor(st*pct/100),0);
          if (max<1 || proceeds(resource,sold(max))<target) return [];
          const percent = least(max,pct => proceeds(resource,sold(pct))>=target);
          return [{resource,percent,gold:proceeds(resource,sold(percent))}];
        }).sort((a,b) => a.percent-b.percent)[0];
        if (best) covered = offer(capital.hex,r => order(r,'nation_sell',{resource:best.resource,percent:best.percent}),
          () => ({glyph:'gold',title:'Sell across the realm',
            body:said()+'Selling '+best.percent+'% of every store raises about '+best.gold+' gold.',
            button:'Sell '+best.percent+'% '+resourceName(best.resource)}));
      }

      // Only propose changing national policy for an uncovered, imminent shortfall.
      const perPoint = homes.reduce((sum,p) => sum+rules.production.goldBySize[p.size],0)/100;
      const hi = Math.min(rules.ai.tax.emergencyMax,rules.economy.maxTaxRate);
      const rate = Math.min(hi,nation.taxRate+Math.ceil(-projected/perPoint));
      const taxed = !covered && projected<0 && perPoint>0 && rate>nation.taxRate && !pending('set_tax') &&
        offer(capital?.hex,r => order(r,'set_tax',{rate}),
          () => ({glyph:'gold',title:'Emergency taxes',
            body:said()+'Review a rise to '+rate+'%. Check the loyalty cost before committing.',
            button:'Raise tax to '+rate+'%'}));

      if (!covered && !taxed && projected<0)
        out.push({glyph:'gold',title:'Keep selling',body:said()+'Sell goods or raise taxes to cover it.',
          button:'Show expenses',action:'expenses'});
    }

    // --- Threats: hostile troops reported near our towns, capital first ------------------------
    const known = state.intel[me] ?? {};
    const threats = homes.flatMap(pc => {
      let troops = 0, nearest = Infinity, seen = 0, where = pc.hex;
      for (const [hexId,snap] of Object.entries(known)) {
        const d = distanceIds(pc.hex,hexId);
        if (d>THREAT_RADIUS || snap.turn<state.turn-THREAT_STALE) continue;
        const hostile = (snap.armies ?? []).filter(a => a.nationId!==me &&
          relationToward(state,me,a.nationId)<rules.combat.allyMinRelation);
        if (!hostile.length) continue;
        troops += hostile.reduce((sum,a) => sum+(a.approxTroops ?? rules.ai.unknownArmyTroops),0);
        if (d<nearest) { nearest = d; where = hexId; seen = snap.turn; }
      }
      const ours = Object.values(state.armies).filter(a => a.nationId===me && distanceIds(a.hex,pc.hex)<=1)
        .reduce((sum,a) => sum+armyTroopCount(a),0);
      return troops && ours<troops*rules.ai.safetyRatio ? [{pc,troops,nearest,where,seen,ours}] : [];
    }).sort((a,b) => Number(b.pc.capital)-Number(a.pc.capital) || b.troops-a.troops)[0];
    if (threats) {
      const {pc,troops,nearest,where,seen,ours} = threats;
      out.push({glyph:'swords',title:'Threat to '+pc.name,
        body:'About '+troops+' hostile troops '+(nearest ? nearest+(nearest===1?' hex':' hexes')+' away' : 'on the town')+
          ' (seen turn '+seen+'). '+(ours ? 'Only '+ours+' of ours nearby.' : 'No army of ours nearby.'),
        button:'Show enemy',action:'show',target:where});
    }

    // --- Armies without food ---------------------------------------------------------------------
    const hungry = Object.values(state.armies).find(a => a.nationId===me &&
      !state.pendingOrders.some(o => o.characterId===a.commanderId && o.code==='pick_up_food') &&
      a.food<armyFoodNeed(a,rules) && active.some(r => r.character.id===a.commanderId));
    if (hungry) {
      const amount = Math.min(armyFoodNeed(hungry,rules)*rules.ai.foodReserveTurns-hungry.food,
        armyFoodCapacity(hungry,rules)-hungry.food, availableStores(state,me,hungry.hex,'food',rules));
      const fed = amount>0 && homes.some(p => p.hex===hungry.hex) &&
        offer(hungry.hex,r => r.character.id===hungry.commanderId ? order(r,'pick_up_food',{amount}) : undefined,
          () => ({glyph:'food',title:'Feed '+hostOf(hungry),body:'It runs out of food this turn ('+hungry.name+').',button:'Load '+amount+' food'}));
      if (!fed) out.push({glyph:'food',title:'Feed '+hostOf(hungry),body:'It runs out of food this turn and has no store here ('+hungry.name+').',
        button:'Show commander',action:'select',target:hungry.commanderId});
    }

    // --- Loyalty ---------------------------------------------------------------------------------
    const weak = homes.filter(p => p.loyalty<rules.ai.lowLoyalty && !state.pendingOrders.some(o =>
      o.code==='influence_up' && o.params.pcId===p.id)).sort((a,b) => a.loyalty-b.loyalty)[0];
    if (weak) {
      const tip = () => ({glyph:'loyalty' as const,title:weak.name+' · '+weak.loyalty+' loyalty',
        body:'Low loyalty makes a settlement more vulnerable to rival influence.',button:'Influence up'});
      if (!offer(weak.hex,r => order(r,'influence_up',{pcId:weak.id}),tip))
        out.push({...tip(),body:tip().body+' Send an emissary.',button:'Show '+weak.name,action:'show',target:weak.hex});
    }
    if (projected>=0 && avgLoyalty<rules.ai.tax.lowLoyalty && nation.taxRate-rules.ai.tax.step>=lo && !pending('set_tax')) {
      const rate = nation.taxRate-rules.ai.tax.step;
      offer(capital?.hex,r => order(r,'set_tax',{rate}),
        () => ({glyph:'loyalty',title:'Ease taxes',body:'Average loyalty is '+avgLoyalty+'%. We can afford lower taxes.',
          button:'Lower tax to '+rate+'%'}));
    }

    // --- Expansion: reinforce the smallest army at one of our towns -------------------------------
    if (projected>=0 && budget>0 && !pending('recruit')) {
      const armies = Object.values(state.armies).filter(a => a.nationId===me && armyTroopCount(a)<rules.ai.armyTargetTroops)
        .sort((a,b) => armyTroopCount(a)-armyTroopCount(b));
      for (const army of armies) {
        const home = homes.find(p => p.hex===army.hex);
        if (!home || localOrders(home.hex).some(o => o.code==='market_sell')) continue;
        const params = bestRecruit(state,me,home,rules,budget);
        if (params && offer(home.hex,r => r.character.id===army.commanderId ? order(r,'recruit',params) : undefined,
          () => ({glyph:'swords',title:'Reinforce '+hostOf(army),
            body:army.name+' has '+armyTroopCount(army)+' troops; we can spare '+recruitCost(state,rules,params.troopType,params.count).gold+' gold.',
            button:'Recruit '+params.count+' '+UNIT[params.troopType]}))) break;
      }
    }
    return out;
  }
  if (strategy) return unique(realm());

  const location = c?.hex ?? hex;
  const known = location ? state.intel[me]?.[location] : undefined;
  const foreign = known?.armies?.some(a => a.nationId!==me);
  if (foreign) {
    suggest('shield','Hold position','Foreign troops reported here on turn '+known!.turn+'.','Defend','defend');
    suggest('eye','Check their strength','Inspect the troops on this hex.','Inspect Hex','scout_hex');
  }
  if (projected>=0 && army && here && spare && budget>0 && !foreign &&
      !state.pendingOrders.some(o=>o.code==='recruit') &&
      !localOrders(here.hex).some(o=>o.code==='market_sell')) {
    const recruits = bestRecruit(state,me,here,rules,budget);
    if (recruits) {
      const {troopType,count} = recruits;
      const cost = recruitCost(state,rules,troopType,count);
      suggest('swords','Reinforce '+here.name,'We can spare '+cost.gold+' gold.',
        'Recruit '+count+' '+UNIT[troopType],'recruit',{troopType,count});
    }
  }
  if (here && here.loyalty < rules.ai.lowLoyalty)
    suggest('loyalty',here.name+' · '+here.loyalty+' loyalty','Low loyalty makes this settlement easier to influence.','Increase loyalty','influence_up',{pcId:here.id});
  if (here?.capital) suggest('shield','Protect '+here.name,'Guard against theft and sabotage.','Guard Location','guard');
  if (army) suggest('swords','Train the army','Improve every eligible troop type for free.','Train Troops','train_troops');
  if (c) {
    if (!here && known?.pc && known.pc.nationId!==me)
      suggest('tower','Survey '+known.pc.name,'Reveal loyalty, defences and production.','Inspect Hex','scout_hex');
    suggest('eye','Scout '+hexLabel(c.hex),'Reveal nearby settlements and armies.','Patrol Area','scout_area');
    const spell = state.spells[knownSpells(state,c)[0] ?? ''];
    if (spell && c.ranks.mage) suggest('palantir',spell.name,'Practise to improve proficiency.','Practise spell','cast_spell',{spellId:spell.id,practice:true});
    suggest('mage','Improve magery','Study here to gain 1–5 mage ranks.','Study Magic','prentice_magery');
    suggest('agent','Find foreign characters','Search this hex for hidden agents.','Search here','scout_character');
  }

  if (other) tips.push({glyph:'figure',title:other.character.name,body:other.character.name + ' has a free order slot.',
    button:'Select character',action:'select',target:other.character.id});
  if (spare && c) tips.push({glyph:'quill',title:c.name+' · '+row.orders.length+'/'+row.slots,
    body:row.orders.length?'Pick another order type.':'Choose an action for this character.',button:'Choose order',action:'choose'});
  if (progress.invalid || progress.missing || !tips.length) tips.push({glyph:'scroll',title:'Review turn '+state.turn,
    body:progress.invalid ? 'Fix '+progress.invalid+' invalid orders.' : progress.missing+' unused slots. Empty slots are allowed.',
    button:'Review orders',action:'review'});
  return unique(tips);
}

/** Gold left next turn above the bot's reserve (more upkeep means a larger reserve). */
export function headroom(state: GameState, rules: RulesConfig, registry: OrderRegistry): number {
  const { net, gold } = expectedGold(state,rules,registry);
  return gold - (Math.max(0,-net)*rules.ai.reserveTurns + rules.ai.minReserveGold);
}

/**
 * Orders for a character's empty slots: what the adviser recommends first (Realm, then Character),
 * then the editor's shortcuts. One order per type (misc excepted), every order valid alongside the
 * others, and nothing that spends gold the treasury cannot spare next turn.
 */
export function autofill(state: GameState, rules: RulesConfig, registry: OrderRegistry, characterId: string,
  picks: { code: string; params: Order['params'] }[], limit: number, reasons?: Map<string,string>): Order[] {
  const chosen: Order[] = [];
  const types = new Set<string>();
  let s = state;
  const add = (order: Order) => {
    if (chosen.length>=limit) return;
    const type = orderTypeOf(s,registry,order);
    if (type!=='misc' && types.has(type)) return;
    if (!canPlan(s,rules,registry,order)) return;
    const next = {...s,pendingOrders:[...s.pendingOrders,order]};
    if (expectedGold(next,rules,registry).gold<expectedGold(s,rules,registry).gold && headroom(next,rules,registry)<0) return;
    chosen.push(order);
    types.add(type);
    s = next;
  };
  const rows = ordersSummary(state,registry,rules);
  for (const realm of [true,false])
    for (const tip of counsel(state,rules,registry,rows,characterId,null,realm))
      if (tip.action==='plan' && tip.order?.characterId===characterId) {
        const count=chosen.length;
        add(tip.order);
        if (chosen.length>count) reasons?.set(tip.order.code,tip.body);
      }
  for (const p of picks) add({characterId,code:p.code,params:p.params});
  return chosen;
}
