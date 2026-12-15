// Lance les tests de calcul de la v2 (tests/core.test.js, tests/features.test.js) sur core.ts :
// la v3 doit donner exactement les mêmes résultats que la v2.
import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const out = join(mkdtempSync(join(tmpdir(), 'mobcash-core-')), 'core.cjs');
await build({ entryPoints: [resolve('src/lib/core.ts')], bundle: true, format: 'cjs', platform: 'node', outfile: out, logLevel: 'error' });
const r = spawnSync(process.execPath, ['--test', resolve('../tests/core.test.js'), resolve('../tests/features.test.js')],
  { stdio: 'inherit', env: { ...process.env, MOBCASH_CORE: out } });
process.exit(r.status ?? 1);
