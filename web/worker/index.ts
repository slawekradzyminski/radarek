/**
 * radarek.pl Worker. Every 10 minutes it reads the IMGW meteo warnings once,
 * runs the Rust adapter (compiled to WebAssembly from /wasm) and keeps the
 * adapter state and the page's data file in KV. Requests for the data file
 * are answered from KV; everything else is a static asset.
 */
import wasm from './radarek_wasm.wasm?module';
import { readFeed } from './feed';

interface Env {
  ASSETS: Fetcher;
  RADAREK: KVNamespace;
}

const STATE_KEY = 'imgw/state';
const VIEW_KEY = 'imgw/view';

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
async function process(input: unknown): Promise<{ state?: unknown; view?: unknown; applied?: unknown; error?: string }> {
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

export async function refresh(env: Env, at = new Date()): Promise<unknown> {
  const state = await env.RADAREK.get(STATE_KEY, 'json');
  const fetchResult = await readFeed();
  const out = await process({ state, fetch: fetchResult, at: at.toISOString() });
  if (out.error || !out.state || !out.view) {
    // Nothing is written, so the last valid data file stays.
    throw new Error(`adapter: ${out.error ?? 'no output'}`);
  }
  await env.RADAREK.put(STATE_KEY, JSON.stringify(out.state));
  await env.RADAREK.put(VIEW_KEY, JSON.stringify(out.view));
  console.log(JSON.stringify({ at: at.toISOString(), applied: out.applied }));
  return out.applied;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/data/imgw.json') {
      const view = await env.RADAREK.get(VIEW_KEY);
      if (!view) {
        return Response.json(
          { error: 'Pierwsze sprawdzenie IMGW jeszcze się nie odbyło.' },
          { status: 503, headers: { 'cache-control': 'no-store', 'retry-after': '600' } },
        );
      }
      return new Response(view, {
        headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=60' },
      });
    }
    return env.ASSETS.fetch(request);
  },

  async scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(refresh(env));
  },
} satisfies ExportedHandler<Env>;
