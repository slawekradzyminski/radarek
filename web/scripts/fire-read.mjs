// Saves the current danger of forest fires the way the Worker does, for the dev server:
//   node web/scripts/fire-read.mjs data/bdl/pozary.json
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { refreshFire } from '../worker/fire.ts';

const file = process.argv[2];
mkdirSync(dirname(file), { recursive: true });
await refreshFire({
  get: async () => { try { return readFileSync(file, 'utf8'); } catch { return null; } },
  put: async (_key, value) => writeFileSync(file, value),
}, new Date());
