// Warnings in force of one name read as one hazard: wind is wind, whoever warns
// of it and in however many pieces. Only on the screen: in the data each stays
// its own alert, with its own text, end and history. Pure.

import { hazardId, type AreaCard } from './alerts';
import { cancelledTogether, sameMessage } from './answer';

export interface Groups {
  /** For the answer: every RCB alert in force, with the weather warnings of its name. */
  top: AreaCard[][];
  /** For the list under it. */
  rest: AreaCard[][];
}

/**
 * `answer` are the RCB alerts in force, in their order; `own` everything placed
 * on counties. Alerts about the air are joined only when word for word the
 * same, and never in a selected county.
 */
export function hazardGroups(answer: AreaCard[], own: AreaCard[], isRcb: (c: AreaCard) => boolean, county: boolean): Groups {
  const others = own.filter((c) => !answer.includes(c));
  const byId = new Map<string, AreaCard[]>();
  for (const c of [...answer, ...others.filter((x) => x.coversNow)]) {
    const id = hazardId(c.alert);
    byId.set(id, [...(byId.get(id) ?? []), c]);
  }
  // Each alone by its key: the word for word rule joins what it can, in its first one's place.
  const alone = (g: AreaCard[]) => g.length === 1 && hazardId(g[0].alert) === g[0].alert.key;
  const same = county ? [] : sameMessage([...byId.values()].filter((g) => alone(g) && answer.includes(g[0])).flat());
  const groups = [...byId.values()].flatMap((g) => {
    const shared = same.find((s) => s.includes(g[0]));
    return shared ? (shared[0] === g[0] ? [shared] : []) : [g];
  });
  const over = others.filter((c) => !c.coversNow);
  return {
    top: groups.filter((g) => answer.includes(g[0])),
    rest: [...groups.filter((g) => !answer.includes(g[0])), ...cancelledTogether(over, (c) => !county && isRcb(c))],
  };
}

/** Warnings of one issuer, degree and end: a line of the card and a bar of its timeline. */
export interface HazardRow {
  key: string;
  source: string;
  level: string | null;
  /** Null when the issuer gave none. */
  end: string | null;
  areas: string[];
}

/** RCB first, then the higher degree, then the one that lasts longer. */
export function hazardRows(cards: AreaCard[], isRcb: (c: AreaCard) => boolean): HazardRow[] {
  const rows = new Map<string, HazardRow & { rcb: boolean }>();
  for (const c of cards) {
    const { source, level, valid_until, end_assumed, areas } = c.alert;
    const end = end_assumed ? null : valid_until;
    const key = JSON.stringify([source, level, end]);
    const row = rows.get(key) ?? { key, source, level, end, areas: [], rcb: isRcb(c) };
    rows.set(key, { ...row, areas: [...new Set([...row.areas, ...areas])] });
  }
  const last = (r: HazardRow) => (r.end ? Date.parse(r.end) : Infinity);
  return [...rows.values()]
    .sort((x, y) => Number(y.rcb) - Number(x.rcb) || (Number(y.level) || 0) - (Number(x.level) || 0) || (last(x) === last(y) ? 0 : last(y) - last(x)))
    .map(({ rcb: _, ...row }) => row);
}

export interface Timeline {
  /** Where the bars stop: the last end, ours included. */
  until: string;
  /** Width of each row's bar from now, in percent; null: no end, so to the edge. */
  widths: (number | null)[];
}

/** Bars say something only when the rows end at different times, one of them known. */
export function timeline(rows: HazardRow[], cards: AreaCard[], now: Date): Timeline | null {
  if (new Set(rows.map((r) => r.end)).size < 2) return null;
  const until = cards.flatMap((c) => c.alert.valid_until ?? []).reduce((x, y) => (Date.parse(y) > Date.parse(x) ? y : x));
  const span = Date.parse(until) - now.getTime();
  if (span <= 0) return null;
  // A bar about to end is still seen.
  return { until, widths: rows.map((r) => (r.end ? Math.min(100, Math.max(2, Math.round(((Date.parse(r.end) - now.getTime()) / span) * 1000) / 10)) : null)) };
}
