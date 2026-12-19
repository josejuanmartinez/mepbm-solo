/**
 * Built-in engine modules and the default order registry.
 *
 * To add orders/phase logic in a later feature: write an EngineModule (see
 * registry.ts) and append it to BUILTIN_MODULES. data/orders.json overrides
 * display names, descriptions, gold costs, rank requirements and numeric codes.
 */
import ordersJson from '../../../data/orders.json';
import { economyModule } from '../economy';
import { encounterModule } from '../encounters';
import { intelModule } from '../intel';
import { victoryModule } from '../victory';
import { allegianceModule } from '../allegiance';
import { hostageModule } from '../hostages';
import { rumourModule } from '../rumours';
import type { OrdersFile } from '../types';
import { adminModule } from './admin';
import { agentModule } from './agent';
import { bridgeModule } from './bridges';
import { combatModule } from './combat';
import { commandModule } from './command';
import { emissaryModule } from './emissary';
import { magicModule } from './magic';
import { movementModule } from './movement';
import { ranksModule } from './ranks';
import { OrderRegistry, type EngineModule } from './registry';

export * from './registry';
export * from './validate';
export { estimateOrder, estimateOrderChance } from './estimate';
export { adminModule, countedCharacters, nextCharacterIdentity, relationLabel, reserveCharacterIdentity } from './admin';
export { agentChance, agentModule, attempt, SCRATCH_GUARDS } from './agent';
export { combatModule, healCharacters, resolveCombat } from './combat';
export { commandModule, dissolveEmptyArmies, recruitCost, runArmySupply, supplyArmy } from './command';
export { emissaryModule } from './emissary';
export { castChance, findChance, magicModule, researchChance } from './magic';
export { bridgeCost, bridgeModule, edgeFeatures } from './bridges';
export { movementModule, resolveArmyMovement, type MoveIntent } from './movement';
export { applyExperience, cleanupCharacters, commitNation, ranksModule, resolveCommitments } from './ranks';

/** Modules registered by default, in registration order. */
export const BUILTIN_MODULES: readonly EngineModule[] = [
  adminModule,
  emissaryModule,
  agentModule,
  magicModule,
  commandModule,
  bridgeModule,
  movementModule,
  combatModule,
  economyModule,
  ranksModule,
  encounterModule,
  victoryModule,
  intelModule,
  allegianceModule,
  hostageModule,
  rumourModule,
];

export const ORDER_OVERRIDES: OrdersFile = ordersJson as unknown as OrdersFile;

/** Fresh registry with all built-in modules and the given overrides (default: data/orders.json). */
export function createRegistry(overrides: OrdersFile | undefined = ORDER_OVERRIDES, modules: readonly EngineModule[] = BUILTIN_MODULES): OrderRegistry {
  const r = new OrderRegistry();
  for (const m of modules) r.use(m);
  r.applyOverrides(overrides);
  return r;
}

let defaultRegistry: OrderRegistry | undefined;

/** Shared default registry (created lazily). */
export function getDefaultRegistry(): OrderRegistry {
  defaultRegistry ??= createRegistry();
  return defaultRegistry;
}
