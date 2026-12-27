// The page "Dlaczego wyją syreny?": what the sources say about one place.
// Radarek reads announcements; it never knows that a siren is sounding.

import { isAirThreat, isAirWatch, isCounty, mayReach, voivodeshipInText } from './alerts';
import { dayKey, type HistoryFile } from './history';
import { sameDrill } from './sameDrill';
import type { Alert, Snapshot } from '../types';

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

const RCB = 'rcb-alert';
const startOf = (a: Alert) => a.valid_from ?? a.issued_at;
const RSO_STALE_MS = 60 * 60_000;

/** The alert was first read from this very message (importer/src/rcb.rs) and knows its counties. */
const isCopy = (m: SirenMessage, a: Alert) => a.areas.some(isCounty) && a.key.startsWith(`${RCB}/rso-${m.id}/`);

/** Read from a voivode's message without its counties: while it is listed, the message itself says more. */
const saidByMessage = (a: Alert, rso: SirenFile | null) => !a.areas.some(isCounty) && !!rso?.messages.some((m) => !m.gone_at && a.key.startsWith(`${RCB}/rso-${m.id}/`));

/** An RCB alert this page is about: an exercise or an air threat. */
const aboutSirens = (a: Alert) => a.source === RCB && (!!a.exercise || isAirThreat(a) || isAirWatch(a));

export type Verdict = 'threat' | 'threat-region' | 'drill-now' | 'drill-today' | 'drill-region' | 'watch' | 'read' | 'none' | 'unknown';

