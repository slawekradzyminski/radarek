import { describe, expect, it } from 'vitest';
import { coverage, stationPins } from './alerts';
import { airWord, hydroWord } from './format';
import { describeRevision, publishedAt, measuredText, revisionMoment, sourceHealthText, stateLabel } from './wording';
import type { Alert, HistoryEntry, Snapshot, Source } from '../types';
import { panelModel, tooltipLines } from './panel';

const hydro: Source = { id: 'imgw-hydro', name: 'H', publisher: 'P', category: 'hydro', url: '', stale_after_minutes: 90 };
const meteo: Source = { ...hydro, id: 'imgw-meteo', category: 'meteo' };
const alert = (key: string, source: string, areas: string[]): Alert => ({
  key, source, event: key, state: 'active', revision: 1, issued_at: '2026-12-21T10:00:00Z', title: key, level: null,
  text: 't', valid_from: null, valid_until: null, areas, unassigned: [],
  history: [{ revision: 1, time: '2026-12-21T10:00:00Z', status: 'active', areas, text: 't', change: null }],
});
const snap: Snapshot = {
  at: '2026-12-21T12:00:00Z',
  sources: [],
  alerts: [alert('m', 'imgw-meteo', ['1061']), alert('h', 'imgw-hydro', ['10']), alert('x', 'imgw-hydro', [])],
  by_area: {
    '1061': [{ key: 'm', covers_now: true, revisions: [1] }],
    '10': [{ key: 'h', covers_now: true, revisions: [1] }],
  },
};
const all = new Set(['meteo', 'hydro']);

describe('panel model', () => {
  it('country: hydro, also unassigned, is grouped apart and not counted as counties', () => {
    const m = panelModel(snap, [meteo, hydro], null);
    expect(m.own.map((c) => c.alert.key)).toEqual(['m']);
    expect(m.regional.map((c) => c.alert.key).sort()).toEqual(['h', 'x']);
    expect(m.summary).toBe('1 alert obowiązuje w 1 powiecie, 2 ostrzeżenia hydrologiczne w województwach');
  });
  it('hydro shown, own meteo hidden: the tooltip does not claim "no results"', () => {
    const both: Snapshot = { ...snap, by_area: { ...snap.by_area, '1001': [{ key: 'm', covers_now: true, revisions: [1] }] } };
    const only = new Set(['hydro']);
    expect(tooltipLines(both, [meteo, hydro], '1001', only)).toEqual([
      '1 ostrzeżenie hydrologiczne w województwie',
      'Filtr ukrywa 1 alert meteo',
    ]);
  });
  it('the tooltip of a county with only hydro does not say "no alerts" alone', () => {
    expect(tooltipLines(snap, [meteo, hydro], '1001', all)).toEqual([
      'Brak alertów w tym powiecie',
      '1 ostrzeżenie hydrologiczne w województwie',
    ]);
    expect(tooltipLines(snap, [meteo, hydro], '1001', new Set(['meteo']))).toEqual(['Brak alertów w tym powiecie']);
  });
  it.each([[1, 'ostrzeżenie hydrologiczne'], [3, 'ostrzeżenia hydrologiczne'], [5, 'ostrzeżeń hydrologicznych'], [12, 'ostrzeżeń hydrologicznych'], [22, 'ostrzeżenia hydrologiczne']])(
    '%i %s',
    (n, w) => expect(hydroWord(n)).toBe(w),
  );
});

describe('the tooltip names what the colours mean', () => {
  const at = new Date('2026-12-21T12:00:00Z');
  const fog: Alert = { ...alert('m', 'imgw-meteo', ['1061']), title: 'Gęsta mgła', level: '1', valid_until: '2026-12-22T08:00:00Z' };
  it('a warning by name, end and level', () => {
    const s: Snapshot = { ...snap, alerts: [fog], by_area: { '1061': [{ key: 'm', covers_now: true, revisions: [1] }] } };
    expect(tooltipLines(s, [meteo], '1061', new Set(['meteo']), null, at)).toEqual(['Gęsta mgła · do jutra, 09:00 · stopień 1']);
  });
  it('a river warning in the areas it reaches', () => {
    const area = { code: 'Z', name: 'Z', kind: 'basin' as const, counties: ['1001'] };
    const flood: Alert = { ...alert('h', 'imgw-hydro', ['10']), title: 'Wezbranie', level: '2', valid_until: '2026-12-22T08:00:00Z', parts: ['Z'] };
    const s: Snapshot = { ...snap, alerts: [flood], by_area: { '10': [{ key: 'h', covers_now: true, revisions: [1] }] } };
    const lines = (code: string) => tooltipLines(s, [hydro], code, new Set(['hydro']), new Map([['Z', area]]), at);
    expect(lines('1001')).toEqual(['Rzeki, w powiecie lub jego części:', 'Wezbranie · do jutra, 09:00 · stopień 2']);
    expect(lines('1002')).toEqual(['Brak alertów w tym powiecie']);
  });
});

