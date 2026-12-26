/**
 * Alarms in Ukraine, from alerts.in.ua: raion by raion in the oblasts next to
 * Poland, and by oblast for the whole country. They are
 * a layer of their own: never a warning for a Polish county, never counted.
 */
import { formatDateTime, formatDay, formatTime } from './format';
import { RAIONS, REGIONS } from './raions';

export type UaLevel = 'red' | 'yellow';

interface AlarmBase {
  id: string;
  /** The commune or city, as the source writes it, when it is not a whole raion. */
  part: string | null;
  type: string;
  level: UaLevel;
  /** Kinds of threat as the source codes them; often none are given. */
  threats: string[];
  since: string;
}

export interface UaAlarm extends AlarmBase {
  /** Ids of the raions it reaches; empty when the place is not known to us. */
  raions: string[];
}

/** An alarm anywhere in Ukraine; `part` is then the raion, commune or city within the region. */
export interface UaRegionAlarm extends AlarmBase {
  /** Null when the region is not known to us. */
  region: string | null;
  /** `part` is a whole raion. */
  raion: boolean;
}

export interface UaFile {
  last_check: string;
  last_success: string | null;
  last_error: string | null;
  /** When the source last changed its list, and its header for the next read. */
  source_updated: string | null;
  last_modified: string | null;
  alarms: UaAlarm[];
  /** All of Ukraine; null when that list could not be read, missing in files from before it. */
  country?: UaRegionAlarm[] | null;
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
/** Said only from the codes of the threats; what a level covers is in LEVEL_MEANS. */
function threatText(threats: string[]): string | null {
  const names = [...new Set(threats.flatMap((t) => THREATS[t] ?? []))];
  return names.length ? names.join(', ') : null;
}

export const LEVELS: Record<UaLevel, string> = { red: 'poziom czerwony', yellow: 'poziom żółty' };
/** What the source says each level is declared for. */
export const LEVEL_MEANS: Record<UaLevel, string> = { red: 'rakiety lub zmasowany atak', yellow: 'drony' };

/** "Alarm powietrzny: drony": the threats the source names, or what its level is for. The levels are of air alarms only. */
export function alarmText(a: Pick<AlarmBase, 'type' | 'level' | 'threats'>): string {
  const about = threatText(a.threats) ?? (a.type === 'air_raid' ? LEVEL_MEANS[a.level] : null);
  return `${TYPES[a.type] ?? 'Alarm innego rodzaju'}${about ? `: ${about}` : ''}`;
}
/** The source gave the level only, so what is coming is known no closer. */
export const onlyLevel = (a: AlarmBase) => a.type === 'air_raid' && !threatText(a.threats);

/** "od 20:29, trwa 24 min"; `ended` leaves out how long, which nobody knows then. */
export function sinceText(a: AlarmBase, now: Date, known: boolean): string {
  // Some have lasted for years: the hour no longer matters, the year does.
  const days = Math.floor((now.getTime() - Date.parse(a.since)) / 86_400_000);
  if (days >= 2) return `od ${formatDay(a.since)}${known ? `, trwa ${days} dni` : ''}`;
  const from = formatDay(a.since) === formatDay(now.toISOString()) ? formatTime(a.since) : formatDateTime(a.since);
  if (!known) return `od ${from}`;
  const min = Math.max(0, Math.floor((now.getTime() - Date.parse(a.since)) / 60_000));
  const h = Math.floor(min / 60);
  return `od ${from}, trwa ${h ? `${h} godz.${min % 60 ? ` ${min % 60} min` : ''}` : `${min} min`}`;
}

/** A place on the map under an alarm: a raion next to Poland, or a region of the whole country. */
export interface PlaceState<A extends AlarmBase = AlarmBase> {
  uid: string;
  name: string;
  level: UaLevel;
  /** Every alarm is for a part of it only. */
  partial: boolean;
  alarms: A[];
}
export type RaionState = PlaceState<UaAlarm> & { oblast: string };
export type RegionState = PlaceState<UaRegionAlarm>;

const rank = (a: AlarmBase) => (a.part ? 2 : 0) + (a.level === 'red' ? 0 : 1);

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
  }).sort(redFirst);
}

const redFirst = (a: PlaceState, b: PlaceState) => (a.level === b.level ? b.alarms[0].since.localeCompare(a.alarms[0].since) : a.level === 'red' ? -1 : 1);

/**
 * The source leaves alarms open for longer than this out of its own counts:
 * they stand for years at the front and in occupied territory.
 */
export const UA_STANDING_MS = 14 * 86_400_000;
export const isStanding = (a: AlarmBase, now: Date) => now.getTime() - Date.parse(a.since) > UA_STANDING_MS;

/** Regions of Ukraine under an alarm that is not a standing one. */
export function regionStates(file: UaFile | null, now: Date): RegionState[] {
  const current = file?.country?.filter((a) => !isStanding(a, now)) ?? [];
  return REGIONS.flatMap(({ uid, name, raions }) => {
    const alarms = current.filter((a) => a.region === uid).sort((a, b) => rank(a) - rank(b) || a.since.localeCompare(b.since));
    if (!alarms.length) return [];
    // The highest level anywhere in it, and whether that level is everywhere.
    const level = alarms.some((a) => a.level === 'red') ? 'red' : 'yellow';
    const same = alarms.filter((a) => a.level === level);
    const covered = new Set(same.filter((a) => a.raion).map((a) => a.part)).size;
    const partial = same.every((a) => a.part) && !(raions && covered >= raions);
    // The row tells about the first of them.
    return [{ uid, name, level, partial, alarms: [...same, ...alarms.filter((a) => a.level !== level)] } satisfies RegionState];
  }).sort(redFirst);
}

/** The button on the map: what is in force near Poland, before anyone opens the layer. */
export interface UaBrief {
  text: string;
  /** The text is about the places near Poland. */
  near?: boolean;
  level: UaLevel | 'none' | 'unknown';
}
export function uaBrief(file: UaFile | null, failed: boolean, now: Date): UaBrief {
  if (!file && !failed) return { text: 'sprawdzam…', level: 'unknown' };
  if (uaFreshness(file, now) !== 'fresh') return { text: 'nie wiemy', level: 'unknown' };
  if (!file!.alarms.length) return { text: 'brak', near: true, level: 'none' };
  const places = raionStates(file).length + file!.alarms.filter((a) => !a.raions.length).length;
  return { text: String(places), near: true, level: file!.alarms.some((a) => a.level === 'red') ? 'red' : 'yellow' };
}
