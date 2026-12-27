/**
 * Alarms in Ukraine from alerts.in.ua, read once a minute for everyone (the
 * source allows 8-10 reads a minute and asks public services to go through
 * their own server). Kept apart from the adapter's sources and the alerts.
 */
import { OBLASTS, RAIONS, REGIONS } from '../src/model/raions.ts';
import type { UaAbroad, UaAlarm, UaFile, UaRegionAlarm } from '../src/model/ukraine.ts';
import { TIMEOUT_MS } from './feed.ts';

export const ALARMS_KEY = 'ukraina/alarmy';
/** Alerts of other countries as the source wrote them, to learn their shape; not published. */
export const ABROAD_KEY = 'ukraina/spoza-ukrainy';
export const ALARMS_URL = 'https://api.alerts.in.ua/v1/alerts/active.json';

const OBLAST_BY_NAME = new Map(Object.entries(OBLASTS).map(([id, o]) => [o.source, id]));

type Read = { body: string; lastModified: string | null } | { unchanged: true } | { failed: string };

/**
 * One read. The token goes in the header, never in the address. `since`: the
 * Last-Modified of the data we hold, so an unchanged list costs an empty 304.
 */
export async function readAlarms(token: string, since: string | null, fetcher: typeof fetch = fetch): Promise<Read> {
  try {
    const r = await fetcher(ALARMS_URL, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { accept: 'application/json', 'user-agent': 'radarek-importer/0.1', authorization: `Bearer ${token}`, ...(since ? { 'if-modified-since': since } : {}) },
    });
    if (r.status === 304 && since) return { unchanged: true };
    if (r.status !== 200) return { failed: `http: HTTP ${r.status}` };
    return { body: await r.text(), lastModified: r.headers.get('last-modified') };
  } catch (e) {
    const name = (e as Error).name;
    if (name === 'TimeoutError' || name === 'AbortError') return { failed: `timeout: no answer within ${TIMEOUT_MS / 1000} s` };
    return { failed: `network: ${(e as Error).message}` };
  }
}

const iso = (v: unknown): string => {
  const t = typeof v === 'string' ? Date.parse(v) : NaN;
  if (Number.isNaN(t)) throw new Error(`unreadable time ${JSON.stringify(v)}`);
  return new Date(t).toISOString();
};
/** "2026/12/23 08:03:26 +0000" */
const updated = (v: unknown) => {
  const m = typeof v === 'string' && v.match(/^(\d{4})\/(\d\d)\/(\d\d) (\d\d:\d\d:\d\d) \+0000$/);
  return m ? `${m[1]}-${m[2]}-${m[3]}T${m[4]}.000Z` : null;
};
const text = (v: unknown) => (typeof v === 'string' && v ? v : null);

const threatsOf = (x: Record<string, unknown>) => [...new Set(Array.isArray(x.threats) ? x.threats.flatMap((t) => text((t as Record<string, unknown> | null)?.threat_type) ?? []) : [])];
/** The source treats an alarm without a level as red. */
const levelOf = (x: Record<string, unknown>) => (x.alert_level === 'yellow' ? 'yellow' : 'red');

const UA_NAMES = new Set([...REGIONS, ...RAIONS].map((r) => r.source));
const UA_IDS = new Set([...REGIONS, ...RAIONS].map((r) => r.uid));

/**
 * An alert of another country: the source also carries those of Poland and has
 * the Baltic states on its map. Told by what is not Ukrainian in it, so a new or
 * renamed oblast, and a Ukrainian place without its oblast, are not taken for one.
 */
export function isAbroad(x: Record<string, unknown>): boolean {
  const names = [x.location_oblast, x.location_title, x.location_raion].flatMap((v) => text(v) ?? []);
  if (!names.length || UA_IDS.has(String(x.location_uid ?? ''))) return false;
  if (names.some((n) => UA_NAMES.has(n) || /(область|район|громада)$/i.test(n))) return false;
  return !!text(x.location_oblast) || !['raion', 'hromada', 'city'].includes(String(x.location_type));
}

