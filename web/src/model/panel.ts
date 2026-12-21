// What the panel and the map tooltip say about one county or the whole
// country. Pure, so the panel and the tooltip count the same way.

import {
  alertsWord,
  appliesWord,
  cardsFor,
  coverage,
  filterGap,
  filterName,
  hiddenText,
  type AreaCard,
  type FilterGap,
} from '../logic';
import type { Snapshot, Source } from '../types';

/** "1 ostrzeżenie hydrologiczne", "2 ostrzeżenia …", "5 ostrzeżeń …". */
export function hydroWord(n: number): string {
  if (n === 1) return 'ostrzeżenie hydrologiczne';
  const few = n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20);
  return few ? 'ostrzeżenia hydrologiczne' : 'ostrzeżeń hydrologicznych';
}

export interface PanelModel {
  /** Alerts placed on the county (or, for the country, on counties). */
  own: AreaCard[];
  /** Voivodeship-wide alerts (hydro), listed apart, never counted as the county's. */
  regional: AreaCard[];
  /** Own alerts in force. */
  active: number;
  regionalActive: number;
  /** Hydro in force in the whole country, when only hydro is shown for a county. */
  countryHydro: number;
  gap: FilterGap;
  summary: string;
  /** Nothing at all to list, before or after filters. */
  empty: boolean;
}

export function panelModel(
  snap: Snapshot,
  sources: Source[],
  code: string | null,
  categories: Set<string>,
): PanelModel {
  const cards = cardsFor(snap, sources, code, categories);
  const own = cards.filter((c) => !c.regional);
  const regional = cards.filter((c) => c.regional);
  const active = own.filter((c) => c.coversNow).length;
  const regionalActive = regional.filter((c) => c.coversNow).length;
  const gap = filterGap(snap, sources, code, categories);
  const onlyHydro = categories.size === 1 && categories.has('hydro');
  const countryHydro =
    code && onlyHydro ? cardsFor(snap, sources, null, categories).filter((c) => c.regional && c.coversNow).length : 0;
  const base = { own, regional, active, regionalActive, countryHydro, gap, empty: !cards.length };

  if (!code) {
    const counties = coverage(snap, sources, categories).size;
    const parts = [
      // Only hydro shown: no "0 alerts in 0 counties" before it.
      active || !regionalActive
        ? `${active} ${alertsWord(active)} ${appliesWord(active)} w ${counties} ${counties === 1 ? 'powiecie' : 'powiatach'}`
        : '',
      regionalActive ? `${regionalActive} ${hydroWord(regionalActive)} w województwach` : '',
    ].filter(Boolean);
    const summary = `${parts.join(', ')}${gap.total ? ` (filtr ukrywa ${gap.total})` : ''}. Kliknij obszar na mapie lub wyszukaj nazwę.`;
    return { ...base, summary };
  }

  const count = (state: string) => own.filter((c) => c.alert.state === state).length;
  const cancelled = count('cancelled');
  const expired = count('expired');
  const upcoming = count('upcoming');
  const left = own.length - active - cancelled - expired - upcoming;
  const bits = [
    active
      ? `${active} ${active === 1 ? 'obowiązujący alert' : active <= 4 ? 'obowiązujące alerty' : 'obowiązujących alertów'}`
      : regionalActive
        ? // With the county's own alerts hidden, only the hydro count is certain.
          gap.inForce
          ? ''
          : 'Brak obowiązujących alertów dla powiatu'
        : gap.inForce
          ? `Brak wyników dla filtra ${filterName(categories)}`
          : 'Brak obowiązujących alertów',
    regionalActive ? `${regionalActive} ${hydroWord(regionalActive)} w województwie` : '',
    cancelled ? `${cancelled} ${cancelled === 1 ? 'odwołany' : 'odwołane'}` : '',
    expired ? `${expired} ${expired === 1 ? 'wygasły' : 'wygasłe'}` : '',
    upcoming ? `${upcoming} ${upcoming === 1 ? 'zaplanowany' : 'zaplanowane'}` : '',
    gap.total ? (active || !gap.inForce ? `filtr ukrywa ${gap.total}` : `ukryto ${hiddenText(gap)}`) : '',
    left ? `${left} już nie ${left === 1 ? 'obejmuje' : 'obejmują'} obszaru` : '',
  ].filter(Boolean);
  const summary = cards.length || gap.total ? bits.join(' · ') : 'Brak alertów z podłączonych źródeł';
  return { ...base, summary };
}

/**
 * The map tooltip of a county: alerts placed on the county itself, then, on
 * its own line, voivodeship-wide warnings shown by the filters. It never
 * claims "no alerts" while the panel lists a regional one.
 */
export function tooltipLines(snap: Snapshot, sources: Source[], code: string, categories: Set<string>): string[] {
  const n = coverage(snap, sources, categories).get(code)?.count ?? 0;
  const gap = filterGap(snap, sources, code, categories, 'own');
  let line = n ? `${n} ${alertsWord(n)} ${appliesWord(n)}` : 'Brak alertów dla powiatu w podłączonych źródłach';
  if (gap.inForce) line = n ? `${line} · filtr ukrywa ${gap.inForce}` : `Brak wyników dla filtra · ukryto ${hiddenText(gap)}`;
  const regional = cardsFor(snap, sources, code, categories).filter((c) => c.regional && c.coversNow).length;
  if (!regional) return [line];
  const hydro = `${regional} ${hydroWord(regional)} w województwie (lista w panelu)`;
  return !n && gap.inForce ? [hydro, `Filtr ukrywa ${hiddenText(gap)}`] : [line, hydro];
}
