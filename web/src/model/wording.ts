// What the page says about an alert, its versions and its source.

import { errorText } from './errors';
import { isCounty, type FilterGap } from './alerts';
import { CATEGORY_SHORT } from './categories';
import { airWord, alertsWord, formatDateTime, formatDay, formatTime, plural } from './format';
import type { Alert, Change, FieldChange, HistoryEntry, Measurement, Source, SourceStatus } from '../types';

/** A longer list folds: 80 counties would push the dates and the level off the screen. */
export const MANY_AREAS = 12;

/** "doba 20 grudnia 2026" or "20 lipca 15:00, 1 godz."; `short` leaves the year out. */
export function measuredText(m: Measurement, short = false): string {
  if (m.hours === 24) return `doba ${short ? formatDay(m.from).replace(/ \d{4}$/, '') : formatDay(m.from)}`;
  return `${formatDateTime(m.from)}${m.hours ? `, ${m.hours} godz.` : ''}`;
}

export function stateLabel(a: Alert): string {
  // A past measurement is never "in force", and its display end is our rule.
  if (a.measurement && a.state === 'active') return 'Najnowsze powiadomienie';
  if (a.measurement && a.state === 'expired') return 'Wcześniejsze powiadomienie';
  if (a.measurement && a.state === 'withdrawn') return 'Zniknęło z listy wydawcy';
  if (a.state === 'upcoming') return `Zacznie obowiązywać ${a.valid_from ? formatDateTime(a.valid_from) : ''}`.trim();
  return {
    active: 'Obowiązuje',
    cancelled: 'Odwołane przez wydawcę',
    expired: 'Termin minął',
    withdrawn: 'Zniknęło z listy wydawcy przed końcem terminu',
  }[a.state];
}

/** "stopień 1 → 3", "koniec 21 grudnia 18:00 → 22 grudnia 06:00". */
function fieldChangeText({ field, from, to }: FieldChange): string {
  const pair = (name: string, show: (v: string) => string) => {
    const side = (v: string | null) => (v === null ? 'nie podano' : show(v));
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
      return pair('koniec', formatDateTime);
    case 'value':
      return pair('stężenie w µg/m³', (v) => Number(v).toLocaleString('pl-PL'));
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
  const seen = !!previous && !!h.observed_at && h.time === previous.time;
  return { at: seen ? h.observed_at! : h.time, seen };
}

/** One line per revision, in words. `names` turns TERYT codes into names. */
export function describeRevision(h: HistoryEntry, names: (code: string) => string, first: boolean): string {
  if (first || !h.change) return `Wydano dla: ${h.areas.length > MANY_AREAS && h.areas.every(isCounty) ? `${h.areas.length} ${plural(h.areas.length, 'powiatu', 'powiatów', 'powiatów')}` : h.areas.map(names).join(', ')}`;
  const c: Change = h.change;
  if (h.status === 'cancelled') return 'Odwołano';
  if (h.status === 'withdrawn') return 'Zniknęło z listy wydawcy (bez odwołania)';
  const parts: string[] = [];
  if (c.status_from === 'withdrawn') parts.push('ponownie na liście wydawcy');
  if (c.added.length) parts.push(`dodano ${c.added.map(names).join(', ')}`);
  if (c.removed.length) parts.push(`usunięto ${c.removed.map(names).join(', ')}`);
  if (c.notes_changed) parts.push('zmieniono opis zlewni');
  for (const f of c.fields ?? []) parts.push(fieldChangeText(f));
  if (c.text_changed) parts.push('zmieniono treść');
  const s = parts.join('; ');
  return s ? s[0].toUpperCase() + s.slice(1) : 'Aktualizacja bez zmian zakresu';
}

export function validityText(a: Alert): { from: string; until: string; missingEnd: boolean } {
  const from = formatDateTime(a.valid_from ?? a.history[0]?.time ?? a.issued_at);
  // IMGW hydro writes 9999-12-31 for a warning in force until withdrawn.
  if (!a.valid_until && a.source === 'imgw-hydro') return { from, until: 'Do odwołania', missingEnd: false };
  if (!a.valid_until) return { from, until: 'Wydawca nie podał terminu końca', missingEnd: true };
  return { from, until: formatDateTime(a.valid_until), missingEnd: false };
}

export function sourceHealthText(s: SourceStatus, src: Source, now: Date = new Date()): string {
  if (s.state === 'never') {
    return `${src.name}: brak danych, ${s.last_error ? `żaden odczyt się nie udał (${errorText(s.last_error)})` : 'źródło jeszcze nie odpowiedziało'}`;
  }
  // A time alone would be read as today; after midnight it needs its day.
  const sameDay = formatDay(s.last_success!) === formatDay(now.toISOString());
  const when = sameDay ? formatTime(s.last_success!) : formatDateTime(s.last_success!);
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
