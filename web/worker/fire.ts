/**
 * The danger of forest fires by zone, set by IBL and published by the Forest
 * Data Bank (BDL). BDL updates it ten times a day between 6:10 and 15:10 in the
 * season, from March to September. Not a warning: listed apart and not counted.
 */
import type { FireCode, FireFile, FireZone } from '../src/model/fire.ts';
import { readFeed, type FetchInput } from './feed.ts';
import { polishTime } from './rso.ts';

export const FIRE_KEY = 'bdl/pozary';
/** Without the shapes: those are in public/geo/strefy-pozarowe.json. */
export const FIRE_URL = 'https://mapserver.bdl.lasy.gov.pl/ArcGIS/rest/services/WMS_zagrozenie_pozarowe_w_lasach/MapServer/0/query?where=1%3D1&outFields=strefa,data,godz,kod&returnGeometry=false&f=json';
/** The names of the codes are on the page, so an unknown one is an error. */
const CODES = ['-2', '-1', '0', '1', '2', '3'];
/** There are 61; far fewer are not the whole list. */
const LEAST = 50;

export function parseFire(body: string, at: Date): FireZone[] {
  // ArcGIS reports an error with HTTP 200.
  const answer = JSON.parse(body) as { error?: { message?: string }; exceededTransferLimit?: boolean; features?: { attributes?: Record<string, unknown> }[] };
  if (answer.error) throw new Error(`the service answered with an error: ${answer.error.message ?? 'unknown'}`);
  if (!Array.isArray(answer.features) || answer.exceededTransferLimit) throw new Error('not the whole list of zones');
  const zones = new Map<string, FireZone>();
  for (const { attributes: x } of answer.features) {
    const [zone, day, hour, code] = [x?.strefa, x?.data, x?.godz, x?.kod].map((v) => String(v ?? ''));
    if (!zone || !/^\d{4}-\d\d-\d\d$/.test(day) || !/^\d{1,2}$/.test(hour) || !CODES.includes(code)) throw new Error(`unreadable zone ${JSON.stringify(x)}`);
    const next: FireZone = { zone, code: Number(code) as FireCode, at: polishTime(`${day} ${hour.padStart(2, '0')}:00:00`) };
    // A little ahead is the hour being prepared; further ahead we do not know what it means.
    if (Date.parse(next.at) - at.getTime() > 24 * 3_600_000) throw new Error(`zone ${zone} is dated ${day} ${hour}:00`);
    const same = zones.get(zone);
    if (same?.at === next.at && same.code !== next.code) throw new Error(`zone ${zone} has two degrees for one hour`);
    if (!same || same.at < next.at) zones.set(zone, next);
  }
  if (zones.size < LEAST) throw new Error(`only ${zones.size} zones`);
  return [...zones.values()];
}

interface Kv {
  get(key: string): Promise<string | null>;
  put(key: string, value: string): Promise<void>;
}

export async function refreshFire(kv: Kv, at: Date, read: (url: string) => Promise<FetchInput> = (url) => readFeed(url)): Promise<void> {
  const [answer, before] = await Promise.all([read(FIRE_URL), kv.get(FIRE_KEY)]);
  const now = at.toISOString();
  let file: FireFile;
  try {
    if ('failed' in answer) throw new Error(answer.failed);
    file = { last_check: now, last_success: now, last_error: null, zones: parseFire(answer.body, at) };
  } catch (e) {
    const old: FireFile = before ? JSON.parse(before) : { last_check: now, last_success: null, last_error: null, zones: [] };
    const reason = (e as Error).message;
    // The last degrees stay; each carries its own hour.
    file = { ...old, last_check: now, last_error: 'failed' in answer ? reason : `invalid_response: ${reason}` };
  }
  await kv.put(FIRE_KEY, JSON.stringify(file));
  console.log(JSON.stringify({ fire: file.last_error ?? 'ok', zones: file.zones.length }));
}
