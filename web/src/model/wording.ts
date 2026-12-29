// What the page says about an alert, its versions and its source.

import { errorText } from './errors';
import { isCounty, scopeOf, type FilterGap } from './alerts';
import { CATEGORY_SHORT } from './categories';
import { airWord, alertsWord, formatDateTime, formatDay, formatTime, isMidnight, plural } from './format';
import type { Alert, Change, FieldChange, HistoryEntry, Measurement, Source, SourceStatus } from '../types';

/** A longer list folds: 80 counties would push the dates and the level off the screen. */
export const MANY_AREAS = 12;

/** "doba 20 grudnia 2026" or "20 lipca 15:00, 1 godz."; `short` leaves the year out. */
export function measuredText(m: Measurement, short = false): string {
  // 24 hours from another hour are not a calendar day.
  if (m.hours === 24 && isMidnight(m.from)) return `doba ${short ? formatDay(m.from).replace(/ \d{4}$/, '') : formatDay(m.from)}`;
  return `${formatDateTime(m.from)}${m.hours ? `, ${m.hours} godz.` : ''}`;
}

export function stateLabel(a: Alert): string {
  if (a.exercise && a.state === 'active') return 'Ćwiczenia, nie alarm';
  if (a.exercise && a.state === 'upcoming') return `Ćwiczenia od ${a.valid_from ? formatDateTime(a.valid_from) : ''}`.trim();
  if (a.exercise && a.state === 'expired') return 'Ćwiczenia zakończone';
  // A past measurement is never "in force", and its display end is our rule.
  if (a.measurement && a.state === 'active') return 'Najnowsze powiadomienie';
  if (a.measurement && a.state === 'expired') return 'Wcześniejsze powiadomienie';
  if (a.measurement && a.state === 'withdrawn') return 'Wydawca już tego nie podaje';
  if (a.state === 'upcoming') return `Zacznie obowiązywać ${a.valid_from ? formatDateTime(a.valid_from) : ''}`.trim();
  return {
    active: 'Obowiązuje',
    cancelled: 'Odwołane przez wydawcę',
    expired: 'Termin minął',
    withdrawn: 'Wydawca już tego nie podaje',
  }[a.state];
}

/** "stopień 1 → 3", "koniec 21 grudnia 18:00 → 22 grudnia 06:00". */
function fieldChangeText({ field, from, to }: FieldChange, openEnded: boolean): string {
  const pair = (name: string, show: (v: string) => string, missing = 'nie podano') => {
    const side = (v: string | null) => (v === null ? missing : show(v));
    return `${name} ${side(from)} → ${side(to)}`;
  };
  switch (field) {
    case 'level':
      return pair('stopień', (v) => v);
    case 'probability':
      return pair('prawdopodobieństwo', (v) => `${v}%`);
    case 'valid_from':
      return pair('początek', formatDateTime);
    case 'valid_until':
      return pair('koniec', formatDateTime, openEnded ? 'do odwołania' : undefined);
    case 'value':
      return pair('stężenie w µg/m³', (v) => Number(v).toLocaleString('pl-PL'));
    case 'hours':
      return pair('czas pomiaru', (v) => `${v} godz.`);
    case 'title':
      return pair('nazwa', (v) => `„${v}”`);
    case 'comment':
      return 'zmieniono komentarz';
    case 'issued_by':
      return 'zmieniono biuro wydające';
  }
}

/**
 * When a version came. Issuers often change a warning without a new
 * publication time; then the only known moment is our check that saw it.
 */
export function revisionMoment(h: HistoryEntry, previous: HistoryEntry | undefined): { at: string; seen: boolean } {
  // Also when it came back to the list, or left it: neither has a time of the issuer.
  const seen = !!previous && !!h.observed_at && (h.status === 'withdrawn' || h.time <= previous.time);
  return { at: seen ? h.observed_at! : h.time, seen };
}

/**
 * When the issuer cancelled it: the first cancelled version after the last one
 * in force. `seen`: the hour is our check's, as the issuer gave none.
 */
export function cancelledAt(a: Alert): { at: string; seen: boolean } | null {
  if (a.state !== 'cancelled') return null;
  const i = a.history.findLastIndex((h) => h.status !== 'cancelled') + 1;
  const h = a.history[i];
  if (!h) return null;
  if (h.date_only && h.observed_at) return { at: h.observed_at, seen: true };
  return revisionMoment(h, a.history[i - 1]);
}

/** What the alert said before it was cancelled. */
export const textBefore = (a: Alert) => (a.state === 'cancelled' ? a.history.findLast((h) => h.status !== 'cancelled' && h.status !== 'withdrawn')?.text : undefined);

