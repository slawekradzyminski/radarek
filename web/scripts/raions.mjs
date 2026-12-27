// Builds public/geo/rejony-ua.json: the raions of the three Ukrainian oblasts
// next to Poland, and obwody-ua.json, all the regions of Ukraine, for the layer
// of alarms in Ukraine and the page /ukraina, with the ids used by alerts.in.ua (`uid`); the Polish
// names are in src/model/raions.ts. For the page also rejony-cale-ua.json, all raions by
// their Ukrainian names, and obwody-przy-polsce-ua.json, the outlines of the three oblasts.
// Source: OCHA, Ukraine - Subnational Administrative Boundaries, CC BY-IGO.
//   node scripts/raions.mjs [WORK_DIR]     about 67 MB, needs curl and unzip
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import mapshaper from 'mapshaper';
import { RAIONS, REGIONS } from '../src/model/raions.ts';

const URL_ = 'https://data.humdata.org/dataset/d23f529f-31e4-4021-a65b-13987e5cfb42/resource/329f4f3d-66e6-4e52-bc39-b06525b511cf/download/ukr_admin_boundaries.geojson.zip';
const OUT = new URL('../public/geo/rejony-ua.json', import.meta.url);
const OUT_REGIONS = new URL('../public/geo/obwody-ua.json', import.meta.url);
const OUT_NEAR = new URL('../public/geo/obwody-przy-polsce-ua.json', import.meta.url);
const OUT_ALL = new URL('../public/geo/rejony-cale-ua.json', import.meta.url);
/** OCHA codes of the oblasts: Volyn, Lviv, Zakarpattia. */
const OBLASTS = { UA07: '8', UA46: '27', UA21: '11' };

const work = process.argv[2] ?? mkdtempSync(join(tmpdir(), 'raions-'));
mkdirSync(work, { recursive: true });
const zip = join(work, 'a.zip');
if (!existsSync(zip)) execFileSync('curl', ['-fsSL', '-m', '300', '-o', zip, URL_], { stdio: 'inherit' });
execFileSync('unzip', ['-o', '-q', zip, 'ukr_admin2.geojson', '-d', work]);

// As the counties of Poland in scripts/prg/fetch.sh: thinning the points alone
// keeps the sharpest ones, and the borders have teeth. A border is smoothed once for both sides.
const smooth = (by, interval) => `-simplify dp interval=30 keep-shapes -clean -smooth ${by} -simplify dp interval=${interval} keep-shapes -clean -filter-islands min-area=20km2`;

const out = await mapshaper.applyCommands(
  `-i "${join(work, 'ukr_admin2.geojson')}" -filter '${JSON.stringify(Object.keys(OBLASTS))}.includes(adm1_srcid)' ` +
    `${smooth('1.5km', 60)} -each 'lx=this.innerX, ly=this.innerY' ` +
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

// The outlines of the three oblasts, from the same lines.
const { 'out.json': near } = await mapshaper.applyCommands(`-i in.json -dissolve oblast -o out.json format=geojson precision=0.001`, {
  'in.json': JSON.stringify({ ...geo, features: geo.features.map((f) => ({ ...f, properties: { oblast: RAIONS.find((r) => r.uid === f.properties.uid).oblast } })) }),
});
const near3 = JSON.parse(near);
near3.features = near3.features.map((f) => ({ ...f, properties: { uid: f.properties.oblast } }));
writeFileSync(OUT_NEAR, JSON.stringify(near3));

// All raions of the country: seen from twice as far away as the counties of
// Poland, so smoothed twice as much. The regions are made of them, as the
// voivodeships are of counties, so that their lines are the same.
// The Chornobyl zone is counted there as a unit, but it lies in the raion of Vyshhorod.
const { 'all.json': drawn } = await mapshaper.applyCommands(
  `-i "${join(work, 'ukr_admin2.geojson')}" -each 'n = /зона відчуження/.test(adm2_name1) ? "Вишгородський" : adm2_name1, a = adm1_name1' ` +
    `-dissolve a,n ${smooth('3km', 150)} -o all.json format=geojson precision=0.001`,
);
const plain = (s) => s.replace(/^м\. | область$/g, '').replace('’', "'");
const all = JSON.parse(drawn);
// Slavutych, a town of the oblast of Kyiv inside that of Chernihiv, is a stray dash
// at this scale: pieces under 30 km2 go, and the holes they leave are filled.
const km2 = (ring) => Math.abs(ring.slice(1).reduce((sum, [x, y], i) => sum + ring[i][0] * y - x * ring[i][1], 0) / 2) * 111.2 ** 2 * Math.cos((49 * Math.PI) / 180);
for (const { geometry: g } of all.features) {
  const pieces = (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).filter((p) => km2(p[0]) >= 30).map(([outer, ...holes]) => [outer, ...holes.filter((h) => km2(h) >= 30)]);
  Object.assign(g, { type: 'MultiPolygon', coordinates: pieces });
}
all.features = all.features.map((f) => {
  const region = REGIONS.find((r) => plain(r.source) === plain(f.properties.a));
  if (!region) throw new Error(`unknown region ${f.properties.a}`);
  // The two cities have no raions of their own in the alarms.
  return { type: 'Feature', properties: { region: region.uid, raion: region.raions ? `${f.properties.n.replace('’', "'")} район` : null }, geometry: f.geometry };
});
for (const r of REGIONS) {
  const n = all.features.filter((f) => f.properties.region === r.uid).length;
  if (n !== (r.raions || 1)) throw new Error(`${r.source} has ${n} raions, not ${r.raions}`);
}
writeFileSync(OUT_ALL, JSON.stringify(all));
console.log(`${all.features.length} raions of the country, ${Math.round(JSON.stringify(all).length / 1024)} kB`);

const { 'out.json': joined } = await mapshaper.applyCommands(`-i in.json -dissolve region -each 'lx=this.innerX, ly=this.innerY' -o out.json format=geojson precision=0.001`, { 'in.json': JSON.stringify(all) });
const regions = JSON.parse(joined);
regions.features = regions.features.map((f) => ({ type: 'Feature', properties: { uid: f.properties.region, lx: +f.properties.lx.toFixed(3), ly: +f.properties.ly.toFixed(3) }, geometry: f.geometry }));
if (regions.features.length !== REGIONS.length) throw new Error(`${regions.features.length} shapes for ${REGIONS.length} regions`);
writeFileSync(OUT_REGIONS, JSON.stringify(regions));
console.log(`${regions.features.length} regions, ${Math.round(JSON.stringify(regions).length / 1024)} kB`);
