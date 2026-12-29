import { describe, expect, it } from 'vitest';
import { dronesResponse, parseDrones } from './drones';

/** Made up, in the shape NEPTUN had on 29 December 2026. */
const threat = (over: Record<string, unknown> = {}) => ({
  id: 'trk_1', type: 'uav', title: 'БпЛА', region: 'Волинська область', district: '', locality: 'Ковель', lat: 51.21544, lon: 24.70812, heading: 254.108,
  sourceCount: 5, count: 2, updatedAt: '2026-12-21T15:29:51Z', confirmedAt: '2026-12-21T15:27:00Z', status: 'active', uncertaintyKm: 4, destination: true, ...over,
});
const body = (...threats: unknown[]) => JSON.stringify({ serverTime: '2026-12-21T15:30:00.500Z', threats });

describe('parseDrones', () => {
  it('keeps what the source knows of a drone, at the time of its position', () => {
    expect(parseDrones(body(threat()))).toEqual({
      source_time: '2026-12-21T15:30:00.500Z',
      missed: 0,
      missiles: [],
      drones: [{ id: 'trk_1', kind: 'uav', model: null, at: { lat: 51.215, lon: 24.708 }, heading: 254, place: 'Ковель', toward: true, region: '8', count: 2, reports: 5, within_km: 4, seen: '2026-12-21T15:27:00.000Z', old: false }],
    });
  });
  it('names the model only when the title does', () => {
    const models = ['БпЛА', 'Шахед', 'Реактивний БпЛА', 'Реактивний шахед', 'Гербера'].map((title) => parseDrones(body(threat({ title }))).drones[0].model);
    expect(models).toEqual([null, 'Shahed', 'odrzutowy', 'odrzutowy Shahed', 'Gerbera']);
    expect(parseDrones(body(threat({ locality: 'Шахед' }))).drones[0].model).toBeNull();
  });
  it('gives no point and no course when only the oblast was named', () => {
    expect(parseDrones(body(threat({ areaOnly: true }))).drones[0]).toMatchObject({ at: null, heading: null, place: null, region: '8' });
  });
  it('leaves out aircraft and tracks that ended, and marks those out of date', () => {
    const read = parseDrones(body(threat({ type: 'mig31k' }), threat({ type: 'unknown' }), threat({ status: 'resolved' }), threat({ id: 'old', status: 'stale' }), threat({ id: 'fpv', type: 'fpv' })));
    expect(read.missed).toBe(0);
    expect(read.drones.map((d) => [d.id, d.old])).toEqual([['old', true], ['fpv', false]]);
  });
  it('keeps missiles apart from the drones, with the model from the title', () => {
    const titles = [['missile', 'Крилата ракета'], ['missile', 'Калібр'], ['missile', 'Х-101'], ['ballistic', 'Іскандер-М'], ['kab', 'Керована авіабомба']];
    const read = parseDrones(body(threat(), ...titles.map(([type, title]) => threat({ type, title }))));
    expect([read.drones.length, read.missed]).toEqual([1, 0]);
    expect(read.missiles!.map((d) => [d.kind, d.model])).toEqual([['missile', null], ['missile', 'Kalibr'], ['missile', 'Ch-101'], ['ballistic', 'Iskander'], ['kab', null]]);
  });
  it('counts what it cannot read, and keeps the rest', () => {
    const read = parseDrones(body(threat({ lat: null }), threat({ lon: null }), threat({ lat: 91 }), threat({ lon: 181 }), threat({ confirmedAt: null, updatedAt: 'x' }), threat({ type: 'new-kind' }), null, threat()));
    expect([read.missed, read.drones.length]).toEqual([7, 1]);
  });
  it('an unknown region is not guessed, and a missing course is not north', () => {
    expect(parseDrones(body(threat({ region: 'Чорне море', heading: null }))).drones[0]).toMatchObject({ region: null, heading: null });
  });
  it('refuses an answer that is not a list', () => {
    for (const bad of ['{}', 'null', '{"serverTime":"2026-12-21T15:30:00Z"}', '{"threats":[]}']) expect(() => parseDrones(bad)).toThrow('not a list');
  });
});

describe('dronesResponse', () => {
  const from = (r: () => Response | Promise<Response>) => dronesResponse((async () => r()) as unknown as typeof fetch);
  it('answers with the list, which no browser keeps', async () => {
    const r = await from(() => new Response(body(threat())));
    expect([r.status, r.headers.get('cache-control')]).toEqual([200, 'no-store']);
    expect(await r.json()).toMatchObject({ drones: [{ id: 'trk_1' }] });
  });
  it('asks the source once for everyone, also after a failure', async () => {
    for (const [status, age] of [[200, 'max-age=15'], [503, 'max-age=5']] as const) {
      let [asked, kept] = [0, undefined as Response | undefined];
      const cache = { match: async () => kept?.clone(), put: async (_: unknown, r: Response) => void (kept = r) } as unknown as Cache;
      const fetcher = (async () => (asked++, new Response(body(threat()), { status }))) as unknown as typeof fetch;
      const [first, second] = [await dronesResponse(fetcher, cache), await dronesResponse(fetcher, cache)];
      expect([asked, kept!.headers.get('cache-control'), second.headers.get('cache-control'), second.status]).toEqual([1, age, 'no-store', first.status]);
      expect(await second.text()).toBe(await first.text());
    }
  });
  it('a failure is an error, never an empty list', async () => {
    const network = () => Promise.reject(new Error('down'));
    const answers = await Promise.all([from(() => new Response('', { status: 503 })), from(() => new Response('<html>')), from(network)]);
    expect(answers.map((r) => r.status)).toEqual([502, 502, 502]);
    const errors = await Promise.all(answers.map(async (r) => ((await r.json()) as { error: string }).error));
    expect(errors.map((e) => e.split(':')[0])).toEqual(['http', 'invalid_response', 'network']);
  });
});