describe('phase 5: a measurement at a station is not an alert for the county', () => {
  const air: Source = { ...hydro, id: 'gios-air', category: 'air' };
  const measured: Alert = {
    ...alert('a', 'gios-air', ['1061']),
    measurement: {
      station_id: 7, station: 'S', lat: 51.7, lon: 19.4, pollutant: 'PM10', value: 109.8, threshold: 'Poziom informowania',
      definition: null, from: '2026-12-19T23:00:00Z', hours: 24,
    },
  };
  const withAir: Snapshot = {
    ...snap,
    alerts: [...snap.alerts, measured],
    by_area: { ...snap.by_area, '1061': [...snap.by_area['1061'], { key: 'a', covers_now: true, revisions: [1] }] },
  };
  const sources = [meteo, hydro, air];
  const kinds = new Set(['meteo', 'hydro', 'air']);

  it('is listed and counted apart, and does not colour the county', () => {
    const m = panelModel(withAir, sources, '1061');
    expect([m.active, m.stationsActive, m.own.length, m.stations.length]).toEqual([1, 1, 1, 1]);
    expect(m.summary).toBe('1 obowiązujący alert · 1 ostrzeżenie hydrologiczne w województwie · 1 powiadomienie o jakości powietrza');
    expect(coverage(withAir, sources, kinds).get('1061')).toMatchObject({ count: 1, categories: ['meteo'] });
    expect(coverage(withAir, sources, new Set(['air'])).size).toBe(0);
    expect(tooltipLines(withAir, sources, '1061', kinds)).toContain('1 powiadomienie o jakości powietrza');
  });
  it('a past notice is left to the history', () => {
    const past: Snapshot = { ...withAir, alerts: [...snap.alerts, { ...measured, state: 'expired' }] };
    expect(panelModel(past, sources, null).stations).toEqual([]);
  });
  it('the tooltip claims no alerts only with a fresh read', () => {
    const status = { id: 'imgw-meteo', state: 'stale' as const, last_check: null, last_success: null, last_error: null, alert_count: 0 };
    expect(tooltipLines({ ...snap, sources: [status] }, sources, '1262', kinds)).toEqual(['Nie mamy aktualnych danych o alertach']);
  });
  it('one pin per station, only for current notices of the shown kinds', () => {
    const o3: Alert = { ...measured, key: 'b', measurement: { ...measured.measurement!, pollutant: 'O3' } };
    const old: Alert = { ...measured, key: 'c', state: 'expired', measurement: { ...measured.measurement!, station_id: 8 } };
    const s: Snapshot = { ...withAir, alerts: [measured, o3, old] };
    expect(stationPins(s, sources, kinds)).toEqual([{ id: 7, lat: 51.7, lon: 19.4, label: 'O3, PM10', stale: true, alarm: false }]);
    expect(stationPins(s, sources, new Set(['meteo']))).toEqual([]);
  });
  it('the alert level is marked and listed first', () => {
    const alarm: Alert = { ...measured, key: 'z', measurement: { ...measured.measurement!, station_id: 9, threshold: 'Poziom alarmowy', value: 60 } };
    const s: Snapshot = { ...withAir, alerts: [measured, alarm], by_area: {} };
    expect(panelModel(s, sources, null).stations.map((c) => c.alert.key)).toEqual(['z', 'a']);
    expect(stationPins(s, sources, kinds).map((p) => p.alarm)).toEqual([false, true]);
  });
  it('the summary counts the alert level, and hydro in force comes before past measurements', () => {
    const alarm: Alert = { ...measured, measurement: { ...measured.measurement!, threshold: 'Poziom alarmowy' } };
    const m = panelModel({ ...withAir, alerts: [alarm, ...snap.alerts] }, sources, null);
    expect(m.summary).toContain('1 powiadomienie o jakości powietrza, w tym 1 o poziomie alarmowym');
  });
  it('never says a past measurement is in force', () => {
    expect(stateLabel(measured)).toBe('Najnowsze powiadomienie');
    expect(stateLabel({ ...measured, state: 'expired' })).toBe('Wcześniejsze powiadomienie');
    expect(measuredText(measured.measurement!)).toBe('doba 20 grudnia 2026');
  });
  it.each([[1, 'powiadomienie'], [3, 'powiadomienia'], [12, 'powiadomień'], [22, 'powiadomienia']])('%i %s', (n, w) =>
    expect(airWord(n)).toBe(`${w} o jakości powietrza`),
  );
});

