/**
 * Drones over Ukraine, from NEPTUN: positions estimated from public reports,
 * not measured. Part of the layer of alarms in Ukraine; never a warning for a
 * Polish county, never counted.
 */
import { agoText, plural } from './format';
import { REGIONS } from './raions';
import { inPolish } from './ukrainianNames';

export type DroneKind = 'uav' | 'recon' | 'fpv';

export interface UaDrone {
  id: string;
  kind: DroneKind;
  /** The model in Polish, when the source names it; mostly it does not. */
  model: string | null;
  /** The source named only the region: there is no point to draw. */
  at: { lat: number; lon: number } | null;
  /** Degrees from the north; null when not known. */
  heading: number | null;
  /** As the source writes it. */
  place: string | null;
  /** It flies towards `place`; otherwise it was reported there. */
  toward: boolean;
  /** Null when the region is not known to us. */
  region: string | null;
  /** How many fly together, when the source says so. */
  count: number | null;
  /** How many reports tell of it. */
  reports: number;
  within_km: number | null;
  /** When it was last reported at this position. */
  seen: string;
  /** The source itself holds it for out of date. */
  old: boolean;
}

/** One that may be shown: `poland_km` from the border, null when not known. */
export type ShownDrone = UaDrone & { poland_km: number | null };

export interface DroneFile {
  /** When the source made its list. */
  source_time: string;
  drones: UaDrone[];
  /** Drones on the list that could not be read. */
  missed: number;
}

/** A list older than this may no longer be true. */
export const DRONES_STALE_MS = 3 * 60_000;
/** After this long a drone is tens of kilometres away. */
export const DRONES_GONE_MS = 10 * 60_000;
/** From this age NEPTUN's own map treats a position as out of date. */
export const DRONE_OLD_MS = 7 * 60_000;

export function dronesFreshness(file: DroneFile | null, now: Date): 'fresh' | 'stale' | 'gone' {
  if (!file) return 'gone';
  const age = now.getTime() - Date.parse(file.source_time);
  return age <= DRONES_STALE_MS ? 'fresh' : age <= DRONES_GONE_MS ? 'stale' : 'gone';
}

export const isOld = (d: UaDrone, now: Date) => d.old || now.getTime() - Date.parse(d.seen) > DRONE_OLD_MS;

const KINDS: Record<DroneKind, string> = { uav: 'Dron', recon: 'Dron rozpoznawczy', fpv: 'Dron FPV' };

export const kindName = (kind: DroneKind) => KINDS[kind];

/** To ten kilometres: the position itself is a guess. */
const fromPoland = (km: number) => (km < 10 ? 'Mniej niż 10 km od Polski' : `Ok. ${Math.round(km / 10) * 10} km od Polski`);

/** What is known of one drone, a line each; the first is its name. */
export function droneLines(d: ShownDrone, now: Date): string[] {
  const region = REGIONS.find((r) => r.uid === d.region)?.name;
  const place = [...new Set([d.place && inPolish(d.place), region].filter(Boolean))].join(', ');
  return [
    [KINDS[d.kind], d.model].filter(Boolean).join(' ') + (d.count && d.count > 1 ? `, grupa: ${d.count}` : ''),
    !d.at || !d.place ? (region ? `Podano tylko: ${region}` : 'Miejsce nieznane') : `${d.toward ? 'Leci w stronę' : 'Miejsce zgłoszenia'}: ${place}`,
    ...(d.poland_km === null ? [] : [fromPoland(d.poland_km)]),
    `${agoText(d.seen, now)}, ${d.reports} ${plural(d.reports, 'zgłoszenie', 'zgłoszenia', 'zgłoszeń')}`,
    ...(d.at ? [d.within_km ? `Pozycja przybliżona, do ok. ${Math.ceil(d.within_km)} km` : 'Pozycja przybliżona'] : []),
  ];
}

/** "21 zgłoszonych dronów lub grup" */
export const dronesWord = (n: number) => `${n} ${plural(n, 'zgłoszony dron lub grupa', 'zgłoszone drony lub grupy', 'zgłoszonych dronów lub grup')}`;

/** How many in each region, the most first; those of an unknown region last. */
export function dronesByRegion(drones: UaDrone[]): { uid: string | null; name: string; count: number }[] {
  const counts = new Map<string | null, number>();
  for (const d of drones) counts.set(d.region, (counts.get(d.region) ?? 0) + 1);
  return [...counts]
    .map(([uid, count]) => ({ uid, count, name: REGIONS.find((r) => r.uid === uid)?.name ?? 'inne miejsce' }))
    .sort((a, b) => Number(!a.uid) - Number(!b.uid) || b.count - a.count || a.name.localeCompare(b.name, 'pl'));
}

const crossed = (ring: GeoJSON.Position[], lon: number, lat: number) => {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [[x1, y1], [x2, y2]] = [ring[i], ring[j]];
    if (y1 > lat !== y2 > lat && lon < ((x2 - x1) * (lat - y1)) / (y2 - y1) + x1) inside = !inside;
  }
  return inside;
};

/** Whether the point lies in one of the shapes (Poland: its voivodeships). */
export const within = (shapes: GeoJSON.FeatureCollection, { lat, lon }: { lat: number; lon: number }): boolean =>
  shapes.features.some(({ geometry: g }) => {
    const parts = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
    // Holes turn the answer back.
    return parts.some((rings) => rings.reduce((is, ring) => is !== crossed(ring, lon, lat), false));
  });

const RAD = Math.PI / 180;
/** From a point outside to the nearest border of the shapes. */
export function kmTo(shapes: GeoJSON.FeatureCollection, { lat, lon }: { lat: number; lon: number }): number {
  // Flat around the point; close enough to choose the nearest place of the border.
  const flat = Math.cos(lat * RAD);
  let [best, to] = [Infinity, [lon, lat]];
  for (const { geometry: g } of shapes.features) {
    for (const ring of g.type === 'Polygon' ? g.coordinates : g.type === 'MultiPolygon' ? g.coordinates.flat() : []) {
      for (let i = 1; i < ring.length; i++) {
        const [ax, ay] = [(ring[i - 1][0] - lon) * flat, ring[i - 1][1] - lat];
        const [dx, dy] = [(ring[i][0] - lon) * flat - ax, ring[i][1] - lat - ay];
        const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
        const [x, y] = [ax + t * dx, ay + t * dy];
        if (x * x + y * y < best) [best, to] = [x * x + y * y, [x / flat + lon, y + lat]];
      }
    }
  }
  const h = Math.sin(((to[1] - lat) * RAD) / 2) ** 2 + flat * Math.cos(to[1] * RAD) * Math.sin(((to[0] - lon) * RAD) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

/**
 * A position guessed from a message must not look like a drone over a Polish
 * county: about threats in Poland Radarek tells only what RCB does. Without
 * the shape of Poland (null) those that may be in it are left out.
 */
export const outsidePoland = (drones: UaDrone[], poland: GeoJSON.FeatureCollection | null): ShownDrone[] =>
  drones
    .filter((d) => !d.at || d.at.lon > 24.2 || d.at.lat < 48.9 || (!!poland && !within(poland, d.at)))
    .map((d) => ({ ...d, poland_km: d.at && poland ? kmTo(poland, d.at) : null }));
