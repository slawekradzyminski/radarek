import { describe, expect, it } from 'vitest';
import type { FireFile } from '../src/model/fire';
import { parseFire, refreshFire } from './fire';

const at = new Date('2027-07-10T12:00:00Z');
const row = (i: number, over: Record<string, unknown> = {}) => ({ attributes: { strefa: `s_${i}_a`, data: '2027-07-10', godz: '13', kod: '3', ...over } });
const list = (...first: ReturnType<typeof row>[]) => [...first, ...Array.from({ length: 60 - first.length }, (_, i) => row(i + first.length))];
const body = (features: unknown[], more = {}) => JSON.stringify({ features, ...more });

describe('danger of forest fires', () => {
  it('reads the code and the Polish hour of a zone', () => {
    const zones = parseFire(body(list(row(0, { godz: '9', kod: '-1' }))), at);
    expect(zones).toHaveLength(60);
    expect(zones.slice(0, 2)).toEqual([{ zone: 's_0_a', code: -1, at: '2027-07-10T07:00:00.000Z' }, { zone: 's_1_a', code: 3, at: '2027-07-10T11:00:00.000Z' }]);
  });

  it('takes the newest hour of a zone given twice', () => {
    expect(parseFire(body([...list(), row(0, { godz: '9', kod: '1' })]), at)[0].code).toBe(3);
  });

  it.each([
    ['an error with HTTP 200', JSON.stringify({ error: { message: 'x' } })],
    ['a cut list', body(list(), { exceededTransferLimit: true })],
    ['too few zones', body([row(0)])],
    ['an unknown code', body(list(row(0, { kod: '4' })))],
    ['no code', body(list(row(0, { kod: null })))],
    ['two degrees for one hour', body([...list(), row(0, { kod: '1' })])],
    ['a far date', body(list(row(0, { data: '2027-07-20' })))],
  ])('rejects %s', (_name, text) => {
    expect(() => parseFire(text, at)).toThrow();
  });

  it('keeps the last degrees when a read fails', async () => {
    let value: string | null = null;
    const kv = { get: async () => value, put: async (_k: string, v: string) => void (value = v) };
    const file = () => JSON.parse(value!) as FireFile;
    await refreshFire(kv, at, async () => ({ body: body(list()) }));
    const later = new Date('2027-07-10T12:10:00Z');
    await refreshFire(kv, later, async () => ({ failed: 'http: HTTP 500' }));
    expect(file()).toMatchObject({ last_check: later.toISOString(), last_success: at.toISOString(), last_error: 'http: HTTP 500' });
    await refreshFire(kv, later, async () => ({ body: '{}' }));
    expect(file().last_error).toMatch(/^invalid_response: /);
    expect(file().zones).toHaveLength(60);
  });
});
