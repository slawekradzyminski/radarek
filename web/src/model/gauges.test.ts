import { expect, it } from 'vitest';
import { freshGauges, gaugeState, type Gauge } from './gauges';

const now = new Date('2026-12-22T18:00:00Z');
const gauge = (over: Partial<Gauge>): Gauge => ({ id: '1', name: 'A', river: 'R', lat: 50, lon: 19, level: 100, at: '2026-12-22T16:20:00Z', warning: 180, alarm: 220, ...over });

it('a level at its threshold has reached it', () => {
  expect([179, 180, 219, 220].map((level) => gaugeState(gauge({ level })))).toEqual(['normal', 'warning', 'warning', 'alarm']);
});

it('drops old levels and puts the highest state first', () => {
  const list = [gauge({ id: 'n' }), gauge({ id: 'old', level: 300, at: '2026-12-22T11:00:00Z' }), gauge({ id: 'w', level: 190 }), gauge({ id: 'a', level: 230 })];
  expect(freshGauges(list, now).map((g) => g.id)).toEqual(['a', 'w', 'n']);
});