/** One line per revision, in words. `names` turns TERYT codes into names. */
export function describeRevision(h: HistoryEntry, names: (code: string) => string, first: boolean, openEnded = false): string {
  if (first || !h.change) return `Wydano dla: ${h.areas.length > MANY_AREAS && h.areas.every(isCounty) ? `${h.areas.length} ${plural(h.areas.length, 'powiatu', 'powiatów', 'powiatów')}` : h.areas.map(names).join(', ')}`;
  const c: Change = h.change;
  if (h.status === 'cancelled') return 'Odwołano';
  if (h.status === 'withdrawn') return 'Wydawca już tego nie podaje, ale nie ogłosił odwołania';
  const parts: string[] = [];
  if (c.status_from === 'withdrawn') parts.push('ponownie na liście wydawcy');
  if (c.added.length) parts.push(`dodano ${c.added.map(names).join(', ')}`);
  if (c.removed.length) parts.push(`usunięto ${c.removed.map(names).join(', ')}`);
  if (c.notes_changed) parts.push('zmieniono opis zlewni');
  for (const f of c.fields ?? []) parts.push(fieldChangeText(f, openEnded));
  if (c.text_changed) parts.push('zmieniono treść');
  const s = parts.join('; ');
  return s ? s[0].toUpperCase() + s.slice(1) : 'Aktualizacja bez zmian zakresu';
}

/** IMGW hydro writes 9999-12-31 for a warning in force until withdrawn: no end is then an answer. */
export const isOpenEnded = (src: Source) => scopeOf(src) === 'voivodeship';

export function validityText(a: Alert, src: Source): { from: string; until: string; missingEnd: boolean } {
  const first = a.history[0];
  const from = a.valid_from ? formatDateTime(a.valid_from) : publishedText(first?.time ?? a.issued_at, first?.date_only ?? a.date_only);
  const end = cancelledAt(a);
  if (end) return { from, until: `${formatDateTime(end.at)}, ${end.seen ? 'wtedy zauważyliśmy odwołanie' : 'odwołano'}`, missingEnd: false };
  if (a.end_assumed && a.valid_until) return { from, until: `Wydawca nie podał końca. Pokazujemy do ${formatDateTime(a.valid_until)}`, missingEnd: true };
  if (!a.valid_until && isOpenEnded(src)) return { from, until: 'Do odwołania', missingEnd: false };
  if (!a.valid_until) return { from, until: 'Wydawca nie podał terminu końca', missingEnd: true };
  return { from, until: formatDateTime(a.valid_until), missingEnd: false };
}

/** The day alone when the issuer gave no hour, never a made-up midnight. */
export const publishedText = (iso: string, dateOnly?: boolean) => (dateOnly ? formatDay(iso) : formatDateTime(iso));

/** When the issuer last published it; a disappearance is our observation, not a publication. */
export function publishedAt(a: Alert): string {
  const last = a.history.findLast((h) => h.status !== 'withdrawn');
  return publishedText(last?.time ?? a.issued_at, last ? last.date_only : a.date_only);
}

/** An alert read from RSO, before RCB has written its article. */
export const fromRso = (a: Alert) => !!a.url?.startsWith('https://komunikaty.tvp.pl/');

/** The one rule for a warning dot by a source: no current data, or the newest check failed. */
export const hasProblem = (s: SourceStatus) => s.state !== 'current' || !!s.last_error;

/** GIOŚ is read every 30 minutes: over this since the last good read, two reads in a row failed. */
const AIR_ONE_FAILURE_MS = 45 * 60_000;

/**
 * Whether a failed check is worth the status line at the top. For air one
 * failure is not: the next read is half an hour away, and its notices are
 * about past days. The list of sources still tells of it.
 */
export function failingInSight(s: SourceStatus, src: Source): boolean {
  if (!s.last_error) return false;
  if (src.category !== 'air' || !s.last_check || !s.last_success) return true;
  return Date.parse(s.last_check) - Date.parse(s.last_success) > AIR_ONE_FAILURE_MS;
}

/** A time alone would be read as today; after midnight it needs its day. */
export const momentText = (iso: string, now: Date) => (formatDay(iso) === formatDay(now.toISOString()) ? formatTime(iso) : formatDateTime(iso));

export function sourceHealthText(s: SourceStatus, src: Source, now: Date = new Date()): string {
  if (s.state === 'never') {
    return `${src.name}: brak danych, ${s.last_error ? `żaden odczyt się nie udał (${errorText(s.last_error)})` : 'źródło jeszcze nie odpowiedziało'}`;
  }
  const when = momentText(s.last_success!, now);
  if (s.state === 'stale') {
    const err = s.last_error ? ` (${errorText(s.last_error)})` : '';
    return `${src.name}: brak aktualnych danych${err}, ostatni poprawny odczyt ${when}`;
  }
  // Still within the limit, but the newest attempt failed: say so at once.
  if (s.last_error) return `${src.name}: ostatni odczyt ${when}, kolejna próba nieudana (${errorText(s.last_error)})`;
  return `${src.name}: sprawdzone ${when}`;
}

/** "1 alert RCB", "2 alerty RCB i 1 alert meteo". */
export function hiddenText(gap: FilterGap): string {
  const parts = gap.hidden.map((h) =>
    h.category === 'air' ? `${h.count} ${airWord(h.count)}` : `${h.count} ${alertsWord(h.count)} ${CATEGORY_SHORT[h.category] ?? h.category}`,
  );
  const list = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} i ${parts.at(-1)}` : (parts[0] ?? '');
  if (gap.inForce && gap.inForce < gap.total) return `${list}, w tym ${gap.inForce} ${plural(gap.inForce, 'obowiązujący', 'obowiązujące', 'obowiązujących')}`;
  return list;
}
