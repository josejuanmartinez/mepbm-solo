import { expect, it } from 'vitest';
import { getDefaultRegistry } from '../../src/engine/orders';
import { RULES } from '../../src/engine/rules';
import { autofill, canPlan, counsel, headroom } from '../../src/ui/logic/counsel';
import { ordersSummary } from '../../src/ui/logic/orders';
import { addArmy, addPc, setStock, smallWorld, stack } from '../helpers/world';

it('suggests a feasible food pickup once without issuing it', () => {
  const s = smallWorld();
  const registry = getDefaultRegistry();
  const army = addArmy(s,'a','n01','0,0',{heavyInf:stack(1000)},{food:0});
  addPc(s,army.hex,'n01');
  setStock(s,'n01','food',12);
  const tips = () => counsel(s,RULES,registry,ordersSummary(s,registry,RULES),army.commanderId,army.hex,false);
  const tip = tips().find(t => t.order?.code === 'pick_up_food');
  expect(tip).toMatchObject({glyph:'food',button:'Load 12 food',order:{params:{amount:12}}});
  expect(s.pendingOrders).toHaveLength(0);
  s.pendingOrders.push(tip!.order!);
  expect(canPlan(s,RULES,registry,tip!.order!)).toBe(false);
  expect(tips().some(t => t.order?.code === 'pick_up_food')).toBe(false);
});

it('switches from a surplus sale to recruitment as the treasury recovers', () => {
  const s = smallWorld();
  const registry = getDefaultRegistry();
  const army = addArmy(s,'a','n01','0,0',{heavyInf:stack(100)},{food:10000});
  addPc(s,army.hex,'n01');
  setStock(s,'n01','timber',RULES.ai.resourceKeep+500);
  const tips = (realm = true) => counsel(s,RULES,registry,ordersSummary(s,registry,RULES),army.commanderId,null,realm);
  s.nations.n01!.gold = 0;
  expect(tips().some(t=>t.glyph==='gold')).toBe(false);
  const originalTax = s.nations.n01!.taxRate;
  s.nations.n01!.taxRate = 0;
  expect(tips(false).some(t=>t.glyph==='gold')).toBe(false);
  expect(tips()[0]?.body).toContain('fall short');
  expect(tips()[0]?.order?.code).toBe('market_sell');
  expect(tips().some(t=>t.order?.code==='recruit')).toBe(false);
  s.nations.n01!.gold = 100000;
  expect(tips().some(t=>t.glyph==='gold')).toBe(false);
  s.nations.n01!.taxRate = originalTax;
  expect(tips(false)[0]?.order?.code).toBe('recruit');
  const realm = counsel(s,RULES,registry,ordersSummary(s,registry,RULES),army.commanderId,null,true);
  expect(realm.some(t=>t.glyph==='gold' || t.button==='Review plans')).toBe(false);
});

// A realm whose upkeep exceeds income: the normal state, covered by selling or taxes.
function deficitWorld() {
  const s = smallWorld();
  const registry = getDefaultRegistry();
  const army = addArmy(s,'a','n01','0,0',{heavyInf:stack(100)},{food:10000});
  const pc = addPc(s,army.hex,'n01');
  pc.capital = true;
  s.nations.n01!.gold=0;
  s.nations.n01!.taxRate = 0;
  const tips = (realm = true, selected: string | null = army.commanderId) =>
    counsel(s,RULES,registry,ordersSummary(s,registry,RULES),selected,null,realm);
  return {s,registry,army,pc,tips};
}

it('prioritizes available surplus over taxes when reserves run out', () => {
  const {s,tips} = deficitWorld();
  setStock(s,'n01','timber',RULES.ai.resourceKeep+500);
  const realm = tips();
  expect(realm.some(t => t.title==='Cut expenses' || /avoid new hires/i.test(t.body))).toBe(false);
  expect(realm.map(t => t.order?.code)).toContain('market_sell');
});

it('skips a sale that cannot cover the gap', () => {
  const {s,tips} = deficitWorld();
  for (const k of ['timber','ore','mounts','leather','rare'] as const) setStock(s,'n01',k,RULES.ai.resourceKeep+1);
  setStock(s,'n01','food',0);
  const realm = tips();
  expect(realm.some(t => t.order?.code==='market_sell' || t.order?.code==='nation_sell')).toBe(false);
  expect(realm[0]?.glyph).toBe('gold');
  expect(realm[0]?.body).toMatch(/sell goods or raise taxes|loyalty cost/i);
});

