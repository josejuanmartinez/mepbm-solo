// Copy dist/ to .deploy/middleearth/ so the assets Worker serves the game at /middleearth/.
import { cpSync, rmSync } from 'node:fs';
rmSync('.deploy', { recursive: true, force: true });
cpSync('dist', '.deploy/middleearth', { recursive: true });
console.log('Staged dist/ -> .deploy/middleearth/');
