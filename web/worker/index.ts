/**
 * radarek.pl Worker. Every 10 minutes it reads the IMGW warnings and the
 * RCB alerts once and, twice an hour, the GIOŚ air quality notices,
 * runs the Rust adapter (compiled to WebAssembly from /wasm) and keeps the
 * adapter state, the page's data file and 48 h of earlier versions in KV
 * (worker/refresh.ts); scripts/imgw-data.mjs lists and rolls back versions.
 * A second cron reads the alarms in Ukraine every minute (worker/ukraine.ts).
 * Requests for the data file are answered from KV; everything else is a
 * static asset.
 */
import wasm from './radarek_wasm.wasm?module';
import { aliasOf } from '../src/model/aliases.ts';
import { readFeed } from './feed';
import { GAUGES_KEY, refreshGauges } from './gauges';
import { HISTORY_KEY } from './history';
import { placePage } from './places';
import { readRcb } from './rcb';
import { SIRENS_KEY, refreshSirens } from './rso';
import { VIEW_KEY, refresh, type ProcessOut } from './refresh';
import { RUN_SOURCES, isSourcesRun, jobFor } from './schedule';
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

async function cycle(env: Env, at = new Date()): Promise<void> {
  const out = await refresh(env.RADAREK, { read: (feed) => (feed.id === 'rcb-alert' ? readRcb(feed.url, at) : readFeed(feed.url)), process }, at);
  console.log(JSON.stringify({ at: at.toISOString(), ...out }));
}

/** All the sources of the 10-minute cron. One that fails does not stop the others. */
async function runSources(env: Env): Promise<Response> {
  const at = new Date();
  // Apart from the adapter's sources: its failure or a rollback does not touch the other.
  const runs = await Promise.allSettled([cycle(env, at), refreshSirens(env.RADAREK, at), refreshGauges(env.RADAREK, at)]);
  const errors = runs.flatMap((r) => (r.status === 'rejected' ? [String(r.reason)] : []));
  return Response.json({ errors }, { status: errors.length ? 500 : 200 });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (isSourcesRun(request)) return runSources(env);
    const url = new URL(request.url);
    if (url.pathname === '/data/imgw.json') {
      const view = await env.RADAREK.get(VIEW_KEY);
      if (!view) {
        return Response.json(
          { error: 'no_data_yet: the first IMGW check has not run yet' },
          { status: 503, headers: { 'cache-control': 'no-store', 'retry-after': '600' } },
        );
      }
      return new Response(view, {
        headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=60' },
      });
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
      return;
    }
    const r = await env.SELF.fetch(RUN_SOURCES, { method: 'POST' });
    const ran = `sources run ${r.headers.get('cf-placement') ?? 'without placement'}: HTTP ${r.status} ${await r.text()}`;
    // Thrown, so that the cron shows as failed.
    if (!r.ok) throw new Error(ran);
    console.log(ran);
  },
} satisfies ExportedHandler<Env>;
