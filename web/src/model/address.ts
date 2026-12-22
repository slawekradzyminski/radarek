// Finds an address with the state geocoder (GUGiK, services.gugik.gov.pl/uug).
// It understands "city, street number" only and wants the exact number, so what
// a person typed is first put in that order.

import { normalize } from './search';
import type { Spot } from './shelters';
import type { Pick } from './suggest';

const URL_UUG = 'https://services.gugik.gov.pl/uug/';

export interface FoundPlace extends Spot {
  label: string;
  /** Commune, county: tells two places of one name apart. */
  region: string;
  /** How exactly the place is known. */
  exact: 'address' | 'street' | 'city' | 'here';
  /** Metres, for a position from the device. */
  accuracy?: number;
}

export interface Asked {
  city: string;
  street: string | null;
  number: string | null;
}

const NUMBER = String.raw`\d+\s?[a-z]?(?:\s?\/\s?\d+\s?[a-z]?)?`;
const tidy = (s: string) => s.replace(/\s+/g, ' ').trim();

/** What the text may mean, the likeliest first. */
export function readings(text: string): Asked[] {
  const clean = tidy(
    text
      .replace(/\b\d\d-\d{3}\b/g, ' ')
      .replace(/[\s,]+(?:m|lok|mieszk\w*)\.?\s*\d+\w*(?=\s*(?:,|$))/gi, ''),
  );
  const parts = clean.split(',').map(tidy).filter(Boolean);
  if (!parts.length) return [];
  const numbered = (s: string) => {
    const m = s.match(new RegExp(`^(.*?\\S)\\s+(${NUMBER})$`, 'i'));
    return m ? { name: m[1], number: m[2].replace(/\s/g, '') } : null;
  };
  const isNumber = (s: string) => new RegExp(`^${NUMBER}$`, 'i').test(s);

  if (parts.length > 1) {
    const [a, b] = parts;
    if (isNumber(a)) return [{ city: b, street: null, number: a.replace(/\s/g, '') }];
    if (isNumber(b)) return readings(`${a} ${b}`);
    const [na, nb] = [numbered(a), numbered(b)];
    if (nb) return [{ city: a, street: nb.name, number: nb.number }];
    if (na) return [{ city: b, street: na.name, number: na.number }];
    return [{ city: a, street: b, number: null }, { city: b, street: a, number: null }];
  }

  // "Krupówki 12 Zakopane"
  const middle = clean.match(new RegExp(`^(.+?)\\s+(${NUMBER})\\s+(\\D{2,})$`, 'i'));
  if (middle) return [{ city: middle[3], street: middle[1], number: middle[2].replace(/\s/g, '') }];
  const end = numbered(clean);
  const words = (end?.name ?? clean).split(' ');
  const number = end?.number ?? null;
  const out: Asked[] = [{ city: words.join(' '), street: null, number }];
  // "Warszawa Marszałkowska 84/92": the name of the city may have a few words.
  for (let n = 1; n < Math.min(words.length, 4); n++) out.push({ city: words.slice(0, n).join(' '), street: words.slice(n).join(' '), number });
  if (!end && words.length > 1) out.push({ city: words.at(-1)!, street: words.slice(0, -1).join(' '), number: null });
  return out;
}

interface Row {
  city: string;
  street?: string | null;
  number?: string | null;
  jednostka?: string;
  simc?: string | null;
  ulic?: string | null;
  x: string;
  y: string;
}

