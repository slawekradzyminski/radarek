import { describe, expect, it } from 'vitest';
import { announcedStart, dayTitle, endOfDay, eventsByDay, historyDays, historyEvents, snapshotAt, type HistoryFile } from './history';
import type { Alert, HistoryEntry, Source } from '../types';

const src = (id: string, category: string, scope: string) => ({ id, category, scope, name: id, publisher: id, url: '', stale_after_minutes: 90 }) as Source;
const sources = [src('m', 'meteo', 'county'), src('h', 'hydro', 'voivodeship'), src('r', 'rcb', 'county')];
const all = new Set(['meteo', 'hydro', 'rcb']);
const rev = (revision: number, time: string, areas: string[], x: Partial<HistoryEntry> = {}): HistoryEntry => ({ revision, time, areas, status: 'active', text: '', change: null, ...x });
const alert = (key: string, source: string, x: Partial<Alert>) =>
  ({ key, source, event: key, state: 'active', title: key, level: null, text: '', valid_from: null, valid_until: null, unassigned: [], revision: 1, areas: x.history!.at(-1)!.areas, issued_at: x.history![0].time, ...x }) as Alert;
const change = (x: object) => ({ added: [], removed: [], status_from: null, text_changed: false, ...x });

const file: HistoryFile = {
  since: '2026-12-18T10:00:00Z',
  days: 14,
  areas: {},
  alerts: [
    alert('wiatr', 'm', {
      valid_from: '2026-12-19T10:00:00Z',
      valid_until: '2026-12-20T10:00:00Z',
      history: [
        rev(1, '2026-12-19T08:30:00Z', ['1215']),
        rev(2, '2026-12-19T11:10:00Z', ['1215', '1217'], { change: change({ added: ['1217'], fields: [{ field: 'valid_until', from: '2026-12-19T20:00:00Z', to: '2026-12-20T10:00:00Z' }] }) }),
      ],
    }),
    alert('atak', 'r', { state: 'cancelled', history: [rev(1, '2026-12-19T16:28:00Z', ['0662']), rev(2, '2026-12-19T16:41:00Z', ['0662'], { status: 'cancelled', change: change({ status_from: 'active' }) })] }),
    alert('susza', 'h', { history: [rev(1, '2026-12-19T09:00:00Z', ['06'])] }),
  ],
};
const now = new Date('2026-12-21T12:00:00Z');
const events = (code: string | null, cats = all) => historyEvents(file, sources, code, cats, (c) => c, now).map((e) => `${e.at.slice(8, 16)} ${e.alert.key}: ${e.text}`);

describe('history', () => {
  it('lists what was issued, changed and called off in plain words; a term that ran out is not an event', () => {
    expect(events(null)).toEqual([
      '19T16:41 atak: Odwołane',
      '19T16:28 atak: Nowy alert',
      '19T11:10 wiatr: Przedłużone do 20 grudnia 11:00. Dodano: 1217',
      '19T09:00 susza: Nowe ostrzeżenie, do odwołania',
      '19T08:30 wiatr: Nowe ostrzeżenie, do 19 grudnia 21:00',
    ]);
  });

  it('for a county keeps its own events and those of its voivodeship', () => {
    expect(events('0662')).toHaveLength(3);
    expect(events('1217')).toHaveLength(1);
    expect(events('0662', new Set(['hydro']))).toHaveLength(1);
  });

  it('puts the map back to a moment, with the areas and the end known then', () => {
    const active = (at: string) => snapshotAt(file, sources, at).alerts.map((a) => `${a.key}:${a.areas}`);
    expect(active('2026-12-19T08:40:00Z')).toEqual([]);
    expect(active('2026-12-19T10:30:00Z')).toEqual(['wiatr:1215', 'susza:06']);
    expect(active('2026-12-19T16:30:00Z')).toEqual(['wiatr:1215,1217', 'atak:0662', 'susza:06']);
    expect(active('2026-12-19T16:50:00Z')).toEqual(['wiatr:1215,1217', 'susza:06']);
    expect(active('2026-12-20T10:00:00Z')).toEqual(['susza:06']);
    expect(snapshotAt(file, sources, '2026-12-19T10:30:00Z').alerts[0].valid_until).toBe('2026-12-19T20:00:00Z');
  });

  it('draws a picked alert before its start and says it was only announced', () => {
    const at = '2026-12-19T08:40:00Z';
    const snap = snapshotAt(file, sources, at, 'wiatr');
    expect(snap.alerts.map((a) => a.key)).toEqual(['wiatr']);
    expect(announcedStart(snap, 'wiatr')).toBe('2026-12-19T10:00:00Z');
    expect(announcedStart(snapshotAt(file, sources, '2026-12-19T10:30:00Z', 'wiatr'), 'wiatr')).toBeNull();
    // A cancelled one stays off the map even when picked.
    expect(snapshotAt(file, sources, '2026-12-19T16:50:00Z', 'atak').alerts.map((a) => a.key)).not.toContain('atak');
  });

  it('counts days by the Polish calendar, also when the clocks change', () => {
    expect(historyDays(new Date('2026-12-21T23:30:00Z'), 3)).toEqual(['2026-12-20', '2026-12-21', '2026-12-22']);
    expect(historyDays(new Date('2027-03-28T12:00:00Z'), 2)).toEqual(['2027-03-27', '2027-03-28']);
    expect(endOfDay('2026-12-19', now)).toBe('2026-12-19T22:59:00.000Z');
    expect(endOfDay('2026-07-01', now)).toBe('2026-07-01T21:59:00.000Z');
    expect(endOfDay('2026-12-21', now)).toBe(now.toISOString());
    expect(dayTitle('2026-12-19')).toBe('Sobota, 19 grudnia');
    const late = historyEvents({ ...file, alerts: [alert('x', 'm', { history: [rev(1, '2026-12-19T23:30:00Z', ['1215'])] })] }, sources, null, all, (c) => c, now);
    expect([...eventsByDay(late).keys()]).toEqual(['2026-12-20']);
  });
});
