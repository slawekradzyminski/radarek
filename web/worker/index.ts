/**
 * radarek.pl Worker. Every 10 minutes it reads the IMGW warnings and the
 * RCB alerts once and, twice an hour, the GIOŚ air quality notices,
 * runs the Rust adapter (compiled to WebAssembly from /wasm) and keeps the
 * adapter state, the page's data file and 48 h of earlier versions in KV
 * (worker/refresh.ts); scripts/imgw-data.mjs lists and rolls back versions.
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

interface Env {
  ASSETS: Fetcher;
  RADAREK: KVNamespace;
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

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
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
    const alias = aliasOf(url.pathname);
    // Not permanent: browsers would remember it after the page moves.
    if (alias) return new Response(null, { status: 302, headers: { location: alias + url.search, 'cache-control': 'no-store' } });
    return (await placePage(url, env.ASSETS)) ?? env.ASSETS.fetch(request);
  },

  async scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(cycle(env));
    // Apart from the adapter's sources: its failure or a rollback does not touch the other.
    ctx.waitUntil(refreshSirens(env.RADAREK, new Date()));
    ctx.waitUntil(refreshGauges(env.RADAREK, new Date()));
  },
} satisfies ExportedHandler<Env>;
