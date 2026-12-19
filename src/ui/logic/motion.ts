const system = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
const key = 'mepbm.motion';
function saved() {
  try { return localStorage.getItem(key); } catch { return null; }
}
const initial = saved();
export const motion = new class extends EventTarget {
  mode = initial === 'on' || initial === 'off' ? initial : 'system';
  get matches() { return this.mode === 'system' ? !!system?.matches : this.mode === 'off'; }
  set(mode: string) {
    this.mode = mode;
    try { localStorage.setItem(key, mode); } catch { /* Session only */ }
    this.dispatchEvent(new Event('change'));
  }
}();
system?.addEventListener('change', () => motion.dispatchEvent(new Event('change')));
