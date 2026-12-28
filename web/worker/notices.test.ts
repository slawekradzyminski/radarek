import { expect, it } from 'vitest';
import type { HydroGeo } from '../src/model/hydro.ts';
import type { Alert, Snapshot } from '../src/types.ts';
import { d1 } from './d1.testing';
import { newNotices, noticeStatus, recordNotices } from './notices';

const THREAT = 'Zagrożenie atakiem z powietrza';
const alert = (x: Partial<Alert> = {}): Alert => ({
  key: 'imgw-meteo/1', source: 'imgw-meteo', event: '1', state: 'active', revision: 1, issued_at: '2026-12-22T10:00:00Z', title: 'Silny wiatr', level: '2', text: '',
  valid_from: null, valid_until: '2026-12-23T10:00:00Z', areas: ['0201', '0202'], unassigned: [], history: [], ...x,
});
const rcb = (x: Partial<Alert> = {}) => alert({ key: 'rcb-alert/a', source: 'rcb-alert', title: THREAT, level: null, ...x });
const snap = (alerts: Alert[], at = '2026-12-22T10:10:00.000Z'): Snapshot => ({ at, sources: [], alerts, by_area: {} });
const geo: HydroGeo = {
  type: 'FeatureCollection',
  features: [['R1', ['0201']], ['R2', ['0201', '0203']]].map(([code, counties]) => ({
    type: 'Feature', geometry: { type: 'Point', coordinates: [0, 0] }, properties: { code, name: '', kind: 'river', counties } as HydroGeo['features'][number]['properties'],
  })),
};
const noGeo = async (): Promise<HydroGeo> => { throw new Error('not needed'); };
const brief = (list: { county: string; rank: number; reason: string }[]) => list.map((n) => `${n.county} ${n.rank} ${n.reason}`);
/** A database whose first run is behind it. */
async function started() {
  const db = d1();
  await recordNotices(db, snap([], '2026-12-22T10:00:00.000Z'), noGeo);
  return db;
}

it('tells about RCB alerts and IMGW levels 2 and 3 only', () => {
  const told = (a: Alert) => newNotices(snap([a]), [], null).length;
  expect(told(alert())).toBe(2);
  expect(told(alert({ level: '3', state: 'upcoming' }))).toBe(2);
  expect(told(rcb())).toBe(2);
  expect(told(rcb({ title: 'Silny wiatr' }))).toBe(2);
  expect(told(alert({ level: '1' }))).toBe(0);
  expect(told(rcb({ exercise: true, title: 'Trening syren alarmowych' }))).toBe(0);
  expect(told(alert({ source: 'gios-air', level: null }))).toBe(0);
  // Nobody knows where an unread RCB alert applies.
  expect(told(rcb({ areas: [] }))).toBe(0);
  for (const state of ['expired', 'cancelled', 'withdrawn'] as const) expect(told(alert({ state }))).toBe(0);
});

it('a river warning needs all its areas known, and a drought is left out', async () => {
  const river = (x: Partial<Alert>) => alert({ key: 'imgw-hydro/1', source: 'imgw-hydro', title: 'Wezbranie z przekroczeniem stanów ostrzegawczych', areas: ['02'], ...x });
  const db = await started();
  await recordNotices(db, snap([river({ parts: ['R1', 'R2'] })]), async () => geo);
  expect(db.rows().map((r) => r.county)).toEqual(['0201', '0203']);
  const other = await started();
  await recordNotices(other, snap([river({ parts: ['R1', 'UNKNOWN'] })]), async () => geo);
  await recordNotices(other, snap([river({ title: 'Susza hydrologiczna', level: '-1', parts: ['R1'] })]), noGeo);
  expect(other.rows()).toEqual([]);
});

