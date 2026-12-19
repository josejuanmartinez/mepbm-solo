/**
 * Joverseer importer CLI (thin wrapper; the logic is in scripts/joverseer/).
 *
 *   npx tsx scripts/import-joverseer.ts --source <joverseer checkout or install> --game-type 2950 [--out data/scenarios/2950]
 *   npm run import-joverseer -- --source <path> --game-type 2950
 *
 * Reads the game-metadata files of a LOCAL Joverseer copy (e.g. 2950.terrain,
 * 2950.pcs, ...; found anywhere below --source) and writes a complete scenario
 * folder. The folder is auto-registered by src/engine/data.ts. Prints parse
 * problems, format uncertainties, a "needs manual input" list and the result
 * of validateScenarioBundle(). Exit code 1 if the output does not validate
 * (files are still written so you can fix them by hand).
 */
import { importTroopNames } from './joverseer/troops';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { importMagic } from './joverseer/magic';
import { RULES } from '../src/engine/rules';
import type { Catalogs } from '../src/engine/types';
import { missingNameWarnings, validateScenarioBundle } from '../src/engine/worldData';
import { convertJoverseer, GAME_TYPES, normalizeGameType, type JoverseerFiles } from './joverseer/convert';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const MAX_LIST = 40;

function usage(msg?: string): never {
  if (msg) console.error(`Error: ${msg}\n`);
  console.error(
    'Usage: npx tsx scripts/import-joverseer.ts --source <path> --game-type <type> [--out <dir>]\n' +
      `  --game-type  one of ${GAME_TYPES.join(', ')} (the metadata file prefix, e.g. 2950 for 2950.terrain)\n` +
      '  --out        output folder (default data/scenarios/<type>); its name becomes the scenario id',
  );
  process.exit(2);
}

function parseArgs(argv: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i] as string;
    if (a === '--help' || a === '-h') usage();
    if (!a.startsWith('--')) usage(`unexpected argument "${a}"`);
    const [k, inline] = a.slice(2).split('=', 2) as [string, string | undefined];
    const v = inline ?? argv[++i];
    if (v === undefined) usage(`missing value for --${k}`);
    out[k] = v;
  }
  return out;
}

const SKIP_DIRS = new Set(['node_modules', '.git', '.svn', '.idea', '.vscode']);

/** Breadth-first search below `root` for the first file whose name satisfies `pred`. */
function findFile(root: string, pred: (name: string) => boolean, maxDepth = 10): string | null {
  let level = [root];
  for (let depth = 0; depth <= maxDepth && level.length > 0; depth++) {
    const next: string[] = [];
    for (const dir of level) {
      let entries: string[];
      try { entries = readdirSync(dir).sort(); } catch { continue; }
      for (const e of entries) {
        const p = join(dir, e);
        let st;
        try { st = statSync(p); } catch { continue; }
        if (st.isFile() && pred(e)) return p;
        if (st.isDirectory() && !SKIP_DIRS.has(e)) next.push(p);
      }
    }
    level = next;
  }
  return null;
}

/** Joverseer resource names (file = "<type>.<name>"). */
const RESOURCES: Record<keyof Omit<JoverseerFiles, 'nationReaderJava'>, string> = {
  terrain: 'terrain',
  traffic: 'traffic',
  pcs: 'pcs',
  chars: 'chars.csv',
  startchars: 'startchars',
  arties: 'arties.csv',
  armies: 'armies',
  startarmies: 'startarmies',
  maps: 'maps.csv',
};

function readText(p: string): string {
  return readFileSync(p, 'utf8');
}

function fmt(value: unknown): string {
  const parts = Object.entries(value as Record<string, unknown>).map(([k, v]) => {
    let body: string;
    if (Array.isArray(v) && v.length > 0) body = `[\n    ${v.map((x) => JSON.stringify(x)).join(',\n    ')}\n  ]`;
    else if (v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length > 0) {
      body = `{\n    ${Object.entries(v).map(([kk, vv]) => `${JSON.stringify(kk)}: ${JSON.stringify(vv)}`).join(',\n    ')}\n  }`;
    } else body = JSON.stringify(v);
    return `  ${JSON.stringify(k)}: ${body}`;
  });
  return `{\n${parts.join(',\n')}\n}\n`;
}

function printList(title: string, items: string[]): void {
  console.log(`\n${title} (${items.length})`);
  if (items.length === 0) { console.log('  (none)'); return; }
  for (const it of items.slice(0, MAX_LIST)) console.log(`  - ${it}`);
  if (items.length > MAX_LIST) console.log(`  ... and ${items.length - MAX_LIST} more`);
}

