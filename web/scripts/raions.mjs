// Builds public/geo/rejony-ua.json: the raions of the three Ukrainian oblasts
// next to Poland, and obwody-ua.json, all the regions of Ukraine, for the layer
// of alarms in Ukraine, with the ids used by alerts.in.ua (`uid`); the Polish
// names are in src/model/raions.ts.
// Source: OCHA, Ukraine - Subnational Administrative Boundaries, CC BY-IGO.
//   node scripts/raions.mjs [WORK_DIR]     about 67 MB, needs curl and unzip
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import mapshaper from 'mapshaper';
import { RAIONS, REGIONS } from '../src/model/raions.ts';

const URL_ = 'https://data.humdata.org/dataset/d23f529f-31e4-4021-a65b-13987e5cfb42/resource/329f4f3d-66e6-4e52-bc39-b06525b511cf/download/ukr_admin_boundaries.geojson.zip';
const OUT = new URL('../public/geo/rejony-ua.json', import.meta.url);
const OUT_REGIONS = new URL('../public/geo/obwody-ua.json', import.meta.url);
/** OCHA codes of the oblasts: Volyn, Lviv, Zakarpattia. */
const OBLASTS = { UA07: '8', UA46: '27', UA21: '11' };

const work = process.argv[2] ?? mkdtempSync(join(tmpdir(), 'raions-'));
mkdirSync(work, { recursive: true });
const zip = join(work, 'a.zip');
if (!existsSync(zip)) execFileSync('curl', ['-fsSL', '-m', '300', '-o', zip, URL_], { stdio: 'inherit' });
execFileSync('unzip', ['-o', '-q', zip, 'ukr_admin1.geojson', 'ukr_admin2.geojson', '-d', work]);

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

// The regions are seen from further away, so they are simplified more.
const { 'out.json': drawn } = await mapshaper.applyCommands(
  `-i "${join(work, 'ukr_admin1.geojson')}" -simplify dp interval=1500 keep-shapes -clean -each 'lx=this.innerX, ly=this.innerY' ` +
    `-filter-fields adm1_srcid,adm1_name1,lx,ly -o out.json format=geojson precision=0.001`,
);
// The Chornobyl zone is counted there as a unit, but it is no raion.
const inside = {};
for (const { properties: p } of JSON.parse(readFileSync(join(work, 'ukr_admin2.geojson'), 'utf8')).features) if (!/зона відчуження/.test(p.adm2_name1)) inside[p.adm1_srcid] = (inside[p.adm1_srcid] ?? 0) + 1;
const plain = (s) => s.replace(/^м\. | область$/g, '').replace('’', "'");
const regions = JSON.parse(drawn);
regions.features = regions.features.map((f) => {
  const { adm1_srcid, adm1_name1, lx, ly } = f.properties;
  const region = REGIONS.find((r) => plain(r.source) === plain(adm1_name1));
  if (!region) throw new Error(`unknown region ${adm1_srcid} ${adm1_name1}`);
  // The two cities have no raions of their own in the alarms.
  if (region.raions && region.raions !== inside[adm1_srcid]) throw new Error(`${adm1_name1} has ${inside[adm1_srcid]} raions, not ${region.raions}`);
  return { type: 'Feature', properties: { uid: region.uid, lx: +lx.toFixed(3), ly: +ly.toFixed(3) }, geometry: f.geometry };
});
if (new Set(regions.features.map((f) => f.properties.uid)).size !== REGIONS.length) throw new Error(`${regions.features.length} shapes for ${REGIONS.length} regions`);
writeFileSync(OUT_REGIONS, JSON.stringify(regions));
console.log(`${regions.features.length} regions, ${Math.round(JSON.stringify(regions).length / 1024)} kB`);
