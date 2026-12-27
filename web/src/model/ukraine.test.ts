import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import geo from '../../public/geo/rejony-ua.json';
import regions from '../../public/geo/obwody-ua.json';
import country from '../../public/geo/rejony-cale-ua.json';
import { KM_TO_POLAND, RAIONS, REGIONS } from './raions';
import { alarmText, raionStates, regionStates, raionMarks, sinceText, standingStates, standingText, uaAnswer, uaBrief, uaFreshness, type UaAlarm, type UaFile, type UaRegionAlarm } from './ukraine';

const at = '2026-12-23T19:50:00Z';
const alarm = (over: Partial<UaAlarm> = {}): UaAlarm => ({ id: '1', raions: ['40'], part: null, type: 'air_raid', level: 'yellow', threats: ['drones'], since: '2026-12-23T19:29:00Z', ...over });
const file = (alarms: UaAlarm[]): UaFile => ({ last_check: at, last_success: at, last_error: null, source_updated: at, last_modified: null, alarms });
const after = (min: number) => new Date(Date.parse(at) + min * 60_000);

describe('alarms in Ukraine', () => {
  it('every raion has a shape', () => {
    expect(geo.features.map((f) => f.properties.uid).sort()).toEqual(RAIONS.map((r) => r.uid).sort());
    expect(regions.features.map((f) => f.properties.uid).sort()).toEqual(REGIONS.map((r) => r.uid).sort());
  });

  it('the distances to Poland are those of the shapes', () => {
    const poland = JSON.parse(readFileSync(new URL('../../public/geo/wojewodztwa.geojson', import.meta.url), 'utf8')) as typeof geo;
    const km = ([lon, lat]: number[]) => [lon * 111.2 * Math.cos((50 * Math.PI) / 180), lat * 111.2];
    const points = (g: { type: string; coordinates: unknown }) => ((g.type === 'Polygon' ? [g.coordinates] : g.coordinates) as number[][][][]).flat(2).map(km);
    const border = poland.features.flatMap((f) => points(f.geometry)).filter(([x]) => x > km([22, 0])[0]);
    for (const f of geo.features) {
      const ends = points(f.geometry);
      const near = Math.min(...border.map(([x, y]) => Math.min(...ends.map(([a, b]) => Math.hypot(a - x, b - y)))));
      // Between corners of the outlines, not between the lines, so a little more at most.
      expect(Math.abs(near - KM_TO_POLAND[f.properties.uid]), f.properties.uid).toBeLessThan(3);
    }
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

  it('on the map of the country an alarm colours its own raion, a commune its raion in part', () => {
    const places = country.features.map((f) => f.properties);
    const marks = (list: UaRegionAlarm[]) => raionMarks({ ...file([]), country: list }, after(0), places).flatMap((m, i) => (m ? [[places[i].raion, m.level, m.partial]] : []));
    const commune = far({ region: '9', part: 'Нікопольська територіальна громада', raion: false, within: 'Нікопольський район', level: 'red' });
    expect(marks([far()])).toEqual([['Ніжинський район', 'yellow', false]]);
    expect(marks([commune])).toEqual([['Нікопольський район', 'red', true]]);
    expect(marks([commune, far({ region: '9', part: 'Нікопольський район' })])).toEqual([['Нікопольський район', 'yellow', false]]);
    expect(marks([far({ region: '22', part: 'Куп’янський район' })])).toEqual([["Куп'янський район", 'yellow', false]]);
    expect(marks([far({ part: null, raion: false })])).toHaveLength(5);
    expect(marks([far({ region: '31', part: null, raion: false })])).toEqual([[null, 'yellow', false]]);
    const city = { ...commune, part: 'м. Нікополь', within: null };
    expect(marks([city, commune])).toEqual([['Нікопольський район', 'red', true]]);
    expect(marks([{ ...city, since: '2026-12-23T18:01:00Z' }, commune])).toHaveLength(7);
    // Without a raion we know, it is somewhere in the region.
    expect(marks([{ ...commune, within: undefined }])).toHaveLength(7);
    expect(marks([{ ...commune, within: undefined }]).every((m) => m[2])).toBe(true);
    expect(marks([far({ since: '2022-12-10T22:22:00Z' })])).toEqual([]);
  });

  it('a place under an alarm for years is told as such, never as without one', () => {
    const country = [far({ region: '29', part: null, since: '2022-12-10T22:22:00Z' }), far({ region: '22', part: 'громада', since: '2024-05-20T09:31:00Z' }), far({ region: '25' })];
    const [kharkiv, crimea, ...rest] = standingStates({ ...file([]), country }, after(0));
    expect(rest).toEqual([]);
    expect(standingText(crimea, true)).toBe('alarm trwa stale od 10 grudnia 2022');
    expect(standingText(crimea, false)).toBe('przy ostatnim odczycie alarm trwał stale od 10 grudnia 2022');
    expect(standingText(kharkiv, true)).toBe('bez nowego alarmu, ale w części obwodu alarm trwa stale od 20 maja 2024');
    expect(standingStates({ ...file([]), country: null }, after(0))).toEqual([]);
  });

  it('the answer of the page says where, since when and how high, and never "none" without knowing', () => {
    const say = (alarms: UaAlarm[], min = 0) => uaAnswer(file(alarms), false, after(min));
    expect(say([alarm()])).toEqual({ title: 'Alarm w 1 rejonie przy Polsce', text: 'Trwa od 20:29. Najwyższy poziom: żółty (drony).', level: 'yellow' });
    expect(say([alarm({ raions: ['40', '38'] }), alarm({ id: '2', raions: ['93'], level: 'red', since: '2026-12-23T19:40:00Z' })])).toEqual({ title: 'Alarm w 3 rejonach przy Polsce', text: 'Pierwszy trwa od 20:29. Najwyższy poziom: czerwony (rakiety lub zmasowany atak).', level: 'red' });
    expect(say([alarm(), alarm({ id: '2', raions: [], part: 'X' })]).title).toBe('Alarm w 2 miejscach przy Polsce');
    expect(say([])).toMatchObject({ title: 'Przy Polsce nie ma teraz alarmu', level: 'none' });
    for (const [answer, text] of [[say([], 4), 'nie było wtedy alarmu'], [say([alarm()], 4), 'Alarm trwał wtedy w 1 rejonie'], [say([], 61), 'Nie mamy aktualnych danych'], [uaAnswer(null, true, after(0)), 'Nie mamy aktualnych danych']] as const) {
      expect(answer).toMatchObject({ title: 'Nie wiemy, czy przy Polsce trwa alarm', level: 'unknown' });
      expect(answer.text).toContain(text);
    }
    expect(uaAnswer(null, false, after(0)).title).toBe('Sprawdzam alarmy…');
  });

  it('the button tells an alarm from none, and none from not knowing', () => {
    expect(uaBrief(null, false, after(0)).text).toBe('sprawdzam…');
    expect(uaBrief(null, true, after(0))).toEqual({ text: 'nie wiemy', level: 'unknown' });
    expect(uaBrief(file([alarm()]), false, after(4))).toEqual({ text: 'nie wiemy', level: 'unknown' });
    expect(uaBrief(file([]), false, after(0))).toEqual({ text: 'brak', near: true, level: 'none' });
    expect(uaBrief(file([alarm({ raions: ['40', '38'] }), alarm({ id: '2', raions: [], part: 'X', level: 'red' })]), false, after(0))).toEqual({ text: '3', near: true, level: 'red' });
  });
});
