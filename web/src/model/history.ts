// The history view: what happened on a day, and the map as it stood at a
// moment. Built from the last form of each alert, which carries its versions.

import { isRegionalAlert } from './alerts';
import { formatDateTime, formatDay, plural } from './format';
import { isOpenEnded, revisionMoment } from './wording';
import type { Alert, AlertState, HistoryEntry, Snapshot, Source } from '../types';

export interface HistoryFile {
  since: string;
  days: number;
  areas: Record<string, { label: string }>;
  alerts: Alert[];
}

export interface HistoryEvent {
  id: string;
  at: string;
  /** The issuer gave the day without an hour. */
  dateOnly: boolean;
  alert: Alert;
  /** Where it was in force after this change. */
  areas: string[];
  text: string;
}

/** Polish calendar day as "2026-12-21". */
export const dayKey = (at: Date | string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Warsaw' }).format(new Date(at));

/** The days of the strip, oldest first, ending today. */
export function historyDays(now: Date, days: number): string[] {
  // From noon UTC, so a change of the clocks never skips or repeats a day.
  const today = Date.parse(`${dayKey(now)}T12:00:00Z`);
  return Array.from({ length: days }, (_, i) => dayKey(new Date(today - (days - 1 - i) * 86_400_000)));
}

/** The last minute of a Polish day, or now when the day is not over. */
export function endOfDay(day: string, now: Date): string {
  if (day >= dayKey(now)) return now.toISOString();
  const noon = Date.parse(`${day}T12:00:00Z`);
  for (const offset of [1, 2]) {
    const t = new Date(noon + (12 - offset) * 3_600_000 - 60_000);
    if (dayKey(t) === day && dayKey(new Date(t.getTime() + 60_000)) !== day) return t.toISOString();
  }
  return new Date(noon).toISOString();
}

const about = (a: Alert, areas: string[], code: string | null, sources: Source[]) =>
  !code || areas.includes(code) || (isRegionalAlert(a, sources) && areas.includes(code.slice(0, 2)));

/** More areas than this are counted instead. */
const NAMED = 3;

/**
 * One change in plain words: what it means for the reader, not every field.
 * The full list of changes is on the alert's card.
 */
function eventText(a: Alert, i: number, src: Source, nameOf: (code: string) => string): string {
  const h: HistoryEntry = a.history[i];
  const until = fieldAt(a, i, 'valid_until');
  if (i === 0 || !h.change) {
    const what = a.exercise ? 'Zapowiedź treningu syren' : a.measurement ? 'Nowe powiadomienie' : src.category === 'rcb' ? 'Nowy alert' : 'Nowe ostrzeżenie';
    // An end we assumed, and that of a past measurement, are not the issuer's.
    if (a.measurement || a.end_assumed) return what;
    return until ? `${what}, do ${formatDateTime(until)}` : isOpenEnded(src) ? `${what}, do odwołania` : what;
  }
  if (h.status === 'cancelled') return 'Odwołane';
  if (h.status === 'withdrawn') return 'Wydawca już tego nie podaje, ale nie ogłosił odwołania';
  const { added, removed, status_from, fields = [] } = h.change;
  const places = (codes: string[]) => (codes.length <= NAMED ? codes.map(nameOf).join(', ') : `${codes.length} ${plural(codes.length, 'obszar', 'obszary', 'obszarów')}`);
  const out: string[] = [];
  if (status_from === 'withdrawn') out.push('Wydawca znów to podaje');
  const end = fields.find((f) => f.field === 'valid_until');
  if (end && !a.end_assumed) {
    if (!end.to) out.push(isOpenEnded(src) ? 'Przedłużone do odwołania' : 'Wydawca usunął termin końca');
    else out.push(`${end.from && Date.parse(end.to) > Date.parse(end.from) ? 'Przedłużone do' : end.from ? 'Skrócone do' : 'Koniec'} ${formatDateTime(end.to)}`);
  }
  const level = fields.find((f) => f.field === 'level');
  if (level?.from && level.to) out.push(`Stopień zmieniony z ${level.from} na ${level.to}`);
  if (added.length) out.push(`Dodano: ${places(added)}`);
  if (removed.length) out.push(`Usunięto: ${places(removed)}`);
  if (out.length) return out.join('. ');
  const start = fields.find((f) => f.field === 'valid_from');
  // A reissue often starts at its own publication: only a start still ahead is news.
  if (start?.to && Date.parse(start.to) - Date.parse(h.time) > 3_600_000) return `Zacznie się ${formatDateTime(start.to)}`;
  return a.measurement ? 'Poprawiony pomiar' : 'Zaktualizowane';
}

/** Everything issued, changed or called off up to now, newest first. A term that simply ran out is not an event: its end is in the line that set it. */
export function historyEvents(
  file: HistoryFile,
  sources: Source[],
  code: string | null,
  categories: Set<string>,
  nameOf: (code: string) => string,
  now: Date,
): HistoryEvent[] {
  const out: HistoryEvent[] = [];
  for (const a of file.alerts) {
    const src = sources.find((s) => s.id === a.source);
    if (!src || !categories.has(src.category)) continue;
    a.history.forEach((h, i) => {
      const touched = [...h.areas, ...(h.change?.removed ?? [])];
      if (!about(a, touched, code, sources)) return;
      const { at, seen } = revisionMoment(h, a.history[i - 1]);
      out.push({ id: `${a.key}/${h.revision}`, at, dateOnly: !!h.date_only && !seen, alert: a, areas: h.areas, text: eventText(a, i, src, nameOf) });
    });
  }
  return out.filter((e) => Date.parse(e.at) <= now.getTime()).sort((x, y) => y.at.localeCompare(x.at) || y.id.localeCompare(x.id));
}

export function eventsByDay(events: HistoryEvent[]): Map<string, HistoryEvent[]> {
  const out = new Map<string, HistoryEvent[]>();
  for (const e of events) {
    const day = dayKey(e.at);
    out.set(day, [...(out.get(day) ?? []), e]);
  }
  return out;
}

/** A field as it was at revision `i`: later changes say what they replaced. */
function fieldAt(a: Alert, i: number, field: 'valid_from' | 'valid_until'): string | null {
  for (const h of a.history.slice(i + 1)) {
    const f = h.change?.fields?.find((x) => x.field === field);
    if (f) return f.from;
  }
  return a[field];
}

/**
 * Alerts in force at a moment, in the shape the map already draws. `picked`
 * is the alert the reader asked about: it is drawn also before its start, and
 * the page says it was only announced (`announcedStart`).
 */
export function snapshotAt(file: HistoryFile, sources: Source[], at: string, picked?: string): Snapshot {
  const t = Date.parse(at);
  const alerts: Alert[] = [];
  const by_area: Snapshot['by_area'] = {};
  for (const a of file.alerts) {
    const i = a.history.findLastIndex((h, n) => Date.parse(revisionMoment(h, a.history[n - 1]).at) <= t);
    if (i < 0) continue;
    const h = a.history[i];
    if (h.status === 'cancelled' || h.status === 'withdrawn') continue;
    const [from, until] = [fieldAt(a, i, 'valid_from'), fieldAt(a, i, 'valid_until')];
    const state: AlertState = until && Date.parse(until) <= t ? 'expired' : from && Date.parse(from) > t ? 'upcoming' : 'active';
    if (state !== 'active' && !(state === 'upcoming' && a.key === picked)) continue;
    alerts.push({ ...a, state: 'active', areas: h.areas, revision: h.revision, valid_from: from, valid_until: until });
    for (const code of h.areas) (by_area[code] ??= []).push({ key: a.key, covers_now: true, revisions: [h.revision] });
  }
  const statuses = sources.map((s) => ({ id: s.id, state: 'current' as const, last_check: at, last_success: at, last_error: null, alert_count: alerts.filter((a) => a.source === s.id && !a.exercise).length }));
  return { at, alerts, by_area, sources: statuses };
}

/** The start of the picked alert when it lay ahead of the shown moment, otherwise null. */
export function announcedStart(snap: Snapshot, picked: string): string | null {
  const from = snap.alerts.find((a) => a.key === picked)?.valid_from;
  return from && Date.parse(from) > Date.parse(snap.at) ? from : null;
}

/** "Sobota, 19 grudnia" */
export function dayTitle(day: string): string {
  const s = new Intl.DateTimeFormat('pl-PL', { weekday: 'long', timeZone: 'Europe/Warsaw' }).format(new Date(`${day}T12:00:00Z`));
  return `${s[0].toUpperCase()}${s.slice(1)}, ${formatDay(`${day}T12:00:00Z`).replace(/ \d{4}$/, '')}`;
}
