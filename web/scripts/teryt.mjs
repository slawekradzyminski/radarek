// Builds web/public/adresy/ for the suggestions of addresses: the names of
// localities (SIMC) and streets (ULIC) from the TERYT register of Statistics
// Poland, filed under the first two letters of each word of a name.
//   npm --prefix web run adresy        (needs `unzip`)
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { shardOf, wordsOf } from '../src/model/placeWords.ts';

const PAGE = 'https://eteryt.stat.gov.pl/eTeryt/rejestr_teryt/udostepnianie_danych/baza_teryt/uzytkownicy_indywidualni/pobieranie/pliki_pelne.aspx?contrast=default';
const OUT = new URL('../public/adresy/', import.meta.url);

// The page gives its files to a form posted back with its hidden fields.
const page = await fetch(PAGE, { signal: AbortSignal.timeout(30_000) });
const html = await page.text();
const cookie = page.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
const fields = {};
for (const [input] of html.matchAll(/<input[^>]*>/g)) {
  const of = (name) => input.match(new RegExp(`${name}="([^"]*)"`))?.[1];
  if (of('name') && ['hidden', 'text'].includes(of('type'))) fields[of('name')] = (of('value') ?? '').replaceAll('&quot;', '"').replaceAll('&amp;', '&');
}

const dir = await mkdtemp(join(tmpdir(), 'teryt-'));
let date;
async function read(name, header) {
  const res = await fetch(PAGE, { method: 'POST', headers: { cookie }, body: new URLSearchParams({ ...fields, __EVENTTARGET: `ctl00$body$B${name}Pobierz`, __EVENTARGUMENT: '' }), signal: AbortSignal.timeout(120_000) });
  if (res.status !== 200 || !res.headers.get('content-type')?.includes('zip')) throw new Error(`${name}: HTTP ${res.status}, ${res.headers.get('content-type')}`);
  date = res.headers.get('content-disposition').match(/\d{4}-\d\d-\d\d/)[0];
  const zip = join(dir, `${name}.zip`);
  await writeFile(zip, Buffer.from(await res.arrayBuffer()));
  execFileSync('unzip', ['-q', zip, '*.csv', '-d', join(dir, name)]);
  const [csv] = await readdir(join(dir, name));
  const lines = (await readFile(join(dir, name, csv), 'utf8')).replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean);
  if (lines.shift() !== header) throw new Error(`${name}: the columns have changed`);
  const keys = header.split(';');
  return lines.map((l) => Object.fromEntries(l.split(';').map((v, i) => [keys[i], v])));
}
const [units, localities, streets] = await Promise.all([
  read('TERCUrzedowy', 'WOJ;POW;GMI;RODZ;NAZWA;NAZWA_DOD;STAN_NA'),
  read('SIMCAdresowy', 'WOJ;POW;GMI;RODZ_GMI;RM;MZ;NAZWA;SYM;SYMPOD;STAN_NA'),
  read('ULICAdresowy', 'WOJ;POW;GMI;RODZ_GMI;SYM;SYM_UL;CECHA;NAZWA_1;NAZWA_2;STAN_NA'),
]);
await rm(dir, { recursive: true });
if (localities.length < 80_000 || streets.length < 250_000) throw new Error(`only ${localities.length} localities and ${streets.length} streets`);

const counties = new Map(units.filter((u) => u.POW && !u.GMI).map((u) => [u.WOJ + u.POW, u.NAZWA]));
const communes = new Map(units.filter((u) => u.GMI).map((u) => [u.WOJ + u.POW + u.GMI, u.NAZWA]));

