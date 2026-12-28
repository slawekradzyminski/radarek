/** The two crons of the Worker, shared with cloudflare.config.ts. */

/** IMGW, RCB, GIOŚ, the voivodes' messages, the river gauges and the danger of forest fires. */
export const SOURCES_CRON = '*/10 * * * *';
/**
 * The alarms in Ukraine, which last about 25 minutes, and the alerts of RCB
 * with their copies in RSO. It must never run the other sources, whose
 * publishers allow far fewer reads.
 */
export const ALARMS_CRON = '* * * * *';

export const jobFor = (cron: string): 'alarms' | 'sources' => (cron === ALARMS_CRON ? 'alarms' : 'sources');

/**
 * A cron runs anywhere in Cloudflare's network, and placement moves only the
 * default fetch(). So the sources cron calls the Worker's own fetch(), which
 * cloudflare.config.ts places near Poland. The host is no real domain: only
 * the SELF binding can ask for it, never a visitor.
 */
export const RUN_SOURCES = 'http://radarek.internal/run-sources';
/** Only RCB and RSO; the other sources follow when an alert changed. */
export const RUN_ALERTS = 'http://radarek.internal/run-alerts';

/** The minutes when SOURCES_CRON reads everything: two runs at once would overwrite each other. */
export const alertsDue = (scheduled: number): boolean => new Date(scheduled).getUTCMinutes() % 10 !== 0;

export const isSourcesRun = (request: { method: string; url: string }): boolean => request.method === 'POST' && request.url === RUN_SOURCES;
export const isAlertsRun = (request: { method: string; url: string }): boolean => request.method === 'POST' && request.url === RUN_ALERTS;