/** Those of other countries. One that cannot be read is left out here and kept as it came under ABROAD_KEY. */
export function parseAbroad(alerts: Record<string, unknown>[]): UaAbroad[] {
  return alerts.flatMap((x): UaAbroad[] => {
    const [place, within, type, since] = [text(x.location_title) ?? text(x.location_oblast), text(x.location_oblast), text(x.alert_type), Date.parse(String(x.started_at))];
    if (x.finished_at || !place || !type || Number.isNaN(since)) return [];
    const poland = /воєводств|wojew[oó]dztw|voivod/i.test(`${place} ${within}`);
    return [{ id: String(x.id), place, within: within === place ? null : within, poland, type, threats: threatsOf(x), since: new Date(since).toISOString() }];
  });
}

/**
 * Every alarm in Ukraine by region. Read apart from the oblasts next to Poland:
 * an odd one far away makes this list unknown and leaves theirs as it is.
 */
export function parseCountry(alerts: Record<string, unknown>[]): UaRegionAlarm[] | null {
  try {
    return alerts.flatMap((x): UaRegionAlarm[] => {
      if (x.finished_at) return [];
      const [uid, title, type, kind] = [String(x.location_uid ?? ''), text(x.location_title), text(x.alert_type), text(x.location_type)];
      if ((typeof x.id !== 'number' && typeof x.id !== 'string') || !uid || !title || !type || !kind) throw new Error('an alarm of an unknown shape');
      const itself = REGIONS.find((r) => r.uid === uid && kind !== 'raion' && kind !== 'hromada');
      const region = itself ?? REGIONS.find((r) => r.source === x.location_oblast);
      return [{ id: String(x.id), region: region?.uid ?? null, part: itself ? null : title, raion: kind === 'raion', within: kind === 'raion' ? null : text(x.location_raion), type, level: levelOf(x), threats: threatsOf(x), since: iso(x.started_at) }];
    });
  } catch (e) {
    console.log(JSON.stringify({ ukraine_country: (e as Error).message }));
    return null;
  }
}

interface AlarmsRead {
  alarms: UaAlarm[];
  country: UaRegionAlarm[] | null;
  abroad: UaAbroad[];
  /** The alerts behind `abroad`, untouched. */
  raw: Record<string, unknown>[];
  source_updated: string | null;
}

/** The alarms of the three oblasts. One that cannot be read fails the whole list: leaving it out would look like its end. */
export function parseAlarms(body: string): AlarmsRead {
  const d = JSON.parse(body) as { alerts?: unknown; meta?: { type?: unknown; last_updated_at?: unknown } } | null;
  if (!d || !Array.isArray(d.alerts)) throw new Error('not a list of alarms');
  if (d.meta?.type !== undefined && d.meta.type !== 'full') throw new Error(`not the full list: ${JSON.stringify(d.meta.type)}`);
  const all = d.alerts as Record<string, unknown>[];
  const raw = all.filter((x) => x && isAbroad(x));
  const ukrainian = all.filter((x) => !raw.includes(x));
  const alarms = ukrainian.flatMap((x): UaAlarm[] => {
    const named = text(x?.location_oblast);
    if (!named) throw new Error('an alarm without its oblast');
    const oblast = OBLAST_BY_NAME.get(named);
    if (!oblast || x.finished_at) return [];
    const uid = String(x.location_uid ?? '');
    const kind = text(x.location_type);
    const title = text(x.location_title);
    const type = text(x.alert_type);
    if ((typeof x.id !== 'number' && typeof x.id !== 'string') || !uid || !kind || !title || !type) throw new Error('an alarm of an unknown shape');
    const inOblast = RAIONS.filter((r) => r.oblast === oblast);
    // A commune or city marks its raion only in part. A place not on our list is
    // told in words and never guessed on the map.
    const raions =
      kind === 'oblast' && uid === oblast ? inOblast
      : kind === 'raion' ? inOblast.filter((r) => r.uid === uid)
      : inOblast.filter((r) => r.source === x.location_raion);
    const whole = raions.length > 0 && (kind === 'oblast' || kind === 'raion');
    return [{
      id: String(x.id),
      raions: raions.map((r) => r.uid),
      part: whole ? null : title,
      type,
      level: levelOf(x),
      threats: threatsOf(x),
      since: iso(x.started_at),
    }];
  });
  return { alarms, country: parseCountry(ukrainian), abroad: parseAbroad(raw), raw, source_updated: updated(d.meta?.last_updated_at) };
}

