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

export const PROCESSING_DOC = 'https://github.com/slawekradzyminski/radarek/blob/main/docs/przetwarzanie-danych.md';

/** The Worker checks IMGW every 10 minutes; the page asks for its file every 5. */
export const REFETCH_MS = 5 * 60_000;
/** How often the open page re-ages the followed snapshot against the clock. */
export const AGE_MS = 60_000;
/** A request that hangs longer is abandoned; the last data stays. */
export const FETCH_TIMEOUT_MS = 20_000;
/** Back to a tab after this long: fetch at once. */
export const VISIBLE_REFETCH_MS = 30_000;

export const PHONE_QUERY = '(max-width: 760px)';

export const COLORS: Record<string, { fill: string; stroke: string }> = {
  meteo: { fill: '#FBBF24', stroke: '#92400E' },
  rcb: { fill: '#C4B5FD', stroke: '#5B21B6' },
  hydro: { fill: '#7DD3FC', stroke: '#075985' },
  air: { fill: '#0F766E', stroke: '#115E59' },
};
/** A threat from the air: the darkest colour on the map, used for nothing else. */
export const THREAT = { fill: '#4C1D95', stroke: '#2E1065' };
/** Announced: siren exercises, and warnings that have not begun (paler than in force). */
export const PLANNED: Record<Planned, { fill: string; stroke: string }> = {
  drill: { fill: '#0369A1', stroke: '#0369A1' },
  meteo: { fill: '#FDE68A', stroke: '#B45309' },
  rcb: { fill: '#EDE9FE', stroke: '#5B21B6' },
};
/** Counties of a voivodeship with hydro warnings: paler than a county's own alert. */
export const REGIONAL_FILL = '#DDF1FD';
export const BASE_FILL = '#FFFFFF';
export const BASE_STROKE = '#C3CDD8';
