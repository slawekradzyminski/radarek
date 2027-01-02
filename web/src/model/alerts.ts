// Which alerts belong to a county, a voivodeship or a station. Pure; alert
// state comes from Rust.

import { KNOWN_CATEGORIES } from './categories';
import { cancelledAt } from './wording';
import type { Alert, HistoryEntry, Measurement, Scope, Snapshot, Source } from '../types';

/** A county (4 digits) rather than a voivodeship (2 digits). */
export const isCounty = (code: string) => code.length === 4;

/**
 * What a source's notices are about, as Rust says (`Scope` in model.rs). A
 * file written before that field, such as a restored earlier version, has only
 * the category.
 */
export function scopeOf(s: Pick<Source, 'scope' | 'category'> | undefined): Scope {
  return s?.scope ?? (s?.category === 'hydro' ? 'voivodeship' : s?.category === 'air' ? 'station' : 'county');
}

/**
 * From a source of voivodeships and river basins, never counties. Listed
 * apart and never colours the map, whatever its areas resolve to.
 */
export const isRegionalAlert = (a: Pick<Alert, 'source'>, sources: Source[]) =>
  scopeOf(sources.find((s) => s.id === a.source)) === 'voivodeship';

/**
 * A measurement at one station (GIOŚ). It is listed apart and marked at the
 * station: it neither colours the county nor counts as an alert in force there.
 */
export const isStationAlert = (a: Pick<Alert, 'measurement'>) => !!a.measurement;

/**
 * An announced siren exercise (RCB). It is worth knowing about, but it is not
 * a threat: listed apart, off the map and never counted as an alert.
 */
export const isExercise = (a: Pick<Alert, 'exercise'>) => !!a.exercise;

/** The titles importer/src/rcb.rs gives to air alerts. */
export const isAirThreat = (a: Pick<Alert, 'title'>) => a.title === 'Zagrożenie atakiem z powietrza';
export const isAirWatch = (a: Pick<Alert, 'title'>) => a.title === 'Atak powietrzny na Ukrainę';

/**
 * Warnings in force with the same id are about one hazard: the very same title,
 * whoever issued it. What comes from the air, and an alert without a title or a
 * recognised area, stays alone so that it is noticed.
 */
export const hazardId = (a: Pick<Alert, 'key' | 'title' | 'areas'>) => (a.title && a.areas.length && !isAirThreat(a) && !isAirWatch(a) ? `title/${a.title}` : a.key);

/**
 * Rivers and air wait folded under "Mniej pilne", except the highest level of
 * each: the third IMGW hydro level and the GIOŚ alert level.
 */
export const isSevere = (a: Pick<Alert, 'level' | 'measurement'>) => (a.measurement ? isAlarmLevel(a.measurement) : Number(a.level) >= 3);

/**
 * An RCB alert in force whose counties our rules did not recognise: a place must
 * not look free of it. One a voivode repeated is for its voivodeship only, which
 * importer/src/rcb.rs puts in words ("województwo podkarpackie, obszar…").
 */
export function unplacedRcb(snap: Snapshot, sources: Source[], code: string | null = null): Alert[] {
  return snap.alerts.filter((a) => a.state === 'active' && !a.exercise && !a.areas.length && sources.find((s) => s.id === a.source)?.category === 'rcb' && mayReach(a, code));
}

/** Alerts in force or ahead with an area we did not recognise, each once: an ended one needs no place. */
export const withoutPlace = (snap: Snapshot): Alert[] => snap.alerts.filter((a) => a.unassigned.length > 0 && (a.state === 'active' || a.state === 'upcoming'));

/** The voivodeship named in the words of an area we did not recognise. */
export function voivodeshipInText(a: Pick<Alert, 'unassigned'>): string | null {
  const name = a.unassigned.length === 1 ? a.unassigned[0].match(/^województwo ([^,]+),/)?.[1] : undefined;
  return Object.keys(VOIVODESHIP_NAMES).find((v) => VOIVODESHIP_NAMES[v] === name) ?? null;
}

/** Whether an alert of unknown counties may be about this one. */
export function mayReach(a: Pick<Alert, 'unassigned'>, code: string | null): boolean {
  const v = voivodeshipInText(a);
  return !code || !v || code.startsWith(v);
}

const VOIVODESHIP_NAMES: Record<string, string> = {
  '02': 'dolnośląskie', '04': 'kujawsko-pomorskie', '06': 'lubelskie', '08': 'lubuskie', 10: 'łódzkie', 12: 'małopolskie', 14: 'mazowieckie', 16: 'opolskie',
  18: 'podkarpackie', 20: 'podlaskie', 22: 'pomorskie', 24: 'śląskie', 26: 'świętokrzyskie', 28: 'warmińsko-mazurskie', 30: 'wielkopolskie', 32: 'zachodniopomorskie',
};

export interface CoverageInfo {
  count: number;
  /** Different hazards among them (`hazardId`): the number on the map. */
  hazards: number;
  categories: string[];
  staleOnly: boolean;
  /** A threat from the air is among them: it wins over every other colour. */
  threat: boolean;
}

