// Names written on the map: which warning a coloured area is, and which of
// the names fit without covering each other. Pure.

import { isAirThreat, isCounty, isExercise, isRegionalAlert, isStationAlert } from './alerts';
import type { HydroGeo, HydroShape } from './hydro';
import type { Alert, Snapshot, Source } from '../types';

export interface Spot {
  code: string;
  text: string;
  lat: number;
  lon: number;
  /** Gives way to the other labels: a drought is not urgent. */
  minor?: boolean;
}

export interface WarningLabel {
  text: string;
  lat: number;
  lon: number;
  /** How many areas it names; the larger group keeps its label when two collide. */
  size: number;
  minor: boolean;
}

/** Areas further apart than this (about 60 km) get a label each. */
const GAP = 0.55;

const near = (a: Spot, b: Spot) => Math.hypot(a.lat - b.lat, (a.lon - b.lon) * 0.62) < GAP;

/** One label for each group of neighbouring areas with the same text, on the area nearest its middle. */
export function warningLabels(spots: Spot[]): WarningLabel[] {
  const out: WarningLabel[] = [];
  const left = new Set(spots);
  for (const start of spots) {
    if (!left.delete(start)) continue;
    const group = [start];
    for (const at of group)
      for (const s of left)
        if (s.text === at.text && near(at, s)) {
          left.delete(s);
          group.push(s);
        }
    const lat = group.reduce((n, s) => n + s.lat, 0) / group.length;
    const lon = group.reduce((n, s) => n + s.lon, 0) / group.length;
    const off = (s: Spot) => Math.hypot(s.lat - lat, (s.lon - lon) * 0.62);
    const middle = group.reduce((best, s) => (off(s) < off(best) ? s : best));
    out.push({ text: start.text, lat: middle.lat, lon: middle.lon, size: group.length, minor: !!start.minor });
  }
  return out.sort((a, b) => Number(a.minor) - Number(b.minor) || b.size - a.size);
}

/** What the colour of a county means, in the words of the warning. */
function shortName(a: Alert, category: string | undefined): string {
  if (isAirThreat(a)) return 'Zagrożenie z powietrza';
  // RCB writes whole sentences; the panel has them.
  return category === 'rcb' ? 'Alert RCB' : (a.title ?? 'Ostrzeżenie');
}

/** Counties with an alert in force, each with its name or the number of them. */
export function countySpots(snap: Snapshot, sources: Source[], categories: Set<string>, counties: Iterable<{ teryt: string; lx: number; ly: number }>): Spot[] {
  const byKey = new Map(snap.alerts.map((a) => [a.key, a]));
  const categoryOf = (a: Alert) => sources.find((s) => s.id === a.source)?.category;
  const out: Spot[] = [];
  for (const c of counties) {
    if (!isCounty(c.teryt)) continue;
    const alerts = (snap.by_area[c.teryt] ?? [])
      .filter((x) => x.covers_now)
      .map((x) => byKey.get(x.key)!)
      .filter((a) => !isRegionalAlert(a, sources) && !isStationAlert(a) && !isExercise(a) && categories.has(categoryOf(a) ?? ''));
    const names = [...new Set(alerts.map((a) => shortName(a, categoryOf(a))))].sort((a, b) => a.localeCompare(b, 'pl'));
    if (names.length) out.push({ code: c.teryt, text: names.length > 2 ? `Ostrzeżenia: ${names.length}` : names.join(', '), lat: c.ly, lon: c.lx });
  }
  return out;
}

function middleOf(geometry: GeoJSON.Geometry): [number, number] {
  const box = [Infinity, Infinity, -Infinity, -Infinity];
  const walk = (c: unknown): void => {
    if (!Array.isArray(c)) return;
    if (typeof c[0] === 'number') {
      const [x, y] = c as number[];
      box[0] = Math.min(box[0], x);
      box[1] = Math.min(box[1], y);
      box[2] = Math.max(box[2], x);
      box[3] = Math.max(box[3], y);
    } else c.forEach(walk);
  };
  if (geometry.type !== 'GeometryCollection') walk(geometry.coordinates);
  return [(box[1] + box[3]) / 2, (box[0] + box[2]) / 2];
}

export const HYDRO_NAMES = { high: 'Wezbranie lub wzrost wody', drought: 'Susza hydrologiczna' } as const;

/** The same in the space a phone has. */
const HYDRO_SHORT = { high: 'Wzrost wody', drought: 'Susza' } as const;

/** Areas drawn for hydrological warnings. */
export function hydroSpots(shapes: Map<string, HydroShape>, geo: HydroGeo | null, short = false): Spot[] {
  return (geo?.features ?? []).flatMap((f) => {
    const shape = shapes.get(f.properties.code);
    if (!shape) return [];
    const [lat, lon] = middleOf(f.geometry);
    return [{ code: f.properties.code, text: (short ? HYDRO_SHORT : HYDRO_NAMES)[shape.kind], lat, lon, minor: shape.kind === 'drought' }];
  });
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

const overlap = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/**
 * Places names one by one, the most important first. Each comes with the spots
 * it may take, the best first; one with no free spot is left out.
 */
export function fitting<T extends Box>(names: T[][]): T[] {
  const kept: T[] = [];
  for (const spots of names) {
    const free = spots.find((b) => !kept.some((k) => overlap(b, k)));
    if (free) kept.push(free);
  }
  return kept;
}
