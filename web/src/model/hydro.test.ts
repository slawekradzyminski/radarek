import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { areasOf, countyAt, hydroIndex, hydroShapes, inside, meaningOf, reaches, type HydroGeo } from './hydro';
import type { Alert, Snapshot, Source } from '../types';

const read = (name: string) => JSON.parse(readFileSync(new URL(`../../public/geo/${name}`, import.meta.url), 'utf8'));
const geo = read('obszary-hydro.json') as HydroGeo;
const index = hydroIndex(geo);
const BRYNICA = 'Z_K_SL_2126_A';
const sources = [{ id: 'imgw-hydro', category: 'hydro', scope: 'voivodeship' }] as Source[];
const alert = (over: Partial<Alert>) => ({ key: 'a', source: 'imgw-hydro', state: 'active', title: 'Wezbranie', level: '2', parts: [BRYNICA], areas: ['24'], ...over }) as Alert;
const snap = (alerts: Alert[], state = 'current') => ({ alerts, sources: [{ id: 'imgw-hydro', state }], by_area: {} }) as unknown as Snapshot;
const all = new Set(['hydro']);

describe('hydro areas', () => {
  it('a county is reached, not reached, or not known', () => {
    const [inArea] = index.get(BRYNICA)!.counties;
    expect(reaches(alert({}), inArea, index)).toBe(true);
    expect(reaches(alert({}), '2201', index)).toBe(false);
    expect(reaches(alert({}), inArea, null)).toBeNull();
    expect(reaches(alert({ parts: undefined }), inArea, index)).toBeNull();
  });

  it('one unknown code leaves the whole warning to its voivodeship', () => {
    const half = alert({ parts: [BRYNICA, 'Z_TEST_LD_1'] });
    expect(areasOf(half, index)).toBeNull();
    expect(hydroShapes(snap([half]), sources, all, index).size).toBe(0);
  });

  it('high water wins over a drought in the same area', () => {
    const drought = alert({ key: 'd', title: 'Susza hydrologiczna', level: '-1' });
    expect(hydroShapes(snap([alert({}), drought]), sources, all, index).get(BRYNICA)).toEqual({ kind: 'high', stale: false });
    expect(hydroShapes(snap([drought, alert({})]), sources, all, index).get(BRYNICA)!.kind).toBe('high');
    expect(hydroShapes(snap([drought], 'stale'), sources, all, index).get(BRYNICA)).toEqual({ kind: 'drought', stale: true });
  });

  it('only warnings in force are drawn', () => {
    for (const state of ['upcoming', 'expired', 'withdrawn'] as const) expect(hydroShapes(snap([alert({ state })]), sources, all, index).size).toBe(0);
    // Before the list is opened, only the highest level.
    expect(hydroShapes(snap([alert({})]), sources, all, index, (a) => a.level === '3').size).toBe(0);
  });
});

it('names are explained in plain words, an unknown one is left alone', () => {
  expect(meaningOf({ title: 'Susza hydrologiczna' })).toContain('bardzo mało wody');
  expect(meaningOf({ title: 'Wezbranie z przekroczeniem stanów alarmowych' })).toContain('stan alarmowy');
  expect(meaningOf({ title: 'Wezbranie z przekroczeniem stanów ostrzegawczych' })).toContain('stan ostrzegawczy');
  expect(meaningOf({ title: 'Gwałtowne wzrosty stanów wody' })).toContain('szybko przybrać');
  expect(meaningOf({ title: 'Zjawiska lodowe' })).toBeNull();
});

describe('the map files', () => {
  const counties = read('powiaty.geojson') as GeoJSON.FeatureCollection<GeoJSON.Geometry, { teryt: string; lx: number; ly: number }>;

  it('every area has a shape and existing counties', () => {
    const codes = new Set(counties.features.map((f) => f.properties.teryt));
    expect(geo.features.length).toBeGreaterThan(500);
    expect(index.size).toBe(geo.features.length);
    for (const f of geo.features) {
      expect(f.geometry, f.properties.code).toBeTruthy();
      expect(f.properties.counties.length, f.properties.code).toBeGreaterThan(0);
      expect(f.properties.counties.every((c) => codes.has(c)), f.properties.code).toBe(true);
    }
  });

  it('a county IMGW lists beside a border river is reached too', () => {
    // The Vistula from Toruń to Tczew: the Pomeranian section, the county across the voivodeship border.
    expect(index.get('R_G_PM_2_A')!.counties).toEqual(expect.arrayContaining(['0406', '2214']));
  });

  it('rivers have names, the big ones on the border too', () => {
    const rivers = read('rzeki.json') as GeoJSON.FeatureCollection<GeoJSON.Geometry, { name: string; main: boolean }>;
    const main = rivers.features.filter((f) => f.properties.main).map((f) => f.properties.name);
    expect(main).toEqual(expect.arrayContaining(['Wisła', 'Odra', 'Warta', 'Bug', 'Nysa Łużycka']));
  });

  it('the sea is not land, but a gauge at the shore has its county', () => {
    const puck = counties.features.find((f) => f.properties.teryt === '2211')!;
    expect(inside(puck.geometry, 54.65, 18.6)).toBe(false); // Puck Bay
    expect(countyAt(counties, 54.6, 18.8)).toBe('2211'); // the harbour of Hel
    expect(countyAt(counties, 54.65, 18.62)).toBeNull(); // the middle of the bay
    expect(countyAt(counties, 52.23, 21.01)).toBe('1465');
  });

  it('finds the county of a point', () => {
    for (const f of counties.features) expect(inside(f.geometry, f.properties.ly, f.properties.lx), f.properties.teryt).toBe(true);
    expect(inside(counties.features[0].geometry, 40, 10)).toBe(false);
  });
});
