// The page "Dlaczego wyją syreny?": what the sources say about one place.
// Radarek reads announcements; it never knows that a siren is sounding.

import { isCounty } from './alerts';
import { dayKey, eventsByDay, historyEvents, type HistoryEvent, type HistoryFile } from './history';
import type { Alert, Snapshot, Source } from '../types';

export type SirenKind = 'drill' | 'threat' | 'end' | 'siren' | 'unclear';

/** A voivode's message, as worker/rso.ts stores it. */
export interface SirenMessage {
  id: string;
  kind: SirenKind;
  title: string;
  text: string;
  from: string;
  to: string;
  published: string;
  voivodeships: string[];
  gone_at?: string;
}

export interface SirenFile {
  since: string;
  last_check: string;
  last_success: string | null;
  last_error: string | null;
  messages: SirenMessage[];
}

/** The titles importer/src/rcb.rs gives to air alerts. */
const THREAT = 'Zagrożenie atakiem z powietrza';
const WATCH = 'Atak powietrzny na Ukrainę';

const RCB = 'rcb-alert';
const RSO_STALE_MS = 60 * 60_000;

/** An RCB alert this page is about: an exercise or an air threat. */
const aboutSirens = (a: Alert) => a.source === RCB && (!!a.exercise || a.title === THREAT || a.title === WATCH);

export type Verdict = 'threat' | 'threat-region' | 'drill-now' | 'drill-today' | 'drill-region' | 'watch' | 'read' | 'none' | 'unknown';

export interface SirensModel {
  verdict: Verdict;
  /** The alerts behind the verdict. */
  threats: Alert[];
  /** Exercises of today and tomorrow, and later ones, by their start. */
  drills: Alert[];
  /** Voivodes' messages still valid; for a county, of its voivodeship. */
  regional: SirenMessage[];
  regionalPast: SirenMessage[];
  /** RCB alerts in force without a recognised area. */
  unplaced: Alert[];
  days: [string, HistoryEvent[]][];
  rcbCurrent: boolean;
  rsoCurrent: boolean;
}

export const rsoIsCurrent = (f: SirenFile | null, now: Date) => !!f?.last_success && now.getTime() - Date.parse(f.last_success) <= RSO_STALE_MS;

const VOIVODESHIPS = Array.from({ length: 16 }, (_, i) => String(2 * i + 2).padStart(2, '0'));

/** A message without a voivodeship is for the whole country. */
const covers = (m: SirenMessage, voivodeship: string) => !m.voivodeships.length || m.voivodeships.includes(voivodeship);
const isValid = (m: SirenMessage, t: number) => !m.gone_at && Date.parse(m.to) > t;

/** What a voivode called off is not a threat any more, whatever its own end. */
function threatenedVoivodeships(valid: SirenMessage[], t: number): Set<string> {
  const started = valid.filter((m) => m.kind === 'threat' && Date.parse(m.from) <= t);
  return new Set(
    VOIVODESHIPS.filter((v) => {
      const lastEnd = valid.filter((m) => m.kind === 'end' && covers(m, v)).map((m) => m.published).sort().at(-1) ?? '';
      return started.some((m) => covers(m, v) && m.published > lastEnd);
    }),
  );
}

export type Mark = 'threat' | 'drill' | 'watch' | 'read';

export interface SirensMapModel {
  /** Counties named by RCB. */
  counties: Map<string, Mark>;
  /** Voivodeships with a voivode's message; it does not say which county. */
  regions: Map<string, Mark>;
}

