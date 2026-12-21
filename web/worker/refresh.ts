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
  error?: string;
}

export interface Deps {
  readFeed(): Promise<FetchInput>;
  process(input: unknown): Promise<ProcessOut>;
}

/** What `list` shows for an archived version without reading it. */
export interface ArchiveMeta {
  at: string;
  active: number;
  new: number;
  updated: number;
  withdrawn: number;
  rejected: boolean;
}

export type Outcome = { held: unknown } | { applied: Applied };

export async function refresh(kv: Store, deps: Deps, at = new Date()): Promise<Outcome> {
  const hold = await kv.get(HOLD_KEY);
  if (hold) {
    // A person rolled the data back; nothing is fetched or written until resumed.
    return { held: JSON.parse(hold) };
  }
  const raw = await kv.get(STATE_KEY);
  const state = raw ? JSON.parse(raw) : null;
  const fetchResult = await deps.readFeed();
  const out = await deps.process({ state, fetch: fetchResult, at: at.toISOString() });
  if (out.error || !out.state || !out.view || !out.applied) {
    // Nothing is written, so the last valid data file stays.
    throw new Error(`adapter: ${out.error ?? 'no output'}`);
  }
  const stateJson = JSON.stringify(out.state);
  const viewJson = JSON.stringify(out.view);
  await kv.put(STATE_KEY, stateJson);
  await kv.put(VIEW_KEY, viewJson);
  const a = out.applied;
  const meta: ArchiveMeta = {
    at: at.toISOString(),
    active: out.view.snapshots?.at(-1)?.alerts?.filter((x) => x.state === 'active').length ?? 0,
    new: a.new.length,
    updated: a.updated.length,
    withdrawn: a.withdrawn.length,
    rejected: a.rejected !== null,
  };
  await kv.put(`${ARCHIVE_PREFIX}${meta.at}`, JSON.stringify({ state: out.state, view: out.view }), {
    expirationTtl: ARCHIVE_TTL_S,
    metadata: meta,
  });
  return { applied: a };
}
