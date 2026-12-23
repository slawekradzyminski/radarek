import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

type Shapes = GeoJSON.FeatureCollection<GeoJSON.Polygon | GeoJSON.MultiPolygon, { name?: string; label?: string }>;
const read = (file: string) => JSON.parse(readFileSync(new URL(`../../public/geo/${file}`, import.meta.url), 'utf8')) as Shapes;

const inRing = ([x, y]: number[], ring: GeoJSON.Position[]) =>
  ring.reduce((odd, [ax, ay], i) => {
    const [bx, by] = ring[(i + 1) % ring.length];
    return ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax ? !odd : odd;
  }, false);
const covers = (g: GeoJSON.Polygon | GeoJSON.MultiPolygon, at: number[]) =>
  (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).some((rings) => rings.filter((r) => inRing(at, r)).length % 2 === 1);

const counties = read('powiaty.geojson').features;
const abroad = read('sasiedzi.json').features.filter((f) => f.properties.name === 'ląd');
const what = (at: number[]) => counties.find((f) => covers(f.geometry, at))?.properties.label ?? (abroad.some((f) => covers(f.geometry, at)) ? 'zagranica' : 'woda');

it.each([
  ['Zalew Wiślany', [19.55, 54.35], 'woda'],
  ['Cieśnina Pilawska', [19.895, 54.644], 'woda'],
  ['Mierzeja za granicą', [19.75, 54.53], 'zagranica'],
  ['Mierzeja, Krynica Morska', [19.44, 54.38], 'powiat nowodworski'],
  ['Zalew Szczeciński', [14.45, 53.8], 'woda'],
  ['Dziwna', [14.725, 53.988], 'woda'],
  ['Uznam za granicą', [14.15, 53.92], 'zagranica'],
  ['Świnoujście', [14.245, 53.905], 'Świnoujście'],
  ['Zatoka Pucka', [18.55, 54.68], 'woda'],
  ['Hel', [18.795, 54.612], 'powiat pucki'],
])('%s', (_, at, expected) => {
  expect(what(at as number[])).toBe(expected);
});
