import { readFile } from 'node:fs/promises';
import { defineConfig, type Plugin } from 'vite';

/**
 * Dev server only: serves the local IMGW preview (data/imgw/view.json, written
 * by `cargo run --bin imgw-meteo`) at /local/imgw.json. Not part of any build,
 * so live IMGW data never reaches web/dist or a deployment.
 */
const localImgw = (): Plugin => ({
  name: 'radarek-local-imgw',
  apply: 'serve',
  configureServer(server) {
    server.middlewares.use('/local/imgw.json', async (_req, res) => {
      try {
        const body = await readFile(new URL('../data/imgw/view.json', import.meta.url));
        res.setHeader('content-type', 'application/json');
        res.setHeader('cache-control', 'no-store');
        res.end(body);
      } catch {
        res.statusCode = 404;
        res.end('Brak data/imgw/view.json: uruchom najpierw cargo run -p radarek-importer --bin imgw-meteo');
      }
    });
  },
});

export default defineConfig({
  plugins: [localImgw()],
  server: { host: '127.0.0.1', port: 5173, strictPort: true },
  preview: { host: '127.0.0.1', port: 4173 },
});
