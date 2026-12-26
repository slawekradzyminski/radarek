// The two short lines under an alert's title: where and until when. Fixed
// rules over the issuer's fields; the issuer's own text is always one tap away.

import { isCounty, scopeOf } from './alerts';
import { formatDateTime, formatDay, formatTime, plural } from './format';
import { cancelledAt, isOpenEnded, measuredText, stateLabel } from './wording';
import type { Alert, Source } from '../types';

/** More names than this are counted instead. */
const NAMED = 3;

/** "dziś, 18:00", "jutra, 10:00", "24 grudnia 06:00": after "do" or "od". */
export function relativeTime(iso: string, now: Date): string {
  const day = formatDay(iso);
  if (day === formatDay(now.toISOString())) return `dziś, ${formatTime(iso)}`;
  const tomorrow = new Date(now.getTime() + 86_400_000);
  if (day === formatDay(tomorrow.toISOString())) return `jutra, ${formatTime(iso)}`;
  return formatDateTime(iso);
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** "w województwie lubelskim", "w 4 województwach"; `codes` are of voivodeships. Two are named only on request. */
export function inVoivodeships(codes: Iterable<string>, nameOf: (code: string) => string, nameTwo = false): string {
  const all = [...new Set(codes)];
  const two = all.map((c) => nameOf(c).replace(/^województwo /, '')).sort((x, y) => x.localeCompare(y, 'pl'));
  if (nameTwo && two.length === 2 && two.every((n) => n.endsWith('ie'))) return `w województwach ${two.map((n) => `${n.slice(0, -1)}m`).join(' i ')}`;
  if (all.length !== 1) return `w ${all.length} województwach`;
  const name = nameOf(all[0]).replace(/^województwo /, '');
  return name.endsWith('ie') ? `w województwie ${name.slice(0, -1)}m` : 'w 1 województwie';
}

/**
 * The river basin of a hydro warning. IMGW repeats the voivodeship and the
 * title around it: "pomorskie, Wda od Czarnej Wody, susza hydrologiczna".
 */
export function basinOf(a: Alert, nameOf: (code: string) => string): string | null {
  const title = (a.title ?? '').toLowerCase();
  const basins = Object.entries(a.area_notes ?? {}).map(([code, note]) => {
    const voivodeship = nameOf(code).replace(/^województwo /, '').toLowerCase();
    const parts = note.split(',').map((x) => x.trim());
    if (parts[0]?.toLowerCase() === voivodeship) parts.shift();
    if (title && parts.at(-1)?.toLowerCase() === title) parts.pop();
    return parts.join(', ');
  });
  const names = [...new Set(basins.filter(Boolean))];
  return names.length ? cap(names.join('; ')) : null;
}

export function placeText(a: Alert, nameOf: (code: string) => string, nameTwo = false): string {
  if (a.measurement) return a.measurement.station ?? `stacja nr ${a.measurement.station_id}`;
  if (!a.areas.length) return 'Obszar podany w treści komunikatu';
  if (!a.areas.every(isCounty)) return a.areas.map((x) => nameOf(x).replace(/^województwo /, '')).sort((x, y) => x.localeCompare(y, 'pl')).join(', ');
  const n = a.areas.length;
  if (n <= NAMED) return a.areas.map(nameOf).join(', ');
  return `${n} ${plural(n, 'powiat', 'powiaty', 'powiatów')} ${inVoivodeships(a.areas.map((x) => x.slice(0, 2)), nameOf, nameTwo)}`;
}

/** "dziś", else "26 grudnia". */
const dayWord = (iso: string, now: Date) => (formatDay(iso) === formatDay(now.toISOString()) ? 'dziś' : formatDay(iso).replace(/ \d{4}$/, ''));

/** "Trwało dziś od 19:23 do 20:04": a cancelled alert is over, whatever end it had. */
function cancelledText(a: Alert, now: Date): string | null {
  const end = cancelledAt(a);
  if (!end) return null;
  const day = dayWord(end.at, now);
  if (end.seen) return `Odwołanie zauważyliśmy ${day} o ${formatTime(end.at)}`;
  const first = a.history[0];
  const from = a.valid_from ?? (first.date_only ? null : first.time);
  // Cancelled before it began, or no hour of the start: only the end is known.
  if (!from || from >= end.at) return `Odwołano ${day} o ${formatTime(end.at)}`;
  const start = dayWord(from, now);
  return start === day ? `Trwało ${day} od ${formatTime(from)} do ${formatTime(end.at)}` : `Trwało od ${start}, ${formatTime(from)} do ${day}, ${formatTime(end.at)}`;
}

/** Of several cancelled alerts: their common hours, or when the last of them ended. */
export function lastCancelledText(alerts: Alert[], now: Date): string {
  const texts = new Set(alerts.map((a) => cancelledText(a, now)));
  const [only] = texts;
  if (texts.size === 1 && only) return only;
  const last = alerts.flatMap((a) => cancelledAt(a) ?? []).sort((x, y) => x.at.localeCompare(y.at)).at(-1);
  return last ? `Ostatnie odwołanie${last.seen ? ' zauważyliśmy' : ''} ${dayWord(last.at, now)} o ${formatTime(last.at)}` : 'Różne godziny';
}

/** "Odwołano: zagrożenie atakiem z powietrza": that it is over comes before what it was. */
export function titleText(a: Alert): string {
  const title = a.title ?? `Komunikat ${a.event}`;
  if (a.state !== 'cancelled') return title;
  // A name in capitals keeps them.
  return `Odwołano: ${/^\p{Lu}\p{Ll}/u.test(title) ? title.charAt(0).toLowerCase() + title.slice(1) : title}`;
}

export function timeText(a: Alert, src: Source, now: Date): string {
  if (a.measurement) {
    const { value, pollutant } = a.measurement;
    return `${value === null ? pollutant : `${pollutant} ${value.toLocaleString('pl-PL')} µg/m³`}, ${measuredText(a.measurement, true)}`;
  }
  const over = cancelledText(a, now);
  if (over) return over;
  const end = a.valid_until && !a.end_assumed ? `do ${relativeTime(a.valid_until, now)}` : isOpenEnded(src) ? 'do odwołania' : 'wydawca nie podał końca';
  // Without an end, the start is what tells how fresh it is.
  const start = a.valid_from && (a.state === 'upcoming' || a.end_assumed) ? `od ${relativeTime(a.valid_from, now)}${a.end_assumed ? ', ' : ' '}` : '';
  // A hydrological drought has the level "-1", which is a code and not a degree.
  const level = a.level && Number(a.level) > 0 && scopeOf(src) !== 'station' ? ` · stopień ${a.level}` : '';
  return cap(`${start}${end}${level}`);
}

/** What needs saying beside the title; an alert simply in force needs nothing. */
export function badgeText(a: Alert, coversNow: boolean): string | null {
  if (a.state === 'active' && !a.measurement && !a.exercise) return coversNow ? null : 'Nie obejmuje już obszaru';
  if (a.measurement && a.state === 'active') return null;
  // The title says it.
  if (a.state === 'cancelled') return null;
  if (a.state === 'upcoming') return a.exercise ? 'Ćwiczenia' : 'Zapowiedź';
  return stateLabel(a);
}
