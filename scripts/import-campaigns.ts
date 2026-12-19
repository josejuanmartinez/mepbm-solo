/** Rebuild both local campaigns from a pinned, sparse JOverseer checkout. */
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const revision = '406fe2f51aefc691f5c35db049419dca2466172f';
const source = mkdtempSync(join(tmpdir(), 'joverseer-'));
const git = (...args: string[]) => execFileSync('git', args, { cwd: source, stdio: 'inherit' });
git('init', '--quiet');
git('remote', 'add', 'origin', 'https://github.com/JOverseer/joverseer.git');
git('config', 'remote.origin.promisor', 'true');
git('config', 'remote.origin.partialclonefilter', 'blob:none');
git('sparse-checkout', 'set', 'joverseerjar/resources/metadata', 'joverseerjar/src/org/joverseer/metadata');
git('fetch', '--depth=1', '--filter=blob:none', 'origin', revision);
git('checkout', '--detach', 'FETCH_HEAD');
for (const year of ['1650', '2950']) {
  execFileSync(process.execPath, ['--import', 'tsx', 'scripts/import-joverseer.ts',
    '--source', source, '--game-type', year], { stdio: 'inherit' });
}
