// The shelter points nearest to a place. The files are built once by
// scripts/shelters.mjs; the distance is a straight line.

export type Access = 'always' | 'request' | 'hours';
const ACCESS: Access[] = ['always', 'request', 'hours'];

/** latitude, longitude, address, availability, number of points when more than one. */
export type ShelterRow = [number | null, number | null, string, number, number?];
/** South, west, north, east. */
type Box = [number, number, number, number];
export interface ShelterIndex {
  /** The day of the publisher's file. */
  date: string;
  total: number;
  /** Points whose coordinates lie outside their county; they are not searched. */
  unplaced: number;
  counties: Record<string, Box>;
}

export interface Shelter {
  lat: number;
  lon: number;
  address: string;
  access: Access;
  count: number;
  metres: number;
}
export interface Spot {
  lat: number;
  lon: number;
}

const RAD = Math.PI / 180;
export function metresBetween(a: Spot, b: Spot): number {
  const h = Math.sin(((b.lat - a.lat) * RAD) / 2) ** 2 + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(((b.lon - a.lon) * RAD) / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(h));
}

const clamp = (x: number, low: number, high: number) => Math.min(Math.max(x, low), high);
const metresToBox = (at: Spot, [s, w, n, e]: Box) => metresBetween(at, { lat: clamp(at.lat, s, n), lon: clamp(at.lon, w, e) });

/**
 * The nearest points, also across a county's border: county files are read
 * from the closest one until no other could hold a nearer point.
 */
export async function nearest(at: Spot, index: ShelterIndex, read: (county: string) => Promise<ShelterRow[]>, only: Access | null, limit = 10): Promise<Shelter[]> {
  const order = Object.entries(index.counties)
    .map(([code, box]) => ({ code, away: metresToBox(at, box) }))
    .sort((a, b) => a.away - b.away);
  let found: Shelter[] = [];
  for (const { code, away } of order) {
    // A box is measured slightly differently than a point: leave a margin.
    if (found.length === limit && away * 0.99 > found[limit - 1].metres) break;
    const here = (await read(code)).flatMap(([lat, lon, address, kind, count = 1]): Shelter[] => {
      if (lat === null || lon === null || (only && ACCESS[kind] !== only)) return [];
      return [{ lat, lon, address, access: ACCESS[kind], count, metres: metresBetween(at, { lat, lon }) }];
    });
    found = [...found, ...here].sort((a, b) => a.metres - b.metres).slice(0, limit);
  }
  return found;
}

/** "350 m", "1,2 km": no more exact than the coordinates deserve. */
export function distanceText(metres: number): string {
  if (metres < 995) return `${Math.max(10, Math.round(metres / 10) * 10)} m`;
  return `${(metres / 1000).toLocaleString('pl-PL', { maximumFractionDigits: metres < 9950 ? 1 : 0 })} km`;
}
