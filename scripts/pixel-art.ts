import { execFile } from 'node:child_process';
import { mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
// Long edge in logical pixels and palette budget. Give architecture extra
// room for spires and windows, and keep the tiny rank silhouettes simple.
const profiles: Record<string, [number, number]> = {
  faces: [128, 56], hosts: [288, 96], places: [320, 96], events: [192, 64],
  arms: [96, 24], ranks: [20, 12], cards: [192, 64],
};

export async function compilePixelArt() {
  const jobs: string[][] = [];
  for (const [group, [size, colors]] of Object.entries(profiles)) {
    const source = join('public/art', group);
    const out = join('public/pixels', group);
    mkdirSync(out, { recursive: true });
    for (const name of readdirSync(source).filter(n => n.endsWith('.webp'))) {
      jobs.push([join(source, name), '-filter', 'Lanczos', '-resize', size + 'x' + size + '>',
        '-channel', 'RGB', '-unsharp', '0x0.82+0.80+0.035', '-sigmoidal-contrast', '3.2x44%',
        '+channel', '-modulate', '104,115,100', '+dither', '-colors', String(colors),
        '-strip', '-define', 'webp:lossless=true', join(out, name)]);
    }
  }
  console.log('Compiling', jobs.length, 'pixel textures');
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (jobs.length) await run('magick', jobs.pop()!);
  }));
}
