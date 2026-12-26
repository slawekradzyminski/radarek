import { describe, expect, it } from 'vitest';
import geo from '../../public/geo/rejony-ua.json';
import regions from '../../public/geo/obwody-ua.json';
import { RAIONS, REGIONS } from './raions';
import { alarmText, raionStates, regionStates, sinceText, uaBrief, uaFreshness, type UaAlarm, type UaFile, type UaRegionAlarm } from './ukraine';

const at = '2026-12-23T19:50:00Z';
const alarm = (over: Partial<UaAlarm> = {}): UaAlarm => ({ id: '1', raions: ['40'], part: null, type: 'air_raid', level: 'yellow', threats: ['drones'], since: '2026-12-23T19:29:00Z', ...over });
const file = (alarms: UaAlarm[]): UaFile => ({ last_check: at, last_success: at, last_error: null, source_updated: at, last_modified: null, alarms });
const after = (min: number) => new Date(Date.parse(at) + min * 60_000);

describe('alarms in Ukraine', () => {
  it('every raion has a shape', () => {
    expect(geo.features.map((f) => f.properties.uid).sort()).toEqual(RAIONS.map((r) => r.uid).sort());
    expect(regions.features.map((f) => f.properties.uid).sort()).toEqual(REGIONS.map((r) => r.uid).sort());
  });

  it('three minutes without a check make the data out of date, an hour useless', () => {
    expect([0, 3, 3.1, 60, 61].map((m) => uaFreshness(file([]), after(m)))).toEqual(['fresh', 'fresh', 'stale', 'stale', 'gone']);
    expect(uaFreshness(null, after(0))).toBe('gone');
    expect(uaFreshness({ ...file([]), last_success: null }, after(0))).toBe('gone');
  });

  it('says what the level is for, only of an air alarm', () => {
    expect(alarmText(alarm({ threats: [] }))).toBe('Alarm powietrzny: drony');
    expect(alarmText(alarm({ level: 'red', threats: ['unknown'] }))).toBe('Alarm powietrzny: rakiety lub zmasowany atak');
    expect(alarmText(alarm({ type: 'chemical', level: 'red', threats: [] }))).toBe('Zagrożenie chemiczne');
  });

  it('names the exact threat from its code, never from the colour', () => {
    expect(alarmText(alarm({ level: 'yellow', threats: ['cruise_missiles', 'drones'] }))).toBe('Alarm powietrzny: pociski manewrujące, drony');
    expect(alarmText(alarm({ level: 'red' }))).toBe('Alarm powietrzny: drony');
  });

  it('gives Polish time and how long, unless it may be over', () => {
    expect(sinceText(alarm(), after(3), true)).toBe('od 20:29, trwa 24 min');
    expect(sinceText(alarm(), after(100), true)).toBe('od 20:29, trwa 2 godz. 1 min');
    expect(sinceText(alarm(), after(3), false)).toBe('od 20:29');
    expect(sinceText(alarm(), after(600), true)).toMatch(/^od 23 grudnia/);
    expect(sinceText(alarm({ since: '2024-05-20T09:31:00Z' }), after(0), true)).toBe('od 20 maja 2024, trwa 947 dni');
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

  const far = (over: Partial<UaRegionAlarm> = {}): UaRegionAlarm => ({ id: '9', region: '25', part: 'Ніжинський район', raion: true, type: 'air_raid', level: 'yellow', threats: [], since: '2026-12-23T18:00:00Z', ...over });
  const all = (country: UaRegionAlarm[] | null) => regionStates({ ...file([]), country }, after(0));

  it('an oblast is under an alarm in part, unless it is for all of it or for each raion', () => {
    expect(all([far()])).toMatchObject([{ uid: '25', partial: true, level: 'yellow' }]);
    expect(all([far({ part: null, raion: false })])).toMatchObject([{ partial: false }]);
    const each = ['a', 'b', 'c', 'd', 'e'].map((part) => far({ id: part, part }));
    expect(all(each)).toMatchObject([{ partial: false }]);
    // Red in one raion of five: the colour is told, and that it is not everywhere.
    expect(all([...each.slice(1), far({ level: 'red', part: 'a' })])).toMatchObject([{ partial: true, level: 'red' }]);
  });

  it('alarms open for over two weeks and places not known to us colour no oblast', () => {
    expect(all([far({ since: '2024-05-20T09:31:00Z' }), far({ region: null })])).toEqual([]);
    expect(all(null)).toEqual([]);
  });

  it('the button tells an alarm from none, and none from not knowing', () => {
    expect(uaBrief(null, false, after(0)).text).toBe('sprawdzam…');
    expect(uaBrief(null, true, after(0))).toEqual({ text: 'nie wiemy', level: 'unknown' });
    expect(uaBrief(file([alarm()]), false, after(4))).toEqual({ text: 'nie wiemy', level: 'unknown' });
    expect(uaBrief(file([]), false, after(0))).toEqual({ text: 'brak', near: true, level: 'none' });
    expect(uaBrief(file([alarm({ raions: ['40', '38'] }), alarm({ id: '2', raions: [], part: 'X', level: 'red' })]), false, after(0))).toEqual({ text: '3', near: true, level: 'red' });
  });
});
