// What the panel and the map tooltip say about one county or the whole
// country. Pure, so the panel and the tooltip count the same way.

import { cardsFor, coverage, filterGap, isAlarmLevel, unplacedRcb, type AreaCard } from './alerts';
import { airWord, alertsWord, appliesWord, hydroWord, plural } from './format';
import { timeText } from './brief';
import { reaches, type HydroIndex } from './hydro';
import { hiddenText } from './wording';
import type { Snapshot, Source } from '../types';

const UNPLACED = 'Jest alert RCB, ale nie wiemy, czy dotyczy tego powiatu';

export interface PanelModel {
  /** Alerts placed on the county (or, for the country, on counties). */
  own: AreaCard[];
  /** Voivodeship-wide alerts (hydro), listed apart, never counted as the county's. */
  regional: AreaCard[];
  /** Measurements at stations (GIOŚ), listed apart, never counted as alerts in force. */
  stations: AreaCard[];
  /** Siren exercises (RCB), listed apart, never counted as alerts. */
  exercises: AreaCard[];
  /** Own alerts in force. */
  active: number;
  regionalActive: number;
  stationsActive: number;
  /** Counts in words, for screen readers when the place changes. */
  summary: string;
}

export function panelModel(snap: Snapshot, sources: Source[], code: string | null): PanelModel {
  const categories = new Set(sources.map((s) => s.category));
  const cards = cardsFor(snap, sources, code, categories);
  const own = cards
    .filter((c) => !c.regional && !c.station && !c.exercise)
    // Among those in force the higher level first, the cancelled last; the rest keeps its order.
    .sort((x, y) => Number(y.coversNow) - Number(x.coversNow) || Number(x.alert.state === 'cancelled') - Number(y.alert.state === 'cancelled') || (Number(y.alert.level) || 0) - (Number(x.alert.level) || 0));
  const exercises = cards.filter((c) => c.exercise);
  const planned = exercises.filter((c) => c.alert.state === 'active' || c.alert.state === 'upcoming').length;
  const exerciseText = planned ? `${planned} ${plural(planned, 'trening syren', 'treningi syren', 'treningów syren')}` : '';
  // Past notices are in the history: here they would read as today's air.
  const stations = cards.filter((c) => c.station && c.coversNow);
  const regional = cards.filter((c) => c.regional);
  const active = own.filter((c) => c.coversNow).length;
  const regionalActive = regional.filter((c) => c.coversNow).length;
  const stationsActive = stations.length;
  const alarms = stations.filter((c) => isAlarmLevel(c.alert.measurement)).length;
  const airText = stationsActive
    ? `${stationsActive} ${airWord(stationsActive)}${alarms ? `, w tym ${alarms} o poziomie alarmowym` : ''}`
    : '';
  const base = { own, regional, stations, exercises, active, regionalActive, stationsActive };

  if (!code) {
    const counties = coverage(snap, sources, categories).size;
    const parts = [
      active ? `${active} ${alertsWord(active)} ${appliesWord(active)} w ${counties} ${counties === 1 ? 'powiecie' : 'powiatach'}` : 'Brak obowiązujących alertów',
      regionalActive ? `${regionalActive} ${hydroWord(regionalActive)} w województwach` : '',
      airText,
      exerciseText,
    ].filter(Boolean);
    return { ...base, summary: parts.join(', ') };
  }

  const count = (state: string) => own.filter((c) => c.alert.state === state).length;
  const cancelled = count('cancelled');
  const upcoming = count('upcoming');
  const left = own.length - active - cancelled - upcoming;
  const unplaced = unplacedRcb(snap, sources, code).length > 0;
  const bits = [
    unplaced ? UNPLACED : '',
    active
      ? `${active} ${plural(active, 'obowiązujący alert', 'obowiązujące alerty', 'obowiązujących alertów')}`
      : unplaced
        ? ''
      : regionalActive || stationsActive
        ? 'Brak obowiązujących alertów dla powiatu'
        : 'Brak obowiązujących alertów',
    regionalActive ? `${regionalActive} ${hydroWord(regionalActive)} w województwie` : '',
    airText,
    exerciseText,
    cancelled ? `${cancelled} ${cancelled === 1 ? 'odwołany' : 'odwołane'}` : '',
    upcoming ? `${upcoming} ${upcoming === 1 ? 'zaplanowany' : 'zaplanowane'}` : '',
    left ? `${left} już nie ${left === 1 ? 'obejmuje' : 'obejmują'} obszaru` : '',
  ].filter(Boolean);
  const summary = cards.length || unplaced ? bits.join(' · ') : 'Brak obowiązujących alertów';
  return { ...base, summary };
}

