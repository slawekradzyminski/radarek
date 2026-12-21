import { expect, it } from 'vitest';
import { mergeHistory, rollbackHistory, type HistoryView } from './history';

const alert = (key: string, x: object = {}) => ({ key, state: 'active', valid_until: '2026-12-22T09:00:00Z', history: [{ time: '2026-12-21T10:00:00Z' }], ...x });
const view = (...alerts: ReturnType<typeof alert>[]): HistoryView => ({ areas: { '14': { label: 'województwo mazowieckie' }, '1401': { label: 'x' } }, snapshots: [{ alerts: [] }, { alerts }] });
const keys = (h: { alerts: { key: string }[] }) => h.alerts.map((a) => a.key);

it('keeps the last form of an alert after it left the data file, for 14 days after its end', () => {
  const a = mergeHistory(null, view(alert('x'), alert('open', { valid_until: null })), '2026-12-21T12:00:00Z');
  expect(a).toMatchObject({ since: '2026-12-21T12:00:00Z', areas: { '14': { label: 'województwo mazowieckie' } } });
  expect(Object.keys(a.areas)).toEqual(['14']);
  const b = mergeHistory(a, view(alert('x', { state: 'cancelled' })), '2026-12-21T12:10:00Z');
  expect(b.alerts.find((x) => x.key === 'x')).toMatchObject({ state: 'cancelled', recorded_at: '2026-12-21T12:00:00Z' });
  expect(b.since).toBe('2026-12-21T12:00:00Z');
  expect(keys(mergeHistory(a, view(), '2027-01-05T08:50:00Z'))).toEqual(['x']);
  expect(keys(mergeHistory(a, view(), '2027-01-05T09:10:00Z'))).toEqual([]);
});

it('an alert still listed stays, however old', () => {
  const old = alert('drought', { valid_until: null, history: [{ time: '2026-09-01T10:00:00Z' }] });
  expect(keys(mergeHistory(null, view(old), '2026-12-21T12:00:00Z'))).toEqual(['drought']);
});

it('a rollback forgets what was first seen after the restored version', () => {
  const a = mergeHistory(null, view(alert('good')), '2026-12-21T12:00:00Z');
  const b = mergeHistory(a, view(alert('good', { state: 'cancelled' }), alert('wrong')), '2026-12-21T12:10:00Z');
  const c = rollbackHistory(b, view(alert('good')), '2026-12-21T12:00:00Z');
  expect(c.alerts).toMatchObject([{ key: 'good', state: 'active' }]);
});
