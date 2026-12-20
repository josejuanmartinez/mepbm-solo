/**
 * Council level: experience the player earns by completing council suggestions. It belongs to the
 * player, not to one campaign, so it is kept in localStorage and carries over to new games.
 * Each level needs a few more completed suggestions than the last.
 */
export const COUNCIL_XP_KEY = 'mepbm.councilXp';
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
export function loadCouncilXp(): number {
  try { return Math.max(0, Number(localStorage.getItem(COUNCIL_XP_KEY)) || 0); } catch { return 0; }
}
export function saveCouncilXp(xp: number): void {
  try { localStorage.setItem(COUNCIL_XP_KEY, String(xp)); } catch { /* session only */ }
}
/** Experience for a completed to-do key: harder tasks are worth more (see councilTasks.ts ids). */
export function taskXp(key: string): number {
  if (key.startsWith('goal:')) return 6;
  const tier = /^t(\d):/.exec(key);
  return tier ? Number(tier[1]) : 1;
}
