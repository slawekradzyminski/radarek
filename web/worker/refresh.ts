/**
 * One refresh cycle, apart from the wasm and KV wiring so it can be tested.
 *
 * Keys in KV:
 *   imgw/state            adapter state (checks and versions, 48 h)
 *   imgw/view             the page's data file
 *   imgw/archive/<at>     state and view after each successful cycle, kept 48 h
 *   imgw/hold             set by a rollback: the cron leaves the data alone
 */
import type { FetchInput } from './feed';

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
  applied?: Applied;
  applied_hydro?: Applied;
  error?: string;
}

export interface Deps {
  readFeed(): Promise<FetchInput>;
  /** The hydro feed, read in the same cycle; each source keeps its own status. */
  readHydro?(): Promise<FetchInput>;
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

export type Outcome = { held: unknown } | { applied: Applied; applied_hydro?: Applied; archived: boolean };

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
): Promise<Outcome> {
  const started = clock();
  const hold = await kv.get(HOLD_KEY);
  if (hold) {
    // A person rolled the data back; nothing is fetched or written until resumed.
    return { held: JSON.parse(hold) };
  }
  const [rawState, rawView] = await Promise.all([kv.get(STATE_KEY), kv.get(VIEW_KEY)]);
  const [fetchResult, hydro] = await Promise.all([deps.readFeed(), deps.readHydro?.()]);
  const out = await deps.process({
    state: rawState ? JSON.parse(rawState) : null,
    fetch: fetchResult,
    ...(hydro ? { hydro } : {}),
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
  await kv.put(VIEW_KEY, JSON.stringify(out.view));
  const a = out.applied;
  const hydroPart = out.applied_hydro ? { applied_hydro: out.applied_hydro } : {};
  // A cycle where at least one source was read is a version worth restoring;
  // one where every source failed only repeats the previous data and would
  // hide how old it is. Changes are counted from the sources that were read.
  const read = [a, out.applied_hydro].filter((x): x is Applied => !!x && x.rejected === null);
  if (!read.length) return { applied: a, ...hydroPart, archived: false };
  const sum = (f: (x: Applied) => number) => read.reduce((n, x) => n + f(x), 0);
  const meta: ArchiveMeta = {
    at: at.toISOString(),
    last_success: at.toISOString(),
    active: out.view.snapshots?.at(-1)?.alerts?.filter((x) => x.state === 'active').length ?? 0,
    new: sum((x) => x.new.length),
    updated: sum((x) => x.updated.length),
    withdrawn: sum((x) => x.withdrawn.length),
    sources: {
      'imgw-meteo': a.rejected === null ? 'ok' : a.rejected,
      ...(out.applied_hydro ? { 'imgw-hydro': out.applied_hydro.rejected === null ? 'ok' : out.applied_hydro.rejected } : {}),
    },
  };
  await kv.put(`${ARCHIVE_PREFIX}${meta.at}`, JSON.stringify({ state: out.state, view: out.view }), {
    expirationTtl: ARCHIVE_TTL_S,
    metadata: meta,
  });
  return { applied: a, ...hydroPart, archived: true };
}