export interface AreaCard {
  alert: Alert;
  exercise?: boolean;
  /** A measurement at a station in this county, not a warning for all of it. */
  station?: boolean;
  /**
   * Issued for the county's whole voivodeship (IMGW hydro gives river basins,
   * not counties): it may or may not reach this county.
   */
  regional?: boolean;
  /** Active and its current revision covers the selected county. */
  coversNow: boolean;
  /** History the person in this county should see. */
  history: HistoryEntry[];
}

/** Long enough for those who got the SMS to check that it is over. */
const CANCELLED_MS = 6 * 3_600_000;
function longCancelled(a: Alert, at: string): boolean {
  const end = cancelledAt(a);
  return !!end && Date.parse(at) - Date.parse(end.at) >= CANCELLED_MS;
}

/**
 * Alerts for one county (or the whole country when `teryt` is null), filtered
 * by category. Active ones first, cancelled last, and those only for
 * `CANCELLED_MS`. A warning past its end or no
 * longer listed by its issuer is left to the history, and so is a past exercise;
 * measurements list theirs apart.
 */
export function cardsFor(
  snap: Snapshot,
  sources: Source[],
  teryt: string | null,
  categories: Set<string>,
): AreaCard[] {
  const cat = (a: Alert) => sources.find((s) => s.id === a.source)?.category ?? '';
  const byKey = new Map(snap.alerts.map((a) => [a.key, a]));
  let cards: AreaCard[];
  if (teryt) {
    const forArea = (code: string, regional: boolean) =>
      (snap.by_area[code] ?? []).flatMap((aa) => {
        const alert = byKey.get(aa.key);
        if (!alert) return [];
        const history = alert.history.filter((h) => aa.revisions.includes(h.revision));
        const isRegional = regional || isRegionalAlert(alert, sources);
        return [{ alert, coversNow: aa.covers_now, history, ...(isRegional ? { regional: true } : {}), ...(isStationAlert(alert) ? { station: true } : {}), ...(isExercise(alert) ? { exercise: true } : {}) }];
      });
    cards = [...forArea(teryt, false), ...(isCounty(teryt) ? forArea(teryt.slice(0, 2), true) : [])];
  } else {
    cards = snap.alerts.map((alert) => ({
      alert,
      coversNow: alert.state === 'active',
      history: alert.history,
      ...(isRegionalAlert(alert, sources) ? { regional: true } : {}),
      ...(isStationAlert(alert) ? { station: true } : {}),
      ...(isExercise(alert) ? { exercise: true } : {}),
    }));
  }
  return cards
    .filter((c) => c.alert.state !== 'withdrawn' && !longCancelled(c.alert, snap.at) && categories.has(cat(c.alert)) && (c.exercise ? c.alert.state === 'active' || c.alert.state === 'upcoming' : c.alert.state !== 'expired' || c.station))
    .sort(
      (x, y) =>
        // Past measurements last: they must not push warnings in force away.
        Number(!!x.station) - Number(!!y.station) ||
        Number(!!x.regional) - Number(!!y.regional) ||
        Number(y.coversNow) - Number(x.coversNow) ||
        Number(x.alert.state === 'cancelled') - Number(y.alert.state === 'cancelled') ||
        // Among measurements the alert level comes first, then the higher value.
        Number(isAlarmLevel(y.alert.measurement)) - Number(isAlarmLevel(x.alert.measurement)) ||
        (y.alert.measurement?.value ?? 0) - (x.alert.measurement?.value ?? 0) ||
        y.alert.issued_at.localeCompare(x.alert.issued_at),
    );
}

/** County → categories of alerts covering it now (after filters). */
export function coverage(
  snap: Snapshot,
  sources: Source[],
  categories: Set<string>,
): Map<string, CoverageInfo> {
  const out = new Map<string, CoverageInfo>();
  const byKey = new Map(snap.alerts.map((a) => [a.key, a]));
  const stale = new Set(snap.sources.filter((s) => s.state !== 'current').map((s) => s.id));
  for (const [teryt, list] of Object.entries(snap.by_area)) {
    // A voivodeship-wide warning does not colour every county in it.
    if (!isCounty(teryt)) continue;
    const now = list
      .filter((aa) => aa.covers_now)
      .map((aa) => byKey.get(aa.key)!)
      .filter((a) => !isRegionalAlert(a, sources) && !isStationAlert(a) && !isExercise(a))
      .filter((a) => categories.has(sources.find((s) => s.id === a.source)?.category ?? ''));
    if (!now.length) continue;
    const cats = [...new Set(now.map((a) => sources.find((s) => s.id === a.source)!.category))].sort(
      (a, b) => KNOWN_CATEGORIES.indexOf(a) - KNOWN_CATEGORIES.indexOf(b),
    );
    out.set(teryt, { count: now.length, hazards: new Set(now.map(hazardId)).size, categories: cats, staleOnly: now.every((a) => stale.has(a.source)), threat: now.some(isAirThreat) });
  }
  return out;
}

