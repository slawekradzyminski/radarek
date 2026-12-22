// What the panel and the map tooltip say about one county or the whole
// country. Pure, so the panel and the tooltip count the same way.

import { cardsFor, coverage, filterGap, isAlarmLevel, type AreaCard } from './alerts';
import { airWord, alertsWord, appliesWord, hydroWord, plural } from './format';
import { reaches, type HydroIndex } from './hydro';
import { hiddenText } from './wording';
import type { Snapshot, Source } from '../types';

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
    // Among those in force the higher level first; the rest keeps its order.
    .sort((x, y) => Number(y.coversNow) - Number(x.coversNow) || (Number(y.alert.level) || 0) - (Number(x.alert.level) || 0));
  const exercises = cards.filter((c) => c.exercise);
  const planned = exercises.filter((c) => c.alert.state === 'active' || c.alert.state === 'upcoming').length;
  const exerciseText = planned ? `${planned} ${plural(planned, 'trening syren', 'treningi syren', 'treningów syren')}` : '';
  const stations = cards.filter((c) => c.station);
  const regional = cards.filter((c) => c.regional);
  const active = own.filter((c) => c.coversNow).length;
  const regionalActive = regional.filter((c) => c.coversNow).length;
  const stationsActive = stations.filter((c) => c.coversNow).length;
  const alarms = stations.filter((c) => c.coversNow && isAlarmLevel(c.alert.measurement)).length;
  const airText = stationsActive
    ? `${stationsActive} ${airWord(stationsActive)}${alarms ? `, w tym ${alarms} o poziomie alarmowym` : ''}`
    : '';
  const base = { own, regional, stations, exercises, active, regionalActive, stationsActive };

  if (!code) {
    const counties = coverage(snap, sources, categories).size;
    const parts = [
      `${active} ${alertsWord(active)} ${appliesWord(active)} w ${counties} ${counties === 1 ? 'powiecie' : 'powiatach'}`,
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
  const bits = [
    active
      ? `${active} ${plural(active, 'obowiązujący alert', 'obowiązujące alerty', 'obowiązujących alertów')}`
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
  const summary = cards.length ? bits.join(' · ') : 'Brak alertów z podłączonych źródeł';
  return { ...base, summary };
}

/**
 * The map tooltip of a county: alerts placed on the county itself, then, on
 * its own line, voivodeship-wide warnings shown by the filters. It never
 * claims "no alerts" while the panel lists a regional one. A warning whose areas
 * are known is named only in the counties they reach.
 */
export function tooltipLines(snap: Snapshot, sources: Source[], code: string, categories: Set<string>, areas: HydroIndex | null = null): string[] {
  const n = coverage(snap, sources, categories).get(code)?.count ?? 0;
  const gap = filterGap(snap, sources, code, categories, 'own');
  let line = n ? `${n} ${alertsWord(n)} ${appliesWord(n)}` : 'Brak alertów dla powiatu w podłączonych źródłach';
  if (gap.inForce) line = n ? `${line} · filtr ukrywa ${gap.inForce}` : `Brak wyników dla filtra · ukryto ${hiddenText(gap)}`;
  const rivers = cardsFor(snap, sources, code, categories)
    .filter((c) => c.regional && c.coversNow)
    .map((c) => reaches(c.alert, code, areas));
  const here = rivers.filter((x) => x === true).length;
  const regional = rivers.filter((x) => x === null).length;
  const air = cardsFor(snap, sources, code, categories).filter((c) => c.station && c.coversNow).length;
  const ahead = cardsFor(snap, sources, code, categories).filter((c) => c.alert.state === 'upcoming' && !c.regional && !c.station && !c.exercise);
  const exercise = cardsFor(snap, sources, code, categories).some((c) => c.exercise);
  const apart = [
    ahead.length ? `Zapowiedź: ${[...new Set(ahead.map((c) => c.alert.title ?? 'ostrzeżenie'))].join(', ')}` : '',
    exercise ? 'Trening syren, nie alarm' : '',
    air ? `${air} ${airWord(air)}` : '',
    here ? `${here} ${hydroWord(here)} w powiecie lub jego części` : '',
    regional ? `${regional} ${hydroWord(regional)} w województwie` : '',
  ].filter(Boolean);
  if (!apart.length) return [line];
  return !n && gap.inForce ? [...apart, `Filtr ukrywa ${hiddenText(gap)}`] : [line, ...apart];
}