it('does not repeat a resource that already has a pending sale', () => {
  const {s,army,tips} = deficitWorld();
  setStock(s,'n01','timber',RULES.ai.resourceKeep+500);
  const first = tips().find(t => t.order?.code==='market_sell')!;
  s.pendingOrders.push({characterId:'other',code:'market_sell',params:{...first.order!.params}});
  expect(tips().some(t => t.order?.code==='market_sell' && t.order.params.resource===first.order!.params.resource)).toBe(false);
  expect(army).toBeTruthy();
});

it('offers a nationwide sale when no single store can cover it', () => {
  const {s,pc,tips} = deficitWorld();
  const other = addPc(s,'5,5','n01');
  pc.stores = {food:0,timber:0,ore:0,mounts:0,leather:0,rare:0};
  other.stores = {food:0,timber:0,ore:0,mounts:0,leather:0,rare:0};
  // Each store alone stays near its keep; together they hold a real surplus.
  pc.stores.ore = RULES.ai.resourceKeep+50; other.stores.ore = 20000;
  s.nations.n01!.gold = 0;
  const sale = tips().find(t => t.order?.code==='nation_sell');
  expect(sale?.order?.params.resource).toBe('ore');
  expect(Number(sale?.order?.params.percent)).toBeGreaterThan(0);
});

it('points to the character who can act, then offers the order once selected', () => {
  const {s,army,tips} = deficitWorld();
  setStock(s,'n01','timber',RULES.ai.resourceKeep+500);
  const remote = addArmy(s,'b','n01','4,4',{heavyInf:stack(100)},{food:10000});
  const away = tips(true,remote.commanderId).find(t => t.glyph==='gold' && t.order);
  expect(away).toMatchObject({action:'focus',target:army.commanderId});
  expect(tips(true,army.commanderId).find(t => t.order?.code===away!.order!.code)?.action).toBe('plan');
});

it('keeps realm and character advice apart', () => {
  const {s,tips} = deficitWorld();
  setStock(s,'n01','timber',RULES.ai.resourceKeep+500);
  expect(tips(false).some(t => t.glyph==='gold')).toBe(false);
  const personal = ['train_troops','scout_area','guard','prentice_magery','scout_character'];
  expect(tips(true).some(t => personal.includes(t.order?.code ?? ''))).toBe(false);
});

it('autofill never recruits into debt, however often it is pressed', () => {
  const {s,registry,army} = deficitWorld();
  s.nations.n01!.gold = 0;
  const recruit = {code:'recruit',params:{troopType:'levies',count:100}};
  for (let i = 0; i < 4; i++) {
    const orders = autofill(s,RULES,registry,army.commanderId,[recruit],2);
    expect(orders.some(o => o.code==='recruit')).toBe(false);
    s.pendingOrders.push(...orders);
  }
});

it('autofill puts the adviser first and recruits only with gold to spare', () => {
  const {s,registry,army} = deficitWorld();
  setStock(s,'n01','timber',RULES.ai.resourceKeep+500);
  const recruit = {code:'recruit',params:{troopType:'levies',count:100}};
  expect(autofill(s,RULES,registry,army.commanderId,[recruit],2)[0]?.code).toBe('market_sell');
  s.nations.n01!.taxRate = RULES.production.defaultTaxRate;
  s.nations.n01!.gold = 1000000;
  const rich = autofill(s,RULES,registry,army.commanderId,[recruit],2);
  expect(rich.some(o => o.code==='recruit')).toBe(true);
  s.pendingOrders.push(...rich);
  expect(headroom(s,RULES,registry)).toBeGreaterThanOrEqual(0);
});

it('does not warn about a covered deficit or recommend influence at 60% loyalty',()=>{
  const {s,pc,tips}=deficitWorld();
  s.nations.n01!.gold=100000;
  pc.loyalty=60;
  for(const mode of [true,false]) {
    expect(tips(mode).some(t=>t.glyph==='gold'||t.order?.code==='influence_up')).toBe(false);
  }
});
