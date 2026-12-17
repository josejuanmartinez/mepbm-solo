import './style.css';
import { startApp } from './ui/app';

const root = document.querySelector<HTMLDivElement>('#app');
if (root) {
  try {
    startApp(root);
  } catch (err) {
    root.textContent = `Failed to start: ${err instanceof Error ? err.message : String(err)}`;
    console.error(err);
  }
}
