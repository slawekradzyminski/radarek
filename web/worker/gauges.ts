/**
 * Water levels at the river gauges of IMGW-PIB, for the river list and the
 * map. A gauge over its threshold is a measurement, not a warning: it is
 * listed apart from the warnings and never counted as an alert.
 */
import type { Gauge, GaugeFile } from '../src/model/gauges.ts';
import { readFeed, type FetchInput } from './feed.ts';
import { polishTime } from './rso.ts';

export const GAUGES_KEY = 'imgw/wodowskazy';
export const GAUGES_URL = 'https://danepubliczne.imgw.pl/api/data/hydro';
/** Older levels say nothing about today. */
const KEEP_MS = 24 * 3_600_000;

const number = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/** Gauges with a recent level and both thresholds; without them there is nothing to compare. */
export function parseGauges(body: string, at: Date): Gauge[] {
  const list: unknown = JSON.parse(body);
  if (!Array.isArray(list) || !list.length) throw new Error('not a list of gauges');
  if (!list.every((x) => x && typeof x === 'object' && 'id_stacji' in x && 'stan_wody' in x && 'stan_alarmowy' in x)) throw new Error('unknown shape of a gauge');
  return (list as Record<string, unknown>[]).flatMap((x) => {
    const [lat, lon, level, warning, alarm] = [x.lat, x.lon, x.stan_wody, x.stan_ostrzegawczy, x.stan_alarmowy].map(number);
    if (lat === null || lon === null || level === null || !warning || !alarm || alarm < warning || typeof x.stan_wody_data_pomiaru !== 'string') return [];
    let measured: string;
    try {
      measured = polishTime(x.stan_wody_data_pomiaru);
    } catch {
      return [];
    }
    const age = at.getTime() - Date.parse(measured);
    // A little ahead is a clock; far ahead is an error.
    if (age > KEEP_MS || age < -15 * 60_000) return [];
    return [{ id: String(x.id_stacji), name: String(x.stacja ?? ''), river: String(x.rzeka ?? ''), lat, lon, level, at: measured, warning, alarm }];
  });
}

interface Kv {
  get(key: string): Promise<string | null>;
  put(key: string, value: string): Promise<void>;
}

export async function refreshGauges(kv: Kv, at: Date, read: (url: string) => Promise<FetchInput> = (url) => readFeed(url)): Promise<void> {
  const [answer, before] = await Promise.all([read(GAUGES_URL), kv.get(GAUGES_KEY)]);
  const now = at.toISOString();
  let file: GaugeFile;
  try {
    if ('failed' in answer) throw new Error(answer.failed);
    file = { last_check: now, last_success: now, last_error: null, stations: parseGauges(answer.body, at) };
  } catch (e) {
    const old: GaugeFile = before ? JSON.parse(before) : { last_check: now, last_success: null, last_error: null, stations: [] };
    const reason = (e as Error).message;
    // The last levels stay; each carries its own time.
    file = { ...old, last_check: now, last_error: 'failed' in answer ? reason : `invalid_response: ${reason}` };
  }
  await kv.put(GAUGES_KEY, JSON.stringify(file));
  console.log(JSON.stringify({ gauges: file.last_error ?? 'ok', stations: file.stations.length }));
}