it('the first run is a baseline; repeats and changed texts add nothing', async () => {
  const db = d1();
  expect(await noticeStatus(db)).toBeNull();
  await recordNotices(db, snap([alert()]), noGeo);
  expect(db.rows().map((r) => r.baseline)).toEqual([1, 1]);
  await recordNotices(db, snap([alert({ text: 'changed', revision: 2 })], '2026-12-22T10:20:00.000Z'), noGeo);
  expect(db.rows()).toHaveLength(2);
  await recordNotices(db, snap([alert({ key: 'imgw-meteo/2', areas: ['0205'] })], '2026-12-22T10:30:00.000Z'), noGeo);
  expect(db.rows().at(-1)).toMatchObject({ alert: 'imgw-meteo/2', county: '0205', reason: 'new', baseline: 0, title: 'Silny wiatr', issued_at: '2026-12-22T10:00:00Z', valid_from: null, valid_until: '2026-12-23T10:00:00Z' });
  expect(await noticeStatus(db)).toEqual({ since: '2026-12-22T10:10:00.000Z', last_run: '2026-12-22T10:30:00.000Z', recorded: 1 });
});

it('a raised level and an added county are told once, a lowered level is not', async () => {
  const db = await started();
  const step = async (x: Partial<Alert>, minute: number) => recordNotices(db, snap([alert(x)], `2026-12-22T11:${minute}:00.000Z`), noGeo);
  await step({}, 10);
  await step({ level: '3' }, 20);
  await step({ level: '2' }, 30);
  await step({ level: '3', areas: ['0201', '0202', '0210'] }, 40);
  expect(brief(db.rows() as never).sort()).toEqual(['0201 2 new', '0201 3 raised', '0202 2 new', '0202 3 raised', '0210 3 area']);
});

it('a rise from level 1, never told, is called a rise', () => {
  const h = (level: [string, string] | null, areas: string[]) => ({ revision: 1, time: '', status: 'active' as const, areas, text: '', change: level && { added: [], removed: [], status_from: null, text_changed: false, fields: [{ field: 'level' as const, from: level[0], to: level[1] }] } });
  const a = alert({ history: [h(null, ['0201']), h(['1', '2'], ['0201', '0202'])] });
  expect(brief(newNotices(snap([a]), [], null))).toEqual(['0201 2 raised', '0202 2 new']);
});

it('an end is told only where the threat was', async () => {
  const db = await started();
  await recordNotices(db, snap([rcb({ state: 'cancelled' })]), noGeo);
  expect(db.rows()).toEqual([]);
  await recordNotices(db, snap([rcb()], '2026-12-22T11:00:00.000Z'), noGeo);
  await recordNotices(db, snap([rcb({ areas: ['0202'] })], '2026-12-22T11:10:00.000Z'), noGeo);
  await recordNotices(db, snap([rcb({ areas: ['0202'], state: 'cancelled' })], '2026-12-22T11:20:00.000Z'), noGeo);
  await recordNotices(db, snap([rcb({ areas: ['0202'], state: 'cancelled' })], '2026-12-22T11:30:00.000Z'), noGeo);
  expect(brief(db.rows() as never)).toEqual(['0201 1 new', '0202 1 new', '0201 9 left', '0202 9 end']);
});

it('a threat taken over by a new message, expired or withdrawn has not ended', () => {
  const told = [{ alert: 'rcb-alert/a', county: '0201', rank: 1, send: 1 }];
  const next = rcb({ key: 'rcb-alert/b', areas: ['0201'] });
  expect(brief(newNotices(snap([rcb({ areas: ['0202'] }), next]), [...told, { alert: 'rcb-alert/a', county: '0202', rank: 1, send: 1 }], null))).toEqual(['0201 1 new']);
  for (const state of ['expired', 'withdrawn'] as const) expect(newNotices(snap([rcb({ state })]), told, null)).toEqual([]);
});

it('missing river areas fail the run, and the next one catches up', async () => {
  const db = await started();
  const s = snap([alert({ key: 'imgw-hydro/1', source: 'imgw-hydro', title: 'Wezbranie', parts: ['R1'] })]);
  await expect(recordNotices(db, s, noGeo)).rejects.toThrow();
  expect((await noticeStatus(db))?.last_run).toBe('2026-12-22T10:00:00.000Z');
  await recordNotices(db, s, async () => geo);
  expect(db.rows()).toHaveLength(1);
});

