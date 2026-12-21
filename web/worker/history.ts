/**
 * The last two weeks of alerts, for the page's history. The adapter forgets a
 * warning 48 h after its end; here its last known form stays longer. One small
 * file: an alert already carries its versions, so checks are not stored.
 */
export const HISTORY_KEY = 'imgw/history';
export const HISTORY_DAYS = 14;

interface Entry {
  time: string;
  observed_at?: string;
}

export interface KeptAlert {
  key: string;
  state: string;
  valid_until: string | null;
  history: Entry[];
  /** The cycle that first stored it; a rollback drops what came later. */
  recorded_at: string;
}

export interface HistoryFile {
  /** Nothing is known of the days before. */
  since: string;
  days: number;
  /** Names of voivodeships; the page knows the counties. */
  areas: Record<string, { label: string }>;
  alerts: KeptAlert[];
}

export interface HistoryView {
  areas?: Record<string, { label: string }>;
  snapshots?: { alerts?: Omit<KeptAlert, 'recorded_at'>[] }[];
}

/** When an alert no longer listed stopped mattering. */
function endOf(a: KeptAlert): number {
  const last = Math.max(...a.history.map((h) => Date.parse(h.observed_at ?? h.time)));
  if (a.state === 'cancelled' || a.state === 'withdrawn' || !a.valid_until) return last;
  return Math.max(last, Date.parse(a.valid_until));
}

/** The newest view wins for every alert it lists; the others stay until too old. */
export function mergeHistory(previous: HistoryFile | null, view: HistoryView, at: string): HistoryFile {
  const kept = new Map((previous?.alerts ?? []).map((a) => [a.key, a]));
  const listed = view.snapshots?.at(-1)?.alerts ?? [];
  for (const a of listed) kept.set(a.key, { ...a, recorded_at: kept.get(a.key)?.recorded_at ?? at });
  const now = new Set(listed.map((a) => a.key));
  const cutoff = Date.parse(at) - HISTORY_DAYS * 86_400_000;
  return {
    since: previous?.since ?? at,
    days: HISTORY_DAYS,
    areas: { ...previous?.areas, ...Object.fromEntries(Object.entries(view.areas ?? {}).filter(([code]) => code.length === 2)) },
    alerts: [...kept.values()].filter((a) => now.has(a.key) || endOf(a) >= cutoff),
  };
}

/** After a rollback to the version of `at`: forget alerts first seen later, take the rest as restored. */
export function rollbackHistory(previous: HistoryFile, view: HistoryView, at: string): HistoryFile {
  return mergeHistory({ ...previous, alerts: previous.alerts.filter((a) => a.recorded_at <= at) }, view, at);
}
