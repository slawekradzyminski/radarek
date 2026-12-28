/**
 * Which alerts a county is told about (docs/plan-powiadomienia.md). They are
 * recorded in D1, and worker/delivery.ts sends those marked for it. The rules
 * are pure; the table's key makes repeats harmless.
 */
import { isAirThreat, isAirWatch } from '../src/model/alerts.ts';
import { areasOf, hydroIndex, isDrought, type HydroGeo, type HydroIndex } from '../src/model/hydro.ts';
import type { Alert, Snapshot } from '../src/types.ts';

export const RCB_RANK = 1;
export const END_RANK = 9;

/**
 * new: first notice of the alert; raised: its level went up to 2 or 3;
 * area: the county was added later; end: RCB called the air threat off;
 * left: the county dropped out of an air threat that goes on elsewhere, which
 * should mean its end there. RCB did not say so, and it is only recorded.
 */
export type Reason = 'new' | 'raised' | 'area' | 'end' | 'left';

export interface Handled {
  alert: string;
  county: string;
  rank: number;
  /** 1: people are told; 0: only recorded. */
  send: number;
}

export interface Notice extends Handled {
  reason: Reason;
  source: string;
  title: string;
  issued_at: string;
  date_only: number;
  valid_from: string | null;
  valid_until: string | null;
  /** 1: the publisher gave no end, `valid_until` is our rule. */
  end_assumed: number;
}

const isCounty = (code: string) => /^\d{4}$/.test(code);
const inForce = (a: Alert) => a.state === 'active' || a.state === 'upcoming';

/** 0: not worth a notice. */
function rankOf(a: Alert): number {
  if (a.exercise) return 0;
  if (a.source === 'rcb-alert') return RCB_RANK;
  const level = Number(a.level);
  if (a.source === 'imgw-meteo' || (a.source === 'imgw-hydro' && !isDrought(a))) return level === 2 || level === 3 ? level : 0;
  return 0;
}

/** Counties of an alert; a hydrological one names river areas, and half of them must not pass for all. */
function countiesOf(a: Alert, index: HydroIndex | null): string[] {
  if (a.source !== 'imgw-hydro') return a.areas.filter(isCounty);
  return [...new Set((areasOf(a, index) ?? []).flatMap((x) => x.counties))];
}

/** Alerts that can lead to a notice; what is recorded of the others does not matter. */
export const candidates = (snap: Snapshot): Alert[] => snap.alerts.filter((a) => rankOf(a) > 0 && (inForce(a) || isAirThreat(a) || isAirWatch(a)));

export const needsHydro = (alerts: Alert[]) => alerts.some((a) => a.source === 'imgw-hydro');

/** Whether an earlier version had a lower level, so a new county is not mistaken for a raise. */
const wasLower = (a: Alert, rank: number) =>
  a.history.some((h) => h.change?.fields?.some((f) => f.field === 'level' && Number(f.from) < rank && Number(f.to) === rank));

/** An air threat first seen later than this is more likely our mistake put right than news. */
const LATE_MS = 45 * 60_000;
/** A threat that became a watched attack ended when the watch began, give or take. */
const JOINED_MS = 30 * 60_000;

/**
 * Everything is recorded, not everything is sent: "Atak powietrzny na Ukrainę"
 * announces no danger in Poland, and an old threat must not wake anyone.
 */
function worthSending(a: Alert, reason: Reason, at: string): boolean {
  if (reason === 'left' || isAirWatch(a)) return false;
  return !isAirThreat(a) || !!a.date_only || Date.parse(at) - Date.parse(a.issued_at) <= LATE_MS;
}