describe('review 5: what changed and when it was seen', () => {
  const entry = (revision: number, extra: Partial<HistoryEntry>): HistoryEntry => ({
    revision, time: '2026-12-21T05:02:00Z', status: 'updated', areas: ['1061'], text: 't',
    change: { added: [], removed: [], status_from: null, text_changed: false }, ...extra,
  });
  const words = (fields: NonNullable<HistoryEntry['change']>['fields']) =>
    describeRevision(entry(2, { change: { added: [], removed: [], status_from: null, text_changed: false, fields } }), String, false);

  it('names the changed fields with both values', () => {
    expect(words([{ field: 'level', from: '1', to: '3' }, { field: 'probability', from: '60', to: null }])).toBe(
      'Stopień 1 → 3; prawdopodobieństwo 60% → nie podano',
    );
    expect(words([{ field: 'valid_until', from: '2026-12-21T17:00:00+00:00', to: '2026-12-22T05:00:00+00:00' }])).toBe(
      'Koniec 21 grudnia 18:00 → 22 grudnia 06:00',
    );
    expect(words([{ field: 'value', from: '161.5', to: '109' }])).toBe('Stężenie w µg/m³ 161,5 → 109');
  });
  it('a change without a new publication time is dated by our check', () => {
    const first = entry(1, { observed_at: '2026-12-21T05:30:00Z' });
    const second = entry(2, { observed_at: '2026-12-21T14:00:00Z' });
    expect(revisionMoment(first, undefined)).toEqual({ at: first.time, seen: false });
    expect(revisionMoment(second, first)).toEqual({ at: '2026-12-21T14:00:00Z', seen: true });
    expect(revisionMoment({ ...second, time: '2026-12-21T13:55:00Z' }, first).seen).toBe(false);
  });
  it('back on the list or gone from it: the time is that of our check, not of the publication', () => {
    const issued = entry(1, { time: '2026-12-21T09:05:00Z' });
    const gone = entry(2, { status: 'withdrawn', time: '2026-12-21T15:40:00Z', observed_at: '2026-12-21T15:40:00Z' });
    const back = entry(3, { time: '2026-12-21T09:05:00Z', observed_at: '2026-12-21T15:50:00Z' });
    expect(revisionMoment(gone, issued)).toEqual({ at: '2026-12-21T15:40:00Z', seen: true });
    expect(revisionMoment(back, gone)).toEqual({ at: '2026-12-21T15:50:00Z', seen: true });
    const a: Alert = { ...alert('m', 'imgw-meteo', ['1061']), state: 'withdrawn', issued_at: gone.time, history: [issued, gone] };
    expect(publishedAt(a)).toBe('21 grudnia 10:05');
    expect(publishedAt({ ...a, history: [{ ...issued, date_only: true }, gone] })).toBe('21 grudnia 2026');
  });
  it('an end given to a warning "until withdrawn" does not read as missing before', () => {
    const h = entry(2, { change: { added: [], removed: [], status_from: null, text_changed: false, fields: [{ field: 'valid_until', from: null, to: '2026-12-28T11:00:00Z' }] } });
    expect(describeRevision(h, String, false, true)).toBe('Koniec do odwołania → 28 grudnia 12:00');
    expect(describeRevision(h, String, false)).toBe('Koniec nie podano → 28 grudnia 12:00');
  });
  it('24 hours from another hour than midnight are not called a day', () => {
    const m = { station_id: 1, station: null, lat: null, lon: null, pollutant: 'O3', value: 1, threshold: '', definition: null, hours: 24 };
    expect(measuredText({ ...m, from: '2026-07-20T13:00:00Z' })).toBe('20 lipca 15:00, 24 godz.');
  });
  it('a failed newest check is told before the source goes stale', () => {
    const st = { id: 'imgw-meteo', state: 'current' as const, last_check: null, last_success: '2026-12-21T14:00:00Z', last_error: 'http: HTTP 500', alert_count: 0 };
    expect(sourceHealthText(st, meteo, new Date('2026-12-21T15:00:00Z'))).toMatch(/^H: ostatni odczyt 15:00, kolejna próba nieudana \(/);
  });
});
