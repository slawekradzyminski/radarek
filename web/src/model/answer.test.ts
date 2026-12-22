import { expect, it } from 'vitest';
import type { Alert, Snapshot, Source } from '../types';
import { coverage, isSevere, plannedCoverage, regionalCoverage } from './alerts';
import { answerFor } from './answer';
import { panelModel } from './panel';

const src = (id: string, category: string): Source => ({ id, name: id, publisher: 'P', category, url: '', stale_after_minutes: 90 });
const sources = [src('m', 'meteo'), src('r', 'rcb'), src('h', 'hydro')];
const now = new Date('2026-12-22T12:00:00Z');
const alert = (key: string, source: string, areas: string[], x: Partial<Alert> = {}): Alert => ({
  key, source, event: key, state: 'active', revision: 1, issued_at: '2026-12-22T10:00:00Z', title: key, level: null, text: 't', valid_from: null, valid_until: null, areas, unassigned: [],
  history: [], ...x,
});
const snap = (alerts: Alert[], stale: string[] = []): Snapshot => {
  const by_area: Snapshot['by_area'] = {};
  for (const a of alerts) for (const c of a.areas) (by_area[c] ??= []).push({ key: a.key, covers_now: a.state === 'active', revisions: [1] });
  return { at: now.toISOString(), alerts, by_area, sources: sources.map((s) => ({ id: s.id, state: stale.includes(s.id) ? 'stale' : 'current', last_check: null, last_success: null, last_error: null, alert_count: 0 })) };
};
const answer = (s: Snapshot, code: string | null) => answerFor(panelModel(s, sources, code), s, sources, !!code, now);
const THREAT = 'Zagrożenie atakiem z powietrza';

it('a threat from the air goes first, before other RCB alerts, only in its counties', () => {
  const s = snap([alert('w', 'r', ['0662'], { title: 'Silny wiatr' }), alert('t', 'r', ['0662'], { title: THREAT })]);
  expect(answer(s, '0662')).toMatchObject({ tone: 'alarm', cards: [{ alert: { key: 't' } }, { alert: { key: 'w' } }] });
  expect(answer(s, '0201')).toMatchObject({ tone: 'calm', title: 'Brak alertów o zagrożeniu z powietrza' });
  expect(answer(snap([alert('u', 'r', ['0662'], { title: 'Atak powietrzny na Ukrainę' })]), '0662').tone).toBe('watch');
});

it('"no alerts" needs a fresh read of RCB and no alert of unknown area', () => {
  expect(answer(snap([], ['r']), null)).toMatchObject({ tone: 'unknown', title: expect.stringContaining('Nie wiemy') });
  const s = snap([alert('x', 'r', [])]);
  expect(answer(s, '0201').tone).toBe('unknown');
  expect(answer(s, null).tone).toBe('alarm');
});

it('names the weather, and claims none only with a fresh read', () => {
  const fog = alert('f', 'm', ['0201'], { title: 'Gęsta mgła', state: 'upcoming', valid_from: '2026-12-22T15:00:00Z' });
  expect(answer(snap([fog]), '0201').text).toBe('Zapowiedź: gęsta mgła od dziś, 16:00.');
  expect(answer(snap([]), null).text).toBe('Nie ma też ostrzeżeń pogodowych.');
  expect(answer(snap([], ['m']), null).text).toBe('');
});

it('the map: a threat has its own colour, an exercise wins over a warning to come, rivers only at the highest level', () => {
  const s = snap([
    alert('t', 'r', ['0662'], { title: THREAT }),
    alert('f', 'm', ['0201', '0202'], { state: 'upcoming' }),
    alert('d', 'r', ['0201'], { exercise: true }),
    alert('low', 'h', ['06'], { level: '2' }),
    alert('high', 'h', ['24'], { level: '3' }),
  ]);
  expect(coverage(s, sources, new Set(['meteo', 'rcb'])).get('0662')?.threat).toBe(true);
  expect([...plannedCoverage(s, sources)]).toEqual([['0201', 'drill'], ['0202', 'meteo']]);
  expect([...regionalCoverage(s, sources, new Set(['hydro']), isSevere).keys()]).toEqual(['24']);
});
