// Pure view logic: search, filtering, wording. Alert state comes from Rust;
// the only rule repeated here is ageing the latest snapshot by the clock
// (`atNow`), which mirrors importer/src/snapshot.rs.

import { errorText } from './model/errors';
import type { Alert, AlertState, AreaInfo, Change, FieldChange, HistoryEntry, Measurement, Snapshot, Source, SourceStatus } from './types';

export const CATEGORY_LABEL: Record<string, string> = {
  meteo: 'Meteo',
  rcb: 'Komunikat RCB',
  hydro: 'Hydro',
  air: 'Jakość powietrza',
};

/** Short form after a number: "1 alert RCB", "2 alerty meteo". */
export const CATEGORY_SHORT: Record<string, string> = {
  meteo: 'meteo',
  rcb: 'RCB',
  hydro: 'hydro',
};

/** Categories planned in the README, shown as filters even without a source. */
export const KNOWN_CATEGORIES = ['meteo', 'rcb', 'hydro', 'air'];

const TZ = 'Europe/Warsaw';

export function normalize(s: string): string {
  return s
    .toLowerCase()
    .replace(/ł/g, 'l')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Display name: cities stay bare ("Tarnów"), counties keep "powiat". */
export function areaName(a: Pick<AreaInfo, 'label' | 'kind'>): string {
  return a.label;
}

export function areaKindLabel(a: Pick<AreaInfo, 'kind'>): string {
  return a.kind === 'city' ? 'miasto na prawach powiatu' : 'powiat';
}

/**
 * Local search over county and city names. Ranks: name starts with the query,
 * then a word in the name starts with it, then substring; cities first on ties
 * ("Tarnów" before "powiat tarnowski").
 */
export function searchAreas(areas: AreaInfo[], query: string, limit = 8): AreaInfo[] {
  const q = normalize(query).replace(/^powiat\s*/, '');
  if (q.length < 2) return [];
  const scored: { a: AreaInfo; score: number }[] = [];
  for (const a of areas) {
    const n = normalize(a.label).replace(/^powiat /, '');
    let score = -1;
    if (n === q) score = 0;
    else if (n.startsWith(q)) score = 1;
    else if (n.split(/[\s-]/).some((w) => w.startsWith(q))) score = 2;
    else if (n.includes(q)) score = 3;
    if (/^\d{4}$/.test(q) && a.teryt === q) score = 0;
    if (score >= 0) scored.push({ a, score: score * 2 + (a.kind === 'city' ? 0 : 1) });
  }
  scored.sort((x, y) => x.score - y.score || x.a.label.localeCompare(y.a.label, 'pl'));
  return scored.slice(0, limit).map((s) => s.a);
}

/** A longer list folds: 80 counties would push the dates and the level off the screen. */
export const MANY_AREAS = 12;

/** A county (4 digits) rather than a voivodeship (2 digits). */
export const isCounty = (code: string) => code.length === 4;

/**
 * Sources that give voivodeships and river basins, never counties (mirrors
 * VOIVODESHIP_SOURCES in importer/src/areas.rs). Their warnings are listed
 * apart and never colour the map, whatever their areas resolve to.
 */
export const REGIONAL_SOURCES: ReadonlySet<string> = new Set(['imgw-hydro']);
export const isRegionalAlert = (a: Pick<Alert, 'source'>) => REGIONAL_SOURCES.has(a.source);

/**
 * A measurement at one station (GIOŚ). It is listed apart and marked at the
 * station: it neither colours the county nor counts as an alert in force there.
 */
export const isStationAlert = (a: Pick<Alert, 'measurement'>) => !!a.measurement;

export interface AreaCard {
  alert: Alert;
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

/**
 * Alerts for one county (or the whole country when `teryt` is null), filtered
 * by category. Active ones first, then cancelled or expired.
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
        const isRegional = regional || isRegionalAlert(alert);
        return [{ alert, coversNow: aa.covers_now, history, ...(isRegional ? { regional: true } : {}), ...(isStationAlert(alert) ? { station: true } : {}) }];
      });
    cards = [...forArea(teryt, false), ...(isCounty(teryt) ? forArea(teryt.slice(0, 2), true) : [])];
  } else {
    cards = snap.alerts.map((alert) => ({
      alert,
      coversNow: alert.state === 'active',
      history: alert.history,
      ...(isRegionalAlert(alert) ? { regional: true } : {}),
      ...(isStationAlert(alert) ? { station: true } : {}),
    }));
  }
  return cards
    .filter((c) => categories.has(cat(c.alert)))
    .sort(
      (x, y) =>
        // Past measurements last: they must not push warnings in force away.
        Number(!!x.station) - Number(!!y.station) ||
        Number(!!x.regional) - Number(!!y.regional) ||
        Number(y.coversNow) - Number(x.coversNow) ||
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
): Map<string, { count: number; categories: string[]; staleOnly: boolean }> {
  const out = new Map<string, { count: number; categories: string[]; staleOnly: boolean }>();
  const byKey = new Map(snap.alerts.map((a) => [a.key, a]));
  const stale = new Set(snap.sources.filter((s) => s.state !== 'current').map((s) => s.id));
  for (const [teryt, list] of Object.entries(snap.by_area)) {
    // A voivodeship-wide warning does not colour every county in it.
    if (!isCounty(teryt)) continue;
    const now = list
      .filter((aa) => aa.covers_now)
      .map((aa) => byKey.get(aa.key)!)
      .filter((a) => !isRegionalAlert(a) && !isStationAlert(a))
      .filter((a) => categories.has(sources.find((s) => s.id === a.source)?.category ?? ''));
    if (!now.length) continue;
    const cats = [...new Set(now.map((a) => sources.find((s) => s.id === a.source)!.category))].sort(
      (a, b) => KNOWN_CATEGORIES.indexOf(a) - KNOWN_CATEGORIES.indexOf(b),
    );
    out.set(teryt, { count: now.length, categories: cats, staleOnly: now.every((a) => stale.has(a.source)) });
  }
  return out;
}

/**
 * Regional alerts (hydro) in force, per voivodeship. The map marks the
 * voivodeship as a whole; it says nothing about any one county in it.
 */
export function regionalCoverage(snap: Snapshot, sources: Source[], categories: Set<string>): Map<string, { count: number; stale: boolean }> {
  const out = new Map<string, { count: number; stale: boolean }>();
  const byKey = new Map(snap.alerts.map((a) => [a.key, a]));
  for (const [code, list] of Object.entries(snap.by_area)) {
    if (isCounty(code)) continue;
    const now = list
      .filter((aa) => aa.covers_now)
      .map((aa) => byKey.get(aa.key)!)
      .filter((a) => isRegionalAlert(a) && categories.has(sources.find((s) => s.id === a.source)?.category ?? ''));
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
export function stationPins(snap: Snapshot, sources: Source[], categories: Set<string>): StationPin[] {
  const out = new Map<number, StationPin & { codes: Set<string> }>();
  for (const a of snap.alerts) {
    const m = a.measurement;
    if (!m || m.lat === null || m.lon === null || a.state !== 'active') continue;
    if (!categories.has(sources.find((s) => s.id === a.source)?.category ?? '')) continue;
    const stale = snap.sources.find((s) => s.id === a.source)?.state !== 'current';
    const pin = out.get(m.station_id) ?? { id: m.station_id, lat: m.lat, lon: m.lon, label: '', stale, alarm: false, codes: new Set<string>() };
    pin.alarm ||= isAlarmLevel(m);
    pin.codes.add(m.pollutant);
    out.set(m.station_id, pin);
  }
  return [...out.values()].map(({ codes, ...pin }) => ({ ...pin, label: [...codes].sort().join(', ') }));
}

/** "doba 20 grudnia 2026" or "20 lipca 15:00, 1 godz."; `short` leaves the year out. */
export function measuredText(m: Measurement, short = false): string {
  if (m.hours === 24) return `doba ${short ? formatDay(m.from).replace(/ \d{4}$/, '') : formatDay(m.from)}`;
  return `${formatDateTime(m.from)}${m.hours ? `, ${m.hours} godz.` : ''}`;
}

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

export function formatDateTime(iso: string): string {
  return new Intl.DateTimeFormat('pl-PL', {
    timeZone: TZ,
    day: 'numeric',
    month: 'long',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(iso));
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
    (c) => scope === 'all' || (!c.regional && !c.station),
  );
  const byCat = new Map<string, { count: number; inForce: number }>();
  for (const c of everything) {
    const cat = sources.find((s) => s.id === c.alert.source)?.category ?? '';
    if (categories.has(cat)) continue;
    const e = byCat.get(cat) ?? { count: 0, inForce: 0 };
    e.count += 1;
    if (c.coversNow && !c.station) e.inForce += 1;
    byCat.set(cat, e);
  }
  const hidden = [...byCat].map(([category, e]) => ({ category, ...e }));
  return {
    hidden,
    total: hidden.reduce((n, h) => n + h.count, 0),
    inForce: hidden.reduce((n, h) => n + h.inForce, 0),
  };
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

/** "Meteo", "Meteo i Hydro" — the categories the filter lets through. */
export function filterName(categories: Set<string>): string {
  const names = KNOWN_CATEGORIES.filter((c) => categories.has(c)).map((c) => CATEGORY_LABEL[c]);
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} i ${names.at(-1)}` : (names[0] ?? '');
}

/** How long ago, in words: "przed chwilą", "5 min temu", "2 godz. 5 min temu". */
export function agoText(iso: string, now: Date): string {
  const min = Math.floor((now.getTime() - Date.parse(iso)) / 60_000);
  if (min < 1) return 'przed chwilą';
  if (min < 60) return `${min} min temu`;
  const h = Math.floor(min / 60);
  return min % 60 ? `${h} godz. ${min % 60} min temu` : `${h} godz. temu`;
}

/** Same rule as `alert_state` in importer/src/snapshot.rs. */
function stateAt(a: Alert, now: number): AlertState {
  if (a.state === 'cancelled' || a.state === 'withdrawn') return a.state;
  if (a.valid_until && Date.parse(a.valid_until) <= now) return 'expired';
  if (a.valid_from && Date.parse(a.valid_from) > now) return 'upcoming';
  return 'active';
}

/**
 * The latest snapshot as it stands at `now`, for a page left open. The data
 * file is computed at the last check; later, a warning past its end is no
 * longer in force, a planned one starts, and a source with no successful
 * check within `stale_after_minutes` is stale even if the page could not
 * fetch anything new. Earlier moments picked on the clock are never aged.
 */
export function atNow(snap: Snapshot, sources: Source[], now: Date): Snapshot {
  const t = now.getTime();
  if (t <= Date.parse(snap.at)) return snap;
  const alerts = snap.alerts.map((a) => {
    const state = stateAt(a, t);
    return state === a.state ? a : { ...a, state };
  });
  const byKey = new Map(alerts.map((a) => [a.key, a]));
  const by_area: Snapshot['by_area'] = {};
  for (const [code, list] of Object.entries(snap.by_area)) {
    by_area[code] = list.map((aa) => {
      const a = byKey.get(aa.key);
      const covers_now = !!a && a.state === 'active' && a.areas.includes(code);
      return covers_now === aa.covers_now ? aa : { ...aa, covers_now };
    });
  }
  const statuses = snap.sources.map((st) => {
    const src = sources.find((x) => x.id === st.id);
    let state = st.state;
    if (st.last_success && src) {
      state = t - Date.parse(st.last_success) > src.stale_after_minutes * 60_000 ? 'stale' : 'current';
    }
    const alert_count = alerts.filter((a) => a.source === st.id && a.state === 'active').length;
    return { ...st, state, alert_count };
  });
  return { ...snap, alerts, by_area, sources: statuses };
}

export type DiffPart = { op: 'same' | 'add' | 'del'; text: string };

/**
 * Word-level difference between two versions of an alert's text, so a
 * changed message shows what the issuer added and removed. Deterministic, no
 * interpretation: joining the "same" and "add" parts gives the new text.
 * Very long texts fall back to "all removed, all added".
 */
export function wordDiff(before: string, after: string): DiffPart[] {
  const a = before.split(/(\s+)/).filter(Boolean);
  const b = after.split(/(\s+)/).filter(Boolean);
  if (a.length * b.length > 1_000_000) return [{ op: 'del', text: before }, { op: 'add', text: after }];
  // Longest common subsequence, filled from the end.
  const w = b.length + 1;
  const lcs = new Uint32Array((a.length + 1) * w);
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      lcs[i * w + j] = a[i] === b[j] ? lcs[(i + 1) * w + j + 1] + 1 : Math.max(lcs[(i + 1) * w + j], lcs[i * w + j + 1]);
  const out: DiffPart[] = [];
  const push = (op: DiffPart['op'], text: string) => {
    const last = out.at(-1);
    if (last && last.op === op) last.text += text;
    else out.push({ op, text });
  };
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) push('same', a[i++]), j++;
    else if (j < b.length && (i === a.length || lcs[i * w + j + 1] >= lcs[(i + 1) * w + j])) push('add', b[j++]);
    else push('del', a[i++]);
  }
  return out;
}
