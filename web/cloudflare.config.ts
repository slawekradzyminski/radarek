import { bindings, defineConfig, triggers } from 'cf/config';
import * as entrypoint from './worker/index.ts' with { type: 'cf-worker' };
import { ALARMS_CRON, SOURCES_CRON } from './worker/schedule.ts';

// radarek.pl: the Vite build as static assets plus a Worker that refreshes
// the IMGW meteo data every 10 minutes and serves it at /data/imgw.json, and
// the alarms in Ukraine, RCB and RSO every minute.
// The radarek.pl zone lives in Cloudflare; its mail records (OVH MX and SPF)
// are kept there by hand.
export default defineConfig({
  worker: {
    name: 'radarek-demo',
    compatibilityDate: '2026-12-21',
    // As set on Cloudflare: without this line a deploy would switch them off.
    previewUrls: true,
    entrypoint,
    workersDev: true,
    // Warsaw. The sources are Polish, and gov.pl did not answer the cron from wherever
    // it ran (worker/schedule.ts). Placement moves fetch() only, and never the assets.
    placement: { region: 'gcp:europe-central2' },
    domains: ['radarek.pl', 'www.radarek.pl'],
    assets: { runWorkerFirst: ['/data/imgw.json', '/data/history.json', '/data/syreny.json', '/data/wodowskazy.json', '/data/pozary.json', '/data/alarmy-ua.json', '/data/drony-ua.json', '/data/powiadomienia.json', '/api/powiadomienia'] },
    env: {
      ASSETS: bindings.assets(),
      RADAREK: bindings.kv({ id: '573479bc0f68421f916db889748f7bca' }),
      // Tables: web/migrations.
      BAZA: bindings.d1({ id: '54bc13a2-09c1-43ba-acf1-e35cf4054805' }),
      POWIADOMIENIA: bindings.queue({ name: 'radarek-powiadomienia' }),
      LIMIT_ZAPISOW: bindings.rateLimit({ namespace: '1001', simple: { limit: 10, period: 60 } }),
      VAPID_KEY: bindings.secret(),
      SELF: bindings.worker({ worker: 'radarek-demo' }),
      ALERTS_IN_UA_TOKEN: bindings.secret(),
    },
    triggers: [triggers.scheduled({ schedule: SOURCES_CRON }), triggers.scheduled({ schedule: ALARMS_CRON }), triggers.queue({ name: 'radarek-powiadomienia', maxBatchSize: 5, maxBatchTimeout: 1, maxRetries: 5 })],
  },
});