function main(): void {
  const args = parseArgs(process.argv.slice(2));
  if (!args.source) usage('--source is required');
  if (!args['game-type']) usage('--game-type is required');
  const source = resolve(args.source);
  if (!existsSync(source)) usage(`source path "${source}" does not exist`);
  const gameType = normalizeGameType(args['game-type']);
  if (!(GAME_TYPES as readonly string[]).includes(gameType)) console.warn(`Warning: "${gameType}" is not a known Joverseer game type (${GAME_TYPES.join(', ')}); trying anyway.`);
  const outDir = resolve(args.out ?? join(ROOT, 'data', 'scenarios', gameType.toLowerCase()));
  // The registry keys scenarios by folder name, so the id is always the folder name.
  const scenarioId = basename(outDir);

  // --- locate files ---------------------------------------------------------
  const terrainPath = findFile(source, (n) => n === `${gameType}.terrain`);
  if (!terrainPath) {
    const jar = findFile(source, (n) => n.toLowerCase().endsWith('.jar') && n.toLowerCase().includes('joverseer'));
    console.error(`Could not find "${gameType}.terrain" below ${source}.`);
    if (jar) console.error(`Found ${jar}: the metadata may be packed inside it. Extract its "metadata" folder (a .jar is a zip file) and point --source at it.`);
    process.exit(1);
  }
  const metaDir = dirname(terrainPath);
  const files: JoverseerFiles = { terrain: readText(terrainPath) };
  const found: string[] = [];
  const missing: string[] = [];
  for (const [key, res] of Object.entries(RESOURCES) as [keyof typeof RESOURCES, string][]) {
    let p = join(metaDir, `${gameType}.${res}`);
    // Joverseer falls back from CMF to CME files.
    if (!existsSync(p) && gameType === 'CMF') p = join(metaDir, `CME.${res}`);
    if (existsSync(p)) { files[key] = readText(p); found.push(basename(p)); } else missing.push(`${gameType}.${res}`);
  }
  const javaPath = findFile(source, (n) => n === 'NationReader.java');
  if (javaPath) { files.nationReaderJava = readText(javaPath); found.push('NationReader.java'); } else missing.push('NationReader.java');

  console.log(`Joverseer import: game type ${gameType}`);
  console.log(`  metadata folder: ${metaDir}`);
  console.log(`  read:    ${found.join(', ')}`);
  console.log(`  missing: ${missing.length > 0 ? missing.join(', ') : '(none)'}`);

  // --- convert + validate ------------------------------------------------------
  const catalogs = {
    artifacts: JSON.parse(readText(join(ROOT, 'data', 'artifacts.json'))),
    spells: JSON.parse(readText(join(ROOT, 'data', 'spells.json'))),
    names: JSON.parse(readText(join(ROOT, 'data', 'names.json'))),
  } as Catalogs;
  const result = convertJoverseer(files, {
    gameType,
    scenarioId,
    rules: RULES,
    sharedArtifactIds: catalogs.artifacts.artifacts.map((a) => a.id),
  });
  const { bundle } = result;
  const spells = join(metaDir, 'spells.csv');
  if (['1650', '2950'].includes(gameType) && existsSync(spells) && bundle.artifacts.artifacts.length) {
    importMagic(bundle, readText(spells));
    console.log(`  spells: ${bundle.magic!.reference.length} listed, ${bundle.magic!.spells.length} playable`);
  }
  const troopCsv = join(metaDir, 'info', 'troopTypeDescriptions.csv');
  if (existsSync(troopCsv)) {
    const n = importTroopNames(bundle.names, readText(troopCsv), gameType, bundle.scenario.nations.map((x) => x.id));
    if (n) { delete bundle.names.armies; console.log(`  troop names: ${n} nations (armies are named after their largest troop type)`); }
  }
  const problems = validateScenarioBundle(bundle, catalogs, RULES);
  const nameWarnings = missingNameWarnings(bundle, catalogs);

  // --- write ---------------------------------------------------------------------
  mkdirSync(outDir, { recursive: true });
  if (bundle.magic) writeFileSync(join(outDir, 'magic.json'), fmt(bundle.magic));
  writeFileSync(join(outDir, 'scenario.json'), fmt(bundle.scenario));
  writeFileSync(join(outDir, 'map.json'), fmt(bundle.map));
  writeFileSync(join(outDir, 'characters.json'), fmt(bundle.characters));
  writeFileSync(join(outDir, 'armies.json'), fmt(bundle.armies));
  writeFileSync(join(outDir, 'names.json'), fmt(bundle.names));
  if (bundle.artifacts.artifacts.length > 0) writeFileSync(join(outDir, 'artifacts.json'), fmt(bundle.artifacts));

  const s = result.stats;
  console.log(
    `\nWrote ${outDir}\n  map ${bundle.map.width}x${bundle.map.height} (${s.hexes} source hexes), ${s.edges} edges, ${s.pcs} PCs, ${s.ruins} ruins, ` +
      `${s.nations} nations, ${s.characters} characters, ${s.armies} armies, ${s.artifacts} artifacts`,
  );
  printList('Skipped or adjusted source data', result.problems);
  printList('UNCERTAIN format details (best effort)', result.uncertain);
  printList('NEEDS MANUAL INPUT (defaults were used)', result.needsInput);
  console.log(`\nEntities without a display name: ${nameWarnings.length} (they show their id)`);
  if (problems.length > 0) {
    printList('VALIDATION FAILED (validateScenarioBundle)', problems);
    process.exit(1);
  }
  const scenariosDir = resolve(ROOT, 'data', 'scenarios');
  if (dirname(outDir) === scenariosDir) {
    console.log(`\nValidation: OK. Scenario "${scenarioId}" is auto-registered (src/engine/data.ts); restart "npm run dev" to see it.`);
  } else {
    console.log(`\nValidation: OK. Move the folder to data/scenarios/${scenarioId}/ to register it.`);
  }
}

main();
