import type { Planned } from '../model/alerts';

/**
 * IMGW and GIOŚ data by default (served by the Worker from KV, or in dev from
 * data/imgw/view.json); the fictional demo with `?dane=demo`.
 */
export const DEMO = new URLSearchParams(location.search).get('dane') === 'demo';
export const LIVE = !DEMO;
export const DATA_URL = LIVE ? '/data/imgw.json' : '/data/demo.json';

export const HISTORY_URL = '/data/history.json';
export const SIRENS_URL = '/data/syreny.json';
export const GAUGES_URL = '/data/wodowskazy.json';
export const FIRE_URL = '/data/pozary.json';
export const FIRE_ZONES_URL = '/geo/strefy-pozarowe.json';
/** Turning notifications on and off (worker/subscribers.ts). */
export const PUSH_URL = '/api/powiadomienia';
export const UKRAINE_URL = '/data/alarmy-ua.json';
export const DRONES_URL = '/data/drony-ua.json';
export const REGIONS_URL = '/geo/obwody-ua.json';
/** For the page /ukraina: all raions of the country. */
export const ALL_RAIONS_URL = '/geo/rejony-cale-ua.json';
export const RIVERS_URL = '/geo/rzeki.json';
export const NEIGHBOURS_URL = '/geo/sasiedzi.json';
export const HYDRO_AREAS_URL = '/geo/obszary-hydro.json';

export const PROCESSING_DOC = 'https://github.com/slawekradzyminski/radarek/blob/main/docs/przetwarzanie-danych.md';

export const CONTACT = 'kontakt@radarek.pl';

/**
 * Alarms in Ukraine: the Worker checks every minute and they are out of date
 * after three, so the page asks twice a minute while the layer is on, and once
 * for the button that opens it.
 */
export const UA_REFETCH_MS = 30_000;
export const UA_BRIEF_MS = 60_000;
/**
 * How often the open page re-ages the followed snapshot against the clock. The
 * Worker checks RCB every minute, and so does the page; an unchanged file is
 * not sent again.
 */
export const AGE_MS = 60_000;
/** A request that hangs longer is abandoned; the last data stays. */
export const FETCH_TIMEOUT_MS = 20_000;
/** A first request without any answer for this long is sent again: the connection may have died in the sleep. */
export const ANSWER_MS = 6_000;
/** A page broken by an error loads itself again after this long, each time later. */
export const CRASH_MS = [5_000, 60_000, 300_000];
/** Without an error for this long, the count starts anew. */
export const STEADY_MS = 10 * 60_000;
/** How often an open page looks for its new version, and how long it must be left alone to take it. */
export const VERSION_MS = 10 * 60_000;
export const IDLE_MS = 30 * 60_000;
/** Back to a tab after this long: fetch at once. */
export const VISIBLE_REFETCH_MS = 30_000;
/** After a failed request, the next ones come this soon: a phone just woken has no network yet. */
export const RETRY_MS = [2_000, 5_000, 10_000];
/** No answer from our server for this long: old data is the page's fault, not the source's. */
export const BEHIND_MS = 3 * 60_000;

export const PHONE_QUERY = '(max-width: 760px)';

/** Colours live in style.css, once for the light page and once for the dark one. */
export const COLORS: Record<string, { fill: string; stroke: string }> = {
  meteo: { fill: 'var(--meteo)', stroke: 'var(--meteo-line)' },
  rcb: { fill: 'var(--rcb)', stroke: 'var(--rcb-line)' },
  hydro: { fill: 'var(--hydro)', stroke: 'var(--hydro-line)' },
  air: { fill: 'var(--air)', stroke: 'var(--air-line)' },
};
/** A threat from the air: the strongest colour on the map, used for nothing else. */
export const THREAT = { fill: 'var(--threat)', stroke: 'var(--threat-line)' };
/** Announced: siren exercises, and warnings that have not begun (closer to the map's own colour than in force). */
export const PLANNED: Record<Planned, { fill: string; stroke: string }> = {
  drill: { fill: 'var(--drill)', stroke: 'var(--drill)' },
  meteo: { fill: 'var(--meteo-ahead)', stroke: 'var(--meteo-ahead-line)' },
  rcb: { fill: 'var(--rcb-ahead)', stroke: 'var(--rcb-ahead-line)' },
};
/** Counties of a voivodeship with hydro warnings: fainter than a county's own alert. */
export const REGIONAL_FILL = 'var(--hydro-region)';
/** Areas of hydro warnings: high water filled, a drought only tinted. */
export const HYDRO_SHAPES = {
  high: { fill: 'var(--hydro-high)', stroke: 'var(--hydro-line)' },
  drought: { fill: 'var(--hydro-dry)', stroke: 'var(--hydro-dry-line)' },
};
/** Alarms in Ukraine: hatched, so that they never look like a warning for a Polish county. */
export const UKRAINE = {
  red: { fill: 'var(--ua-red)', stroke: 'var(--ua-red-line)' },
  yellow: { fill: 'var(--ua-yellow)', stroke: 'var(--ua-yellow-line)' },
  stale: { fill: 'var(--edge)', stroke: 'var(--ink-3)' },
  standing: { fill: 'var(--map-region)', stroke: 'var(--map-region)' },
};
/** The danger of forest fires by degree; none has no colour. */
export const FIRE = {
  1: { fill: 'var(--fire-1)', stroke: 'var(--fire-line)' },
  2: { fill: 'var(--fire-2)', stroke: 'var(--fire-line)' },
  3: { fill: 'var(--fire-3)', stroke: 'var(--fire-line)' },
};
export const RIVER = 'var(--river)';
export const BASE_FILL = 'var(--map-base)';
export const BASE_STROKE = 'var(--map-line)';
export const REGION_STROKE = 'var(--map-region)';
