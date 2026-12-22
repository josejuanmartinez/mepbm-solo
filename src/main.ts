// Fonts: monogram (CC0) is bundled from src/ui/fonts via style.css.
import './style.css';
import './ui/game.css';
import './ui/command.css';
import { gameTitle } from './engine/data';
import { startApp, type AppOptions } from './ui/app';
import { installTooltips } from './ui/tooltip';
import { installClickSounds } from './ui/sound';
import { installRetroTheme } from './ui/theme/textures';
import { installFitScreen } from './ui/fitScreen';
// After the panels' own sheets: it dresses them in the nation's livery.
import './ui/theme/livery.css';
// Windows, popups and toasts share one look: keep it the last sheet.
import './ui/theme/dialogs.css';

const root = document.querySelector<HTMLDivElement>('#app');
if (root) {
  try {
    document.title = gameTitle();
    installFitScreen();
    installRetroTheme();
    installClickSounds();
    // ?scenario=<id>&nation=<id>&seed=<n> skips the title screen (debugging / screenshots).
    const q = new URLSearchParams(window.location.search);
    const opts: AppOptions = {};
    const scenario = q.get('scenario');
    const nation = q.get('nation');
    const seed = q.get('seed');
    if (scenario) opts.scenarioId = scenario;
    if (nation) opts.nationId = nation;
    if (seed && Number.isFinite(Number(seed))) opts.seed = Number(seed);
    installTooltips();
    startApp(root, opts);
  } catch (err) {
    root.textContent = `Failed to start: ${err instanceof Error ? err.message : String(err)}`;
    console.error(err);
  }
}