interface Kv {
  get(key: string, options?: { cacheTtl: number }): Promise<string | null>;
  put(key: string, value: string): Promise<void>;
}

/** The shortest KV allows; the default of 60 s would add to the delay. */
export const KV_CACHE = { cacheTtl: 30 };

/** As many alerts of other countries as are worth looking at. */
const ABROAD_KEPT = 50;

/** Keeps the first alert of each place abroad; most minutes there is nothing new to write. */
async function keepAbroad(kv: Kv, raw: Record<string, unknown>[], now: string): Promise<void> {
  if (!raw.length) return;
  const placeOf = (x: Record<string, unknown>) => JSON.stringify([x.location_uid, x.location_title, x.location_oblast]);
  const kept: { seen_at: string; alert: Record<string, unknown> }[] = JSON.parse((await kv.get(ABROAD_KEY)) ?? '[]');
  const known = new Set(kept.map((k) => placeOf(k.alert)));
  const fresh = raw.filter((x) => !known.has(placeOf(x)) && known.add(placeOf(x)));
  if (!fresh.length) return;
  await kv.put(ABROAD_KEY, JSON.stringify([...kept, ...fresh.map((alert) => ({ seen_at: now, alert }))].slice(-ABROAD_KEPT)));
  console.log(JSON.stringify({ ukraine_abroad: fresh }));
}

export async function refreshAlarms(kv: Kv, token: string | undefined, at: Date, fetcher: typeof fetch = fetch): Promise<void> {
  const now = at.toISOString();
  const raw = await kv.get(ALARMS_KEY, KV_CACHE);
  const before: UaFile = raw ? JSON.parse(raw) : { last_check: now, last_success: null, last_error: null, source_updated: null, last_modified: null, alarms: [] };
  // Last-Modified counts in seconds: a second change within one would stay
  // unseen until the next, so the whole list is read every 10 minutes anyway.
  // Without the list of the whole country or of those abroad, a file from before them, a 304 would not bring it.
  const since = before.last_success && before.country && before.abroad && at.getUTCMinutes() % 10 !== 0 ? before.last_modified : null;
  const answer: Read = token ? await readAlarms(token, since, fetcher) : { failed: 'not_configured: no token' };
  let file: UaFile;
  let abroad: Record<string, unknown>[] = [];
  if ('unchanged' in answer) file = { ...before, last_check: now, last_success: now, last_error: null };
  else {
    try {
      if ('failed' in answer) throw new Error(answer.failed);
      let read;
      try {
        read = parseAlarms(answer.body);
      } catch (e) {
        throw new Error(`invalid_response: ${(e as Error).message}`);
      }
      const [was, is] = [before.source_updated, read.source_updated];
      if (was && is && is < was && was <= now) throw new Error(`stale_response: list of ${is}, already had ${was}`);
      file = { last_check: now, last_success: now, last_error: null, source_updated: is, last_modified: answer.lastModified, alarms: read.alarms, country: read.country, abroad: read.abroad };
      abroad = read.raw;
    } catch (e) {
      // A failure ends no alarm; the page says how old the last good read is.
      file = { ...before, last_check: now, last_error: (e as Error).message };
    }
  }
  await kv.put(ALARMS_KEY, JSON.stringify(file));
  // After the alarms, and never in their way.
  await keepAbroad(kv, abroad, now).catch((e) => console.log(JSON.stringify({ ukraine_abroad_failed: String(e) })));
  console.log(JSON.stringify({ ukraine: file.last_error ?? ('unchanged' in answer ? 'unchanged' : 'ok'), alarms: file.alarms.length }));
}
