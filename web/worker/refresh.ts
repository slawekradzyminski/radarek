/**
 * One refresh cycle, apart from the wasm and KV wiring so it can be tested.
 *
 * Keys in KV:
 *   imgw/state            adapter state (checks and versions, 48 h)
 *   imgw/view             the page's data file
 *   imgw/archive/<at>     state and view after each successful cycle, kept 48 h
 *   imgw/history          alerts of the last 14 days (worker/history.ts)
 *   imgw/hold             set by a rollback: the cron leaves the data alone
 *   rcb/read              the alerts as last read (worker/rcb.ts)
 */
import { FEEDS, type Feed, type FetchInput } from './feed';
import { HISTORY_KEY, mergeHistory, type HistoryView } from './history';

export const STATE_KEY = 'imgw/state';
export const VIEW_KEY = 'imgw/view';
export const ARCHIVE_PREFIX = 'imgw/archive/';
export const HOLD_KEY = 'imgw/hold';
export const ARCHIVE_TTL_S = 48 * 3600;

/** The part of KVNamespace a cycle uses. */
export interface Store {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, opts?: { expirationTtl?: number; metadata?: unknown }): Promise<void>;
}

export interface Applied {
  new: string[];
  updated: string[];
  unchanged: number;
  withdrawn: string[];
  rejected: string | null;
}

export interface ProcessOut {
  state?: unknown;
  view?: { snapshots?: { alerts?: { state: string }[] }[] };
  /** By source id, for the sources read in this cycle. */
  applied?: Record<string, Applied>;
  error?: string;
}

export interface Deps {
  read(feed: Feed): Promise<FetchInput>;
  process(input: unknown): Promise<ProcessOut>;
}

/** What `list` shows for an archived version without reading it. */
export interface ArchiveMeta {
  at: string;
  /** Newest moment of the archived page file, i.e. the last successful check. */
  last_success: string;
  active: number;
  new: number;
  updated: number;
  withdrawn: number;
  /** Per source read in this cycle: "ok" or its error ("http: HTTP 500"). */
  sources: Record<string, string>;
}

export type Outcome = { held: unknown } | { applied: Record<string, Applied>; archived: boolean };

/**
 * Longest time from the hold check to the last write. A rollback waits for
 * KV to show the hold everywhere (60 s) plus this, so no cycle that missed the
 * hold can still write after the restore (web/scripts/imgw-data.mjs).
 */
export const MAX_CYCLE_MS = 30_000;

export async function refresh(
  kv: Store,
  deps: Deps,
  at = new Date(),
  clock: () => number = Date.now,
  /** Out of turn, for a changed alert: without the sources that count our reads. */
  extra = false,
): Promise<Outcome> {
  const started = clock();
  const hold = await kv.get(HOLD_KEY);
  if (hold) {
    // A person rolled the data back; nothing is fetched or written until resumed.
    return { held: JSON.parse(hold) };
  }
  const [rawState, rawView] = await Promise.all([kv.get(STATE_KEY), kv.get(VIEW_KEY)]);
  // All at once; each source keeps its own status, so one failure harms no other.
  const due = FEEDS.filter((f) => (f.due ? !extra && f.due(at) : true));
  const reads = Object.fromEntries(await Promise.all(due.map(async (f) => [f.id, await deps.read(f)] as const)));
  const out = await deps.process({
    state: rawState ? JSON.parse(rawState) : null,
    reads,
    at: at.toISOString(),
    // Earlier moments on the clock keep what this file showed for them.
    previous_view: rawView ? JSON.parse(rawView) : null,
  });
  if (out.error || !out.state || !out.view || !out.applied) {
    // Nothing is written, so the last valid data file stays.
    throw new Error(`adapter: ${out.error ?? 'no output'}`);
  }
  if (clock() - started > MAX_CYCLE_MS) {
    throw new Error(`cycle took over ${MAX_CYCLE_MS / 1000} s; nothing written (a rollback may be under way)`);
  }
  await kv.put(STATE_KEY, JSON.stringify(out.state));
  // The time names the version, so a page that has it need not take it again.
  await kv.put(VIEW_KEY, JSON.stringify(out.view), { metadata: { at: at.toISOString() } });
  await keepHistory(kv, out.view as HistoryView, at.toISOString());
  const { applied } = out;
  // A cycle where at least one source was read is a version worth restoring;
  // one where every source failed only repeats the previous data and would
  // hide how old it is. Changes are counted from the sources that were read.
  const read = Object.values(applied).filter((x) => x.rejected === null);
  if (!read.length) return { applied, archived: false };
  const sum = (f: (x: Applied) => number) => read.reduce((n, x) => n + f(x), 0);
  const meta: ArchiveMeta = {
    at: at.toISOString(),
    last_success: at.toISOString(),
    active: out.view.snapshots?.at(-1)?.alerts?.filter((x) => x.state === 'active').length ?? 0,
    new: sum((x) => x.new.length),
    updated: sum((x) => x.updated.length),
    withdrawn: sum((x) => x.withdrawn.length),
    sources: Object.fromEntries(Object.entries(applied).map(([id, x]) => [id, x.rejected ?? 'ok'])),
  };
  await kv.put(`${ARCHIVE_PREFIX}${meta.at}`, JSON.stringify({ state: out.state, view: out.view }), {
    expirationTtl: ARCHIVE_TTL_S,
    metadata: meta,
  });
  return { applied, archived: true };
}

/** An extra: a failure here must not cost the archive copy or the cycle. */
async function keepHistory(kv: Store, view: HistoryView, at: string): Promise<void> {
  try {
    const before = await kv.get(HISTORY_KEY);
    const after = JSON.stringify(mergeHistory(before ? JSON.parse(before) : null, view, at));
    if (after !== before) await kv.put(HISTORY_KEY, after);
  } catch (err) {
    console.error(`history: ${err}`);
  }
}
