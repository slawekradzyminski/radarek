// Builds public/geo/sasiedzi.json: the land around Poland, drawn under the
// counties so that the Baltic and the neighbours can be told apart. Source:
// Natural Earth 1:10m, public domain, in its variant with borders as Poland
// recognises them.
//   node scripts/neighbours.mjs [WORK_DIR]     about 5 MB, needs curl and unzip
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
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
  ['Morze Bałtyckie', 15.9, 54.62],
  ['Niemcy', 13.1, 52.0],
  ['Czechy', 15.6, 49.85],
  ['Słowacja', 19.5, 48.75],
  ['Ukraina', 25.2, 50.3],
  ['Białoruś', 25.2, 53.2],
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
// Poland stays in: it fills the hairline gaps between two sources of borders.
const out = await mapshaper.applyCommands(
  `-i "${shp}" -clip bbox=${BBOX} -each "name=NAME_PL" -filter-fields name -simplify interval=1500 keep-shapes -clean -o out.json format=geojson precision=0.002`,
);
const land = JSON.parse(out['out.json']).features.filter((f) => f.geometry);
const names = new Set(land.map((f) => f.properties.name));
for (const [name] of LABELS.slice(1)) if (!names.has(name)) throw new Error(`no country ${name}: have the names changed?`);
const points = LABELS.map(([name, lon, lat], i) => ({ type: 'Feature', properties: { name, sea: i === 0 }, geometry: { type: 'Point', coordinates: [lon, lat] } }));
const text = JSON.stringify({ type: 'FeatureCollection', features: [...land, ...points] });
writeFileSync(OUT, text);
console.log(`${land.length} countries, ${Math.round(text.length / 1024)} kB`);
