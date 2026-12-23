import { describe, expect, it } from 'vitest';
import type { UaFile } from '../src/model/ukraine';
import { ALARMS_CRON, SOURCES_CRON, jobFor } from './schedule';
import { ALARMS_URL, parseAlarms, readAlarms, refreshAlarms } from './ukraine';

const at = new Date('2026-12-23T19:51:00Z');
const LVIV = 'Львівська область';
const row = (over: Record<string, unknown> = {}) => ({ id: 1, location_title: 'Ковельський район', location_type: 'raion', location_uid: '40', location_oblast: 'Волинська область', location_oblast_uid: 40, started_at: '2026-12-23T19:29:00.104Z', finished_at: null, alert_type: 'air_raid', alert_level: 'yellow', threats: [{ id: 5, threat_type: 'drones', level: 'yellow' }], ...over });
const body = (alerts: unknown[], updated = '2026/12/23 19:50:00 +0000') => JSON.stringify({ alerts, meta: { last_updated_at: updated, type: 'full' } });
const store = (first: UaFile | null = null) => {
  let value = first && JSON.stringify(first);
  return { get: async () => value, put: async (_k: string, v: string) => void (value = v), file: () => JSON.parse(value!) as UaFile };
};
const answer = (status: number, text: string | null = null, seen: Request[] = []) =>
  (async (url: string, init: RequestInit) => {
    seen.push(new Request(url, init));
    return new Response(text, { status, headers: { 'last-modified': 'Wed, 23 Dec 2026 19:50:00 GMT' } });
  }) as unknown as typeof fetch;

describe('parseAlarms', () => {
  it('reads a raion by its own id and leaves other oblasts out', () => {
    const other = row({ id: 2, location_uid: '114', location_title: 'Сумський район', location_oblast: 'Сумська область' });
    expect(parseAlarms(body([row(), other]))).toEqual({
      alarms: [{ id: '1', raions: ['40'], part: null, type: 'air_raid', level: 'yellow', threats: ['drones'], since: '2026-12-23T19:29:00.104Z' }],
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
