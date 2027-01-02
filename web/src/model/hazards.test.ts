import { expect, it } from 'vitest';
import type { Alert, Snapshot, Source } from '../types';
import { coverage, type AreaCard } from './alerts';
import { hazardGroups, hazardRows, timeline } from './hazards';
import { countySpots } from './mapLabels';

const THREAT = 'Zagrożenie atakiem z powietrza';
const now = new Date('2027-01-02T09:00:00Z');
const isRcb = (c: AreaCard) => c.alert.source === 'r';
const card = (key: string, source: string, areas: string[], x: Partial<Alert> = {}): AreaCard => {
  const alert: Alert = { key, source, event: key, state: 'active', revision: 1, issued_at: '2027-01-02T08:00:00Z', title: 'Silny wiatr', level: source === 'm' ? '1' : null, text: 't', valid_from: null, valid_until: '2027-01-02T11:00:00Z', areas, unassigned: [], history: [], ...x };
  return { alert, coversNow: alert.state === 'active', history: [] };
};
const keys = (groups: AreaCard[][]) => groups.map((g) => g.map((c) => c.alert.key).join());

it('warnings of one name in force are one hazard, with RCB at the top; another name, a forecast and a cancelled one are not', () => {
  const rcb = [card('r1', 'r', ['0201'])];
  const own = [...rcb, card('m1', 'm', ['0201']), card('m2', 'm', ['0202']), card('s1', 'm', ['0201'], { title: 'Śnieg' }), card('s2', 'm', ['0203'], { title: 'Śnieg' }), card('u', 'm', ['0204'], { state: 'upcoming' }), card('c', 'r', ['0205'], { state: 'cancelled' })];
  const { top, rest } = hazardGroups(rcb, own, isRcb, false);
  expect(keys(top)).toEqual(['r1,m1,m2']);
  expect(keys(rest)).toEqual(['s1,s2', 'u', 'c']);
});

it('threats from the air join only word for word, and never in a county; one without an area stays alone', () => {
  const rcb = [card('a', 'r', ['0201'], { title: THREAT }), card('b', 'r', ['0202'], { title: THREAT, text: 'inny' }), card('c', 'r', ['0203'], { title: THREAT }), card('d', 'r', [])];
  const own = [...rcb, card('m', 'm', ['0201'])];
  expect(keys(hazardGroups(rcb, own, isRcb, false).top)).toEqual(['a,c', 'b', 'd']);
  expect(keys(hazardGroups(rcb, own, isRcb, true).top)).toEqual(['a', 'b', 'c', 'd']);
  expect(keys(hazardGroups(rcb, own, isRcb, false).rest)).toEqual(['m']);
});

it('a row for each issuer, degree and end; a county is counted once', () => {
  const cards = [
    card('m1', 'm', ['0201', '0202']),
    card('m2', 'm', ['0202', '0203']),
    card('m3', 'm', ['0204'], { valid_until: '2027-01-02T13:00:00Z' }),
    card('m4', 'm', ['0205'], { level: '2' }),
    card('r', 'r', ['0201'], { valid_until: '2027-01-02T19:00:00Z', end_assumed: true }),
  ];
  const rows = hazardRows(cards, isRcb);
  expect(rows.map((r) => [r.source, r.level, r.end, r.areas.length])).toEqual([
    ['r', null, null, 1],
    ['m', '2', '2027-01-02T11:00:00Z', 1],
    ['m', '1', '2027-01-02T13:00:00Z', 1],
    ['m', '1', '2027-01-02T11:00:00Z', 3],
  ]);
  expect(timeline(rows, cards, now)).toEqual({ until: '2027-01-02T19:00:00Z', widths: [null, 20, 40, 20] });
});

it('no timeline when everything ends together', () => {
  const cards = [card('m1', 'm', ['0201']), card('m2', 'm', ['0202'], { level: '2' })];
  expect(timeline(hazardRows(cards, isRcb), cards, now)).toBeNull();
});

it('the map counts and names hazards, not warnings', () => {
  const sources = [{ id: 'm', category: 'meteo' }, { id: 'r', category: 'rcb' }] as Source[];
  const alerts = [card('r', 'r', ['0201', '0202']), card('m', 'm', ['0201']), card('s', 'm', ['0201'], { title: 'Śnieg' })].map((c) => c.alert);
  const on = (key: string) => ({ key, covers_now: true, revisions: [1] });
  const snap = { at: now.toISOString(), alerts, sources: [], by_area: { '0201': [on('r'), on('m'), on('s')], '0202': [on('r')] } } as Snapshot;
  const kinds = new Set(['meteo', 'rcb']);
  expect(coverage(snap, sources, kinds).get('0201')).toMatchObject({ count: 3, hazards: 2 });
  const names = (s: Snapshot) => countySpots(s, sources, kinds, [{ teryt: '0201', lx: 16, ly: 51 }, { teryt: '0202', lx: 16, ly: 51 }]).map((x) => x.text);
  expect(names(snap)).toEqual(['Silny wiatr, Śnieg', 'Silny wiatr']);
  expect(names({ ...snap, alerts: alerts.slice(0, 1), by_area: { '0202': [on('r')] } })).toEqual(['Alert RCB']);
});