export type Planned = 'drill' | 'meteo' | 'rcb';

/**
 * Counties with something announced: siren exercises, also those under way,
 * and warnings that have not begun. Drawn only where no alert is in force.
 */
export function plannedCoverage(snap: Snapshot, sources: Source[]): Map<string, Planned> {
  const out = new Map<string, Planned>();
  const mark = (alerts: Alert[], kind: Planned) => alerts.forEach((a) => a.areas.filter(isCounty).forEach((c) => out.set(c, kind)));
  const ahead = (cat: string) =>
    snap.alerts.filter((a) => a.state === 'upcoming' && !a.exercise && !a.measurement && sources.find((s) => s.id === a.source)?.category === cat);
  // The later call wins.
  mark(ahead('meteo'), 'meteo');
  mark(ahead('rcb'), 'rcb');
  mark(snap.alerts.filter((a) => a.exercise && (a.state === 'active' || a.state === 'upcoming')), 'drill');
  return out;
}

/**
 * Regional alerts (hydro) in force, per voivodeship. The map marks the
 * voivodeship as a whole; it says nothing about any one county in it.
 */
export function regionalCoverage(snap: Snapshot, sources: Source[], categories: Set<string>, only: (a: Alert) => boolean = () => true): Map<string, { count: number; stale: boolean }> {
  const out = new Map<string, { count: number; stale: boolean }>();
  const byKey = new Map(snap.alerts.map((a) => [a.key, a]));
  for (const [code, list] of Object.entries(snap.by_area)) {
    if (isCounty(code)) continue;
    const now = list
      .filter((aa) => aa.covers_now)
      .map((aa) => byKey.get(aa.key)!)
      .filter((a) => isRegionalAlert(a, sources) && only(a) && categories.has(sources.find((s) => s.id === a.source)?.category ?? ''));
    if (!now.length) continue;
    const stale = now.every((a) => snap.sources.find((s) => s.id === a.source)?.state !== 'current');
    out.set(code, { count: now.length, stale });
  }
  return out;
}

export interface StationPin {
  id: number;
  lat: number;
  lon: number;
  /** Exceeded pollutants, e.g. "PM10" or "PM10, O3". */
  label: string;
  stale: boolean;
  /** At least one of its current notices is about the alert level. */
  alarm: boolean;
}

/** The alert level is the higher of the two GIOŚ levels; the word is the issuer's. */
export const isAlarmLevel = (m: Pick<Measurement, 'threshold'> | undefined) => /alarmow/i.test(m?.threshold ?? '');

/** Stations with a current notice, one pin each. */
export function stationPins(snap: Snapshot, sources: Source[], categories: Set<string>, only: (a: Alert) => boolean = () => true): StationPin[] {
  const out = new Map<number, StationPin & { codes: Set<string> }>();
  for (const a of snap.alerts) {
    const m = a.measurement;
    if (!m || m.lat === null || m.lon === null || a.state !== 'active' || !only(a)) continue;
    if (!categories.has(sources.find((s) => s.id === a.source)?.category ?? '')) continue;
    const stale = snap.sources.find((s) => s.id === a.source)?.state !== 'current';
    const pin = out.get(m.station_id) ?? { id: m.station_id, lat: m.lat, lon: m.lon, label: '', stale, alarm: false, codes: new Set<string>() };
    pin.alarm ||= isAlarmLevel(m);
    pin.codes.add(m.pollutant);
    out.set(m.station_id, pin);
  }
  return [...out.values()].map(({ codes, ...pin }) => ({ ...pin, label: [...codes].sort().join(', ') }));
}

export interface FilterGap {
  /** Cards for this place that the category filter hides, by category. */
  hidden: { category: string; count: number; inForce: number }[];
  total: number;
  /** Alerts in force; a past measurement is never one. */
  inForce: number;
}

/**
 * What the category filter hides for one county (or the whole country), so the
 * interface never presents a filtered-out alert as "no alerts".
 */
export function filterGap(
  snap: Snapshot,
  sources: Source[],
  teryt: string | null,
  categories: Set<string>,
  scope: 'all' | 'own' = 'all',
): FilterGap {
  const everything = cardsFor(snap, sources, teryt, new Set(sources.map((s) => s.category))).filter(
    (c) => scope === 'all' || (!c.regional && !c.station && !c.exercise),
  );
  const byCat = new Map<string, { count: number; inForce: number }>();
  for (const c of everything) {
    const cat = sources.find((s) => s.id === c.alert.source)?.category ?? '';
    if (categories.has(cat)) continue;
    const e = byCat.get(cat) ?? { count: 0, inForce: 0 };
    e.count += 1;
    if (c.coversNow && !c.station && !c.exercise) e.inForce += 1;
    byCat.set(cat, e);
  }
  const hidden = [...byCat].map(([category, e]) => ({ category, ...e }));
  return {
    hidden,
    total: hidden.reduce((n, h) => n + h.count, 0),
    inForce: hidden.reduce((n, h) => n + h.inForce, 0),
  };
}
