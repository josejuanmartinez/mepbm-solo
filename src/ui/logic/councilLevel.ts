/**
 * Council level: experience the player earns by completing council suggestions. It is kept per
 * scenario and nation (localStorage), so a new nation or scenario starts from level 1, while a new
 * campaign with the same nation and scenario keeps it. The player can reset it from the game menu.
 * Each level needs a few more completed suggestions than the last.
 */
export const COUNCIL_XP_KEY = 'mepbm.councilXp.byNation';
/** Where one scenario + nation keeps its experience. */
export function councilKey(scenarioId: string, nationId: string): string {
  return scenarioId + ':' + nationId;
}
/** Completed suggestions needed to go from `level` to the next. */
export function xpToNext(level: number): number {
  return 4 + 2 * (level - 1);
}
/** Level (from 1), progress into it, and the size of the step to the next. */
export function councilLevel(xp: number): { level: number; into: number; need: number } {
  let level = 1, left = Number.isFinite(xp) ? Math.max(0, Math.floor(xp)) : 0;
  while (left >= xpToNext(level)) { left -= xpToNext(level); level++; }
  return { level, into: left, need: xpToNext(level) };
}
function readAll(): Record<string, number> {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(COUNCIL_XP_KEY) ?? '{}');
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, number> : {};
  } catch { return {}; }
}
export function loadCouncilXp(key: string): number {
  return Math.max(0, Number(readAll()[key]) || 0);
}
export function saveCouncilXp(key: string, xp: number): void {
  const all = readAll();
  if (xp > 0) all[key] = xp; else delete all[key];
  try { localStorage.setItem(COUNCIL_XP_KEY, JSON.stringify(all)); } catch { /* session only */ }
}
export function resetCouncilXp(key: string): void {
  saveCouncilXp(key, 0);
}
/** Experience for a completed to-do key: harder tasks are worth more (see councilTasks.ts ids). */
export function taskXp(key: string): number {
  if (key.startsWith('goal:')) return 6;
  const tier = /^t(\d):/.exec(key);
  return tier ? Number(tier[1]) : 1;
}
