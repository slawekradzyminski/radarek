import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { beside, besidePoland, citiesAt, countySpots, fitting, warningLabels, type Spot } from './mapLabels';
import type { Snapshot, Source } from '../types';

const spot = (code: string, lat: number, lon: number, text = 'Gęsta mgła'): Spot => ({ code, text, lat, lon });

it('neighbouring areas share a label on one of them; a distant one has its own', () => {
  const labels = warningLabels([spot('far', 54, 22), spot('a', 51, 16), spot('b', 51.3, 16), spot('c', 51.6, 16)]);
  expect(labels).toEqual([
    { text: 'Gęsta mgła', lat: 51.3, lon: 16, size: 3, minor: false, codes: ['a', 'b', 'c'] },
    { text: 'Gęsta mgła', lat: 54, lon: 22, size: 1, minor: false, codes: ['far'] },
  ]);
});

it('another warning next door is another label', () => {
  expect(warningLabels([spot('a', 51, 16), spot('b', 51.1, 16, 'Silny wiatr')])).toHaveLength(2);
});

it('a county names its warnings in force, and only those', () => {
  const sources = [{ id: 'm', category: 'meteo' }, { id: 'h', category: 'hydro', scope: 'voivodeship' }] as Source[];
  const alerts = [['w', 'm', 'Silny wiatr'], ['f', 'm', 'Gęsta mgła'], ['h', 'h', 'Susza'], ['o', 'm', 'Upał']].map(([key, source, title]) => ({ key, source, title }));
  const on = (key: string, covers_now = true) => ({ key, covers_now });
  const snap = { alerts, by_area: { '0201': [on('w'), on('f'), on('h'), on('o', false)], '0202': [on('o', false)] } } as unknown as Snapshot;
  const counties = [{ teryt: '0201', lx: 16, ly: 51 }, { teryt: '0202', lx: 17, ly: 51 }];
  expect(countySpots(snap, sources, new Set(['meteo', 'hydro']), counties)).toEqual([spot('0201', 51, 16, 'Gęsta mgła, Silny wiatr')]);
});

it('of two names in one place the first stays', () => {
  const [a, b, c] = [{ x: 0, y: 0, w: 10, h: 10 }, { x: 5, y: 5, w: 10, h: 10 }, { x: 12, y: 12, w: 5, h: 5 }];
  expect(fitting([[a], [b], [c]])).toEqual([a, c]);
  expect(fitting([[a], [b, c]])).toEqual([a, c]);
});

it('a name keeps off what is taken and does not cross the edge', () => {
  const [a, b, c] = [{ x: 0, y: 0, w: 10, h: 10 }, { x: 20, y: 0, w: 10, h: 10 }, { x: 40, y: 0, w: 10, h: 10 }];
  expect(fitting([[a, b, c]], [{ x: 5, y: 5, w: 2, h: 2 }])).toEqual([b]);
  expect(fitting([[c, b]], [], { x: 0, y: 0, w: 45, h: 20 })).toEqual([b]);
});

// The map beside the panel in windows of 768×1024, 1024×768 and 1440×900, less the legend.
it.each([[388, 940], [644, 670], [960, 840]])('on a map of %i×%i the button beside Poland covers no county', (w, h) => {
  const geo = JSON.parse(readFileSync(new URL('../../public/geo/powiaty.geojson', import.meta.url), 'utf8')) as GeoJSON.FeatureCollection<GeoJSON.Polygon | GeoJSON.MultiPolygon>;
  const mercator = (lat: number) => Math.asinh(Math.tan((lat * Math.PI) / 180)) * (180 / Math.PI);
  // As fitPoland does: the bounds of Poland, an edge of 24 px, zoom in quarters.
  const [west, east, south, north] = [14.1, 24.15, mercator(49), mercator(54.85)];
  const zoom = Math.floor(4 * Math.log2(Math.min((w - 48) / (east - west), (h - 48) / (north - south)) * (360 / 256))) / 4;
  const scale = (256 * 2 ** zoom) / 360;
  const at = (lon: number, lat: number) => ({ x: w / 2 + (lon - (west + east) / 2) * scale, y: h / 2 - (mercator(lat) - (south + north) / 2) * scale });
  const button = { w: 114, h: 53 };
  const { x, y } = besidePoland(at(23.6, 49.7), at(24.15, 49).y, button, { w, h }, 112);
  expect(x >= 8 && y >= 112 && x + button.w <= w - 8 && y + button.h <= h - 8).toBe(true);
  const points = geo.features.flatMap(({ geometry: g }) => (g.type === 'Polygon' ? g.coordinates : g.coordinates.flat()).flat());
  const covered = points.map(([lon, lat]) => at(lon, lat)).filter((p) => p.x >= x && p.x <= x + button.w && p.y >= y && p.y <= y + button.h);
  expect(covered).toEqual([]);
});

it('a label goes beside its area, rather not over another coloured one', () => {
  const area = { x: 100, y: 100, w: 20, h: 20 };
  const [first] = beside(area, 60, 20);
  expect(first).toEqual({ x: 132, y: 100, w: 60, h: 20 });
  const [other] = beside(area, 60, 20, [{ x: 140, y: 90, w: 30, h: 30 }]);
  expect(other).toEqual({ x: 28, y: 100, w: 60, h: 20 });
});

it('the cities named far out are real codes, each once', () => {
  const { features } = JSON.parse(readFileSync(new URL('../../public/geo/powiaty.geojson', import.meta.url), 'utf8')) as { features: { properties: { teryt: string; kind: string; label: string } }[] };
  const labels = new Map(features.filter((f) => f.properties.kind === 'city').map((f) => [f.properties.teryt, f.properties.label]));
  expect(citiesAt(5).map((c) => labels.get(c))).toEqual(['Warszawa', 'Kraków', 'Gdańsk', 'Wrocław', 'Poznań', 'Lublin']);
  expect(citiesAt(7.5).map((c) => labels.get(c)).slice(6)).toEqual([
    'Szczecin', 'Łódź', 'Białystok', 'Katowice', 'Rzeszów', 'Olsztyn', 'Bydgoszcz', 'Kielce', 'Opole', 'Zielona Góra',
    'Koszalin', 'Suwałki', 'Częstochowa', 'Toruń', 'Radom', 'Gorzów Wielkopolski', 'Nowy Sącz', 'Chełm', 'Kalisz', 'Słupsk', 'Płock', 'Jelenia Góra',
  ]);
});
