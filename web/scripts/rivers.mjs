// Builds public/geo/rzeki.json: the longer rivers of Poland as simplified
// lines, drawn under the warnings. Source: BDOO (GUGiK, 1:250 000), layer
// OT_SWRS_L; pieces of one river are joined by its MPHP number.
//   node scripts/rivers.mjs [WORK_DIR]     about 130 MB, needs curl and unzip
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import mapshaper from 'mapshaper';

const URL_ = 'https://opendata.geoportal.gov.pl/bdoo/2026/Polska_BDOO.zip';
const OUT = new URL('../public/geo/rzeki.json', import.meta.url);
/** Rivers from this length are drawn from the start, the shorter ones up close. */
const MAIN_KM = 150;
const MIN_KM = 50;

const work = process.argv[2] ?? mkdtempSync(join(tmpdir(), 'bdoo-'));
mkdirSync(work, { recursive: true });
const zip = join(work, 'bdoo.zip');
if (!existsSync(zip)) execFileSync('curl', ['-fsS', '-m', '900', '-o', zip, URL_], { stdio: 'inherit' });
const unzip = (...args) => execFileSync('unzip', args, { maxBuffer: 2 ** 28 });

const tag = (xml, name) => xml.match(new RegExp(`<ot:${name}[^>]*>([^<]*)<`))?.[1] ?? '';
const unescape = (s) => s.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const rivers = new Map();
unzip('-o', '-q', zip, '-d', work);
const packages = Array.from({ length: 16 }, (_, i) => `PL.PZGiK.201.${String(2 * i + 2).padStart(2, '0')}`);
const seen = new Set();
for (const p of packages) {
  const gml = unzip('-p', join(work, `${p}.zip`), `${p}/BDOO/${p}__OT_SWRS_L.gml`).toString('utf8');
  for (const [, xml] of gml.matchAll(/<ot:OT_SWRS_L [^>]*>([\s\S]*?)<\/ot:OT_SWRS_L>/g)) {
    const id = tag(xml, 'identyfikatorMPHP');
    const line = xml.match(/<gml:posList>([^<]+)</)?.[1].trim().split(/\s+/).map(Number);
    if (!id || !line || line.some(Number.isNaN)) continue;
    const points = [];
    for (let i = 0; i < line.length; i += 2) points.push([line[i], line[i + 1]]);
    // A river on a voivodeship border is in both packages.
    const key = [points[0], points.at(-1)].map(String).sort().join() + points.length;
    if (seen.has(key)) continue;
    seen.add(key);
    const r = rivers.get(id) ?? { lines: [], names: new Map(), length: 0 };
    const length = points.slice(1).reduce((n, b, i) => n + Math.hypot(b[0] - points[i][0], b[1] - points[i][1]), 0);
    r.lines.push(points);
    r.length += length;
    const name = unescape(tag(xml, 'nazwa'));
    if (name) r.names.set(name, (r.names.get(name) ?? 0) + length);
    rivers.set(id, r);
  }
}

const features = [...rivers]
  .map(([mphp, r]) => ({ mphp, name: [...r.names].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '', km: Math.round(r.length / 1000), lines: r.lines }))
  .filter((r) => r.name && r.km >= MIN_KM)
  .sort((a, b) => b.km - a.km);
if (features.length < 50) throw new Error(`only ${features.length} rivers: has the layout of BDOO changed?`);
const input = { type: 'FeatureCollection', features: features.map(({ lines, km, name }) => ({ type: 'Feature', properties: { name, main: km >= MAIN_KM }, geometry: { type: 'MultiLineString', coordinates: lines } })) };
const out = await mapshaper.applyCommands(
  '-i in.json -proj wgs84 init=EPSG:2180 -dissolve name,main -simplify interval=400 -o out.json format=geojson precision=0.001',
  { 'in.json': JSON.stringify(input) },
);
const drawn = JSON.parse(out['out.json']);

/**
 * BDOO leaves out rivers where they are the state border. There the border of
 * PRG runs along the river, so its outline is used between two points.
 */
const BORDER = [
  { name: 'Nysa Łużycka', main: true, from: [14.823, 50.871], to: [14.757, 52.064] },
  { name: 'Odra', main: true, from: [14.757, 52.064], to: [14.385, 53.15] },
  { name: 'Bug', main: true, from: [24.1, 50.6], to: [23.17, 52.285] },
];
const poland = JSON.parse((await mapshaper.applyCommands('-i w.json -dissolve -o out.json format=geojson geojson-type=FeatureCollection', { 'w.json': readFileSync(new URL('../public/geo/wojewodztwa.geojson', import.meta.url)) }))['out.json']);
const g = poland.features[0].geometry;
const ring = (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).map((x) => x[0]).sort((a, b) => b.length - a.length)[0].slice(1);
const nearest = ([x, y]) => ring.reduce((best, p, i) => (Math.hypot((p[0] - x) * 0.62, p[1] - y) < Math.hypot((ring[best][0] - x) * 0.62, ring[best][1] - y) ? i : best), 0);
for (const { name, main, from, to } of BORDER) {
  const [a, b] = [nearest(from), nearest(to)];
  const walk = (i, j) => (i <= j ? ring.slice(i, j + 1) : [...ring.slice(i), ...ring.slice(0, j + 1)]);
  const line = [walk(a, b), walk(b, a)].sort((x, y) => x.length - y.length)[0].map((p) => p.map((v) => +v.toFixed(3)));
  const known = drawn.features.find((f) => f.properties.name === name);
  if (!known) drawn.features.push({ type: 'Feature', properties: { name, main }, geometry: { type: 'LineString', coordinates: line } });
  else known.geometry = { type: 'MultiLineString', coordinates: [...(known.geometry.type === 'LineString' ? [known.geometry.coordinates] : known.geometry.coordinates), line] };
}
writeFileSync(OUT, JSON.stringify(drawn));
console.log(features.map((r) => `${r.name} ${r.km}`).join(', '));
console.log(`${drawn.features.length} rivers, ${Math.round(readFileSync(OUT).length / 1024)} kB`);
