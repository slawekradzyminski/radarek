import { describe, expect, it } from 'vitest';
import geo from '../../public/geo/rejony-ua.json';
import regions from '../../public/geo/obwody-ua.json';
import country from '../../public/geo/rejony-cale-ua.json';
import { RAIONS, REGIONS } from './raions';
import { alarmText, onlyLevel, regionStates, raionMarks, sinceText, standingStates, standingText, uaAnswer, uaBrief, uaFreshness, type UaAlarm, type UaFile, type UaRegionAlarm } from './ukraine';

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

  it('red goes first, then the newest; the row tells of the alarm for the whole oblast', () => {
    const list = [far({ region: '8', since: '2026-12-23T19:00:00Z' }), far({ region: '9', since: '2026-12-23T19:40:00Z' }), far({ region: '10', level: 'red', since: '2026-12-23T18:00:00Z' })];
    for (const order of [list, [...list].reverse()]) expect(all(order).map((s) => s.uid)).toEqual(['10', '9', '8']);
    const [state] = all([far({ id: 'yellow', part: null }), far({ id: 'part', level: 'red', since: '2026-12-23T18:00:00Z' }), far({ id: 'whole', level: 'red', part: null })]);
    expect(state.alarms.map((a) => a.id)).toEqual(['whole', 'part', 'yellow']);
  });

  it('says that only the level is known, when no threat was named in an air alarm', () => {
    expect([alarm({ threats: [] }), alarm(), alarm({ type: 'artillery_shelling', threats: [] })].map(onlyLevel)).toEqual([true, false, false]);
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

  it('the answer of the page says where and how high, and never "none" without knowing', () => {
    const far = (id: string, region: string | null, over: Partial<UaRegionAlarm> = {}): UaRegionAlarm => ({ id, region, part: null, raion: false, type: 'air_raid', level: 'yellow', threats: ['drones'], since: '2026-12-23T19:29:00Z', ...over });
    const say = (country: UaRegionAlarm[] | null, min = 0) => uaAnswer({ ...file([]), country }, false, after(min));
    const crimea = far('9', '29', { since: '2022-12-10T22:00:00Z' });
    expect(say([far('1', '8'), crimea])).toEqual({ title: 'Alarm w 1 obwodzie', text: 'Najwyższy poziom: żółty (drony).', level: 'yellow' });
    expect(say([far('1', '8'), far('2', '27', { level: 'red' })])).toEqual({ title: 'Alarm w 2 obwodach', text: 'Najwyższy poziom: czerwony (rakiety lub zmasowany atak).', level: 'red' });
    // The city of Kyiv is no oblast, and a place may be unknown.
    expect(say([far('1', '8'), far('2', '31')]).title).toBe('Alarm w 2 miejscach');
    expect(say([far('1', null, { part: 'X', level: 'red' })])).toMatchObject({ title: 'Alarm w 1 miejscu', level: 'red' });
    expect(say([])).toEqual({ title: 'Na Ukrainie nie ma teraz nowych alarmów', text: '', level: 'none' });
    expect(say([crimea])).toMatchObject({ text: 'Trwają tylko alarmy dłuższe niż dwa tygodnie.', level: 'none' });
    for (const [answer, text] of [[say([], 4), 'Nie było wtedy bieżących alarmów'], [say([far('1', '8')], 4), 'Alarm trwał wtedy w 1 obwodzie'], [say(null), 'Nie mamy teraz listy'], [say([], 61), 'Nie mamy aktualnych danych'], [uaAnswer(null, true, after(0)), 'Nie mamy aktualnych danych']] as const) {
      expect(answer).toMatchObject({ title: 'Nie wiemy, gdzie na Ukrainie trwają alarmy', level: 'unknown' });
      expect(answer.text).toContain(text);
    }
    expect(uaAnswer(null, false, after(0)).title).toBe('Sprawdzam alarmy…');
  });

  it('the button tells an alarm from none, and none from not knowing', () => {
    expect(uaBrief(null, false, after(0)).text).toBe('sprawdzam…');
    expect(uaBrief(null, true, after(0))).toEqual({ text: 'nie wiemy', level: 'unknown' });
    expect(uaBrief(file([alarm()]), false, after(4))).toEqual({ text: 'nie wiemy', level: 'unknown' });
    expect(uaBrief(file([]), false, after(0))).toEqual({ text: 'brak', near: true, level: 'none' });
    expect(uaBrief(file([alarm({ raions: ['40', '38'] }), alarm({ id: '3' }), alarm({ id: '2', raions: [], part: 'X', level: 'red' })]), false, after(0))).toEqual({ text: '3', near: true, level: 'red' });
    // An alarm far from Poland is for the map behind the button, not for its text.
    expect(uaBrief({ ...file([]), country: [far()] }, false, after(0))).toMatchObject({ text: 'brak', level: 'none' });
  });
});
