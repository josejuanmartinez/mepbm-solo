// Bundled OFL fonts (no CDN): decorative headings, pixel UI, old-print body text.
import '@fontsource/medievalsharp/400.css';
import '@fontsource/pixelify-sans/400.css';
import '@fontsource/pixelify-sans/600.css';
import '@fontsource/im-fell-english/400.css';
import '@fontsource/im-fell-english/400-italic.css';
import './style.css';
import './ui/game.css';
import './ui/command.css';
import { gameTitle } from './engine/data';
import { startApp, type AppOptions } from './ui/app';
import { installTooltips } from './ui/tooltip';
import { installClickSounds } from './ui/sound';
import { installRetroTheme } from './ui/theme/textures';

const root = document.querySelector<HTMLDivElement>('#app');
if (root) {
  try {
    document.title = gameTitle();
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
