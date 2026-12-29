import { readFile } from 'node:fs/promises';
import { cloudflare } from '@cloudflare/vite-plugin';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { aliasOf } from './src/model/aliases';
import { dronesResponse } from './worker/drones';

/**
 * `vite` (dev) only: serves the local IMGW preview written by
 * `cargo run --bin read-sources` (data/imgw/view.json) at /data/imgw.json, the
 * path the Worker answers in production from KV.
 */
const localImgw = (): Plugin => ({
  name: 'radarek-local-imgw',
  configureServer(server) {
    // The Worker answers /syreny/<place> in production.
    server.middlewares.use((req, res, next) => {
      const alias = aliasOf((req.url ?? '').split('?')[0]);
      if (alias) return void res.writeHead(302, { location: alias }).end();
      if (/^\/syreny\/[a-z0-9-]+$/.test(req.url ?? '')) req.url = '/syreny.html';
      if (req.url === '/schronienie') req.url = '/schronienie.html';
      if (req.url === '/ukraina') req.url = '/ukraina.html';
      if (req.url === '/prywatnosc') req.url = '/prywatnosc.html';
      next();
    });
    server.middlewares.use('/data/wodowskazy.json', async (_req, res) => {
      const body = await readFile(new URL('../data/imgw/wodowskazy.json', import.meta.url)).catch(() => null);
      res.statusCode = body ? 200 : 503;
      res.setHeader('content-type', 'application/json');
      res.end(body ?? JSON.stringify({ error: 'Brak data/imgw/wodowskazy.json: uruchom node web/scripts/gauges-read.mjs data/imgw/wodowskazy.json' }));
    });
    server.middlewares.use('/data/pozary.json', async (_req, res) => {
      const body = await readFile(new URL('../data/bdl/pozary.json', import.meta.url)).catch(() => null);
      res.statusCode = body ? 200 : 503;
      res.setHeader('content-type', 'application/json');
      res.end(body ?? JSON.stringify({ error: 'Brak data/bdl/pozary.json: uruchom node web/scripts/fire-read.mjs data/bdl/pozary.json' }));
    });
    server.middlewares.use('/data/alarmy-ua.json', async (_req, res) => {
      const body = await readFile(new URL('../data/ukraina/alarmy.json', import.meta.url)).catch(() => null);
      res.statusCode = body ? 200 : 503;
      res.setHeader('content-type', 'application/json');
      res.end(body ?? JSON.stringify({ error: 'Brak data/ukraina/alarmy.json: uruchom node web/scripts/ukraine-read.mjs data/ukraina/alarmy.json' }));
    });
    // As in production: the source needs no key.
    server.middlewares.use('/data/drony-ua.json', async (_req, res) => {
      const r = await dronesResponse();
      res.statusCode = r.status;
      res.setHeader('content-type', 'application/json');
      res.end(await r.text());
    });
    server.middlewares.use('/data/imgw.json', async (_req, res) => {
      try {
        const body = await readFile(new URL('../data/imgw/view.json', import.meta.url));
        res.setHeader('content-type', 'application/json');
        res.setHeader('cache-control', 'no-store');
        res.end(body);
      } catch {
        res.statusCode = 503;
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify({ error: 'Brak data/imgw/view.json: uruchom cargo run -p radarek-importer --bin read-sources' }));
      }
    });
  },
});

/** Vitest only: Vite cannot read the adapter compiled to WebAssembly, and no unit test runs it. */
const noAdapter = (): Plugin => ({
  name: 'radarek-no-adapter',
  enforce: 'pre',
  resolveId: (id) => (id.endsWith('.wasm?module') ? '\0adapter' : null),
  load: (id) => (id === '\0adapter' ? 'export default {}' : null),
});

export default defineConfig(({ command, isPreview }) => ({
  // The Cloudflare plugin builds the Worker for `cf deploy`, and `vite preview`
  // runs that build in the Workers runtime. The dev server stays plain Vite.
  plugins: [react(), ...(command === 'build' || isPreview ? [cloudflare()] : [localImgw(), ...(process.env.VITEST ? [noAdapter()] : [])])],
  // Five pages: the map, /syreny, /ukraina, /schronienie and /prywatnosc.
  environments: { client: { build: { rollupOptions: { input: { index: 'index.html', syreny: 'syreny.html', ukraina: 'ukraina.html', schronienie: 'schronienie.html', prywatnosc: 'prywatnosc.html' } } } } },
  server: { host: '127.0.0.1', port: 5173, strictPort: true },
  preview: { host: '127.0.0.1', port: 4173 },
}));
