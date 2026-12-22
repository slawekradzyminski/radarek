import { describe, expect, it } from 'vitest';
import type { GaugeFile } from '../src/model/gauges';
import { GAUGES_KEY, parseGauges, refreshGauges } from './gauges';

const at = new Date('2026-12-22T17:30:00Z');
const row = (over: Record<string, unknown> = {}) => ({ id_stacji: '1', stacja: 'Brynica', rzeka: 'Brynica', lon: '18.9', lat: '50.5', stan_wody: '184', stan_wody_data_pomiaru: '2026-12-22 17:20:00', stan_ostrzegawczy: '180', stan_alarmowy: '220', ...over });
const store = (first: string | null = null) => {
  let value = first;
  return { get: async () => value, put: async (_k: string, v: string) => void (value = v), file: () => JSON.parse(value!) as GaugeFile };
};

describe('gauges', () => {
  it('reads the level, the thresholds and Polish time', () => {
    expect(parseGauges(JSON.stringify([row()]), at)).toEqual([{ id: '1', name: 'Brynica', river: 'Brynica', lat: 50.5, lon: 18.9, level: 184, at: '2026-12-22T16:20:00.000Z', warning: 180, alarm: 220 }]);
  });

  it('leaves out a gauge without a level, a threshold or a recent time', () => {
    const rows = [row({ stan_wody: null }), row({ stan_ostrzegawczy: null }), row({ stan_alarmowy: '' }), row({ stan_wody_data_pomiaru: null }), row({ stan_wody_data_pomiaru: '2026-12-20 10:00:00' }), row({ stan_wody_data_pomiaru: '2027-12-20 10:00:00' }), row({ stan_alarmowy: '100' })];
    expect(parseGauges(JSON.stringify(rows), at)).toEqual([]);
  });

  it('keeps a level of zero and below: the gauge zero is only a mark', () => {
    expect(parseGauges(JSON.stringify([row({ stan_wody: '0' }), row({ stan_wody: '-4' })]), at).map((g) => g.level)).toEqual([0, -4]);
  });

  it('keeps the last levels when a read fails or has another shape', async () => {
    const kv = store();
    await refreshGauges(kv, at, async () => ({ body: JSON.stringify([row()]) }));
    const later = new Date('2026-12-22T17:40:00Z');
    for (const [answer, error] of [[{ failed: 'http: HTTP 500' }, 'http: HTTP 500'], [{ body: '[]' }, 'invalid_response: not a list of gauges'], [{ body: '[{"x":1}]' }, 'invalid_response: unknown shape of a gauge']] as const) {
      await refreshGauges(kv, later, async () => answer);
      expect(kv.file()).toMatchObject({ last_check: later.toISOString(), last_success: at.toISOString(), last_error: error });
      expect(kv.file().stations).toHaveLength(1);
    }
    expect(GAUGES_KEY).toBe('imgw/wodowskazy');
  });
});