function regionOf(row: Row): string {
  const [, , county, commune] = (row.jednostka ?? '').replace(/[{}"]/g, '').split(',');
  if (!county || county === commune) return '';
  return `${commune ? `gmina ${commune}, ` : ''}powiat ${county}`;
}

/** Roughly: the box around the country. */
export const inPoland = ({ lat, lon }: Spot) => lat > 48.9 && lat < 55 && lon > 14 && lon < 24.3;

const has = (text: string, words: string) => {
  const t = normalize(text).split(/[\s-]/);
  const w = normalize(words).split(/[\s-]/).filter((x) => !/\.$/.test(x) && !/^(ulica|aleja|aleje|plac|osiedle)$/.test(x));
  return w.every((x) => t.includes(x));
};

async function rowsFor({ city, street, number }: Asked, signal?: AbortSignal): Promise<Row[]> {
  const address = street ? `${city}, ${street}${number ? ` ${number}` : ''}` : number ? `${city} ${number}` : city;
  const res = await fetch(`${URL_UUG}?${new URLSearchParams({ request: 'GetAddress', srid: '4326', address })}`, { signal });
  const body = await res.text();
  // The service answers a question it cannot read with these words.
  if (/^\s*b[lł][aą]d zapytania/i.test(body)) return [];
  if (!res.ok) throw new Error(`GUGiK: HTTP ${res.status}`);
  return Object.values((JSON.parse(body) as { results: Record<string, Row> | null }).results ?? {});
}

function placesOf(rows: Row[]): FoundPlace[] {
  const seen = new Set<string>();
  return rows.flatMap((r): FoundPlace[] => {
    const [lat, lon] = [Number(r.y), Number(r.x)];
    const label = r.street ? `${r.street}${r.number ? ` ${r.number}` : ''}, ${r.city}` : `${r.city}${r.number ? ` ${r.number}` : ''}`;
    const region = regionOf(r);
    if (!inPoland({ lat, lon }) || seen.has(label + region)) return [];
    seen.add(label + region);
    return [{ lat, lon, label, region, exact: r.number ? 'address' : r.street ? 'street' : 'city' }];
  });
}

async function ask(asked: Asked, signal?: AbortSignal): Promise<{ found: FoundPlace[]; sure: boolean }> {
  const { city, street } = asked;
  const rows = await rowsFor(asked, signal);
  // The service also returns similar names; those are only offered.
  const same = rows.filter((r) => normalize(r.city) === normalize(city) && (!street || has(r.street ?? '', street)));
  const found = placesOf(same.length ? same : rows);
  // The town that gave its commune the name goes before hamlets of that name.
  const seat = (p: FoundPlace) => (!p.region || p.region.startsWith(`gmina ${p.label},`) ? 0 : 1);
  return { found: found.sort((a, b) => seat(a) - seat(b)), sure: same.length > 0 };
}

/** One place, a few to choose from, or none. Throws when the service does not answer. */
export async function findAddress(text: string, signal?: AbortSignal): Promise<{ found: FoundPlace[]; sure: boolean }> {
  const all = readings(text);
  const tries: Asked[] = [
    ...all,
    // "10/5" may be a flat; then the street alone, then the village alone.
    ...all.filter((a) => a.number?.includes('/')).map((a) => ({ ...a, number: a.number!.split('/')[0] })),
    ...all.filter((a) => a.number).map((a) => ({ ...a, number: null })),
  ];
  let similar: FoundPlace[] = [];
  for (const t of tries) {
    const answer = await ask(t, signal);
    if (answer.sure && answer.found.length) return answer;
    if (!similar.length) similar = answer.found;
  }
  return { found: similar, sure: false };
}

/** A place picked from the register: its codes say which answer is the right one. */
export async function findPick(pick: Pick, number: string | null, signal?: AbortSignal): Promise<FoundPlace | null> {
  const { city, street } = pick;
  // "10/5" may be a flat; an unknown number leaves the street or the village.
  const numbers = new Set([number, number?.split('/')[0] ?? null, null]);
  for (const n of numbers) {
    const rows = await rowsFor({ city, street, number: n }, signal);
    const [place] = placesOf(rows.filter((r) => (!street || r.ulic === pick.ulic) && (pick.simc ? r.simc === pick.simc : normalize(r.city) === normalize(city))));
    if (place) return { ...place, region: pick.region };
  }
  return null;
}
