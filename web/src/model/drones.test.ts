import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { droneLines, dronesByRegion, dronesFreshness, isOld, outsidePoland, type UaDrone } from './drones';

const NOW = new Date('2026-12-21T15:30:00Z');
const drone = (over: Partial<UaDrone> = {}): UaDrone => ({ id: '1', kind: 'uav', model: null, at: { lat: 51.2, lon: 24.7 }, heading: 250, place: 'Ковель', toward: true, region: '8', count: null, reports: 2, within_km: 4, seen: '2026-12-21T15:26:00Z', old: false, ...over });
const poland = JSON.parse(readFileSync(new URL('../../public/geo/wojewodztwa.geojson', import.meta.url), 'utf8')) as GeoJSON.FeatureCollection;

describe('drones over Ukraine', () => {
  it('tells where one flies apart from where it was reported', () => {
    expect(droneLines(drone({ count: 3 }), NOW)).toEqual(['Dron, grupa: 3', 'Leci w stronę: Ковель', '4 min temu, 2 zgłoszenia', 'Pozycja przybliżona, do ok. 4 km']);
    expect(droneLines(drone({ model: 'Shahed' }), NOW)[0]).toBe('Dron Shahed');
    expect(droneLines(drone({ toward: false }), NOW)[1]).toBe('Zgłoszony w: Ковель');
    expect(droneLines(drone({ at: null, place: null }), NOW)).toEqual(['Dron', 'Miejsce nieznane, podano tylko obwód', '4 min temu, 2 zgłoszenia']);
  });
  it('a position goes out of date by its own time', () => {
    expect([drone(), drone({ seen: '2026-12-21T15:22:00Z' }), drone({ old: true })].map((d) => isOld(d, NOW))).toEqual([false, true, true]);
  });
  it('a list goes out of date, and then says nothing', () => {
    const at = (source_time: string) => dronesFreshness({ source_time, drones: [], missed: 0 }, NOW);
    expect([at('2026-12-21T15:28:00Z'), at('2026-12-21T15:25:00Z'), at('2026-12-21T15:19:00Z'), dronesFreshness(null, NOW)]).toEqual(['fresh', 'stale', 'gone', 'gone']);
  });
  it('counts by region, the unknown last', () => {
    expect(dronesByRegion([drone({ region: null }), drone({ region: null }), drone(), drone({ region: '25' }), drone({ region: '25' })]).map((r) => [r.name, r.count])).toEqual([['obwód czernihowski', 2], ['obwód wołyński', 1], ['inne miejsce', 2]]);
  });
  it('leaves out a point in Poland, and keeps one just across the border', () => {
    const at = (id: string, lat: number, lon: number) => drone({ id, at: { lat, lon } });
    const kept = outsidePoland([at('Lublin', 51.25, 22.57), at('Przemyśl', 49.78, 22.77), at('Lwów', 49.84, 24.03), at('Jaworów', 49.94, 23.39), at('Kijów', 50.45, 30.52), drone({ id: 'obwód', at: null })], poland);
    expect(kept.map((d) => d.id)).toEqual(['Lwów', 'Jaworów', 'Kijów', 'obwód']);
  });
});