/** The register splits five cities into districts; they are one place here. */
const DISTRICT = new Set(['95', '98']);
const CITIES = { 1465: 'Warszawa', 1261: 'Kraków', 1061: 'Łódź', '0264': 'Wrocław', 3064: 'Poznań' };
const places = new Map();
const placeOf = new Map();
const withStreets = new Set(streets.map((s) => s.SYM));
for (const l of localities) {
  const county = l.WOJ + l.POW;
  const district = DISTRICT.has(l.RM);
  if (district && !CITIES[county]) throw new Error(`a district of an unknown city: ${l.NAZWA}`);
  // A part of a village has its own entry only when it has its own streets.
  if (!district && l.SYM !== l.SYMPOD && !withStreets.has(l.SYM)) continue;
  const key = district ? county : l.SYM;
  if (!places.has(key)) {
    const commune = communes.get(county + l.GMI);
    const own = Number(l.POW) > 60;
    const name = district ? CITIES[county] : l.NAZWA;
    const region = own ? (district || counties.get(county) === name ? '' : counties.get(county)) : `${commune === name ? '' : `gmina ${commune}, `}powiat ${counties.get(county)}`;
    // The code is what the geocoder calls the place; for the five cities the name will do.
    places.set(key, { name, region, simc: district ? '' : l.SYM, size: 0 });
  }
  placeOf.set(l.SYM, places.get(key));
}

const names = new Map();
for (const s of streets) {
  const place = placeOf.get(s.SYM);
  if (!place) throw new Error(`street ${s.NAZWA_1} in an unknown locality ${s.SYM}`);
  // "Sikorskiego" + "gen. Władysława" is said the other way round.
  const bare = `${s.NAZWA_2 ? `${s.NAZWA_2} ` : ''}${s.NAZWA_1}`.replace(/\s+/g, ' ').trim();
  // "al." + "Aleje Jerozolimskie" says it twice.
  const said = s.CECHA === 'ul.' || !s.CECHA || /^(alej[ae]|plac|osiedle|rondo|skwer|park|rynek|droga|bulwar|ogród|wyspa|wybrzeże)( |$)/i.test(bare);
  const name = said ? bare : `${s.CECHA} ${bare}`;
  if (!names.has(s.SYM_UL)) names.set(s.SYM_UL, { name, code: s.SYM_UL, at: new Set() });
  const at = names.get(s.SYM_UL).at;
  if (!at.has(place)) (at.add(place), place.size++);
}

const shards = new Map();
const shard = (key) => shards.get(key) ?? shards.set(key, { places: new Set(), streets: new Set() }).get(key);
const keysOf = (name) => new Set(wordsOf(name).map(shardOf).filter(Boolean));
for (const p of places.values()) for (const k of keysOf(p.name)) shard(k).places.add(p);
for (const s of names.values()) for (const k of keysOf(s.name)) shard(k).streets.add(s);

// Communes and counties repeat in every file, so the index keeps them once.
const regions = [...new Set([...places.values()].map((p) => p.region))].sort();
const regionAt = new Map(regions.map((r, i) => [r, i]));

await rm(OUT, { recursive: true, force: true });
await mkdir(OUT, { recursive: true });
for (const [key, s] of shards) {
  // Bigger places first: their numbers are short and they are suggested first.
  const used = [...new Set([...s.places, ...[...s.streets].flatMap((x) => [...x.at])])].sort((a, b) => b.size - a.size || (a.name + a.region < b.name + b.region ? -1 : 1));
  const index = new Map(used.map((p, i) => [p, i]));
  const by = (list) => list.map((p) => index.get(p)).sort((a, b) => a - b);
  await writeFile(
    new URL(`${key}.json`, OUT),
    `${JSON.stringify({ p: used.map((p) => [p.name, regionAt.get(p.region), p.simc, p.size]), m: by([...s.places]), s: [...s.streets].sort((a, b) => (a.code < b.code ? -1 : 1)).map((x) => [x.name, x.code, by([...x.at])]) })}\n`,
  );
}
await writeFile(new URL('index.json', OUT), `${JSON.stringify({ date, places: places.size, streets: streets.length, files: [...shards.keys()].sort(), regions })}\n`);
console.log(`TERYT of ${date}: ${places.size} places, ${names.size} street names, ${shards.size} files`);
