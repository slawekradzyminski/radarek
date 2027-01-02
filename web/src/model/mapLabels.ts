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
  /** The areas it names. */
  codes: string[];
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
    out.push({ text: start.text, lat: middle.lat, lon: middle.lon, size: group.length, minor: !!start.minor, codes: group.map((s) => s.code) });
  }
  return out.sort((a, b) => Number(a.minor) - Number(b.minor) || b.size - a.size);
}

/** What the colour of a county means, in the words of the warning. */
function shortName(a: Alert, category: string | undefined, weather: Set<string | null>): string {
  if (isAirThreat(a)) return 'Zagrożenie z powietrza';
  // RCB writes whole sentences; the panel has them. Only a name IMGW uses now too is short and known.
  return category === 'rcb' && !weather.has(a.title) ? 'Alert RCB' : (a.title ?? 'Ostrzeżenie');
}

/** Counties with an alert in force, each with its name or the number of them. */
export function countySpots(snap: Snapshot, sources: Source[], categories: Set<string>, counties: Iterable<{ teryt: string; lx: number; ly: number }>): Spot[] {
  const byKey = new Map(snap.alerts.map((a) => [a.key, a]));
  const categoryOf = (a: Alert) => sources.find((s) => s.id === a.source)?.category;
  const weather = new Set(snap.alerts.filter((a) => a.state === 'active' && a.title && categoryOf(a) === 'meteo').map((a) => a.title));
  const out: Spot[] = [];
  for (const c of counties) {
    if (!isCounty(c.teryt)) continue;
    const alerts = (snap.by_area[c.teryt] ?? [])
      .filter((x) => x.covers_now)
      .map((x) => byKey.get(x.key)!)
      .filter((a) => !isRegionalAlert(a, sources) && !isStationAlert(a) && !isExercise(a) && categories.has(categoryOf(a) ?? ''));
    const names = [...new Set(alerts.map((a) => shortName(a, categoryOf(a), weather)))].sort((a, b) => a.localeCompare(b, 'pl'));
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
const inside = (a: Box, b: Box) => a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h;

/**
 * Places names one by one, the most important first. Each comes with the spots
 * it may take, the best first; one with no free spot is left out. Nothing goes
 * on what is `taken` already, nor over the edge of the `view`.
 */
export function fitting<T extends Box>(names: T[][], taken: Box[] = [], view?: Box): T[] {
  const kept: T[] = [];
  for (const spots of names) {
    const free = spots.find((b) => (!view || inside(b, view)) && !taken.some((k) => overlap(b, k)) && !kept.some((k) => overlap(b, k)));
    if (free) kept.push(free);
  }
  return kept;
}

/** Spots that cover fewer of the `coloured` areas first; otherwise in the order given. */
export function clearest<T extends Box>(spots: T[], coloured: Box[]): T[] {
  const covers = (b: Box) => coloured.filter((c) => overlap(b, c)).length;
  return spots
    .map((b) => ({ b, n: covers(b) }))
    .sort((p, q) => p.n - q.n)
    .map(({ b }) => b);
}

/** Boxes of a label next to an area, with a gap. */
export function beside(area: Box, w: number, h: number, coloured: Box[] = [], gap = 12): Box[] {
  const [cx, cy] = [area.x + area.w / 2 - w / 2, area.y + area.h / 2 - h / 2];
  const [left, right, up, down] = [area.x - gap - w, area.x + area.w + gap, area.y - gap - h, area.y + area.h + gap];
  const spots = [[right, cy], [left, cy], [cx, down], [cx, up], [right, down], [left, down], [right, up], [left, up]];
  return clearest(spots.map(([x, y]) => ({ x, y, w, h })), coloured);
}

/**
 * The top left corner of a button that lies east of Poland, its middle at the
 * height of `east`. With no room there it goes below `south`, the height of the
 * southern border, and not over the counties. Always on the map, under `top`
 * and right of `left`.
 */
export function besidePoland(east: { x: number; y: number }, south: number, button: { w: number; h: number }, map: { w: number; h: number }, top: number, left = 8): { x: number; y: number } {
  const [right, low] = [map.w - button.w - 8, map.h - button.h - 8];
  const y = east.x > right ? south + 8 : east.y - button.h / 2;
  return { x: Math.max(left, Math.min(east.x, right)), y: Math.max(top, Math.min(y, low)) };
}

/** Cities for orientation on the map of the whole country, by TERYT, the most useful first. */
const CITIES = [
  '1465', '1261', '2261', '0264', '3064', '0663', // Warszawa, Kraków, Gdańsk, Wrocław, Poznań, Lublin
  '3262', '1061', '2061', '2469', '1863', '2862', '0461', '2661', '1661', '0862', // Szczecin, Łódź, Białystok, Katowice, Rzeszów, Olsztyn, Bydgoszcz, Kielce, Opole, Zielona Góra
  '3261', '2063', '2464', '0463', '1463', '0861', '1262', '0662', '3061', '2263', '1462', '0261', // Koszalin, Suwałki, Częstochowa, Toruń, Radom, Gorzów, Nowy Sącz, Chełm, Kalisz, Słupsk, Płock, Jelenia Góra
];

/** How many of them have room: a phone shows the country at a zoom under 6. */
export const citiesAt = (zoom: number): string[] => CITIES.slice(0, zoom < 6 ? 6 : zoom < 7 ? 16 : undefined);
