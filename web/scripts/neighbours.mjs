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
const LAKES = 'https://naciscdn.org/naturalearth/10m/physical/ne_10m_lakes.zip';
const OUT = new URL('../public/geo/sasiedzi.json', import.meta.url);
/** As far as the map can be dragged. */
const BBOX = '0,41,38,62';
/**
 * Where the names go: the middle of the country, then, for the neighbours, a
 * place near Poland for when the middle is out of view.
 */
const SEAS = [
  ['Morze Bałtyckie', [19.3, 56.2], [16.1, 54.95]],
  ['Morze Północne', [4.2, 55.6]],
];
const LABELS = [
  ['Niemcy', [10.3, 51.2], [13.55, 51.9]],
  ['Czechy', [15.6, 49.85]],
  ['Słowacja', [19.5, 48.75]],
  ['Ukraina', [30.5, 49.3], [24.75, 50.3]],
  ['Białoruś', [28.0, 53.5], [24.75, 53.2]],
  ['Litwa', [23.9, 55.3], [23.9, 55.0]],
  ['Rosja', [35.0, 56.0]],
  ['Rosja', [21.4, 54.7]],
  ['Szwecja', [15.0, 59.6], [14.3, 56.5]],
  ['Dania', [9.2, 56.1], [11.8, 55.45]],
  ['Łotwa', [25.0, 56.8]],
  ['Estonia', [25.6, 58.7]],
  ['Finlandia', [25.0, 61.2]],
  ['Norwegia', [9.0, 60.6]],
  ['Holandia', [5.6, 52.2]],
  ['Belgia', [4.6, 50.6]],
  ['Luksemburg', [6.1, 49.75]],
  ['Francja', [3.0, 47.2]],
  ['Wielka Brytania', [0.9, 52.3]],
  ['Szwajcaria', [8.0, 46.8]],
  ['Austria', [14.5, 47.6], [15.3, 48.3]],
  ['Węgry', [19.3, 47.1]],
  ['Słowenia', [14.8, 46.05]],
  ['Chorwacja', [16.6, 45.5]],
  ['Bośnia i Hercegowina', [17.8, 44.3]],
  ['Serbia', [20.9, 44.2]],
  ['Włochy', [11.5, 44.3]],
  ['Rumunia', [24.8, 45.9]],
  ['Mołdawia', [28.6, 47.2]],
  ['Bułgaria', [25.2, 42.7]],
];

const work = process.argv[2] ?? mkdtempSync(join(tmpdir(), 'ne-'));
mkdirSync(work, { recursive: true });
for (const [file, url] of [['ne.zip', URL_], ['lakes.zip', LAKES]]) {
  const zip = join(work, file);
  if (!existsSync(zip)) execFileSync('curl', ['-fsS', '-m', '300', '-o', zip, url], { stdio: 'inherit' });
  execFileSync('unzip', ['-o', '-q', zip, '-d', work]);
}
// Natural Earth counts the Vistula Lagoon, and others open to the sea, as land with a salt lake.
const lagoons = join(work, 'lagoons.json');
await mapshaper.runCommands(`-i "${join(work, 'ne_10m_lakes.shp')}" -clip bbox=${BBOX} -filter "featurecla === 'Alkaline Lake'" -o "${lagoons}" format=geojson`);
const shp = join(work, `${NAME}.shp`);
// The land is one shape under everything. Poland stays in it, to fill the gaps
// between two sources of borders, but its own border is drawn from PRG only:
// a second line beside it would look like a mistake.
const POLAND = 'Polska';
const out = await mapshaper.applyCommands(
  `-i "${shp}" -clip bbox=${BBOX} -each "name=NAME_PL" -filter-fields name -erase "${lagoons}" -filter-islands min-area=40km2 -simplify dp interval=700 keep-shapes -clean ` +
    `-lines + name=lines each="a = A.name, b = B ? B.name : ''" ` +
    `-o target=lines lines.json format=geojson precision=0.002 ` +
    `-dissolve target=1 + name=land -o target=land land.json format=geojson precision=0.002`,
);
const features = (file) => JSON.parse(out[file]).features ?? JSON.parse(out[file]).geometries.map((geometry) => ({ properties: {}, geometry }));
const ofPoland = ({ properties: p }) => p.a === POLAND || p.b === POLAND;
const pieces = features('lines.json').flatMap((f) => (f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.coordinates).map((line) => ({ ...f, line })));
const names = new Set(pieces.flatMap((f) => [f.properties.a, f.properties.b]));
for (const name of [POLAND, ...LABELS.map((l) => l[0])]) if (!names.has(name)) throw new Error(`no country ${name}: have the names or the lines changed?`);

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

// The coast has a line too, as Poland's has; the edge of the cut-out has none.
const [west, south, east, north] = BBOX.split(',').map(Number);
const onEdge = ([x, y]) => x <= west || x >= east || y <= south || y >= north;
const coast = pieces
  .filter((f) => !ofPoland(f) && !f.properties.b)
  .flatMap(({ line }) => line.slice(1).reduce((parts, p, i) => (onEdge(p) && onEdge(line[i]) ? [...parts, [p]] : (parts.at(-1).push(p), parts)), [[line[0]]]))
  .filter((part) => part.length > 1);

const label = (sea) => ([name, at, near]) => ({ type: 'Feature', properties: { name, sea, near }, geometry: { type: 'Point', coordinates: at } });
const points = [...SEAS.map(label(true)), ...LABELS.map(label(false))];
const land = features('land.json').map((f) => ({ type: 'Feature', properties: { name: 'ląd' }, geometry: f.geometry }));
const line = (name, coordinates) => ({ type: 'Feature', properties: { name }, geometry: { type: 'MultiLineString', coordinates } });
const text = JSON.stringify({ type: 'FeatureCollection', features: [...land, line('wybrzeże', coast), line('granice', borders), ...points] });
writeFileSync(OUT, text);
console.log(`${borders.length} borders, ${joined} reach Poland, ${Math.round(text.length / 1024)} kB`);
