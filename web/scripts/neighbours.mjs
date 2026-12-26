// Builds public/geo/sasiedzi.json: the land around Poland, drawn under the
// counties so that the Baltic and the neighbours can be told apart. Source:
// Natural Earth 1:10m, public domain, in its variant with borders as Poland
// recognises them.
// Poland and its waters come from scripts/prg/fetch.sh, so run that first.
//   node scripts/neighbours.mjs [WORK_DIR]     about 5 MB, needs curl and unzip
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import mapshaper from 'mapshaper';

const NAME = 'ne_10m_admin_0_countries_pol';
const URL_ = `https://naciscdn.org/naturalearth/10m/cultural/${NAME}.zip`;
const LAKES = 'https://naciscdn.org/naturalearth/10m/physical/ne_10m_lakes.zip';
const OUT = new URL('../public/geo/sasiedzi.json', import.meta.url);
/** As far as the map can be dragged, and all around Ukraine. */
const BBOX = '0,40,46,63';
/**
 * Where the names go: the middle of the country, then, for the neighbours, a
 * place near Poland for when the middle is out of view.
 */
const SEAS = [
  ['Morze Bałtyckie', [19.3, 56.2], [16.1, 54.95]],
  ['Morze Północne', [4.2, 55.6]],
  ['Morze Czarne', [33.2, 43.6]],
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
const POLAND = 'Polska';
// The map has the spit in one piece; at Baltiysk ships pass through it, and
// without the strait Kaliningrad would seem joined to Poland that way too.
const STRAIT = { type: 'Polygon', coordinates: [[[19.868, 54.655], [19.878, 54.661], [19.922, 54.633], [19.912, 54.627], [19.868, 54.655]]] };
writeFileSync(join(work, 'strait.json'), JSON.stringify(STRAIT));
const poland = fileURLToPath(new URL('../public/geo/wojewodztwa.geojson', import.meta.url));
const waters = fileURLToPath(new URL('../../scripts/prg/morze.geojson', import.meta.url));
const run = (cmd) => mapshaper.runCommands(cmd.replaceAll('@', `${work}/`));
// Poland is cut out as PRG has it, with its waters. What this map counts as
// Poland beyond that goes to the neighbours, or there would be gaps along the border.
await run(
  `-i "${shp}" -clip bbox=${BBOX} -each "name=NAME_PL" -filter-fields name -erase "${lagoons}" -erase "@strait.json" -filter-islands min-area=40km2 -clean ` +
    `-smooth 1km -simplify dp interval=300 keep-shapes -clean -o "@countries.json" format=geojson`,
);
await run(`-i "${poland}" -dissolve -o "@poland.json" format=geojson geojson-type=FeatureCollection`);
await run(`-i "@countries.json" -erase "@poland.json" -erase "${waters}" -filter-islands min-area=0.3km2 -o "@around.json" format=geojson`);
// Under Poland itself, away from its coast, the land goes on: no seam along the border.
await run(`-i "${waters}" -buffer 2km -o "@shore.json" format=geojson`);
await run(`-i "@poland.json" -erase "@shore.json" -o "@under.json" format=geojson geojson-type=FeatureCollection`);
await run(`-i "@around.json" "@under.json" combine-files -merge-layers target=* force -dissolve -simplify dp interval=30 keep-shapes -o "@land.json" format=geojson geojson-type=FeatureCollection precision=0.0005`);
await run(`-i "@countries.json" -lines each="a = A.name, b = B ? B.name : ''" -o "@lines.json" format=geojson precision=0.001`);
// The coast is the edge of the land, except along Poland, which has its own line.
await run(`-i "@poland.json" "${waters}" combine-files -merge-layers target=* force -dissolve -buffer 80m -o "@ours.json" format=geojson`);
await run(`-i "@land.json" -lines -erase "@ours.json" -o "@coast.json" format=geojson geojson-type=FeatureCollection precision=0.0005`);

const features = (file) => JSON.parse(readFileSync(join(work, file), 'utf8')).features;
const parts = ({ geometry: g }) => (g.type === 'LineString' ? [g.coordinates] : g.coordinates);
const ofPoland = ({ properties: p }) => p.a === POLAND || p.b === POLAND;
const pieces = features('lines.json').flatMap((f) => parts(f).map((line) => ({ ...f, line })));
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

// The edge of the cut-out has no line.
const [west, south, east, north] = BBOX.split(',').map(Number);
const onEdge = ([x, y]) => x <= west || x >= east || y <= south || y >= north;
const coast = features('coast.json')
  .flatMap(parts)
  .flatMap((line) => line.slice(1).reduce((out, p, i) => (onEdge(p) && onEdge(line[i]) ? [...out, [p]] : (out.at(-1).push(p), out)), [[line[0]]]))
  .filter((part) => part.length > 1);

const label = (sea) => ([name, at, near]) => ({ type: 'Feature', properties: { name, sea, near }, geometry: { type: 'Point', coordinates: at } });
const points = [...SEAS.map(label(true)), ...LABELS.map(label(false))];
const land = features('land.json').map((f) => ({ type: 'Feature', properties: { name: 'ląd' }, geometry: f.geometry }));
const line = (name, coordinates) => ({ type: 'Feature', properties: { name }, geometry: { type: 'MultiLineString', coordinates } });
const text = JSON.stringify({ type: 'FeatureCollection', features: [...land, line('wybrzeże', coast), line('granice', borders), ...points] });
writeFileSync(OUT, text);
console.log(`${borders.length} borders, ${joined} reach Poland, ${Math.round(text.length / 1024)} kB`);
