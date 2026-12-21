// Saves the recent RCB articles the way the Worker reads them, for
// `read-sources --file rcb-alert=FILE`:  node web/scripts/rcb-read.mjs FILE
import { writeFileSync } from 'node:fs';
import { FEEDS } from '../worker/feed.ts';
import { readRcb } from '../worker/rcb.ts';

const r = await readRcb(FEEDS.find((f) => f.id === 'rcb-alert').url, new Date());
if (r.failed) throw new Error(r.failed);
writeFileSync(process.argv[2], r.body);
console.log(JSON.parse(r.body).articles.map((a) => `${a.date} ${a.title}`).join('\n'));
