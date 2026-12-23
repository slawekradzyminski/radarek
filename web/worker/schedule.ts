/** The two crons of the Worker, shared with cloudflare.config.ts. */

/** IMGW, RCB, GIOŚ, the voivodes' messages and the river gauges. */
export const SOURCES_CRON = '*/10 * * * *';
/**
 * Only the alarms in Ukraine: they last about 25 minutes. It must never run
 * the other sources, whose publishers allow far fewer reads.
 */
export const ALARMS_CRON = '* * * * *';

export const jobFor = (cron: string): 'alarms' | 'sources' => (cron === ALARMS_CRON ? 'alarms' : 'sources');