export interface SirensModel {
  verdict: Verdict;
  /** The alerts behind the verdict. */
  threats: Alert[];
  /** Exercises of today and tomorrow, and later ones, by their start. */
  drills: Alert[];
  /** RCB alerts in force without a recognised area. */
  unplaced: Alert[];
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

/** Current: in force or announced for an hour that has come; a voivode's message counts while it is valid. */
export type When = 'current' | 'next' | 'past';

/** One announcement on the map and the list. */
export interface SirenEvent {
  id: string;
  when: When;
  /** `end`: a call-off, listed but never drawn. */
  mark: Mark | 'end';
  /** Counties named by RCB. */
  counties: string[];
  /** Voivodeships of a voivode's message. */
  regions: string[];
  /** The start for what is ahead, the end for what has passed. */
  at: string;
  alert?: Alert;
  message?: SirenMessage;
  /** Voivodes' messages about the very exercise of `alert`. */
  also?: SirenMessage[];
}

const WHEN: When[] = ['current', 'next', 'past'];
const ORDER: (Mark | 'end')[] = ['threat', 'read', 'watch', 'drill', 'end'];
const KIND_MARK: Record<SirenKind, Mark | 'end'> = { threat: 'threat', drill: 'drill', end: 'end', siren: 'read', unclear: 'read' };

/** Everything known about sirens, past and ahead, for the whole country. */
export function sirenEvents(snap: Snapshot, history: HistoryFile | null, rso: SirenFile | null, now: Date): SirenEvent[] {
  const t = now.getTime();
  const out: SirenEvent[] = [];
  // The snapshot knows the present; the history adds only what it has forgotten.
  const listed = new Set(snap.alerts.map((a) => a.key));
  for (const a of [...snap.alerts, ...(history?.alerts ?? []).filter((x) => !listed.has(x.key))]) {
    const inForce = listed.has(a.key) && a.state === 'active';
    // An alert of unknown area may be about this place, whatever its subject.
    const unplaced = a.source === RCB && inForce && !a.exercise && !a.areas.some(isCounty);
    if ((!aboutSirens(a) && !unplaced) || saidByMessage(a, rso)) continue;
    const when: When = inForce ? 'current' : listed.has(a.key) && a.state === 'upcoming' ? 'next' : 'past';
    const region = unplaced ? voivodeshipInText(a) : null;
    const mark = a.exercise ? 'drill' : unplaced ? 'read' : isAirThreat(a) ? 'threat' : 'watch';
    const closed = a.state === 'cancelled' || a.state === 'withdrawn';
    const last = a.history?.at(-1);
    const end = closed ? (last?.observed_at ?? last?.time) : a.valid_until;
    out.push({ id: a.key, when, mark, counties: a.areas.filter(isCounty), regions: region ? [region] : [], at: when === 'past' ? (end ?? a.issued_at) : startOf(a), alert: a });
  }
  const messages = rso?.messages ?? [];
  const threatened = threatenedVoivodeships(messages.filter((m) => isValid(m, t)), t);
  for (const m of messages) {
    if (out.some((e) => e.alert && isCopy(m, e.alert))) continue;
    // RCB names the county and the hours, so its entry stays and takes the message in.
    const same = out.find((e) => e.alert && sameDrill(m, e.alert));
    if (same) {
      (same.also ??= []).push(m);
      continue;
    }
    const all = m.voivodeships.length ? m.voivodeships : VOIVODESHIPS;
    let when: When = !isValid(m, t) ? 'past' : Date.parse(m.from) > t ? 'next' : 'current';
    // Called off in some voivodeships it stays in the others; called off everywhere it is over.
    const regions = m.kind === 'threat' && when === 'current' ? all.filter((v) => threatened.has(v)) : all;
    if (!regions.length) when = 'past';
    out.push({ id: `rso/${m.id}`, when, mark: KIND_MARK[m.kind], counties: [], regions: regions.length ? regions : all, at: when === 'past' ? (m.gone_at ?? m.to) : m.from, message: m });
  }
  return out.sort(
    (x, y) =>
      WHEN.indexOf(x.when) - WHEN.indexOf(y.when) ||
      (x.when === 'current' ? ORDER.indexOf(x.mark) - ORDER.indexOf(y.mark) : 0) ||
      (x.when === 'past' ? Date.parse(y.at) - Date.parse(x.at) : Date.parse(x.at) - Date.parse(y.at)),
  );
}

/** Of a county: its own, its voivodeship's, and those of unknown area. */
export const isAbout = (e: SirenEvent, code: string | null) =>
  !code || e.counties.includes(code) || e.regions.includes(code.slice(0, 2)) || (!e.counties.length && !e.regions.length);

/** A threat wins over the rest. */
export function marksOf(events: SirenEvent[]): SirensMapModel {
  const counties = new Map<string, Mark>();
  const regions = new Map<string, Mark>();
  // The later call wins.
  for (const mark of ['watch', 'drill', 'read', 'threat'] as const) {
    for (const e of events.filter((x) => x.mark === mark)) {
      e.counties.forEach((c) => counties.set(c, mark));
      e.regions.forEach((v) => regions.set(v, mark));
    }
  }
  return { counties, regions };
}

/**
 * What to say first. A threat always goes before an exercise, a message we
 * could not place or classify is named, and "nothing found" needs both sources
 * to have been read lately.
 */
export function sirensModel(
  snap: Snapshot,
  rso: SirenFile | null,
  code: string | null,
  now: Date,
): SirensModel {
  const t = now.getTime();
  const rcb = snap.alerts.filter((a) => a.source === RCB && !saidByMessage(a, rso));
  const here = (a: Alert) => !code || a.areas.includes(code);
  const inForce = rcb.filter((a) => a.state === 'active' && !a.exercise);
  const unplaced = inForce.filter((a) => !a.areas.some(isCounty) && mayReach(a, code));
  const threats = inForce.filter((a) => here(a) && isAirThreat(a));
  const watches = inForce.filter((a) => here(a) && isAirWatch(a));
  const drills = rcb
    .filter((a) => a.exercise && here(a) && (a.state === 'active' || a.state === 'upcoming'))
    .sort((x, y) => startOf(x).localeCompare(startOf(y)));

  // An exercise RCB places in another county, or one already over, is no announcement for here.
  const elsewhere = (m: SirenMessage) => rcb.some((a) => isCopy(m, a) || (sameDrill(m, a) && (!here(a) || a.state === 'expired')));
  const regional = (rso?.messages ?? []).filter((m) => (!code || covers(m, code.slice(0, 2))) && isValid(m, t) && !elsewhere(m));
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

  return {
    verdict,
    threats: threats.length ? threats : watches,
    drills,
    unplaced,
    rcbCurrent,
    rsoCurrent,
  };
}

/** "Dziś", "Jutro" or null for a later day. */
export function dayWord(iso: string, now: Date): string | null {
  if (dayKey(iso) === dayKey(now)) return 'Dziś';
  return dayKey(iso) === dayKey(new Date(now.getTime() + 86_400_000)) ? 'Jutro' : null;
}
