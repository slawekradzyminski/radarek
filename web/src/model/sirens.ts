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

  const ofPlace = (rso?.messages ?? []).filter((m) => !code || m.voivodeships.includes(code.slice(0, 2)));
  const valid = (m: SirenMessage) => !m.gone_at && Date.parse(m.to) > t;
  const newest = (x: SirenMessage, y: SirenMessage) => y.published.localeCompare(x.published);
  const regional = ofPlace.filter(valid).sort(newest);
  const regionalPast = ofPlace.filter((m) => !valid(m)).sort(newest);
  // What a voivode called off is not a threat any more, whatever its own end.
  const lastEnd = (v: string) => regional.filter((m) => m.kind === 'end' && m.voivodeships.includes(v)).map((m) => m.published).sort().at(-1) ?? '';
  const regionalThreat = regional.some((m) => m.kind === 'threat' && Date.parse(m.from) <= t && m.voivodeships.some((v) => (!code || code.startsWith(v)) && m.published > lastEnd(v)));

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
