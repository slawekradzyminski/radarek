// The first thing the page says about a place: is there an RCB alert in force,
// and if not, which weather to expect. Fixed rules; never "you are safe".

import { isAirThreat, isAirWatch, isSevere, unplacedRcb, type AreaCard } from './alerts';
import { relativeTime } from './brief';
import { isDrought } from './hydro';
import type { PanelModel } from './panel';
import type { Link } from '../app/reading';
import type { Snapshot, Source } from '../types';

export interface Answer {
  /** `alarm`: an RCB alert in force; `watch`: only an attack on Ukraine nearby. */
  tone: 'alarm' | 'watch' | 'calm' | 'unknown';
  /** RCB alerts in force, a threat from the air first. They speak for themselves. */
  cards: AreaCard[];
  /** Empty when there are cards. */
  title: string;
  text: string;
}

/**
 * RCB alerts of the very same title and words, sent to different places, read as
 * one. Only on the screen: each stays its own alert, with its own end. A letter
 * of difference keeps them apart.
 */
export function sameMessage(cards: AreaCard[]): AreaCard[][] {
  const out = new Map<string, AreaCard[]>();
  for (const c of cards) {
    const { title, text, key, areas } = c.alert;
    // One without a recognised area stays alone, so that it is noticed.
    const id = areas.length ? JSON.stringify([title, text]) : key;
    out.set(id, [...(out.get(id) ?? []), c]);
  }
  return [...out.values()];
}

/**
 * Cancelled RCB alerts of one title as one row; the words of an end tell nobody
 * what to do, so they may differ. Everything else stays alone, in its order.
 */
export function cancelledTogether(cards: AreaCard[], isRcb: (c: AreaCard) => boolean): AreaCard[][] {
  const out = new Map<string, AreaCard[]>();
  for (const c of cards) {
    const { state, title, key, areas } = c.alert;
    const id = state === 'cancelled' && title && areas.length && isRcb(c) ? `title/${title}` : key;
    out.set(id, [...(out.get(id) ?? []), c]);
  }
  return [...out.values()];
}

/** More names than this end with "i inne". */
const NAMED = 3;

function names(cards: AreaCard[]): string {
  const titles = [...new Set(cards.map((c) => c.alert.title).filter((t): t is string => !!t))].map((t) => t.charAt(0).toLowerCase() + t.slice(1));
  return titles.length > NAMED ? `${titles.slice(0, NAMED).join(', ')} i inne` : titles.join(', ');
}

export function answerFor(model: PanelModel, snap: Snapshot, sources: Source[], county: string | null, now: Date, link: Link = 'ok'): Answer {
  const category = (id: string) => sources.find((s) => s.id === id)?.category;
  const current = (cat: string) => {
    const of = snap.sources.filter((s) => category(s.id) === cat);
    return of.length > 0 && of.every((s) => s.state === 'current');
  };
  const rcb = model.own.filter((c) => c.coversNow && category(c.alert.source) === 'rcb');
  if (rcb.length) {
    const cards = [...rcb].sort((x, y) => Number(isAirThreat(y.alert)) - Number(isAirThreat(x.alert)));
    return { tone: rcb.every((c) => isAirWatch(c.alert)) ? 'watch' : 'alarm', cards, title: '', text: '' };
  }
  if (!sources.some((s) => s.category === 'rcb')) {
    return { tone: 'unknown', cards: [], title: 'Nie wiemy, czy są alerty', text: 'Nie mamy danych z Alertów RCB. Sprawdź na stronie RCB.' };
  }
  if (!current('rcb')) {
    if (link === 'reading') return { tone: 'unknown', cards: [], title: 'Sprawdzam alerty…', text: 'Wczytuję najnowsze dane.' };
    if (link === 'failed') return { tone: 'unknown', cards: [], title: 'Nie wiemy, czy są alerty', text: 'Nie udało się pobrać nowych danych. Sprawdź połączenie z internetem albo stronę RCB.' };
    return { tone: 'unknown', cards: [], title: 'Nie wiemy, czy są alerty', text: 'Nie udało się ostatnio odczytać Alertów RCB. Sprawdź na stronie RCB.' };
  }
  if (county && unplacedRcb(snap, sources, county).length) {
    return { tone: 'unknown', cards: [], title: 'Jest alert RCB, ale nie wiemy, czy dotyczy tego miejsca', text: 'Przeczytaj jego treść.' };
  }
  const weather = model.own.filter((c) => category(c.alert.source) === 'meteo');
  const active = names(weather.filter((c) => c.coversNow));
  const upcoming = weather.filter((c) => c.alert.state === 'upcoming');
  const start = upcoming.length === 1 && upcoming[0].alert.valid_from;
  const ahead = names(upcoming) && `${names(upcoming)}${start ? ` od ${relativeTime(start, now)}` : ''}`;
  const weatherRead = current('meteo');
  const severe = [...model.regional, ...model.stations].some((c) => c.coversNow && isSevere(c.alert));
  // Drought lasts for months and calls for nothing today, so it stays in its list.
  const rivers = names(model.regional.filter((c) => c.coversNow && !isDrought(c.alert)));
  // A plain "no alerts" only when nothing below contradicts it.
  const none = !active && weatherRead && !severe && !rivers;
  const text = [
    active && `${county ? 'Obowiązuje ostrzeżenie pogodowe' : 'W części kraju obowiązuje ostrzeżenie pogodowe'}: ${active}.`,
    ahead && `Zapowiedź: ${ahead}.`,
    !active && !ahead && weatherRead && (none ? 'Nie ma alertów RCB ani ostrzeżeń pogodowych.' : 'Nie ma ostrzeżeń pogodowych.'),
    !weatherRead && 'Nie mamy aktualnych ostrzeżeń pogodowych.',
    // Issued for the voivodeship: it may not reach the county.
    rivers && `${county ? 'W województwie' : 'W części kraju'} obowiązuje ostrzeżenie hydrologiczne: ${rivers}.`,
    severe && 'Jest ostrzeżenie najwyższego stopnia, zobacz niżej.',
  ].filter(Boolean);
  return { tone: 'calm', cards: [], title: none ? 'Brak alertów' : 'Brak alertów RCB', text: text.join(' ') };
}
