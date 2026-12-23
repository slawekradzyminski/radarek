import { expect, it } from 'vitest';
import { ALARMS_CRON, RUN_SOURCES, SOURCES_CRON, isSourcesRun, jobFor } from './schedule';

it('each cron has its own job', () => {
  expect(jobFor(SOURCES_CRON)).toBe('sources');
  expect(jobFor(ALARMS_CRON)).toBe('alarms');
});

it('only the call through the SELF binding runs the sources, never a visitor', () => {
  expect(isSourcesRun(new Request(RUN_SOURCES, { method: 'POST' }))).toBe(true);
  expect(isSourcesRun(new Request(RUN_SOURCES))).toBe(false);
  for (const host of ['radarek.pl', 'www.radarek.pl', 'radarek-demo.example.workers.dev']) {
    expect(isSourcesRun(new Request(`https://${host}/run-sources`, { method: 'POST' }))).toBe(false);
  }
});