const WATCH = 'Atak powietrzny na Ukrainę';
const sends = (db: ReturnType<typeof d1>) => db.rows().map((r) => `${r.alert} ${r.county} ${r.reason} ${r.send}`);

it('sends what matters: no watched attack, no old threat, nothing from the first run', async () => {
  const at = '2026-12-22T10:20:00.000Z';
  const first = d1();
  await recordNotices(first, snap([alert()]), noGeo);
  expect(first.rows().map((r) => r.send)).toEqual([0, 0]);
  const db = await started();
  const one = { areas: ['0201'] };
  await recordNotices(db, snap([
    alert({ ...one, issued_at: '2026-12-22T03:00:00Z' }),
    rcb({ ...one, key: 'rcb-alert/late', issued_at: '2026-12-22T09:30:00Z' }),
    rcb({ ...one, key: 'rcb-alert/now' }),
    rcb({ ...one, key: 'rcb-alert/watch', title: WATCH }),
    rcb({ ...one, key: 'rcb-alert/wind', title: 'Silny wiatr', issued_at: '2026-12-21T23:00:00Z' }),
  ], at), noGeo);
  expect(sends(db)).toEqual(['imgw-meteo/1 0201 new 1', 'rcb-alert/late 0201 new 0', 'rcb-alert/now 0201 new 1', 'rcb-alert/watch 0201 new 0', 'rcb-alert/wind 0201 new 1']);
  // Its end is news only to those who heard of it.
  const over = { ...one, state: 'cancelled' as const, issued_at: '2026-12-22T10:30:00Z' };
  await recordNotices(db, snap([rcb({ ...over, key: 'rcb-alert/late' }), rcb({ ...over, key: 'rcb-alert/now' })], '2026-12-22T10:31:00.000Z'), noGeo);
  expect(sends(db).filter((x) => x.includes(' end '))).toEqual(['rcb-alert/late 0201 end 0', 'rcb-alert/now 0201 end 1']);
});

it('a county that dropped out is recorded and not told that it is over', async () => {
  const db = await started();
  await recordNotices(db, snap([rcb()]), noGeo);
  await recordNotices(db, snap([rcb({ areas: ['0202'] })], '2026-12-22T10:20:00.000Z'), noGeo);
  expect(sends(db).at(-1)).toBe('rcb-alert/a 0201 left 0');
});

it('a threat lowered to a watched attack ends when RCB calls that off', async () => {
  const db = await started();
  const threat = rcb({ areas: ['0201'] });
  await recordNotices(db, snap([threat]), noGeo);
  const past = { ...threat, state: 'expired' as const, valid_until: '2026-12-22T10:30:00Z' };
  const watch = (x: Partial<Alert>) => rcb({ key: 'rcb-alert/w', title: WATCH, areas: ['0201'], valid_from: '2026-12-22T10:30:00Z', issued_at: '2026-12-22T10:30:00Z', ...x });
  await recordNotices(db, snap([past, watch({})], '2026-12-22T10:31:00.000Z'), noGeo);
  expect(sends(db)).toEqual(['rcb-alert/a 0201 new 1', 'rcb-alert/w 0201 new 0']);
  const off = [past, watch({ state: 'cancelled', issued_at: '2026-12-22T11:40:00Z' })];
  await recordNotices(db, snap(off, '2026-12-22T11:41:00.000Z'), noGeo);
  await recordNotices(db, snap(off, '2026-12-22T11:51:00.000Z'), noGeo);
  expect(sends(db).slice(2)).toEqual(['rcb-alert/a 0201 end 1']);
  expect(db.rows().at(-1)).toMatchObject({ title: THREAT, issued_at: '2026-12-22T11:40:00Z' });
});
