// Builds public/geo/strefy-pozarowe.json: the zones IBL forecasts the danger of
// forest fires for, by the name used in the service of BDL (`strefa`), with the
// counties each one reaches. The degrees are read by worker/fire.ts.
//   node scripts/fire-zones.mjs [FILE]    FILE: a saved copy of the source
import { readFileSync, writeFileSync } from 'node:fs';
import mapshaper from 'mapshaper';

const SOURCE = 'https://mapserver.bdl.lasy.gov.pl/ArcGIS/rest/services/WMS_zagrozenie_pozarowe_w_lasach/MapServer/0/query?where=1%3D1&outFields=strefa&returnGeometry=true&outSR=4326&geometryPrecision=5&f=geojson';
const OUT = new URL('../public/geo/strefy-pozarowe.json', import.meta.url);
/** As in hydro-areas.mjs: simplified borders overlap by a sliver. */
const SHARE = 0.01;

const raw = process.argv[2] ? readFileSync(process.argv[2], 'utf8') : await (await fetch(SOURCE, { signal: AbortSignal.timeout(120_000) })).text();
const source = JSON.parse(raw);
for (const f of source.features) {
  // "brak" is the area without a forecast.
  const { strefa } = f.properties;
  if (!/^(s_\d+_[a-z]|brak)$/.test(strefa ?? '') || !f.geometry) throw new Error(`unexpected zone ${JSON.stringify(f.properties)}`);
  f.properties = { zone: strefa };
}
if (source.features.length < 50) throw new Error(`only ${source.features.length} zones`);
if (new Set(source.features.map((f) => f.properties.zone)).size !== source.features.length) throw new Error('a zone is repeated');

const counties = JSON.parse(readFileSync(new URL('../public/geo/powiaty.geojson', import.meta.url), 'utf8'));
const run = async (cmd, files) => JSON.parse((await mapshaper.applyCommands(cmd, files))['out.json']);
const METRES = '-proj +proj=laea +lat_0=52 +lon_0=19';
// Smoothed like the counties, and cut to the same coast and border.
const shapes = await run(
  `-i zones.json ${METRES} -clean -simplify dp interval=600 keep-shapes -proj wgs84 -clip counties.json -clean -o out.json format=geojson precision=0.001`,
  { 'zones.json': source, 'counties.json': counties },
);

const sizes = async (data, key) => new Map((await run(`-i in.json ${METRES} -each 'm2=this.area' -o out.json format=json`, { 'in.json': data })).map((r) => [r[key], r.m2]));
const zoneSize = await sizes(shapes, 'zone');
const countySize = await sizes(counties, 'teryt');
const reached = new Map(shapes.features.map((f) => [f.properties.zone, []]));
for (const county of counties.features) {
  const { teryt } = county.properties;
  const parts = await run(`-i zones.json -clip county.json -filter 'this.geometry !== null' ${METRES} -each 'm2=this.area' -o out.json format=json`, { 'zones.json': shapes, 'county.json': county });
  for (const { zone, m2 } of parts) if (m2 >= SHARE * Math.min(zoneSize.get(zone), countySize.get(teryt))) reached.get(zone).push(teryt);
}
// Written anew: mapshaper adds the area to the objects it was given.
for (const f of shapes.features) f.properties = { zone: f.properties.zone, counties: reached.get(f.properties.zone).sort() };

const out = JSON.stringify(shapes);
writeFileSync(OUT, out);
const placed = new Set([...reached.values()].flat());
const none = counties.features.filter((f) => !placed.has(f.properties.teryt)).map((f) => f.properties.label);
console.log(`${shapes.features.length} zones, ${Math.round(out.length / 1024)} kB; counties without a zone: ${none.join(', ') || 'none'}`);
