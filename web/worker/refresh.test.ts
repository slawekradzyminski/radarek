import { describe, expect, it } from 'vitest';
import { HISTORY_KEY } from './history';
import { ARCHIVE_PREFIX, ARCHIVE_TTL_S, HOLD_KEY, MAX_CYCLE_MS, STATE_KEY, VIEW_KEY, refresh, type Applied, type ArchiveMeta, type Deps, type ProcessOut, type Store } from './refresh';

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

const applied: Applied = { new: ['a'], updated: [], unchanged: 0, withdrawn: [], rejected: null };
const ok = (n: number): ProcessOut => ({
  state: { n },
  view: { snapshots: [{ alerts: [{ state: 'active' }, { state: 'upcoming' }] }] },
  applied: { 'imgw-meteo': applied },
});
const deps = (out: ProcessOut, calls: unknown[] = []): Deps => ({
  read: async () => ({ body: '[]' }),
  process: async (input) => {
    calls.push(input);
    return out;
  },
});
const at = new Date('2026-12-21T18:20:00Z');

describe('phase 3: each refresh keeps a version that can be restored', () => {
  it('writes state, view and a 48 h archive entry with a summary', async () => {
    const kv = memory();
    expect(await refresh(kv, deps(ok(1)), at)).toEqual({ applied: { 'imgw-meteo': applied }, archived: true });
    expect(JSON.parse(kv.data.get(STATE_KEY)!.value)).toEqual({ n: 1 });
    expect(kv.data.has(VIEW_KEY)).toBe(true);
    const entry = kv.data.get(`${ARCHIVE_PREFIX}2026-12-21T18:20:00.000Z`)!;
    expect(JSON.parse(entry.value)).toEqual({ state: { n: 1 }, view: ok(1).view });
    expect(entry.opts).toEqual({
      expirationTtl: ARCHIVE_TTL_S,
      metadata: {
        at: '2026-12-21T18:20:00.000Z',
        last_success: '2026-12-21T18:20:00.000Z',
        active: 1,
        new: 1,
        updated: 0,
        withdrawn: 0,
        sources: { 'imgw-meteo': 'ok' },
      },
    });
  });

  it('keeps the alerts in the history, and a broken history costs neither the data nor the archive', async () => {
    const kv = memory();
    const one = { key: 'x', state: 'active', valid_until: null, history: [{ time: '2026-12-21T18:00:00Z' }] };
    const out = { ...ok(1), view: { snapshots: [{ alerts: [one] }] } } as ProcessOut;
    await refresh(kv, deps(out), at);
    expect(JSON.parse(kv.data.get(HISTORY_KEY)!.value).alerts).toMatchObject([{ key: 'x' }]);
    await kv.put(HISTORY_KEY, '{broken');
    expect(await refresh(kv, deps(out), at)).toMatchObject({ archived: true });
    expect(kv.data.get(HISTORY_KEY)!.value).toBe('{broken');
  });

  it('passes the stored state and the served page file to the adapter', async () => {
    const kv = memory();
    await kv.put(STATE_KEY, '{"n":7}');
    await kv.put(VIEW_KEY, '{"v":7}');
    const calls: unknown[] = [];
    await refresh(kv, deps(ok(8), calls), at);
    expect(calls).toEqual([
      { state: { n: 7 }, reads: { 'imgw-meteo': { body: '[]' }, 'imgw-hydro': { body: '[]' }, 'rcb-alert': { body: '[]' } }, at: '2026-12-21T18:20:00.000Z', previous_view: { v: 7 } },
    ]);
  });

  it('does not fetch or write anything while a rollback holds the data', async () => {
    const kv = memory();
    const hold = { since: '2026-12-21T18:15:00Z', restored: '2026-12-21T17:00:00.000Z', reason: 'test' };
    await kv.put(HOLD_KEY, JSON.stringify(hold));
    await kv.put(STATE_KEY, '{"n":1}');
    let fetched = false;
    const d = { ...deps(ok(2)), read: async () => ((fetched = true), { body: '[]' }) };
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

describe('review 3: refresh cycles and rollback', () => {
  it('keeps no archive copy of a failed check', async () => {
    const kv = memory();
    const failed = { ...applied, new: [], rejected: 'HTTP 206' };
    expect(await refresh(kv, deps({ ...ok(2), applied: { 'imgw-meteo': failed } }), at)).toEqual({ applied: { 'imgw-meteo': failed }, archived: false });
    expect(kv.data.has(STATE_KEY)).toBe(true);
    expect([...kv.data.keys()].some((k) => k.startsWith(ARCHIVE_PREFIX))).toBe(false);
  });

  it('writes nothing when the cycle ran past its time limit, so a rollback cannot be overwritten', async () => {
    const kv = memory();
    let now = 0;
    const slow: Deps = {
      read: async () => {
        now += MAX_CYCLE_MS + 1;
        return { body: '[]' };
      },
      process: async () => ok(3),
    };
    await expect(refresh(kv, slow, at, () => now)).rejects.toThrow('nothing written');
    expect(kv.data.size).toBe(0);
  });
});

describe('phase 4: the hydro feed in the same cycle', () => {
  it('reads both feeds and passes hydro to the adapter', async () => {
    const calls: unknown[] = [];
    const d: Deps = { ...deps(ok(1), calls), read: async (f) => (f.id === 'imgw-hydro' ? { failed: 'HTTP 500' } : { body: '[]' }) };
    await refresh(memory(), d, at);
    expect(calls[0]).toMatchObject({ reads: { 'imgw-meteo': { body: '[]' }, 'imgw-hydro': { failed: 'HTTP 500' } } });
  });

  it('a meteo check that succeeds is archived even when hydro failed', async () => {
    const kv = memory();
    const hydroFailed = { ...applied, rejected: 'HTTP 500' };
    const out = await refresh(kv, deps({ ...ok(1), applied: { 'imgw-meteo': applied, 'imgw-hydro': hydroFailed } }), at);
    expect(out).toMatchObject({ archived: true, applied: { 'imgw-hydro': hydroFailed } });
  });
});

describe('review 4: the archive follows every source', () => {
  const failed = (why: string) => ({ ...applied, rejected: why });
  const withChanges = { ...applied, new: ['H1'], updated: ['M1'] };
  const cases: [string, Applied, Applied | undefined, boolean][] = [
    ['both read', applied, withChanges, true],
    ['meteo failed, hydro read', failed('http: HTTP 500'), withChanges, true],
    ['meteo read, hydro failed', withChanges, failed('timeout: no answer within 20 s'), true],
    ['both failed', failed('http: HTTP 500'), failed('http: HTTP 503'), false],
    ['meteo only, failed', failed('http: HTTP 500'), undefined, false],
    ['meteo only, read', applied, undefined, true],
  ];
  for (const [name, meteo, hydro, archived] of cases) {
    it(name, async () => {
      const kv = memory();
      const out = await refresh(kv, deps({ ...ok(1), applied: { 'imgw-meteo': meteo, ...(hydro ? { 'imgw-hydro': hydro } : {}) } }), at);
      expect(out).toMatchObject({ archived });
      expect([...kv.data.keys()].some((k) => k.startsWith(ARCHIVE_PREFIX))).toBe(archived);
    });
  }
  it('counts the changes of the sources that were read, and records each source', async () => {
    const kv = memory();
    await refresh(kv, deps({ ...ok(1), applied: { 'imgw-meteo': failed('http: HTTP 500'), 'imgw-hydro': withChanges } }), at);
    const entry = [...kv.data].find(([k]) => k.startsWith(ARCHIVE_PREFIX))![1];
    const meta = (entry.opts as { metadata: ArchiveMeta }).metadata;
    expect(meta).toMatchObject({ new: 1, updated: 1, sources: { 'imgw-meteo': 'http: HTTP 500', 'imgw-hydro': 'ok' } });
  });
});

describe('phase 5: the GIOŚ list, read at most twice an hour', () => {
  it('is read only in two of the six cycles of an hour, also after a cycle that saved nothing', async () => {
    const reads: string[] = [];
    for (let m = 0; m < 60; m += 10) {
      const time = new Date(Date.UTC(2026, 11, 21, 18, m, 24));
      const d: Deps = { ...deps({ error: 'broken' }), read: async (f) => (f.id === 'gios-air' && reads.push(time.toISOString().slice(11, 16)), { body: '[]' }) };
      await expect(refresh(memory(), d, time)).rejects.toThrow('broken');
    }
    expect(reads).toEqual(['18:00', '18:30']);
  });

  it('passes the list to the adapter and records its result', async () => {
    const kv = memory();
    const calls: unknown[] = [];
    const air = { ...applied, new: ['9002'] };
    const d: Deps = { ...deps({ ...ok(1), applied: { 'imgw-meteo': applied, 'gios-air': air } }, calls), read: async (f) => ({ body: f.id }) };
    const out = await refresh(kv, d, new Date('2026-12-21T18:30:24Z'));
    expect(calls[0]).toMatchObject({ reads: { 'gios-air': { body: 'gios-air' } } });
    expect(out).toMatchObject({ archived: true, applied: { 'gios-air': air } });
    const entry = [...kv.data].find(([k]) => k.startsWith(ARCHIVE_PREFIX))![1];
    expect((entry.opts as { metadata: ArchiveMeta }).metadata).toMatchObject({ new: 2, sources: { 'gios-air': 'ok' } });
  });

  it('an extra run for a changed alert does not read GIOŚ out of its turn', async () => {
    const asked: string[] = [];
    const d: Deps = { ...deps(ok(4)), read: async (f) => (asked.push(f.id), { body: '[]' }) };
    const due = new Date('2026-12-21T18:03:00Z');
    await refresh(memory(), d, due, undefined, true);
    expect(asked).toEqual(['imgw-meteo', 'imgw-hydro', 'rcb-alert']);
    await refresh(memory(), d, due);
    expect(asked.slice(3)).toContain('gios-air');
  });
});
