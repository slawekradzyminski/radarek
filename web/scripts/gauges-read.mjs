// Saves the current water levels the way the Worker does, for the dev server:
//   node web/scripts/gauges-read.mjs data/imgw/wodowskazy.json
import { readFileSync, writeFileSync } from 'node:fs';
import { refreshGauges } from '../worker/gauges.ts';

const file = process.argv[2];
await refreshGauges({
  get: async () => { try { return readFileSync(file, 'utf8'); } catch { return null; } },
  put: async (_key, value) => writeFileSync(file, value),
}, new Date());
