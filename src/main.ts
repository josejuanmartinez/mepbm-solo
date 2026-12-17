import './style.css';
import './ui/game.css';
import { startApp, type AppOptions } from './ui/app';

const root = document.querySelector<HTMLDivElement>('#app');
if (root) {
  try {
    // ?scenario=<id>&nation=<id>&seed=<n> skips the title screen (debugging / screenshots).
    const q = new URLSearchParams(window.location.search);
    const opts: AppOptions = {};
    const scenario = q.get('scenario');
    const nation = q.get('nation');
    const seed = q.get('seed');
    if (scenario) opts.scenarioId = scenario;
    if (nation) opts.nationId = nation;
    if (seed && Number.isFinite(Number(seed))) opts.seed = Number(seed);
    startApp(root, opts);
  } catch (err) {
    root.textContent = `Failed to start: ${err instanceof Error ? err.message : String(err)}`;
    console.error(err);
  }
}
