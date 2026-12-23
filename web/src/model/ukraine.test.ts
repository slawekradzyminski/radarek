import { describe, expect, it } from 'vitest';
import geo from '../../public/geo/rejony-ua.json';
import { RAIONS } from './raions';
import { raionStates, sinceText, threatText, uaFreshness, type UaAlarm, type UaFile } from './ukraine';

const at = '2026-12-23T19:50:00Z';
const alarm = (over: Partial<UaAlarm> = {}): UaAlarm => ({ id: '1', raions: ['40'], part: null, type: 'air_raid', level: 'yellow', threats: ['drones'], since: '2026-12-23T19:29:00Z', ...over });
const file = (alarms: UaAlarm[]): UaFile => ({ last_check: at, last_success: at, last_error: null, source_updated: at, last_modified: null, alarms });
const after = (min: number) => new Date(Date.parse(at) + min * 60_000);

describe('alarms in Ukraine', () => {
  it('every raion has a shape', () => {
    expect(geo.features.map((f) => f.properties.uid).sort()).toEqual(RAIONS.map((r) => r.uid).sort());
  });

  it('three minutes without a check make the data out of date, an hour useless', () => {
    expect([0, 3, 3.1, 60, 61].map((m) => uaFreshness(file([]), after(m)))).toEqual(['fresh', 'fresh', 'stale', 'stale', 'gone']);
    expect(uaFreshness(null, after(0))).toBe('gone');
    expect(uaFreshness({ ...file([]), last_success: null }, after(0))).toBe('gone');
  });

  it('names the threat from its code, never from the colour', () => {
    expect(threatText(alarm())).toBe('Zagrożenie: drony');
    expect(threatText(alarm({ level: 'yellow', threats: ['cruise_missiles', 'drones'] }))).toBe('Zagrożenie: pociski manewrujące, drony');
    for (const threats of [[], ['unknown'], ['nowy_kod']]) expect(threatText(alarm({ level: 'red', threats }))).toBe('Źródło nie podało rodzaju zagrożenia');
  });

  it('gives Polish time and how long, unless it may be over', () => {
    expect(sinceText(alarm(), after(3), true)).toBe('od 20:29, trwa 24 min');
    expect(sinceText(alarm(), after(100), true)).toBe('od 20:29, trwa 2 godz. 1 min');
    expect(sinceText(alarm(), after(3), false)).toBe('od 20:29');
    expect(sinceText(alarm(), after(600), true)).toMatch(/^od 23 grudnia/);
  });

  it('an alarm in one commune does not colour the whole raion as its own', () => {
    const part = alarm({ id: '2', part: 'Громада', level: 'red' });
    expect(raionStates(file([part]))).toMatchObject([{ uid: '40', partial: true, level: 'red' }]);
    expect(raionStates(file([part, alarm()]))).toMatchObject([{ uid: '40', partial: false, level: 'yellow', alarms: [{ id: '1' }, { id: '2' }] }]);
  });

  it('red raions come first, then the newest; an unplaced alarm is in none', () => {
    const list = [alarm(), alarm({ id: '2', raions: ['38'], since: '2026-12-23T19:40:00Z' }), alarm({ id: '3', raions: ['93'], level: 'red', since: '2026-12-23T18:00:00Z' }), alarm({ id: '4', raions: [], part: 'X' })];
    expect(raionStates(file(list)).map((r) => r.uid)).toEqual(['93', '38', '40']);
  });
});
