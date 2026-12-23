// Builds public/geo/rejony-ua.json: the raions of the three Ukrainian oblasts
// next to Poland, for the layer of alarms in Ukraine, with the ids used by
// alerts.in.ua (`uid`) and Polish names (src/model/raions.ts).
// Source: OCHA, Ukraine - Subnational Administrative Boundaries, CC BY-IGO.
//   node scripts/raions.mjs [WORK_DIR]     about 67 MB, needs curl and unzip
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import mapshaper from 'mapshaper';
import { RAIONS } from '../src/model/raions.ts';

const URL_ = 'https://data.humdata.org/dataset/d23f529f-31e4-4021-a65b-13987e5cfb42/resource/329f4f3d-66e6-4e52-bc39-b06525b511cf/download/ukr_admin_boundaries.geojson.zip';
const OUT = new URL('../public/geo/rejony-ua.json', import.meta.url);
/** OCHA codes of the oblasts: Volyn, Lviv, Zakarpattia. */
const OBLASTS = { UA07: '8', UA46: '27', UA21: '11' };

const work = process.argv[2] ?? mkdtempSync(join(tmpdir(), 'raions-'));
mkdirSync(work, { recursive: true });
const zip = join(work, 'a.zip');
if (!existsSync(zip)) execFileSync('curl', ['-fsSL', '-m', '300', '-o', zip, URL_], { stdio: 'inherit' });
execFileSync('unzip', ['-o', '-q', zip, 'ukr_admin2.geojson', '-d', work]);

const out = await mapshaper.applyCommands(
  `-i "${join(work, 'ukr_admin2.geojson')}" -filter '${JSON.stringify(Object.keys(OBLASTS))}.includes(adm1_srcid)' ` +
    `-simplify dp interval=500 keep-shapes -clean -each 'lx=this.innerX, ly=this.innerY' ` +
    `-filter-fields adm1_srcid,adm2_name1,lx,ly -o out.json format=geojson precision=0.001`,
);
const geo = JSON.parse(out['out.json']);
// Joined by the Ukrainian name within its oblast; a name nobody knows stops the build.
geo.features = geo.features.map((f) => {
  const { adm1_srcid, adm2_name1, lx, ly } = f.properties;
  const raion = RAIONS.find((r) => r.oblast === OBLASTS[adm1_srcid] && r.source.replace(' район', '') === adm2_name1.replace(' район', '').replace('’', "'"));
  if (!raion) throw new Error(`unknown raion ${adm1_srcid} ${adm2_name1}`);
  return { type: 'Feature', properties: { uid: raion.uid, lx: +lx.toFixed(3), ly: +ly.toFixed(3) }, geometry: f.geometry };
});
const found = new Set(geo.features.map((f) => f.properties.uid));
if (found.size !== RAIONS.length || geo.features.length !== RAIONS.length) throw new Error(`${geo.features.length} shapes for ${RAIONS.length} raions`);
const text = JSON.stringify(geo);
writeFileSync(OUT, text);
console.log(`${geo.features.length} raions, ${Math.round(text.length / 1024)} kB`);