export function newNotices(snap: Snapshot, handled: Handled[], index: HydroIndex | null): Notice[] {
  const sent = new Set(handled.filter((h) => h.send).map((h) => `${h.alert} ${h.county}`));
  const known = new Map<string, Map<string, number[]>>();
  for (const h of handled) {
    const of = known.get(h.alert) ?? new Map<string, number[]>();
    of.set(h.county, [...(of.get(h.county) ?? []), h.rank]);
    known.set(h.alert, of);
  }
  const alerts = candidates(snap);
  const threatened = new Set(alerts.filter((a) => isAirThreat(a) && inForce(a)).flatMap((a) => a.areas));
  const out: Notice[] = [];
  for (const a of alerts) {
    const told = known.get(a.key);
    /** `by`: the message that says so, when it is not of this alert. */
    const add = (county: string, rank: number, reason: Reason, by: Alert = a) =>
      out.push({
        alert: a.key,
        county,
        rank,
        reason,
        source: a.source,
        title: a.title ?? '',
        issued_at: by.issued_at,
        date_only: by.date_only ? 1 : 0,
        valid_from: a.valid_from,
        valid_until: a.valid_until,
        end_assumed: a.end_assumed ? 1 : 0,
        // An end is for those who were told of the threat.
        send: worthSending({ ...a, issued_at: by.issued_at, date_only: by.date_only }, reason, snap.at) && (rank !== END_RANK || sent.has(`${a.key} ${county}`)) ? 1 : 0,
      });
    if (inForce(a)) {
      const rank = rankOf(a);
      const before = a.history.at(-2)?.areas;
      for (const county of countiesOf(a, index)) {
        const ranks = told?.get(county) ?? [];
        if (ranks.some((r) => r >= rank && r !== END_RANK)) continue;
        const raised = ranks.length > 0 || (wasLower(a, rank) && (a.source === 'imgw-hydro' || !!before?.includes(county)));
        add(county, rank, raised ? 'raised' : told ? 'area' : 'new');
      }
    }
    if (!isAirThreat(a) || !told) continue;
    // Withdrawn (the article is gone) or expired is not an end that RCB announced.
    for (const [county, ranks] of told) {
      if (ranks.includes(END_RANK) || threatened.has(county)) continue;
      if (a.state === 'cancelled') add(county, END_RANK, 'end');
      else if (inForce(a) && !a.areas.includes(county)) add(county, END_RANK, 'left');
      else if (a.state === 'expired' && a.valid_until) {
        // RCB first lowered it to a watched attack and then called that off.
        const watch = alerts.find((w) => isAirWatch(w) && w.state === 'cancelled' && w.areas.includes(county) && !!w.valid_from && Math.abs(Date.parse(w.valid_from) - Date.parse(a.valid_until!)) <= JOINED_MS);
        if (watch) add(county, END_RANK, 'end', watch);
      }
    }
  }
  return out;
}

/** The part of D1 used here. */
export interface Statement {
  bind(...values: unknown[]): Statement;
  all<T>(): Promise<{ results: T[] }>;
}
export interface Database {
  prepare(sql: string): Statement;
  batch(statements: Statement[]): Promise<unknown>;
}

const COLUMNS = ['alert', 'county', 'rank', 'reason', 'source', 'title', 'issued_at', 'date_only', 'valid_from', 'valid_until', 'end_assumed', 'send'] as const;

/** Records the notices of one check. `geo` is read only when a hydrological warning needs it. */
export async function recordNotices(db: Database, snap: Snapshot, geo: () => Promise<HydroGeo>): Promise<number> {
  const alerts = candidates(snap);
  const keys = JSON.stringify(alerts.map((a) => a.key));
  const [runs, handled] = await Promise.all([
    db.prepare('SELECT since FROM notices_run WHERE id = 1').all<{ since: string }>(),
    db.prepare('SELECT alert, county, rank, send AND NOT baseline AS send FROM notices WHERE alert IN (SELECT value FROM json_each(?))').bind(keys).all<Handled>(),
  ]);
  const baseline = runs.results.length ? 0 : 1;
  const notices = newNotices(snap, handled.results, needsHydro(alerts) ? hydroIndex(await geo()) : null);
  // What was already in force when we began is on the page, and no news.
  if (baseline) for (const n of notices) n.send = 0;
  // Both or neither: a first run that is not marked would be a baseline again.
  await db.batch([
    db
      .prepare(
        `INSERT OR IGNORE INTO notices (${COLUMNS.join(', ')}, recorded_at, baseline)
         SELECT ${COLUMNS.map((c) => `json_extract(value, '$.${c}')`).join(', ')}, ?, ? FROM json_each(?)`,
      )
      .bind(snap.at, baseline, JSON.stringify(notices)),
    db.prepare('INSERT INTO notices_run (id, since, last_run) VALUES (1, ?1, ?1) ON CONFLICT (id) DO UPDATE SET last_run = ?1').bind(snap.at),
  ]);
  return notices.length;
}

export interface NoticeStatus {
  since: string;
  last_run: string;
  recorded: number;
}

export async function noticeStatus(db: Database): Promise<NoticeStatus | null> {
  const sql = 'SELECT since, last_run, (SELECT count(*) FROM notices WHERE baseline = 0) AS recorded FROM notices_run WHERE id = 1';
  return (await db.prepare(sql).all<NoticeStatus>()).results[0] ?? null;
}
