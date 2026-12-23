// Reads the alarms in Ukraine once, as the Worker does, into the file the dev
// server shows. The token comes from the environment, never as an argument:
//   ALERTS_IN_UA_TOKEN=... node web/scripts/ukraine-read.mjs data/ukraina/alarmy.json
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { refreshAlarms } from '../worker/ukraine.ts';

const file = process.argv[2];
let out;
await refreshAlarms({ get: async () => null, put: async (_key, value) => void (out = value) }, process.env.ALERTS_IN_UA_TOKEN, new Date());
const { last_error } = JSON.parse(out);
if (last_error) throw new Error(last_error);
mkdirSync(dirname(file), { recursive: true });
writeFileSync(file, out);
