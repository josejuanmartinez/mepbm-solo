import './style.css';
import { RULES } from './engine/rules';

const app = document.querySelector<HTMLDivElement>('#app');
if (app) {
  app.innerHTML = `
    <div class="title-page">
      <h1>Solo PBM Strategy</h1>
      <p>A play-by-mail grand strategy game, revamped for solo play.</p>
      <p><small>Rules v${RULES.version} loaded. Engine scaffold ready.</small></p>
    </div>`;
}
