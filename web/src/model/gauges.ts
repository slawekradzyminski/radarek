// Water levels at river gauges (worker/gauges.ts), compared with the gauge's
// own thresholds. A measurement, never counted as a warning. Pure.

export interface Gauge {
  id: string;
  name: string;
  river: string;
  lat: number;
  lon: number;
  /** cm */
  level: number;
  at: string;
  /** Thresholds of the gauge in cm: "stan ostrzegawczy" and "stan alarmowy". */
  warning: number;
  alarm: number;
}

export interface GaugeFile {
  last_check: string;
  last_success: string | null;
  last_error: string | null;
  stations: Gauge[];
}

/** IMGW publishes with a delay of an hour or two; beyond this a level is old. */
export const FRESH_MS = 6 * 3_600_000;

export type GaugeState = 'alarm' | 'warning' | 'normal';

export const gaugeState = (g: Pick<Gauge, 'level' | 'warning' | 'alarm'>): GaugeState => (g.level >= g.alarm ? 'alarm' : g.level >= g.warning ? 'warning' : 'normal');

const ORDER: GaugeState[] = ['alarm', 'warning', 'normal'];

/** Recent levels, the highest state first, then by river and name. */
export const freshGauges = (list: Gauge[], now: Date): Gauge[] =>
  list
    .filter((g) => now.getTime() - Date.parse(g.at) <= FRESH_MS)
    .sort((a, b) => ORDER.indexOf(gaugeState(a)) - ORDER.indexOf(gaugeState(b)) || a.river.localeCompare(b.river, 'pl') || a.name.localeCompare(b.name, 'pl'));
