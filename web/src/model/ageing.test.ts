import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { atNow } from './ageing';
import type { DemoData } from '../types';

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

  it('never changes the source data', () => {
    later('2026-12-22T09:16:00Z');
    expect(fog(latest).state).toBe('active');
    expect(latest.sources[0].state).toBe('current');
  });
});
