// Polish dates, numbers and plurals. All times are Polish time.

const TZ = 'Europe/Warsaw';

export function formatTime(iso: string): string {
  return new Intl.DateTimeFormat('pl-PL', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
}

/** Calendar day in Poland, e.g. "21 grudnia 2026" (long) or "21.12.2026" (numeric). */
export function formatDay(iso: string, month: 'long' | 'numeric' = 'long'): string {
  return new Intl.DateTimeFormat('pl-PL', { timeZone: TZ, day: 'numeric', month, year: 'numeric' })
    .format(new Date(iso))
    .replace(' r.', '');
}

/** Short day for clock buttons, e.g. "21.12". */
export function formatShortDay(iso: string): string {
  return new Intl.DateTimeFormat('pl-PL', { timeZone: TZ, day: '2-digit', month: '2-digit' }).format(new Date(iso));
}

/** Whether the moments fall on more than one Polish calendar day. */
export function spansDays(times: string[]): boolean {
  return new Set(times.map((t) => formatDay(t, 'numeric'))).size > 1;
}

/** Midnight in Poland, where a daily measurement starts. */
export const isMidnight = (iso: string) => formatTime(iso) === '00:00';

export function formatDateTime(iso: string): string {
  return new Intl.DateTimeFormat('pl-PL', {
    timeZone: TZ,
    day: 'numeric',
    month: 'long',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(iso));
}

/** How long ago, in words: "przed chwilą", "5 min temu", "2 godz. 5 min temu". */
export function agoText(iso: string, now: Date): string {
  const min = Math.floor((now.getTime() - Date.parse(iso)) / 60_000);
  if (min < 1) return 'przed chwilą';
  if (min < 60) return `${min} min temu`;
  const h = Math.floor(min / 60);
  return min % 60 ? `${h} godz. ${min % 60} min temu` : `${h} godz. temu`;
}

/** Polish plural: 1 alert, 2 alerty (also 22), 5 alertów (also 12). */
export function plural(n: number, one: string, few: string, many: string): string {
  if (n === 1) return one;
  const d = n % 10;
  const t = n % 100;
  return d >= 2 && d <= 4 && (t < 12 || t > 14) ? few : many;
}

export const alertsWord = (n: number) => plural(n, 'alert', 'alerty', 'alertów');

/** "obowiązuje" / "obowiązują" agreeing with the number. */
export const appliesWord = (n: number) => plural(n, 'obowiązuje', 'obowiązują', 'obowiązuje');

export const hydroWord = (n: number) =>
  plural(n, 'ostrzeżenie hydrologiczne', 'ostrzeżenia hydrologiczne', 'ostrzeżeń hydrologicznych');

export const airWord = (n: number) => `${plural(n, 'powiadomienie', 'powiadomienia', 'powiadomień')} o jakości powietrza`;