/** The whole country, whatever is selected. A threat wins over the rest. */
export function sirensMap(snap: Snapshot, rso: SirenFile | null, now: Date): SirensMapModel {
  const t = now.getTime();
  const counties = new Map<string, Mark>();
  const mark = (alerts: Alert[], m: Mark) => alerts.forEach((a) => a.areas.filter(isCounty).forEach((c) => counties.set(c, m)));
  const rcb = snap.alerts.filter((a) => a.source === RCB);
  const inForce = rcb.filter((a) => a.state === 'active' && !a.exercise);
  // The later call wins.
  mark(inForce.filter((a) => a.title === WATCH), 'watch');
  mark(rcb.filter((a) => a.exercise && (a.state === 'active' || a.state === 'upcoming')), 'drill');
  mark(inForce.filter((a) => a.title === THREAT), 'threat');

  const valid = (rso?.messages ?? []).filter((m) => isValid(m, t));
  const threatened = threatenedVoivodeships(valid, t);
  const regions = new Map<string, Mark>();
  for (const v of VOIVODESHIPS) {
    const kinds = new Set(valid.filter((m) => covers(m, v)).map((m) => m.kind));
    if (threatened.has(v)) regions.set(v, 'threat');
    else if (kinds.has('unclear') || kinds.has('siren')) regions.set(v, 'read');
    else if (kinds.has('drill')) regions.set(v, 'drill');
  }
  return { counties, regions };
}

const startOf = (a: Alert) => a.valid_from ?? a.issued_at;

/**
 * What to say first. A threat always goes before an exercise, a message we
 * could not place or classify is named, and "nothing found" needs both sources
 * to have been read lately.
 */
export function sirensModel(
  snap: Snapshot,
  sources: Source[],
  history: HistoryFile | null,
  rso: SirenFile | null,
  code: string | null,
  nameOf: (code: string) => string,
  now: Date,
): SirensModel {
  const t = now.getTime();
  const rcb = snap.alerts.filter((a) => a.source === RCB);
  const here = (a: Alert) => !code || a.areas.includes(code);
  const inForce = rcb.filter((a) => a.state === 'active' && !a.exercise);
  const unplaced = inForce.filter((a) => !a.areas.some(isCounty));
  const threats = inForce.filter((a) => here(a) && a.title === THREAT);
  const watches = inForce.filter((a) => here(a) && a.title === WATCH);
  const drills = rcb
    .filter((a) => a.exercise && here(a) && (a.state === 'active' || a.state === 'upcoming'))
    .sort((x, y) => startOf(x).localeCompare(startOf(y)));

  const ofPlace = (rso?.messages ?? []).filter((m) => !code || covers(m, code.slice(0, 2)));
  const valid = (m: SirenMessage) => isValid(m, t);
  const newest = (x: SirenMessage, y: SirenMessage) => y.published.localeCompare(x.published);
  const regional = ofPlace.filter(valid).sort(newest);
  const regionalPast = ofPlace.filter((m) => !valid(m)).sort(newest);
  const threatened = threatenedVoivodeships(regional, t);
  const regionalThreat = code ? threatened.has(code.slice(0, 2)) : threatened.size > 0;

  const rcbCurrent = snap.sources.find((s) => s.id === RCB)?.state === 'current';
  const rsoCurrent = rsoIsCurrent(rso, now);
  const running = drills.some((a) => a.state === 'active' && !!a.valid_from);
  const today = drills.some((a) => dayKey(startOf(a)) === dayKey(now));
  const verdict: Verdict = threats.length
    ? 'threat'
    : regionalThreat
      ? 'threat-region'
      : running
        ? 'drill-now'
        : today
          ? 'drill-today'
          : regional.some((m) => m.kind === 'drill')
            ? 'drill-region'
            : watches.length
              ? 'watch'
              : unplaced.length || regional.some((m) => m.kind === 'unclear' || m.kind === 'siren')
                ? 'read'
                : rcbCurrent && rsoCurrent
                  ? 'none'
                  : 'unknown';

  const past = history ? { ...history, alerts: history.alerts.filter(aboutSirens) } : null;
  const events = past ? historyEvents(past, sources, code, new Set(['rcb']), nameOf, now) : [];
  return {
    verdict,
    threats: threats.length ? threats : watches,
    drills,
    regional,
    regionalPast,
    unplaced,
    days: [...eventsByDay(events)],
    rcbCurrent,
    rsoCurrent,
  };
}

/** "Dziś", "Jutro" or null for a later day. */
export function dayWord(iso: string, now: Date): string | null {
  if (dayKey(iso) === dayKey(now)) return 'Dziś';
  return dayKey(iso) === dayKey(new Date(now.getTime() + 86_400_000)) ? 'Jutro' : null;
}
