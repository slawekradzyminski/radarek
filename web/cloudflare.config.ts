import { defineConfig } from 'cf/config';

// Assets-only Worker serving the demo build (web/dist) at *.workers.dev.
// No custom domain and no DNS changes: radarek.pl stays untouched.
export default defineConfig({
  worker: {
    name: 'radarek-demo',
    compatibilityDate: '2026-12-21',
    workersDev: true,
  },
});
