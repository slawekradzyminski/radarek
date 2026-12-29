import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { droneLines, dronesFreshness, hasLanded, isOld, nearest, outsidePoland, skyWords, type ShownDrone } from './drones';

const NOW = new Date('2026-12-21T15:30:00Z');
const drone = (over: Partial<ShownDrone> = {}): ShownDrone => ({ id: '1', kind: 'uav', model: null, at: { lat: 51.2, lon: 24.7 }, heading: 250, place: 'Ковель', toward: true, region: '8', count: null, reports: 2, within_km: 4, seen: '2026-12-21T15:26:00Z', old: false, poland_km: null, ...over });
const poland = JSON.parse(readFileSync(new URL('../../public/geo/wojewodztwa.geojson', import.meta.url), 'utf8')) as GeoJSON.FeatureCollection;

describe('drones over Ukraine', () => {
  it('tells where one flies apart from where it was reported', () => {
    expect(droneLines(drone({ count: 3 }), NOW)).toEqual(['Dron uderzeniowy, grupa: 3', 'Leci w stronę: Kowel, obwód wołyński', '4 min temu, 2 zgłoszenia', 'Pozycja przybliżona, do ok. 4 km']);
    expect(droneLines(drone({ model: 'Shahed' }), NOW)[0]).toBe('Dron uderzeniowy Shahed');
    expect(droneLines(drone({ toward: false }), NOW)[1]).toBe('Miejsce zgłoszenia: Kowel, obwód wołyński');
    expect(droneLines(drone({ place: 'Київ', region: '31' }), NOW)[1]).toBe('Leci w stronę: Kijów');
    expect([4, 44, 456].map((poland_km) => droneLines(drone({ poland_km }), NOW)[2])).toEqual(['Mniej niż 10 km od Polski', 'Ok. 40 km od Polski', 'Ok. 460 km od Polski']);
    expect(droneLines(drone({ at: null, place: null }), NOW)).toEqual(['Dron uderzeniowy', 'Podano tylko: obwód wołyński', '4 min temu, 2 zgłoszenia']);
  });
  it('a position goes out of date by its own time', () => {
    expect([drone(), drone({ seen: '2026-12-21T15:22:00Z' }), drone({ old: true })].map((d) => isOld(d, NOW))).toEqual([false, true, true]);
  });
  it('a list goes out of date, and then says nothing', () => {
    const at = (source_time: string) => dronesFreshness({ source_time, drones: [], missed: 0 }, NOW);
    expect([at('2026-12-21T15:28:00Z'), at('2026-12-21T15:25:00Z'), at('2026-12-21T15:19:00Z'), dronesFreshness(null, NOW)]).toEqual(['fresh', 'stale', 'gone', 'gone']);
  });
  it('a missile goes out of date sooner, and then has landed', () => {
    const at = (kind: ShownDrone['kind'], seen: string) => drone({ kind, seen: `2026-12-21T15:${seen}Z` });
    expect([at('uav', '24:00'), at('missile', '24:00'), at('ballistic', '28:00'), at('kab', '27:00')].map((d) => isOld(d, NOW))).toEqual([false, true, true, false]);
    expect([at('uav', '10:00'), at('missile', '19:00'), at('missile', '21:00'), at('ballistic', '24:00')].map((d) => hasLanded(d, NOW))).toEqual([false, true, false, true]);
  });
  it('counts in words, and finds the nearest one that is not out of date', () => {
    const list = [drone({ poland_km: 344 }), drone({ poland_km: 20, old: true }), drone({ kind: 'missile', poland_km: 512 }), drone({ kind: 'kab' }), drone({ kind: 'kab' })];
    expect(skyWords(list)).toBe('1 rakieta, 2 bomby, 2 drony');
    expect(nearest(list, NOW)).toEqual({ what: 'dron', far: 'ok. 340 km' });
    expect(nearest([drone()], NOW)).toBeNull();
  });
  it('leaves out a point in Poland, and keeps one just across the border', () => {
    const at = (id: string, lat: number, lon: number) => drone({ id, at: { lat, lon } });
    const kept = outsidePoland([at('Lublin', 51.25, 22.57), at('Przemyśl', 49.78, 22.77), at('Lwów', 49.84, 24.03), at('Jaworów', 49.94, 23.39), at('Kijów', 50.45, 30.52), drone({ id: 'obwód', at: null })], poland);
    expect(kept.map((d) => d.id)).toEqual(['Lwów', 'Jaworów', 'Kijów', 'obwód']);
    const [lviv, yavoriv, kyiv, region] = kept.map((d) => d.poland_km);
    expect(lviv).toBeGreaterThan(55);
    expect(lviv).toBeLessThan(70);
    expect(yavoriv).toBeLessThan(20);
    expect(kyiv).toBeGreaterThan(430);
    expect(kyiv).toBeLessThan(490);
    expect(region).toBeNull();
    // Without the shape: only those that cannot be in Poland, and no distance.
    expect(outsidePoland([at('Lwów', 49.84, 24.03), at('Kijów', 50.45, 30.52)], null).map((d) => [d.id, d.poland_km])).toEqual([['Kijów', null]]);
  });
});
