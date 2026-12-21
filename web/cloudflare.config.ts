import { defineConfig } from 'cf/config';

// Assets-only Worker serving the demo build (web/dist) at radarek.pl,
// www.radarek.pl and *.workers.dev. The radarek.pl zone lives in Cloudflare;
// its mail records (OVH MX and SPF) are kept there by hand.
export default defineConfig({
  worker: {
    name: 'radarek-demo',
    compatibilityDate: '2026-12-21',
    workersDev: true,
    domains: ['radarek.pl', 'www.radarek.pl'],
  },
});