/**
 * The map tooltip of a county: alerts placed on the county itself, then, on
 * its own line, voivodeship-wide warnings shown by the filters. It never
 * claims "no alerts" while the panel lists a regional one. A warning whose areas
 * are known is named only in the counties they reach.
 */
const NAMED = 3;
export function tooltipLines(snap: Snapshot, sources: Source[], code: string, categories: Set<string>, areas: HydroIndex | null = null, now: Date = new Date(snap.at)): string[] {
  const n = coverage(snap, sources, categories).get(code)?.count ?? 0;
  const gap = filterGap(snap, sources, code, categories, 'own');
  const cards = cardsFor(snap, sources, code, categories);
  // By name and end, so the map can be read without opening the county.
  const named = (list: AreaCard[]) => [
    ...list.slice(0, NAMED).map(({ alert: a }) => `${a.title ?? 'Ostrzeżenie'} · ${timeText(a, sources.find((s) => s.id === a.source)!, now).replace(/^./, (x) => x.toLowerCase())}`),
    ...(list.length > NAMED ? [`i jeszcze ${list.length - NAMED}`] : []),
  ];
  const own = named(cards.filter((c) => c.coversNow && !c.regional && !c.station && !c.exercise));
  const unread = snap.sources.some((s) => s.state !== 'current' && ['rcb', 'meteo'].includes(sources.find((x) => x.id === s.id)?.category ?? ''));
  let line = unread ? 'Nie mamy aktualnych danych o alertach' : 'Brak alertów w tym powiecie';
  const unplaced = categories.has('rcb') && unplacedRcb(snap, sources, code).length > 0;
  if (unplaced) line = UNPLACED;
  if (gap.inForce) line = `Brak wyników dla filtra · ukryto ${hiddenText(gap)}`;
  const rivers = cards.filter((c) => c.regional && c.coversNow);
  const here = rivers.filter((c) => reaches(c.alert, code, areas) === true);
  const regional = rivers.filter((c) => reaches(c.alert, code, areas) === null).length;
  const air = cards.filter((c) => c.station && c.coversNow).length;
  const ahead = cards.filter((c) => c.alert.state === 'upcoming' && !c.regional && !c.station && !c.exercise);
  const exercise = cards.some((c) => c.exercise);
  const apart = [
    ahead.length ? `Zapowiedź: ${[...new Set(ahead.map((c) => c.alert.title ?? 'ostrzeżenie'))].join(', ')}` : '',
    exercise ? 'Trening syren, nie alarm' : '',
    air ? `${air} ${airWord(air)}` : '',
    ...(here.length ? ['Rzeki, w powiecie lub jego części:', ...named(here)] : []),
    regional ? `${regional} ${hydroWord(regional)} w województwie` : '',
  ].filter(Boolean);
  if (n) return [...own, ...(unplaced ? [UNPLACED] : []), ...(gap.inForce ? [`Filtr ukrywa ${gap.inForce}`] : []), ...apart];
  if (!apart.length) return [line];
  if (here.length && !gap.inForce && !unplaced) return apart;
  return gap.inForce ? [...apart, `Filtr ukrywa ${hiddenText(gap)}`] : [line, ...apart];
}
