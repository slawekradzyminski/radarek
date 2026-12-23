/**
 * Alarms in the Ukrainian oblasts next to Poland, from alerts.in.ua. They are
 * a layer of their own: never a warning for a Polish county, never counted.
 */
import { formatDateTime, formatDay, formatTime } from './format';
import { RAIONS } from './raions';

export type UaLevel = 'red' | 'yellow';

export interface UaAlarm {
  id: string;
  /** Ids of the raions it reaches; empty when the place is not known to us. */
  raions: string[];
  /** The commune or city, as the source writes it, when it is not a whole raion. */
  part: string | null;
  type: string;
  level: UaLevel;
  /** Kinds of threat as the source codes them; often none are given. */
  threats: string[];
  since: string;
}

export interface UaFile {
  last_check: string;
  last_success: string | null;
  last_error: string | null;
  /** When the source last changed its list, and its header for the next read. */
  source_updated: string | null;
  last_modified: string | null;
  alarms: UaAlarm[];
}

/** Without a successful check for this long the alarms may have changed. */
export const UA_STALE_MS = 3 * 60_000;
/** Later than this the last known alarms say nothing about now. */
export const UA_GONE_MS = 60 * 60_000;

export type UaFreshness = 'fresh' | 'stale' | 'gone';

export function uaFreshness(file: UaFile | null, now: Date): UaFreshness {
  if (!file?.last_success) return 'gone';
  const age = now.getTime() - Date.parse(file.last_success);
  return age <= UA_STALE_MS ? 'fresh' : age <= UA_GONE_MS ? 'stale' : 'gone';
}

const TYPES: Record<string, string> = {
  air_raid: 'Alarm powietrzny',
  artillery_shelling: 'Zagrożenie ostrzałem artyleryjskim',
  urban_fights: 'Walki w mieście',
  chemical: 'Zagrożenie chemiczne',
  nuclear: 'Zagrożenie radiacyjne',
};
export const typeText = (a: UaAlarm) => TYPES[a.type] ?? 'Alarm innego rodzaju';

const THREATS: Record<string, string> = {
  tactic_aircraft_activity: 'aktywność lotnictwa taktycznego',
  strategic_aircraft_activity: 'aktywność lotnictwa strategicznego',
  mig31k_departure: 'start samolotu MiG-31K',
  ballistic_missiles: 'rakiety balistyczne',
  cruise_missiles: 'pociski manewrujące',
  unspecified_missiles: 'rakiety nieustalonego typu',
  drones: 'drony',
  guided_aerial_bombs: 'kierowane bomby lotnicze',
  air_defense: 'praca obrony przeciwlotniczej',
};
/** Said only from the codes of the threats. The level is not a kind of threat. */
export function threatText(a: UaAlarm): string {
  const names = [...new Set(a.threats.flatMap((t) => THREATS[t] ?? []))];
  return names.length ? `Zagrożenie: ${names.join(', ')}` : 'Źródło nie podało rodzaju zagrożenia';
}

export const LEVELS: Record<UaLevel, string> = { red: 'poziom czerwony', yellow: 'poziom żółty' };

/** "od 20:29, trwa 24 min"; `ended` leaves out how long, which nobody knows then. */
export function sinceText(a: UaAlarm, now: Date, known: boolean): string {
  const from = formatDay(a.since) === formatDay(now.toISOString()) ? formatTime(a.since) : formatDateTime(a.since);
  if (!known) return `od ${from}`;
  const min = Math.max(0, Math.floor((now.getTime() - Date.parse(a.since)) / 60_000));
  const h = Math.floor(min / 60);
  return `od ${from}, trwa ${h ? `${h} godz.${min % 60 ? ` ${min % 60} min` : ''}` : `${min} min`}`;
}

export interface RaionState {
  uid: string;
  name: string;
  oblast: string;
  level: UaLevel;
  /** Every alarm is for a commune or city only. */
  partial: boolean;
  alarms: UaAlarm[];
}

const rank = (a: UaAlarm) => (a.part ? 2 : 0) + (a.level === 'red' ? 0 : 1);

/** Raions under an alarm, the red ones and the newest first. */
export function raionStates(file: UaFile | null): RaionState[] {
  if (!file) return [];
  return RAIONS.flatMap(({ uid, name, oblast }) => {
    const alarms = file.alarms.filter((a) => a.raions.includes(uid)).sort((a, b) => rank(a) - rank(b) || a.since.localeCompare(b.since));
    if (!alarms.length) return [];
    const partial = alarms.every((a) => a.part);
    // A red alarm in one commune does not make the whole raion red.
    const told = alarms.filter((a) => partial || !a.part);
    return [{ uid, name, oblast, partial, alarms, level: told.some((a) => a.level === 'red') ? 'red' : 'yellow' } satisfies RaionState];
  }).sort((a, b) => (a.level === b.level ? b.alarms[0].since.localeCompare(a.alarms[0].since) : a.level === 'red' ? -1 : 1));
}
