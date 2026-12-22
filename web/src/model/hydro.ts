// Where a hydrological warning applies: IMGW names areas by code (a river
// section or a basin), and geo/obszary-hydro.json has their shapes and
// counties. Pure.

import { isRegionalAlert } from './alerts';
import type { Alert, Snapshot, Source } from '../types';

export interface HydroArea {
  code: string;
  name: string;
  kind: 'river' | 'basin' | 'coast';
  counties: string[];
}
export type HydroGeo = GeoJSON.FeatureCollection<GeoJSON.Geometry, HydroArea>;
export type HydroIndex = Map<string, HydroArea>;

export const hydroIndex = (geo: HydroGeo): HydroIndex => new Map(geo.features.map((f) => [f.properties.code, f.properties]));

/**
 * The areas of a warning, or null when they are not all known: then only its
 * voivodeships are certain. Half of a warning must not pass for all of it.
 */
export function areasOf(a: Pick<Alert, 'parts'>, index: HydroIndex | null): HydroArea[] | null {
  if (!index || !a.parts?.length) return null;
  const areas = a.parts.map((p) => index.get(p));
  return areas.every((x) => !!x) ? areas : null;
}

/** Whether a warning concerns a county, at least in part; null: not known. */
export function reaches(a: Pick<Alert, 'parts'>, county: string, index: HydroIndex | null): boolean | null {
  return areasOf(a, index)?.some((x) => x.counties.includes(county)) ?? null;
}

/** Low water and high water are opposite news, so they never look alike. */
export const isDrought = (a: Pick<Alert, 'title'>) => /susz/i.test(a.title ?? '');

/** What a warning's name means, for people who do not know the terms; null for a name we do not know. */
export function meaningOf(a: Pick<Alert, 'title'>): string | null {
  const t = a.title ?? '';
  if (isDrought(a)) return 'W rzekach płynie bardzo mało wody, mniej niż wynosi średnia z najniższych przepływów z wielu lat (SNQ).';
  if (/wezbranie/i.test(t) && /alarmow/i.test(t)) return 'Woda w rzece się podnosi i przekroczyła stan alarmowy na wodowskazie albo może go przekroczyć.';
  if (/wezbranie/i.test(t) && /ostrzegawcz/i.test(t)) return 'Woda w rzece się podnosi i przekroczyła stan ostrzegawczy na wodowskazie albo może go przekroczyć.';
  if (/wzrost/i.test(t)) return 'Woda w rzekach może szybko przybrać, zwłaszcza w mniejszych.';
  return null;
}

export interface HydroShape {
  kind: 'high' | 'drought';
  stale: boolean;
}

/** Areas with a warning in force, by code. High water wins over a drought. */
export function hydroShapes(snap: Snapshot, sources: Source[], categories: Set<string>, index: HydroIndex | null, only: (a: Alert) => boolean = () => true): Map<string, HydroShape> {
  const out = new Map<string, HydroShape>();
  for (const a of snap.alerts) {
    if (a.state !== 'active' || !isRegionalAlert(a, sources) || !only(a)) continue;
    if (!categories.has(sources.find((s) => s.id === a.source)?.category ?? '')) continue;
    const stale = snap.sources.find((s) => s.id === a.source)?.state !== 'current';
    const kind = isDrought(a) ? 'drought' : 'high';
    for (const { code } of areasOf(a, index) ?? []) if (kind === 'high' || !out.has(code)) out.set(code, { kind, stale });
  }
  return out;
}

/** Whether a point lies in a county's simplified border. */
export function inside(geometry: GeoJSON.Geometry, lat: number, lon: number): boolean {
  const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.type === 'MultiPolygon' ? geometry.coordinates : [];
  let odd = false;
  for (const ring of polygons.flat())
    for (let i = 1; i < ring.length; i++) {
      const [[ax, ay], [bx, by]] = [ring[i - 1], ring[i]];
      if (ay > lat !== by > lat && lon < ((bx - ax) * (lat - ay)) / (by - ay) + ax) odd = !odd;
    }
  return odd;
}
