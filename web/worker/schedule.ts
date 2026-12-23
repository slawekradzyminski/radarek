/** The two crons of the Worker, shared with cloudflare.config.ts. */

/** IMGW, RCB, GIOŚ, the voivodes' messages and the river gauges. */
export const SOURCES_CRON = '*/10 * * * *';
/**
 * Only the alarms in Ukraine: they last about 25 minutes. It must never run
 * the other sources, whose publishers allow far fewer reads.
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

export const isSourcesRun = (request: { method: string; url: string }): boolean => request.method === 'POST' && request.url === RUN_SOURCES;
