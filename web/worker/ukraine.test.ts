import { describe, expect, it } from 'vitest';
import type { UaFile } from '../src/model/ukraine';
import { ALARMS_CRON, SOURCES_CRON, jobFor } from './schedule';
import { ABROAD_KEY, ALARMS_KEY, ALARMS_URL, parseAlarms, parseCountry, readAlarms, refreshAlarms } from './ukraine';

const at = new Date('2026-12-23T19:51:00Z');
const LVIV = 'Львівська область';
const row = (over: Record<string, unknown> = {}) => ({ id: 1, location_title: 'Ковельський район', location_type: 'raion', location_uid: '40', location_oblast: 'Волинська область', location_oblast_uid: 40, started_at: '2026-12-23T19:29:00.104Z', finished_at: null, alert_type: 'air_raid', alert_level: 'yellow', threats: [{ id: 5, threat_type: 'drones', level: 'yellow' }], ...over });
const body = (alerts: unknown[], updated = '2026/12/23 19:50:00 +0000') => JSON.stringify({ alerts, meta: { last_updated_at: updated, type: 'full' } });
const store = (first: UaFile | null = null) => {
  const values = new Map<string, string>(first ? [[ALARMS_KEY, JSON.stringify(first)]] : []);
  const writes: string[] = [];
  return {
    get: async (k: string) => values.get(k) ?? null,
    put: async (k: string, v: string) => void (writes.push(k), values.set(k, v)),
    file: () => JSON.parse(values.get(ALARMS_KEY)!) as UaFile,
    kept: () => JSON.parse(values.get(ABROAD_KEY) ?? '[]') as { seen_at: string; alert: { location_title: string } }[],
    writes,
  };
};
const answer = (status: number, text: string | null = null, seen: Request[] = []) =>
  (async (url: string, init: RequestInit) => {
    seen.push(new Request(url, init));
    return new Response(text, { status, headers: { 'last-modified': 'Wed, 23 Dec 2026 19:50:00 GMT' } });
  }) as unknown as typeof fetch;

describe('parseAlarms', () => {
  it('reads a raion by its own id and keeps other oblasts in the list of the country only', () => {
    const other = row({ id: 2, location_uid: '114', location_title: 'Сумський район', location_oblast: 'Сумська область' });
    expect(parseAlarms(body([row(), other]))).toMatchObject({
      alarms: [{ id: '1', raions: ['40'], part: null, type: 'air_raid', level: 'yellow', threats: ['drones'], since: '2026-12-23T19:29:00.104Z' }],
      country: [{ region: '8', part: 'Ковельський район', raion: true }, { region: '20', part: 'Сумський район', raion: true }],
      source_updated: '2026-12-23T19:50:00.000Z',
    });
  });

  it('spreads an oblast over its raions, and a commune or city marks its raion in part', () => {
    const [oblast, commune, city] = parseAlarms(body([
      row({ location_type: 'oblast', location_uid: '27', location_title: LVIV, location_oblast: LVIV }),
      row({ location_type: 'hromada', location_uid: '900', location_title: 'Рава-Руська територіальна громада', location_oblast: LVIV, location_raion: 'Львівський район' }),
      row({ location_type: 'city', location_uid: '901', location_title: 'м. Львів', location_oblast: LVIV, location_raion: 'Львівський район' }),
    ])).alarms;
    expect(oblast).toMatchObject({ raions: ['88', '89', '90', '91', '92', '93', '94'], part: null });
    expect(commune).toMatchObject({ raions: ['90'], part: 'Рава-Руська територіальна громада' });
    expect(city).toMatchObject({ raions: ['90'], part: 'м. Львів' });
  });

  it('keeps a place it does not know, without guessing where it is', () => {
    const rows = [row({ location_uid: '999', location_title: 'Новий район' }), row({ location_type: 'hromada', location_title: 'Громада' }), row({ location_type: 'unknown', location_title: 'Щось' })];
    expect(parseAlarms(body(rows)).alarms.map((a) => [a.raions, a.part])).toEqual([[[], 'Новий район'], [[], 'Громада'], [[], 'Щось']]);
  });

  it('takes a missing level as red, a missing threat as not given, and drops an ended alarm', () => {
    const [a, ...more] = parseAlarms(body([row({ alert_level: undefined, threats: undefined }), row({ finished_at: '2026-12-23T19:40:00Z' })])).alarms;
    expect(a).toMatchObject({ level: 'red', threats: [] });
    expect(more).toEqual([]);
    expect(parseAlarms(body([])).alarms).toEqual([]);
  });

  it('refuses the whole list when a part of it cannot be read', () => {
    for (const bad of ['{"message":"x"}', body([row(), row({ started_at: 'wczoraj' })]), body([row({ location_oblast: null })]), body([row({ alert_type: null })]), '{"alerts":[],"meta":{"type":"partial"}}']) {
      expect(() => parseAlarms(bad)).toThrow();
    }
  });
});

