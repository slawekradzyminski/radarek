// Builds public/geo/sasiedzi.json: the land around Poland, drawn under the
// counties so that the Baltic and the neighbours can be told apart. Source:
// Natural Earth 1:10m, public domain, in its variant with borders as Poland
// recognises them.
//   node scripts/neighbours.mjs [WORK_DIR]     about 5 MB, needs curl and unzip
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import mapshaper from 'mapshaper';

const NAME = 'ne_10m_admin_0_countries_pol';
const URL_ = `https://naciscdn.org/naturalearth/10m/cultural/${NAME}.zip`;
const OUT = new URL('../public/geo/sasiedzi.json', import.meta.url);
/** As far as the map can be dragged. */
const BBOX = '0,41,38,62';
/** Where the names go: near Poland, so the usual view has them. */
const LABELS = [
  ['Morze Bałtyckie', 16.1, 54.95],
  ['Niemcy', 13.55, 51.9],
  ['Czechy', 15.6, 49.85],
  ['Słowacja', 19.5, 48.75],
  ['Ukraina', 24.75, 50.3],
  ['Białoruś', 24.75, 53.2],
  ['Litwa', 23.9, 55.0],
  ['Rosja', 21.4, 54.7],
  ['Szwecja', 14.3, 56.5],
  ['Dania', 11.8, 55.45],
  ['Łotwa', 25.0, 56.8],
  ['Austria', 15.3, 48.3],
  ['Węgry', 19.3, 47.3],
];

const work = process.argv[2] ?? mkdtempSync(join(tmpdir(), 'ne-'));
mkdirSync(work, { recursive: true });
const zip = join(work, 'ne.zip');
if (!existsSync(zip)) execFileSync('curl', ['-fsS', '-m', '300', '-o', zip, URL_], { stdio: 'inherit' });
execFileSync('unzip', ['-o', '-q', zip, '-d', work]);
const shp = join(work, `${NAME}.shp`);
// The land is one shape under everything. Poland stays in it, to fill the gaps
// between two sources of borders, but its own border is drawn from PRG only:
// a second line beside it would look like a mistake.
const POLAND = 'Polska';
const out = await mapshaper.applyCommands(
  `-i "${shp}" -clip bbox=${BBOX} -each "name=NAME_PL" -filter-fields name -simplify interval=1500 keep-shapes -clean ` +
    `-lines + name=lines each="a = A.name, b = B ? B.name : ''" ` +
    `-o target=lines lines.json format=geojson precision=0.002 ` +
    `-dissolve target=1 + name=land -o target=land land.json format=geojson precision=0.002`,
);
const features = (file) => JSON.parse(out[file]).features ?? JSON.parse(out[file]).geometries.map((geometry) => ({ properties: {}, geometry }));
const ofPoland = ({ properties: p }) => p.a === POLAND || p.b === POLAND;
const pieces = features('lines.json').flatMap((f) => (f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.coordinates).map((line) => ({ ...f, line })));
const names = new Set(pieces.flatMap((f) => [f.properties.a, f.properties.b]));
for (const name of [POLAND, ...LABELS.slice(1).map((l) => l[0])]) if (!names.has(name)) throw new Error(`no country ${name}: have the names or the lines changed?`);

// Where three countries meet, the neighbours' border goes on to the border from PRG.
const outline = JSON.parse(readFileSync(new URL('../public/geo/wojewodztwa.geojson', import.meta.url), 'utf8')).features.flatMap((f) => f.geometry.coordinates.flat(f.geometry.type === 'MultiPolygon' ? 2 : 1));
const met = new Set(pieces.filter(ofPoland).flatMap((f) => [f.line[0], f.line.at(-1)].map(String)));
const far = ([ax, ay], [bx, by]) => Math.hypot((ax - bx) * 0.62, ay - by);
let joined = 0;
const reach = (end) => {
  if (!met.has(String(end))) return [];
  joined++;
  return [outline.reduce((best, p) => (far(p, end) < far(best, end) ? p : best))];
};
const borders = pieces.filter((f) => !ofPoland(f) && f.properties.b).map(({ line }) => [...reach(line[0]).reverse(), ...line, ...reach(line.at(-1))]);
if (joined < 6) throw new Error(`only ${joined} borders reach Poland, expected at least 6`);

const points = LABELS.map(([name, lon, lat], i) => ({ type: 'Feature', properties: { name, sea: i === 0 }, geometry: { type: 'Point', coordinates: [lon, lat] } }));
const land = features('land.json').map((f) => ({ type: 'Feature', properties: { name: 'ląd' }, geometry: f.geometry }));
const lines = { type: 'Feature', properties: { name: 'granice' }, geometry: { type: 'MultiLineString', coordinates: borders } };
const text = JSON.stringify({ type: 'FeatureCollection', features: [...land, lines, ...points] });
writeFileSync(OUT, text);
console.log(`${borders.length} borders, ${joined} reach Poland, ${Math.round(text.length / 1024)} kB`);
