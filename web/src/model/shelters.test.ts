import { expect, it, vi } from 'vitest';
import { fromGrid, toGrid } from './puwg1992';
import { distanceText, nearest, type ShelterIndex, type ShelterRow } from './shelters';

const at = { lat: 52, lon: 21 };
const files: Record<string, ShelterRow[]> = {
  a: [[52.01, 21, 'A blisko', 1], [52.2, 21, 'A daleko', 0], [null, null, 'A bez miejsca', 0]],
  b: [[51.999, 21, 'B za granicą powiatu', 0, 3]],
  c: [[54, 19, 'C', 0]],
};
const index: ShelterIndex = { date: '2026-12-21', total: 6, unplaced: 1, counties: { c: [54, 19, 54, 19], a: [52.01, 21, 52.2, 21], b: [51.999, 21, 51.999, 21] } };

it('finds the nearest points across a border and reads no farther county', async () => {
  const read = vi.fn(async (code: string) => files[code]);
  const found = await nearest(at, index, read, null, 2);
  expect(found.map((s) => s.address)).toEqual(['B za granicą powiatu', 'A blisko']);
  expect(found[0]).toMatchObject({ count: 3, access: 'always' });
  expect(Math.round(found[0].metres)).toBe(111);
  expect(read.mock.calls.flat()).toEqual(['b', 'a']);
});

it('looks farther when only one kind of availability is wanted', async () => {
  const found = await nearest(at, index, async (code) => files[code], 'always', 2);
  expect(found.map((s) => s.address)).toEqual(['B za granicą powiatu', 'A daleko']);
});

it('says distances no more exactly than they are known', () => {
  expect([3, 347, 996, 1240, 12_345].map(distanceText)).toEqual(['10 m', '350 m', '1 km', '1,2 km', '12 km']);
});

it('knows the Polish grid: the same address as GUGiK gives in both systems', () => {
  const p = toGrid(52.2285039400028, 21.0131357415734);
  expect(Math.hypot(p.x - 637449.78, p.y - 486626.01)).toBeLessThan(0.1);
  const back = fromGrid(p.x, p.y);
  expect(back.lat).toBeCloseTo(52.2285039, 6);
  expect(back.lon).toBeCloseTo(21.0131357, 6);
});
