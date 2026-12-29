/**
 * Drones and missiles over Ukraine from NEPTUN (https://neptun.in.ua/api-terms: free, with a
 * visible link beside the data, at most one read in 5 s). Read when a page asks,
 * because a minute-old position is already kilometres off, and kept for 15 s for
 * everyone. Nothing is stored: a list from before a failure tells nothing of now.
 */
import { DRONES, MISSILES, type DroneFile, type SkyKind, type UaDrone } from '../src/model/drones.ts';
import { REGIONS } from '../src/model/raions.ts';
import { TIMEOUT_MS } from './feed.ts';

export const DRONES_URL = 'https://neptun.in.ua/api/v1/threats';
const KEPT_S = 15;

const has = (kinds: readonly string[], type: unknown) => kinds.includes(String(type));
/** An aircraft in the air and a target of no known kind: not drawn. */
const OTHERS = ['mig31k', 'unknown'];

const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
const number = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const time = (v: unknown) => {
  const t = typeof v === 'string' ? Date.parse(v) : NaN;
  return Number.isNaN(t) ? null : new Date(t).toISOString();
};

/** Models as the source may name them. No name, no guess: a course or a speed does not tell the model. */
const MODELS: [RegExp, string][] = [
  [/шахед|shahed|герань|geran/i, 'Shahed'],
  [/гербер|gerbera/i, 'Gerbera'],
  [/італмас|italmas/i, 'Italmas'],
  [/молні|molniya/i, 'Mołnija'],
  [/ланцет|lancet/i, 'Lancet'],
  [/орлан|orlan/i, 'Orłan'],
  [/\bzala\b/i, 'ZALA'],
  [/суперкам|supercam/i, 'Supercam'],
  [/калібр|kalibr/i, 'Kalibr'],
  [/іскандер|искандер|iskander/i, 'Iskander'],
  [/кинджал|кинжал|kinzhal/i, 'Kindżał'],
  [/циркон|zircon/i, 'Cyrkon'],
  [/онікс|оникс|oniks/i, 'Oniks'],
];
const modelOf = (x: Record<string, unknown>) => {
  const title = text(x.title) ?? '';
  const cruise = /(?:^|\s)[хx]-?(\d{2,3})/i.exec(title);
  const name = MODELS.find(([word]) => word.test(title))?.[1] ?? (cruise ? `Ch-${cruise[1]}` : undefined);
  const jet = /реактивн/i.test(title) ? 'odrzutowy' : null;
  return [jet, name].filter(Boolean).join(' ') || null;
};

/** Null: not readable. */
function droneOf(x: Record<string, unknown>): UaDrone | null {
  const [id, lat, lon] = [text(x.id), number(x.lat), number(x.lon)];
  // `updatedAt` also moves when only the words change.
  const seen = time(x.confirmedAt) ?? time(x.updatedAt);
  if (!id || !seen || lat === null || lon === null || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  // The source then gives the middle of the oblast, which nobody reported.
  const area = x.areaOnly === true;
  const heading = number(x.heading);
  const [count, reports, within] = [number(x.count), number(x.sourceCount), number(x.uncertaintyKm)];
  return {
    id,
    kind: x.type as SkyKind,
    model: modelOf(x),
    at: area ? null : { lat: Math.round(lat * 1000) / 1000, lon: Math.round(lon * 1000) / 1000 },
    heading: area || heading === null ? null : Math.round(((heading % 360) + 360) % 360),
    place: area ? null : (text(x.locality) ?? text(x.district)),
    toward: x.destination === true,
    region: REGIONS.find((r) => r.source === x.region)?.uid ?? null,
    count: count && count > 0 ? count : null,
    reports: Math.max(1, reports ?? 1),
    within_km: within && within > 0 ? within : null,
    seen,
    old: x.status === 'stale',
  };
}

export function parseDrones(body: string): DroneFile {
  const d = JSON.parse(body) as { serverTime?: unknown; threats?: unknown } | null;
  const source_time = time(d?.serverTime);
  if (!d || !source_time || !Array.isArray(d.threats)) throw new Error('not a list of threats');
  const [drones, missiles]: UaDrone[][] = [[], []];
  let missed = 0;
  for (const x of d.threats as (Record<string, unknown> | null)[]) {
    if (x?.status === 'resolved' || has(OTHERS, x?.type)) continue;
    // Also of a kind added later, which may be a drone.
    const missile = has(MISSILES, x?.type);
    const one = x && (missile || has(DRONES, x.type)) ? droneOf(x) : null;
    if (one) (missile ? missiles : drones).push(one);
    else missed++;
  }
  if (missed) console.log(JSON.stringify({ drones_missed: missed }));
  return { source_time, drones, missiles, missed };
}

const answer = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });

async function read(fetcher: typeof fetch = fetch): Promise<Response> {
  let error: string;
  try {
    const r = await fetcher(DRONES_URL, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { accept: 'application/json', 'user-agent': 'radarek-importer/0.1' },
    });
    if (r.status !== 200) error = `http: HTTP ${r.status}`;
    else {
      const body = await r.text();
      try {
        return answer(parseDrones(body));
      } catch (e) {
        error = `invalid_response: ${(e as Error).message}`;
      }
    }
  } catch (e) {
    const name = (e as Error).name;
    error = name === 'TimeoutError' || name === 'AbortError' ? `timeout: no answer within ${TIMEOUT_MS / 1000} s` : `network: ${(e as Error).message}`;
  }
  console.log(JSON.stringify({ drones: error }));
  return answer({ error }, 502);
}

/** Kept here and not by `cf` in fetch: with that the source was still read every 5 s (29.12.2026). */
const KEY = 'https://radarek.pl/data/drony-ua.json';

/** `cache`: none in `vite` and in tests. */
export async function dronesResponse(fetcher: typeof fetch = fetch, cache: Pick<Cache, 'match' | 'put'> | null = null): Promise<Response> {
  const kept = await cache?.match(KEY).catch(() => undefined);
  if (kept) return answer(await kept.json(), kept.status);
  const fresh = await read(fetcher);
  // Failures too, only shorter: many open pages must not press a source in trouble.
  const copy = new Response(fresh.clone().body, { status: fresh.status, headers: { 'content-type': 'application/json', 'cache-control': `max-age=${fresh.ok ? KEPT_S : 5}` } });
  await cache?.put(KEY, copy).catch((e: Error) => console.log(JSON.stringify({ drones_cache: e.message })));
  return fresh;
}
