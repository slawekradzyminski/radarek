/**
 * From recorded notices to browsers: `enqueue` splits each notice into jobs of
 * a few dozen browsers after a cycle, `deliver` sends one job from the queue.
 * A slow push service then never holds the reading of the sources.
 */
import { formatDateTime, formatDay } from '../src/model/format.ts';
import type { Place } from '../src/model/slugs.ts';
import { END_RANK, RCB_RANK, type Database, type Notice } from './notices';
import { idOf, message, placeOf } from './subscribers';
import { send, type Sent, type Target, type Vapid } from './webpush';

/** Only hashes of addresses and county codes: the queue holds nothing to send to. */
export interface Job {
  alert: string;
  rank: number;
  to: [id: string, county: string][];
  attempt: number;
}

export interface Jobs {
  send(job: Job, opts?: { delaySeconds?: number }): Promise<unknown>;
  sendBatch(jobs: { body: Job }[]): Promise<unknown>;
}

const PER_JOB = 50;
/** A batch of the queue takes 100 messages and 256 KB. */
const PER_BATCH = 40;
/** Handed over later than this, a notice is old news; check-production.mjs has complained by then. */
const PENDING_MS = 2 * 3_600_000;
const MAX_ATTEMPTS = 5;
const MAX_DELAY_S = 900;
/** The Workers runtime opens six connections at a time. */
const AT_ONCE = 6;

const chunks = <T,>(list: T[], n: number): T[][] => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, i * n + n));
const before = (at: Date, ms: number) => new Date(at.getTime() - ms).toISOString();

/** Returns the number of browsers. First the queue, then the mark: a crash between them repeats a notice, and never loses it. */
export async function enqueue(db: Database, jobs: Jobs, at: Date): Promise<number> {
  const { results } = await db
    .prepare('SELECT alert, rank, county FROM notices WHERE send = 1 AND queued_at IS NULL AND recorded_at >= ? ORDER BY source DESC')
    .bind(before(at, PENDING_MS))
    .all<Pick<Notice, 'alert' | 'rank' | 'county'>>();
  const groups = Map.groupBy(results, (n) => `${n.rank} ${n.alert}`);
  let total = 0;
  for (const group of groups.values()) {
    const { alert, rank } = group[0];
    const counties = JSON.stringify(group.map((n) => n.county));
    const subs = (await db.prepare('SELECT id, county FROM subscriptions WHERE county IN (SELECT value FROM json_each(?))').bind(counties).all<{ id: string; county: string }>()).results;
    const list = chunks(subs.map((s): [string, string] => [s.id, s.county]), PER_JOB).map((to) => ({ body: { alert, rank, to, attempt: 0 } }));
    for (const part of chunks(list, PER_BATCH)) await jobs.sendBatch(part);
    await db.batch([
      db.prepare('UPDATE notices SET queued_at = ? WHERE alert = ? AND rank = ? AND county IN (SELECT value FROM json_each(?))').bind(at.toISOString(), alert, rank, counties),
      ...(subs.length ? [count(db, { alert, rank }, { queued: subs.length }, at)] : []),
    ]);
    total += subs.length;
  }
  return total;
}

const COUNTS = ['queued', 'sent', 'gone', 'failed', 'dropped'] as const;
type Counts = Partial<Record<(typeof COUNTS)[number], number>>;

const count = (db: Database, { alert, rank }: Pick<Job, 'alert' | 'rank'>, n: Counts, at: Date) =>
  db
    .prepare(
      `INSERT INTO push_log (alert, rank, at, ${COUNTS.join(', ')}) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (alert, rank) DO UPDATE SET ${COUNTS.map((c) => `${c} = ${c} + excluded.${c}`).join(', ')}`,
    )
    .bind(alert, rank, at.toISOString(), ...COUNTS.map((c) => n[c] ?? 0));

const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

/** Everything in it comes from the publisher's data: no advice and no summary of ours. */
export function noticeText(n: Notice, place: Place): { title: string; body: string } {
  const issued = n.date_only ? formatDay(n.issued_at) : formatDateTime(n.issued_at);
  if (n.rank === END_RANK) return { title: `Odwołano: ${lower(n.title)}`, body: `${place.label}. Odwołanie RCB: ${issued}.` };
  // An end that RCB did not give is our rule, and not worth a promise here.
  const until = n.valid_until && !n.end_assumed ? formatDateTime(n.valid_until) : null;
  const term = until ? ` Obowiązuje ${n.valid_from ? `od ${formatDateTime(n.valid_from)} ` : ''}do ${until}.` : '';
  if (n.source === 'rcb-alert') return { title: n.title, body: `${place.label}. Alert RCB: ${issued}.${term}` };
  return {
    title: n.reason === 'raised' ? `${n.title}: teraz stopień ${n.rank}` : `${n.title}, stopień ${n.rank}`,
    body: `${place.label}. IMGW, wydano ${issued}.${term}`,
  };
}

const HOUR_S = 3600;

function pushOf(n: Notice, now: Date, topic: string) {
  const place = placeOf.get(n.county)!;
  const { title, body } = noticeText(n, place);
  const left = n.valid_until && n.rank !== END_RANK ? (Date.parse(n.valid_until) - now.getTime()) / 1000 : 2 * HOUR_S;
  return {
    text: message(title, body, place, `${n.alert}#${n.rank}`),
    // The end of a threat is assumed a day later; a phone off for hours should not wake up with it.
    ttl: Math.min(left, (n.end_assumed ? 2 : 12) * HOUR_S),
    urgency: n.source === 'rcb-alert' ? ('high' as const) : ('normal' as const),
    topic,
  };
}

