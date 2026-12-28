/**
 * radarek.pl Worker. Every 10 minutes it reads the IMGW warnings and the
 * RCB alerts once and, twice an hour, the GIOŚ air quality notices,
 * runs the Rust adapter (compiled to WebAssembly from /wasm) and keeps the
 * adapter state, the page's data file and 48 h of earlier versions in KV
 * (worker/refresh.ts); scripts/imgw-data.mjs lists and rolls back versions.
 * A second cron reads every minute the alarms in Ukraine (worker/ukraine.ts) and
 * the alerts of RCB with their copies in RSO; the data changes when they do.
 * Requests for the data file are answered from KV; everything else is a
 * static asset.
 */
import wasm from './radarek_wasm.wasm?module';
import { aliasOf } from '../src/model/aliases.ts';
import { FEEDS, readFeed } from './feed';
import { FIRE_KEY, refreshFire } from './fire';
import { GAUGES_KEY, refreshGauges } from './gauges';
import { HISTORY_KEY } from './history';
import { placePage } from './places';
import { RCB_KEY, readAlerts, readRcb, type AlertsRead } from './rcb';
import { SIRENS_KEY, refreshSirens, type SirenFile } from './rso';
import { VIEW_KEY, refresh, type ProcessOut } from './refresh';
import { RUN_ALERTS, RUN_SOURCES, alertsDue, isAlertsRun, isSourcesRun, jobFor } from './schedule';
import { ALARMS_KEY, KV_CACHE, refreshAlarms } from './ukraine';

interface Env {
  ASSETS: Fetcher;
  RADAREK: KVNamespace;
  /** This Worker again: a call through it runs near Poland (worker/schedule.ts). */
  SELF: Fetcher;
  /** Secret; without it the layer of alarms in Ukraine has no data. */
  ALERTS_IN_UA_TOKEN?: string;
}

interface Core {
  memory: WebAssembly.Memory;
  alloc(len: number): number;
  dealloc(ptr: number, len: number): void;
  run(ptr: number, len: number): number;
}

let core: Core | undefined;

async function adapter(): Promise<Core> {
  core ??= (await WebAssembly.instantiate(wasm, {})).exports as unknown as Core;
  return core;
}

/** Calls the Rust `run`: JSON in, JSON out (u32 length prefix). */
async function process(input: unknown): Promise<ProcessOut> {
  const x = await adapter();
  const bytes = new TextEncoder().encode(JSON.stringify(input));
  const ptr = x.alloc(bytes.length);
  new Uint8Array(x.memory.buffer, ptr, bytes.length).set(bytes);
  const out = x.run(ptr, bytes.length);
  x.dealloc(ptr, bytes.length);
  const len = new DataView(x.memory.buffer).getUint32(out, true);
  const json = new TextDecoder().decode(new Uint8Array(x.memory.buffer, out + 4, len));
  x.dealloc(out, len + 4);
  return JSON.parse(json);
}

const RCB_URL = FEEDS.find((f) => f.id === 'rcb-alert')!.url;

/** `all`: every article again, also those of the days before yesterday. */
async function alertsOf(env: Env, sirens: Promise<SirenFile>, at: Date, all: boolean): Promise<AlertsRead> {
  const before = await env.RADAREK.get(RCB_KEY, KV_CACHE);
  return readAlerts(before, sirens, at, (kept) => readRcb(RCB_URL, at, undefined, undefined, undefined, kept, all));
}

async function cycle(env: Env, alerts: Promise<AlertsRead>, at: Date, extra = false): Promise<void> {
  const read = async (feed: { id: string; url: string }) => (feed.id === 'rcb-alert' ? (await alerts).input : readFeed(feed.url));
  const out = await refresh(env.RADAREK, { read, process }, at, undefined, extra);
  console.log(JSON.stringify({ at: at.toISOString(), ...out }));
  const { keep, changed } = await alerts;
  // Only what the adapter took: held or failed, it is new again a minute later.
  if ('applied' in out && changed) await env.RADAREK.put(RCB_KEY, keep);
}

/** RCB and RSO every minute; the data is written only when an alert changed. */
async function runAlerts(env: Env): Promise<Response> {
  const at = new Date();
  try {
    const alerts = await alertsOf(env, refreshSirens(env.RADAREK, at, undefined, false), at, false);
    if (alerts.changed) await cycle(env, Promise.resolve(alerts), at, true);
    return Response.json({ changed: alerts.changed, failed: 'failed' in alerts.input ? alerts.input.failed : null });
  } catch (e) {
    return Response.json({ errors: [String(e)] }, { status: 500 });
  }
}

