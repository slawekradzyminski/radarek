// Builds web/public/schronienie/ from the shelter points of the State Fire
// Service (KG PSP, CC BY 4.0): one file per county and an index with the box
// each county's points fit in. Nothing is written unless the whole file is sound.
//   npm --prefix web run schronienie [-- file.csv date]
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';

const CSV = 'https://gdziesieukryc.pl/PS_XML/punkty_schronienia.csv';
const OUT = new URL('../public/schronienie/', import.meta.url);
const HEADER = 'Identyfikator publiczny,Nazwa,Rodzaj obiektu,Opis ogolny,Gmina,Powiat,Wojewodztwo,Szerokosc geograficzna,Dlugosc geograficzna,Adres,Dostepnosc';
/** The order is the code in the files; src/model/shelters.ts names them. */
const ACCESS = ['Całodobowa', 'Na żądanie', 'Określone godziny'];
const VOIVODESHIPS = {
  dolnośląskie: '02', 'kujawsko-pomorskie': '04', lubelskie: '06', lubuskie: '08', łódzkie: '10', małopolskie: '12', mazowieckie: '14', opolskie: '16',
  podkarpackie: '18', podlaskie: '20', pomorskie: '22', śląskie: '24', świętokrzyskie: '26', 'warmińsko-mazurskie': '28', wielkopolskie: '30', zachodniopomorskie: '32',
};
/** A point farther than this from its own county has wrong coordinates. */
const FAR_M = 3000;

const json = async (url) => JSON.parse(await readFile(url, 'utf8'));

function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') cell += text[++i];
      else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ',') (row.push(cell), (cell = ''));
    else if (c === '\n') (row.push(cell.replace(/\r$/, '')), rows.push(row), (row = []), (cell = ''));
    else cell += c;
  }
  if (quoted) throw new Error('the file ends inside a quoted cell');
  if (cell || row.length) rows.push([...row, cell]);
  return rows;
}

/** Metres from a point to a county; 0 inside. */
function metresTo(geometry, lat, lon) {
  const kx = 111_320 * Math.cos((lat * Math.PI) / 180);
  const ky = 111_320;
  let inside = false;
  let best = Infinity;
  for (const ring of (geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates).flat())
    for (let i = 1; i < ring.length; i++) {
      const [ax, ay] = [(ring[i - 1][0] - lon) * kx, (ring[i - 1][1] - lat) * ky];
      const [bx, by] = [(ring[i][0] - lon) * kx, (ring[i][1] - lat) * ky];
      if (ay > 0 !== by > 0 && (-ay * (bx - ax)) / (by - ay) + ax > 0) inside = !inside;
      const t = Math.max(0, Math.min(1, -(ax * (bx - ax) + ay * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2 || 1)));
      best = Math.min(best, Math.hypot(ax + t * (bx - ax), ay + t * (by - ay)));
    }
  return inside ? 0 : best;
}

const [file, day] = process.argv.slice(2);
let text;
let date;
if (file) {
  text = await readFile(file, 'utf8');
  date = day;
} else {
  const res = await fetch(CSV, { signal: AbortSignal.timeout(120_000) });
  if (res.status !== 200) throw new Error(`${CSV}: HTTP ${res.status}`);
  text = await res.text();
  date = new Date(res.headers.get('last-modified') ?? NaN).toISOString().slice(0, 10);
}
if (!/^\d{4}-\d\d-\d\d$/.test(date ?? '')) throw new Error('the date of the file is unknown');

const rows = parseCsv(text.replace(/^\uFEFF/, ''));
if (rows.shift().join(',') !== HEADER) throw new Error('the columns have changed');

const geo = new Map((await json(new URL('../public/geo/powiaty.geojson', import.meta.url))).features.map((f) => [f.properties.teryt, f]));
const codes = new Map([...geo.values()].map(({ properties: p }) => [`${p.teryt.slice(0, 2)} ${p.label.toLowerCase()}`, p.teryt]));

const ids = new Set();
const counties = new Map([...geo.keys()].map((code) => [code, new Map()]));
let unplaced = 0;
for (const r of rows) {
  if (r.length !== 11) throw new Error(`a row of ${r.length} cells: ${r.join(',')}`);
  const [id, , , , , county, voivodeship, latText, lonText, address, access] = r;
  if (ids.has(id)) throw new Error(`${id} appears twice`);
  ids.add(id);
  const code = codes.get(`${VOIVODESHIPS[voivodeship]} ${county.replace(/^pow\. /, 'powiat ').toLowerCase()}`);
  if (!code) throw new Error(`${id}: unknown county "${county}", ${voivodeship}`);
  const kind = ACCESS.indexOf(access);
  if (kind < 0) throw new Error(`${id}: unknown availability "${access}"`);
  if (!address.trim()) throw new Error(`${id}: no address`);
  const [lat, lon] = [Number(latText), Number(lonText)];
  const placed = latText !== '' && lonText !== '' && metresTo(geo.get(code).geometry, lat, lon) <= FAR_M;
  if (!placed) unplaced++;
  const entry = [placed ? +lat.toFixed(5) : null, placed ? +lon.toFixed(5) : null, address.trim().replace(/\s+/g, ' '), kind];
  // Several shelters of one building are one line with their number.
  const key = JSON.stringify(entry);
  const same = counties.get(code);
  same.set(key, (same.get(key) ?? 0) + 1);
}

const before = await json(new URL('index.json', OUT)).catch(() => null);
if (before && Math.abs(rows.length / before.total - 1) > 0.1 && !process.env.ACCEPT_COUNT)
  throw new Error(`${rows.length} points, the last file had ${before.total}; check it and run again with ACCEPT_COUNT=1`);
if (unplaced > rows.length / 100) throw new Error(`${unplaced} points lie outside their counties`);

await rm(OUT, { recursive: true, force: true });
await mkdir(OUT, { recursive: true });
const boxes = {};
for (const [code, same] of counties) {
  const list = [...same].map(([key, n]) => (n > 1 ? [...JSON.parse(key), n] : JSON.parse(key)));
  list.sort((a, b) => (a[2] < b[2] ? -1 : a[2] > b[2] ? 1 : a[3] - b[3] || (a[0] ?? 0) - (b[0] ?? 0) || (a[1] ?? 0) - (b[1] ?? 0)));
  const at = list.filter((e) => e[0] !== null);
  if (at.length) {
    const [lat, lon] = [at.map((e) => e[0]), at.map((e) => e[1])];
    boxes[code] = [Math.min(...lat), Math.min(...lon), Math.max(...lat), Math.max(...lon)];
  }
  await writeFile(new URL(`${code}.json`, OUT), `[\n${list.map((e) => JSON.stringify(e)).join(',\n')}\n]\n`);
}
await writeFile(new URL('index.json', OUT), `${JSON.stringify({ date, total: rows.length, unplaced, counties: boxes })}\n`);
console.log(`${rows.length} points of ${date} in ${counties.size} counties, ${unplaced} without a usable position`);
