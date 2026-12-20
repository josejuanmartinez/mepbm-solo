/**
 * Keep the layout constant on small screens: the game is laid out for at least
 * DESIGN_WIDTH x DESIGN_HEIGHT CSS pixels and, when the window is smaller, the whole page is
 * scaled down uniformly (CSS zoom on the root) instead of squeezing the panels.
 */
export const DESIGN_WIDTH = 1366;
export const DESIGN_HEIGHT = 768;

export function fitZoom(width: number, height: number): number {
  return Math.min(1, width / DESIGN_WIDTH, height / DESIGN_HEIGHT);
}

export function installFitScreen(): void {
  const root = document.documentElement;
  const apply = () => {
    const z = fitZoom(window.innerWidth, window.innerHeight);
    root.style.zoom = z < 1 ? String(Math.round(z * 1000) / 1000) : '';
    root.style.setProperty('--fit-zoom', String(z));
  };
  apply();
  window.addEventListener('resize', apply);
}

/**
 * Under root zoom, Chrome reports getBoundingClientRect / clientX in screen pixels but lays out
 * left/top/translate in CSS pixels. These convert screen measurements to CSS pixels for positioning.
 */
export function cssZoom(): number {
  return Number(document.documentElement.style.zoom) || 1;
}
export function layoutRect(el: Element): { left: number; top: number; right: number; bottom: number; width: number; height: number } {
  const r = el.getBoundingClientRect(), z = cssZoom();
  return { left: r.left / z, top: r.top / z, right: r.right / z, bottom: r.bottom / z, width: r.width / z, height: r.height / z };
}
export function layoutViewport(): { width: number; height: number } {
  const z = cssZoom();
  return { width: window.innerWidth / z, height: window.innerHeight / z };
}
export function layoutPoint(e: { clientX: number; clientY: number }): { x: number; y: number } {
  const z = cssZoom();
  return { x: e.clientX / z, y: e.clientY / z };
}
