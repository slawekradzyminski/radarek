import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { atNow } from './ageing';
import type { Alert, DemoData, Snapshot, Source } from '../types';

describe('review 2: an open page ages the latest IMGW snapshot by the clock', () => {
  // Adapter output for examples/imgw/01-dwa-ostrzezenia.json read at 15:30 UTC:
  // fog in force until 22.12 09:00 UTC, frost from 21.12 19:00 UTC.
  const imgw: DemoData = JSON.parse(readFileSync(new URL('../../e2e/fixtures/imgw-view.json', import.meta.url), 'utf8'));
  const latest = imgw.snapshots.at(-1)!;
  const fog = (s: typeof latest) => s.alerts.find((a) => a.title === 'Gęsta mgła')!;
  const frost = (s: typeof latest) => s.alerts.find((a) => a.title === 'Silny mróz')!;
  const later = (iso: string) => atNow(latest, imgw.sources, new Date(iso));

  it('leaves the snapshot alone at its own time', () => {
    expect(later('2026-12-21T15:30:00Z')).toBe(latest);
  });

  it('marks the source stale 90 minutes after the last successful check', () => {
    expect(later('2026-12-21T17:00:00Z').sources[0].state).toBe('current');
    expect(later('2026-12-21T17:06:00Z').sources[0].state).toBe('stale');
  });

  it('starts a planned warning and ends one past its term', () => {
    const evening = later('2026-12-21T19:00:00Z');
    expect(frost(evening).state).toBe('active');
    expect(evening.by_area['3064'].find((x) => x.key === frost(evening).key)!.covers_now).toBe(true);
    expect(evening.sources[0].alert_count).toBe(2);

    const morning = later('2026-12-22T09:16:00Z');
    expect(fog(morning).state).toBe('expired');
    expect(morning.by_area['1263'].every((x) => !x.covers_now)).toBe(true);
    expect(morning.sources[0].alert_count).toBe(1);
  });

  it('does not count an exercise as an alert of its source', () => {
    const snap = { ...latest, alerts: latest.alerts.map((a) => (a.title === 'Gęsta mgła' ? { ...a, exercise: true } : a)) };
    expect(atNow(snap, imgw.sources, new Date('2026-12-21T19:00:00Z')).sources[0].alert_count).toBe(1);
  });

  it('never changes the source data', () => {
    later('2026-12-22T09:16:00Z');
    expect(fog(latest).state).toBe('active');
    expect(latest.sources[0].state).toBe('current');
  });
});

describe('the same rules as in Rust (importer/tests/rules.rs)', () => {
  const rules = JSON.parse(readFileSync(new URL('../../../examples/zasady/stan.json', import.meta.url), 'utf8'));
  const source = (stale_after_minutes: number): Source => ({ id: 's', name: 'S', publisher: 'P', category: 'meteo', url: '', stale_after_minutes });
  const before = { at: '2026-12-21T08:00:00Z', alerts: [], by_area: {}, sources: [] } as Snapshot;

  it.each<Record<string, string>>(rules.alerts)('$case', (c) => {
    // Rust gives the page a state; only the issuer's decisions stay as they are.
    const state = c.status === 'cancelled' || c.status === 'withdrawn' ? c.status : 'active';
    const alert = { key: 's/e', source: 's', areas: [], state, valid_from: c.valid_from, valid_until: c.valid_until } as unknown as Alert;
    expect(atNow({ ...before, alerts: [alert] }, [source(90)], new Date(c.at)).alerts[0].state).toBe(c.state);
  });

  it.each<{ case: string; last_success: string | null; stale_after_minutes: number; at: string; state: string }>(rules.sources)('$case', (c) => {
    const status = { id: 's', state: c.last_success ? ('current' as const) : ('never' as const), last_check: null, last_success: c.last_success, last_error: null, alert_count: 0 };
    expect(atNow({ ...before, sources: [status] }, [source(c.stale_after_minutes)], new Date(c.at)).sources[0].state).toBe(c.state);
  });
});