/** Over before we got to it. */
const isOver = (n: Notice & { recorded_at: string }, now: Date) =>
  n.rank === END_RANK ? n.recorded_at < before(now, PENDING_MS) : !!n.valid_until && Date.parse(n.valid_until) <= now.getTime();

export interface DeliverDeps {
  db: Database;
  jobs: Jobs;
  vapid: Vapid;
  fetcher?: typeof fetch;
}

export async function deliver(job: Job, { db, jobs, vapid, fetcher }: DeliverDeps, now = new Date()): Promise<Counts> {
  const counties = JSON.stringify([...new Set(job.to.map(([, county]) => county))]);
  const ids = JSON.stringify(job.to.map(([id]) => id));
  const [notices, ends, subs] = await Promise.all([
    db.prepare('SELECT * FROM notices WHERE alert = ? AND rank = ? AND county IN (SELECT value FROM json_each(?))').bind(job.alert, job.rank, counties).all<Notice & { recorded_at: string }>(),
    db.prepare('SELECT county FROM notices WHERE alert = ? AND rank = ? AND county IN (SELECT value FROM json_each(?))').bind(job.alert, END_RANK, counties).all<{ county: string }>(),
    db.prepare('SELECT * FROM subscriptions WHERE id IN (SELECT value FROM json_each(?))').bind(ids).all<Target & { id: string; county: string }>(),
  ]);
  const noticeOf = new Map(notices.results.map((n) => [n.county, n]));
  const ended = new Set(job.rank === RCB_RANK ? ends.results.map((e) => e.county) : []);
  const topic = (await idOf(job.alert)).slice(0, 32);
  // Turned off or moved to another county meanwhile, or the alert is over.
  const due = subs.results.flatMap((sub) => {
    const n = noticeOf.get(sub.county);
    return n && !ended.has(sub.county) && !isOver(n, now) && job.to.some(([id, county]) => id === sub.id && county === sub.county) ? [{ sub, n }] : [];
  });
  const outcomes: { id: string; county: string; r: Sent }[] = [];
  const queue = [...due];
  await Promise.all(
    Array.from({ length: AT_ONCE }, async () => {
      for (let x = queue.shift(); x; x = queue.shift()) outcomes.push({ id: x.sub.id, county: x.sub.county, r: await send(pushOf(x.n, now, topic), x.sub, vapid, now, fetcher) });
    }),
  );
  const of = (is: Sent['is']) => outcomes.filter((o) => o.r.is === is);
  const later = of('later');
  const again = job.attempt + 1 < MAX_ATTEMPTS ? later : [];
  // Only those that failed: the rest must not hear it twice.
  if (again.length) {
    const asked = Math.max(...again.map((o) => (o.r as { after: number }).after));
    await jobs.send({ ...job, to: again.map((o) => [o.id, o.county]), attempt: job.attempt + 1 }, { delaySeconds: Math.min(MAX_DELAY_S, Math.max(asked, 60 * 2 ** job.attempt)) });
  }
  const gone = of('gone');
  const n: Counts = { sent: of('sent').length, gone: gone.length, failed: of('refused').length + later.length - again.length, dropped: job.to.length - due.length };
  await db.batch([
    ...(gone.length ? [db.prepare('DELETE FROM subscriptions WHERE id IN (SELECT value FROM json_each(?))').bind(JSON.stringify(gone.map((o) => o.id)))] : []),
    count(db, job, n, now),
  ]);
  const why = [...new Set(outcomes.flatMap((o) => ('why' in o.r ? [o.r.why] : [])))];
  console.log(JSON.stringify({ push: job.alert, rank: job.rank, attempt: job.attempt, ...n, again: again.length, why }));
  return n;
}

export type PushHealth = 'off' | 'ok' | 'stuck' | 'failing';

/** For check-production.mjs, in one word: how many people subscribed is nobody's business. */
export async function pushHealth(db: Database, hasKey: boolean, now = new Date()): Promise<PushHealth> {
  // Before the key is set nobody can subscribe. A key lost later is an outage.
  if (!hasKey) return (await db.prepare('SELECT 1 FROM subscriptions LIMIT 1').all()).results.length ? 'stuck' : 'off';
  const [waiting, log] = await Promise.all([
    // A notice not handed to the queue by two cycles.
    db.prepare('SELECT count(*) AS n FROM notices WHERE send = 1 AND queued_at IS NULL AND recorded_at BETWEEN ? AND ?').bind(before(now, 24 * 3_600_000), before(now, 25 * 60_000)).all<{ n: number }>(),
    db.prepare(`SELECT at, ${COUNTS.join(', ')} FROM push_log WHERE at >= ?`).bind(before(now, 24 * 3_600_000)).all<Required<Counts> & { at: string }>(),
  ]);
  // The last of five attempts comes within an hour.
  const open = log.results.some((l) => l.at < before(now, PENDING_MS) && l.sent + l.gone + l.failed + l.dropped < l.queued);
  if (waiting.results[0].n || open) return 'stuck';
  const sum = (f: 'sent' | 'failed') => log.results.reduce((s, l) => s + l[f], 0);
  return sum('failed') > 0.1 * (sum('sent') + sum('failed')) ? 'failing' : 'ok';
}
