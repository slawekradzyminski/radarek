// The danger of forest fires by zone (worker/fire.ts): a daily degree of IBL,
// published by BDL in the season. Never counted as a warning. Pure.
import { plural } from './format';

/** -2 no data, -1 an area without a forecast, 0 none, 1 low, 2 medium, 3 high. */
export type FireCode = -2 | -1 | 0 | 1 | 2 | 3;
export type Degree = 0 | 1 | 2 | 3;

export interface FireZone {
  zone: string;
  code: FireCode;
  /** The hour the degree was set for. */
  at: string;
}

export interface FireFile {
  last_check: string;
  last_success: string | null;
  last_error: string | null;
  zones: FireZone[];
}

/** The zones and the counties each one reaches; the map also takes their shapes from the file. */
export interface FireAreas {
  features: { properties: { zone: string; counties: string[] } }[];
}

/** The degrees are set at 9:00 and 13:00: yesterday's last one holds until this morning's, with some room. */
export const FIRE_FRESH_MS = 26 * 3_600_000;

/** The season of the forecasts is from 1 March to 30 September. */
export function inSeason(now: Date): boolean {
  const month = Number(new Intl.DateTimeFormat('en', { timeZone: 'Europe/Warsaw', month: 'numeric' }).format(now));
  return month >= 3 && month <= 9;
}

export interface FireNow {
  /** `off`: read, and there is no forecast outside the season. `unknown` is never "no danger". */
  state: 'fresh' | 'off' | 'unknown';
  /** Current degrees by zone; empty unless fresh. */
  degrees: Map<string, Degree>;
  /** Zones the forecast does not cover. */
  uncovered: Set<string>;
  /** The oldest hour among the current degrees. */
  at: string | null;
}

export function fireNow(file: FireFile | null, now: Date): FireNow {
  const recent = (iso: string | null | undefined) => !!iso && now.getTime() - Date.parse(iso) <= FIRE_FRESH_MS;
  const zones = file?.zones ?? [];
  const current = zones.filter((z) => z.code >= 0 && recent(z.at));
  // A real degree wins over the calendar: a dry autumn may prolong the season.
  const state = current.length ? 'fresh' : !inSeason(now) && recent(file?.last_success) ? 'off' : 'unknown';
  return {
    state,
    degrees: new Map(current.map((z) => [z.zone, z.code as Degree])),
    uncovered: new Set(zones.filter((z) => z.code === -1).map((z) => z.zone)),
    at: current.map((z) => z.at).sort()[0] ?? null,
  };
}

/** As BDL names them. */
export const DEGREES: Record<Degree, string> = { 0: 'brak zagrożenia', 1: 'zagrożenie małe', 2: 'zagrożenie średnie', 3: 'zagrożenie duże' };

export interface CountyFire {
  /** Degrees in the county, the highest first. */
  degrees: Degree[];
  /** A part of the county has no current degree. */
  partial: boolean;
  /** No part of it is in the forecast at all. */
  uncovered: boolean;
}

export function countyFire(now: FireNow, geo: FireAreas, county: string): CountyFire {
  const zones = geo.features.map((f) => f.properties).filter((z) => z.counties.includes(county));
  const known = zones.flatMap((z) => now.degrees.get(z.zone) ?? []);
  return {
    degrees: [...new Set(known)].sort((a, b) => b - a),
    partial: known.length < zones.length,
    uncovered: zones.length > 0 && zones.every((z) => now.uncovered.has(z.zone)),
  };
}

/** The degree of a county in one line; its parts may differ. */
export function countyFireText({ degrees, partial, uncovered }: CountyFire): string {
  if (uncovered) return 'teren bez prognozy';
  if (!degrees.length) return 'brak aktualnych danych';
  const part = degrees.length > 1 || partial;
  return `${DEGREES[degrees[0]]}${part ? ' w części powiatu' : ''}`;
}

/** The country in one line. */
export function countryFireText(now: FireNow): string {
  const all = [...now.degrees.values()];
  for (const d of [3, 2, 1] as const) {
    const n = all.filter((x) => x === d).length;
    if (n) return `${DEGREES[d]} w ${n} ${plural(n, 'strefie', 'strefach', 'strefach')}`;
  }
  return DEGREES[0];
}
