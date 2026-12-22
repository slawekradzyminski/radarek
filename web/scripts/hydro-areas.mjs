// Builds public/geo/obszary-hydro.json: the areas IMGW-PIB issues hydrological
// warnings for, by the code used in its API (`kod_zlewni`), with the counties
// each one concerns: those IMGW lists for it and those its shape reaches.
// Source: the map at hydro.imgw.pl.
//   node scripts/hydro-areas.mjs [FILE]    FILE: a saved copy of the source
import { readFileSync, writeFileSync } from 'node:fs';
import mapshaper from 'mapshaper';

const SOURCE = 'https://hydro.imgw.pl/assets/geo/catchments/warningsCatchments.geojson';
const OUT = new URL('../public/geo/obszary-hydro.json', import.meta.url);
/**
 * Both borders are simplified, so neighbours overlap by a sliver. A county
 * counts as reached from this share of it or of the area.
 */
const SHARE = 0.01;

const raw = process.argv[2] ? readFileSync(process.argv[2], 'utf8') : await (await fetch(SOURCE, { signal: AbortSignal.timeout(60_000) })).text();
const source = JSON.parse(raw);
const KINDS = { rzeka: 'river', zlewnia: 'basin', 'zlewnia niekontrolowana': 'basin', wybrzeże: 'coast' };
/** County names as IMGW lists them, without the voivodeship. */
const named = new Map();
for (const f of source.features) {
  const { KOD, NAZWA, TYP } = f.properties;
  if (!/^[A-Z]_[A-Z]_[A-Z]{2}_\w+$/.test(KOD ?? '') || !NAZWA || !KINDS[TYP]) throw new Error(`unexpected area ${JSON.stringify(f.properties)}`);
  named.set(KOD, (f.properties.POWIAT_WER ?? '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean));
  f.properties = { code: KOD, name: NAZWA, kind: KINDS[TYP] };
}
if (source.features.length < 400) throw new Error(`only ${source.features.length} areas`);
if (new Set(source.features.map((f) => f.properties.code)).size !== source.features.length) throw new Error('a code is repeated');

const counties = JSON.parse(readFileSync(new URL('../public/geo/powiaty.geojson', import.meta.url), 'utf8'));
const run = async (cmd, files) => JSON.parse((await mapshaper.applyCommands(cmd, files))['out.json']);
const sizes = async (name, data, key) => new Map((await run(`-i ${name} -proj +proj=laea +lat_0=52 +lon_0=19 -each 'm2=this.area' -o out.json format=json`, { [name]: data })).map((r) => [r[key], r.m2]));
const areaSize = await sizes('areas.json', source, 'code');
const countySize = await sizes('counties.json', counties, 'teryt');

const reached = new Map(source.features.map((f) => [f.properties.code, []]));
for (const county of counties.features) {
  const { teryt } = county.properties;
  const parts = await run(
    `-i areas.json -clip county.json -filter 'this.geometry !== null' -proj +proj=laea +lat_0=52 +lon_0=19 -each 'm2=this.area' -o out.json format=json`,
    { 'areas.json': source, 'county.json': county },
  );
  for (const { code, m2 } of parts) if (m2 >= SHARE * Math.min(areaSize.get(code), countySize.get(teryt))) reached.get(code).push(teryt);
}

// "bielski" is in two voivodeships and a city is cut to its first word
// ("biała" for Biała Podlaska), so a name means its nearest county.
const points = (g) => (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).flat(2);
const shapes = counties.features.map((f) => ({ teryt: f.properties.teryt, city: f.properties.kind === 'city', label: f.properties.label.replace(/^powiat /, '').toLowerCase(), points: points(f.geometry) }));
const km = (a, b) => {
  let best = Infinity;
  for (const [x, y] of a) for (const [u, v] of b) best = Math.min(best, ((x - u) * 69) ** 2 + ((y - v) * 111) ** 2);
  return Math.sqrt(best);
};
const unknown = [];
for (const f of source.features) {
  const { code } = f.properties;
  const own = points(f.geometry);
  const list = new Set(reached.get(code));
  for (const name of named.get(code)) {
    const near = shapes
      .filter((c) => c.label === name || (c.city && c.label.split(' ')[0] === name))
      .map((c) => ({ teryt: c.teryt, km: km(own, c.points) }))
      .sort((a, b) => a.km - b.km)[0];
    if (near && near.km < 25) list.add(near.teryt);
    else unknown.push(`${code}: ${name}${near ? ` (${Math.round(near.km)} km)` : ''}`);
  }
  f.properties = { ...{ code, name: f.properties.name, kind: f.properties.kind }, counties: [...list].sort() };
}
if (unknown.length > 20) throw new Error(`county names not placed: ${unknown.join('; ')}`);

const out = (await mapshaper.applyCommands('-i in.json -simplify 45% weighted keep-shapes -o out.json format=geojson precision=0.001', { 'in.json': source }))['out.json'];
writeFileSync(OUT, out);
const none = source.features.filter((f) => !f.properties.counties.length).map((f) => f.properties.code);
if (unknown.length) console.log(`not placed: ${unknown.join('; ')}`);
console.log(`${source.features.length} areas, ${Math.round(out.length / 1024)} kB; without a county: ${none.join(', ') || 'none'}`);