/** All the sources of the 10-minute cron. One that fails does not stop the others. */
async function runSources(env: Env): Promise<Response> {
  const at = new Date();
  // Apart from the adapter's sources: its failure or a rollback does not touch the other.
  const sirens = refreshSirens(env.RADAREK, at);
  const runs = await Promise.allSettled([cycle(env, alertsOf(env, sirens, at, true), at), sirens, refreshGauges(env.RADAREK, at), refreshFire(env.RADAREK, at)]);
  const errors = runs.flatMap((r) => (r.status === 'rejected' ? [String(r.reason)] : []));
  return Response.json({ errors }, { status: errors.length ? 500 : 200 });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (isSourcesRun(request)) return runSources(env);
    if (isAlertsRun(request)) return runAlerts(env);
    const url = new URL(request.url);
    if (url.pathname === '/data/imgw.json') {
      const { value: view, metadata } = await env.RADAREK.getWithMetadata<{ at?: string }>(VIEW_KEY);
      if (!view) {
        return Response.json(
          { error: 'no_data_yet: the first IMGW check has not run yet' },
          { status: 503, headers: { 'cache-control': 'no-store', 'retry-after': '600' } },
        );
      }
      // An open page asks every minute; weak, because the answer may be compressed on the way.
      const etag = metadata?.at ? `W/"${metadata.at}"` : null;
      const headers = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=30', ...(etag && { etag }) };
      if (etag && request.headers.get('if-none-match') === etag) return new Response(null, { status: 304, headers });
      return new Response(view, { headers });
    }
    if (url.pathname === '/data/history.json') {
      const history = await env.RADAREK.get(HISTORY_KEY);
      if (!history) return Response.json({ error: 'no_data_yet: no history stored yet' }, { status: 503, headers: { 'cache-control': 'no-store' } });
      return new Response(history, {
        headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=60' },
      });
    }
    if (url.pathname === '/data/syreny.json') {
      const sirens = await env.RADAREK.get(SIRENS_KEY);
      if (!sirens) return Response.json({ error: 'no_data_yet: the voivodes\' messages have not been read yet' }, { status: 503, headers: { 'cache-control': 'no-store' } });
      return new Response(sirens, {
        headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=60' },
      });
    }
    if (url.pathname === '/data/wodowskazy.json') {
      const gauges = await env.RADAREK.get(GAUGES_KEY);
      if (!gauges) return Response.json({ error: 'no_data_yet: the water levels have not been read yet' }, { status: 503, headers: { 'cache-control': 'no-store' } });
      return new Response(gauges, {
        headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=60' },
      });
    }
    if (url.pathname === '/data/pozary.json') {
      const fire = await env.RADAREK.get(FIRE_KEY);
      if (!fire) return Response.json({ error: 'no_data_yet: the danger of forest fires has not been read yet' }, { status: 503, headers: { 'cache-control': 'no-store' } });
      return new Response(fire, {
        headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=60' },
      });
    }
    if (url.pathname === '/data/alarmy-ua.json') {
      const alarms = await env.RADAREK.get(ALARMS_KEY, KV_CACHE);
      if (!alarms) return Response.json({ error: 'no_data_yet: the alarms in Ukraine have not been read yet' }, { status: 503, headers: { 'cache-control': 'no-store' } });
      // Not cached: three minutes without a check already make it out of date.
      return new Response(alarms, { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
    }
    const alias = aliasOf(url.pathname);
    // Not permanent: browsers would remember it after the page moves.
    if (alias) return new Response(null, { status: 302, headers: { location: alias + url.search, 'cache-control': 'no-store' } });
    return (await placePage(url, env.ASSETS)) ?? env.ASSETS.fetch(request);
  },

  async scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    if (jobFor(controller.cron) === 'alarms') {
      ctx.waitUntil(refreshAlarms(env.RADAREK, env.ALERTS_IN_UA_TOKEN, new Date()));
      if (!alertsDue(controller.scheduledTime)) return;
      const r = await env.SELF.fetch(RUN_ALERTS, { method: 'POST' });
      const ran = `alerts run: HTTP ${r.status} ${await r.text()}`;
      if (!r.ok) throw new Error(ran);
      console.log(ran);
      return;
    }
    const r = await env.SELF.fetch(RUN_SOURCES, { method: 'POST' });
    const ran = `sources run ${r.headers.get('cf-placement') ?? 'without placement'}: HTTP ${r.status} ${await r.text()}`;
    // Thrown, so that the cron shows as failed.
    if (!r.ok) throw new Error(ran);
    console.log(ran);
  },
} satisfies ExportedHandler<Env>;