describe('parseCountry', () => {
  it('knows a whole region by its id, also Kyiv and Crimea, and a part of one by its oblast', () => {
    const rows = [
      row({ location_type: 'oblast', location_uid: '25', location_title: 'Чернігівська область', location_oblast: 'Чернігівська область' }),
      row({ location_type: 'city', location_uid: '31', location_title: 'м. Київ', location_oblast: 'м. Київ' }),
      row({ location_type: 'oblast', location_uid: '29', location_title: 'Автономна Республіка Крим', location_oblast: 'Автономна Республіка Крим' }),
      row({ location_type: 'hromada', location_uid: '900', location_title: 'Громада', location_oblast: 'Харківська область', location_raion: 'Чугуївський район' }),
      row({ location_type: 'raion', location_uid: '901', location_title: 'Район', location_oblast: 'Нова область' }),
    ];
    expect(parseCountry(rows)!.map((a) => a.within)).toEqual([null, null, null, 'Чугуївський район', null]);
    expect(parseCountry(rows)!.map((a) => [a.region, a.part, a.raion])).toEqual([['25', null, false], ['31', null, false], ['29', null, false], ['22', 'Громада', false], [null, 'Район', true]]);
  });

  it('an odd alarm far away makes the country unknown, not the oblasts next to Poland', () => {
    const read = parseAlarms(body([row(), row({ location_oblast: 'Сумська область', started_at: 'x' })]));
    expect(read.country).toBeNull();
    expect(read.alarms).toHaveLength(1);
  });
});

describe('alerts of other countries', () => {
  // Made up: no real one has been seen yet.
  const lithuania = row({ id: 70, location_uid: '5001', location_title: 'Vilniaus apskritis', location_type: 'oblast', location_oblast: 'Vilniaus apskritis', alert_level: undefined });
  const poland = row({ id: 71, location_uid: '5002', location_title: 'Люблінське воєводство', location_type: 'oblast', location_oblast: 'Люблінське воєводство', threats: [] });

  it('are a list of their own, not places in Ukraine', () => {
    const read = parseAlarms(body([row(), lithuania, poland]));
    expect(read.alarms).toHaveLength(1);
    expect(read.country).toHaveLength(1);
    expect(read.abroad).toMatchObject([{ id: '70', place: 'Vilniaus apskritis', within: null, poland: false, threats: ['drones'] }, { id: '71', poland: true }]);
  });

  it('one that ended is not listed', () => {
    expect(parseAlarms(body([row(), { ...lithuania, finished_at: '2026-12-23T19:45:00Z' }])).abroad).toEqual([]);
  });

  it('do not fail the alarms near Poland, whatever their shape', () => {
    const odd = [{ ...lithuania, location_oblast: null }, { ...lithuania, started_at: 'x' }, { ...lithuania, alert_type: null, id: null }];
    const read = parseAlarms(body([row(), ...odd]));
    expect(read.alarms).toHaveLength(1);
    expect(read.country).toHaveLength(1);
    expect(read.abroad).toHaveLength(1);
    expect(read.raw).toHaveLength(3);
  });

  it('a Ukrainian place we do not know is never taken for one', () => {
    const renamed = row({ id: 3, location_uid: '9', location_type: 'oblast', location_title: 'Січеславська область', location_oblast: 'Січеславська область' });
    const unknown = row({ id: 4, location_uid: '999', location_title: 'Новий район', location_oblast: 'Нова область' });
    expect(parseAlarms(body([renamed, unknown])).abroad).toEqual([]);
    expect(parseAlarms(body([renamed, unknown])).country).toHaveLength(2);
    // Without its oblast it could be next to Poland, so the list is refused.
    for (const x of [row({ location_oblast: null }), row({ location_uid: '900', location_type: 'city', location_title: 'м. Рава-Руська', location_oblast: null })]) expect(() => parseAlarms(body([x]))).toThrow();
  });

  it('are kept as they came, once for each place', async () => {
    const kv = store();
    await refreshAlarms(kv, 't', at, answer(200, body([row(), lithuania])));
    await refreshAlarms(kv, 't', new Date('2026-12-23T19:52:00Z'), answer(200, body([row(), { ...lithuania, id: 80 }, poland])));
    await refreshAlarms(kv, 't', new Date('2026-12-23T19:53:00Z'), answer(200, body([row(), lithuania, poland])));
    expect(kv.kept()).toEqual([{ seen_at: at.toISOString(), alert: JSON.parse(JSON.stringify(lithuania)) }, { seen_at: '2026-12-23T19:52:00.000Z', alert: poland }]);
    expect(kv.writes.filter((k) => k === ABROAD_KEY)).toHaveLength(2);
    expect(kv.file().abroad).toHaveLength(2);
  });

  it('a failure to keep them leaves the alarms written', async () => {
    const kv = store();
    const broken = { ...kv, put: async (k: string, v: string) => (k === ABROAD_KEY ? Promise.reject(new Error('kv')) : kv.put(k, v)) };
    await refreshAlarms(broken, 't', at, answer(200, body([row(), lithuania])));
    expect(kv.file()).toMatchObject({ last_error: null, abroad: [{ id: '70' }] });
  });
});

