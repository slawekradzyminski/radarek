import { describe, expect, it } from 'vitest';
import { ARCHIVE_PREFIX, ARCHIVE_TTL_S, HOLD_KEY, STATE_KEY, VIEW_KEY, refresh, type Deps, type ProcessOut, type Store } from './refresh';

/** KV in memory, keeping the options of each write. */
function memory(): Store & { data: Map<string, { value: string; opts?: unknown }> } {
  const data = new Map<string, { value: string; opts?: unknown }>();
  return {
    data,
    async get(k) {
      return data.get(k)?.value ?? null;
    },
    async put(k, value, opts) {
      data.set(k, { value, opts });
    },
  };
}

const applied = { new: ['a'], updated: [], unchanged: 0, withdrawn: [], rejected: null };
const ok = (n: number): ProcessOut => ({
  state: { n },
  view: { snapshots: [{ alerts: [{ state: 'active' }, { state: 'upcoming' }] }] },
  applied,
});
const deps = (out: ProcessOut, calls: unknown[] = []): Deps => ({
  readFeed: async () => ({ body: '[]' }),
  process: async (input) => {
    calls.push(input);
    return out;
  },
});
const at = new Date('2026-12-21T18:20:00Z');

describe('phase 3: each refresh keeps a version that can be restored', () => {
  it('writes state, view and a 48 h archive entry with a summary', async () => {
    const kv = memory();
    expect(await refresh(kv, deps(ok(1)), at)).toEqual({ applied });
    expect(JSON.parse(kv.data.get(STATE_KEY)!.value)).toEqual({ n: 1 });
    expect(kv.data.has(VIEW_KEY)).toBe(true);
    const entry = kv.data.get(`${ARCHIVE_PREFIX}2026-12-21T18:20:00.000Z`)!;
    expect(JSON.parse(entry.value)).toEqual({ state: { n: 1 }, view: ok(1).view });
    expect(entry.opts).toEqual({
      expirationTtl: ARCHIVE_TTL_S,
      metadata: { at: '2026-12-21T18:20:00.000Z', active: 1, new: 1, updated: 0, withdrawn: 0, rejected: false },
    });
  });

  it('passes the stored state to the adapter', async () => {
    const kv = memory();
    await kv.put(STATE_KEY, '{"n":7}');
    const calls: unknown[] = [];
    await refresh(kv, deps(ok(8), calls), at);
    expect(calls).toEqual([{ state: { n: 7 }, fetch: { body: '[]' }, at: '2026-12-21T18:20:00.000Z' }]);
  });

  it('does not fetch or write anything while a rollback holds the data', async () => {
    const kv = memory();
    const hold = { since: '2026-12-21T18:15:00Z', restored: '2026-12-21T17:00:00.000Z', reason: 'test' };
    await kv.put(HOLD_KEY, JSON.stringify(hold));
    await kv.put(STATE_KEY, '{"n":1}');
    let fetched = false;
    const d = { ...deps(ok(2)), readFeed: async () => ((fetched = true), { body: '[]' }) };
    expect(await refresh(kv, d, at)).toEqual({ held: hold });
    expect(fetched).toBe(false);
    expect(kv.data.get(STATE_KEY)!.value).toBe('{"n":1}');
    expect([...kv.data.keys()].some((k) => k.startsWith(ARCHIVE_PREFIX))).toBe(false);
  });

  it('writes nothing when the adapter fails', async () => {
    const kv = memory();
    await expect(refresh(kv, deps({ error: 'input: bad' }), at)).rejects.toThrow('adapter: input: bad');
    expect(kv.data.size).toBe(0);
  });
});
