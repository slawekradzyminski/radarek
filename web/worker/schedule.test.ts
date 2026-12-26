import { expect, it } from 'vitest';
import { ALARMS_CRON, RUN_ALERTS, RUN_SOURCES, SOURCES_CRON, alertsDue, isAlertsRun, isSourcesRun, jobFor } from './schedule';

it('each cron has its own job', () => {
  expect(jobFor(SOURCES_CRON)).toBe('sources');
  expect(jobFor(ALARMS_CRON)).toBe('alarms');
});

it('only the call through the SELF binding runs the sources, never a visitor', () => {
  expect(isSourcesRun(new Request(RUN_SOURCES, { method: 'POST' }))).toBe(true);
  expect(isSourcesRun(new Request(RUN_SOURCES))).toBe(false);
  expect(isAlertsRun(new Request(RUN_ALERTS, { method: 'POST' }))).toBe(true);
  expect(isAlertsRun(new Request(RUN_ALERTS))).toBe(false);
  for (const host of ['radarek.pl', 'www.radarek.pl', 'radarek-demo.example.workers.dev']) {
    expect(isSourcesRun(new Request(`https://${host}/run-sources`, { method: 'POST' }))).toBe(false);
    expect(isAlertsRun(new Request(`https://${host}/run-alerts`, { method: 'POST' }))).toBe(false);
  }
});

it('the minute run leaves the minutes of the full one alone', () => {
  expect(alertsDue(Date.parse('2026-12-26T20:10:00Z'))).toBe(false);
  expect(alertsDue(Date.parse('2026-12-26T20:11:00Z'))).toBe(true);
});
