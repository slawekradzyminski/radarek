/**
 * Drones over Ukraine, from NEPTUN: positions estimated from public reports,
 * not measured. Part of the layer of alarms in Ukraine; never a warning for a
 * Polish county, never counted.
 */
import { agoText, plural } from './format';
import { REGIONS } from './raions';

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

/** What is known of one drone, a line each; the first is its name. */
export function droneLines(d: UaDrone, now: Date): string[] {
  return [
    [KINDS[d.kind], d.model].filter(Boolean).join(' ') + (d.count && d.count > 1 ? `, grupa: ${d.count}` : ''),
    !d.at || !d.place ? 'Miejsce nieznane, podano tylko obwód' : d.toward ? `Leci w stronę: ${d.place}` : `Zgłoszony w: ${d.place}`,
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

/**
 * A position guessed from a message must not look like a drone over a Polish
 * county: about threats in Poland Radarek tells only what RCB does.
 */
export const outsidePoland = (drones: UaDrone[], poland: GeoJSON.FeatureCollection): UaDrone[] =>
  drones.filter((d) => !d.at || d.at.lon > 24.2 || d.at.lat < 48.9 || !within(poland, d.at));
