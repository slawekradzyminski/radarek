import { bindings, defineConfig, triggers } from 'cf/config';
import * as entrypoint from './worker/index.ts' with { type: 'cf-worker' };

// radarek.pl: the Vite build as static assets plus a Worker that refreshes
// the IMGW meteo data every 10 minutes and serves it at /data/imgw.json.
// The radarek.pl zone lives in Cloudflare; its mail records (OVH MX and SPF)
// are kept there by hand.
export default defineConfig({
  worker: {
    name: 'radarek-demo',
    compatibilityDate: '2026-12-21',
    entrypoint,
    workersDev: true,
    domains: ['radarek.pl', 'www.radarek.pl'],
    assets: { runWorkerFirst: ['/data/imgw.json', '/data/history.json', '/data/syreny.json', '/data/wodowskazy.json'] },
    env: {
      ASSETS: bindings.assets(),
      RADAREK: bindings.kv({ id: '573479bc0f68421f916db889748f7bca' }),
    },
    triggers: [triggers.scheduled({ schedule: '*/10 * * * *' })],
  },
});