describe('readAlarms', () => {
  it('sends the token in the header only', async () => {
    const seen: Request[] = [];
    await readAlarms('sekret', 'Wed, 23 Dec 2026 19:40:00 GMT', answer(200, body([]), seen));
    expect(seen[0].url).toBe(ALARMS_URL);
    expect(seen[0].headers.get('authorization')).toBe('Bearer sekret');
    expect(seen[0].headers.get('if-modified-since')).toBe('Wed, 23 Dec 2026 19:40:00 GMT');
  });
});

describe('refreshAlarms', () => {
  it('a 304 confirms the alarms: the check is new, the data stays', async () => {
    const kv = store();
    await refreshAlarms(kv, 't', at, answer(200, body([row()])));
    const later = new Date('2026-12-23T19:52:00Z');
    await refreshAlarms(kv, 't', later, answer(304));
    expect(kv.file()).toMatchObject({ last_success: later.toISOString(), last_error: null, source_updated: '2026-12-23T19:50:00.000Z' });
    expect(kv.file().alarms).toHaveLength(1);
  });

  it('reads the whole list every 10 minutes and when there is no good read to confirm', async () => {
    const seen: Request[] = [];
    const kv = store();
    await refreshAlarms(kv, 't', at, answer(200, body([row()]), seen));
    await refreshAlarms(kv, 't', new Date('2026-12-23T19:59:00Z'), answer(304, null, seen));
    await refreshAlarms(kv, 't', new Date('2026-12-23T20:00:00Z'), answer(200, body([row()]), seen));
    expect(seen.map((r) => r.headers.has('if-modified-since'))).toEqual([false, true, false]);
  });

  it('asks for the whole list when it holds none of the country yet', async () => {
    const seen: Request[] = [];
    const before = { last_check: at.toISOString(), last_success: at.toISOString(), last_error: null, source_updated: null, last_modified: 'Wed, 23 Dec 2026 19:50:00 GMT', alarms: [] };
    const kv = store(before);
    await refreshAlarms(kv, 't', new Date('2026-12-23T19:52:00Z'), answer(200, body([row()]), seen));
    expect(seen[0].headers.has('if-modified-since')).toBe(false);
    expect(kv.file().country).toHaveLength(1);
  });

  it('a failure ends no alarm and does not count as a check that worked', async () => {
    const later = new Date('2026-12-23T19:52:00Z');
    const down = (async () => { throw new TypeError('connection lost'); }) as unknown as typeof fetch;
    const cases: [string | undefined, typeof fetch, string][] = [
      ['t', answer(429, '{"message":"Too many requests"}'), 'http: HTTP 429'],
      ['t', answer(401), 'http: HTTP 401'],
      ['t', answer(200, '<html>'), 'invalid_response: '],
      ['t', answer(200, body([], '2026/12/23 19:30:00 +0000')), 'stale_response: '],
      ['t', down, 'network: connection lost'],
      [undefined, answer(200, body([])), 'not_configured: no token'],
    ];
    for (const [token, fetcher, error] of cases) {
      const kv = store();
      await refreshAlarms(kv, 't', at, answer(200, body([row()])));
      await refreshAlarms(kv, token, later, fetcher);
      expect(kv.file()).toMatchObject({ last_check: later.toISOString(), last_success: at.toISOString() });
      expect(kv.file().last_error).toContain(error);
      expect(kv.file().alarms).toHaveLength(1);
    }
  });

  it('a full empty list does end the alarms', async () => {
    const kv = store();
    await refreshAlarms(kv, 't', at, answer(200, body([row()])));
    await refreshAlarms(kv, 't', new Date('2026-12-23T19:52:00Z'), answer(200, body([], '2026/12/23 19:51:30 +0000')));
    expect(kv.file().alarms).toEqual([]);
  });
});

it('the cron of the alarms runs nothing else', () => {
  expect(jobFor(ALARMS_CRON)).toBe('alarms');
  expect(jobFor(SOURCES_CRON)).toBe('sources');
});
