import { expect, it } from 'vitest';
import type { Alert, Snapshot, Source } from '../types';
import { coverage, isSevere, plannedCoverage, regionalCoverage, withoutPlace } from './alerts';
import { answerFor, cancelledTogether, sameMessage } from './answer';
import { panelModel, tooltipLines } from './panel';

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
const answer = (s: Snapshot, code: string | null) => answerFor(panelModel(s, sources, code), s, sources, code, now);
const THREAT = 'Zagrożenie atakiem z powietrza';

it('a threat from the air goes first, before other RCB alerts, only in its counties', () => {
  const s = snap([alert('w', 'r', ['0662'], { title: 'Silny wiatr' }), alert('t', 'r', ['0662'], { title: THREAT })]);
  expect(answer(s, '0662')).toMatchObject({ tone: 'alarm', cards: [{ alert: { key: 't' } }, { alert: { key: 'w' } }] });
  expect(answer(s, '0201')).toMatchObject({ tone: 'calm', title: 'Brak alertów' });
  expect(answer(snap([alert('u', 'r', ['0662'], { title: 'Atak powietrzny na Ukrainę' })]), '0662').tone).toBe('watch');
});

it('a threat a voivode repeated without readable counties leaves none of its voivodeship free of alerts', () => {
  const s = snap([alert('rso-1/1', 'r', [], { title: THREAT, unassigned: ['województwo podkarpackie, obszar podany w treści komunikatu'] })]);
  expect(answer(s, '1861')).toMatchObject({ tone: 'unknown', title: expect.stringContaining('nie wiemy, czy dotyczy') });
  expect(tooltipLines(s, sources, '1861', new Set(['rcb']))).toEqual([expect.stringContaining('nie wiemy, czy dotyczy')]);
  expect(panelModel(s, sources, '1861').summary).toContain('nie wiemy, czy dotyczy');
  expect(answer(s, '0201')).toMatchObject({ tone: 'calm', title: 'Brak alertów' });
  expect(answer(s, null)).toMatchObject({ tone: 'alarm', cards: [{ alert: { key: 'rso-1/1' } }] });
});

it('"no alerts" needs a fresh read of RCB and no alert of unknown area', () => {
  expect(answer(snap([], ['r']), null)).toMatchObject({ tone: 'unknown', title: expect.stringContaining('Nie wiemy') });
  const s = snap([alert('x', 'r', [])]);
  expect(answer(s, '0201').tone).toBe('unknown');
  expect(answer(s, null).tone).toBe('alarm');
});

it('names the weather, and claims none only with a fresh read and nothing severe below', () => {
  const fog = alert('f', 'm', ['0201'], { title: 'Gęsta mgła', state: 'upcoming', valid_from: '2026-12-22T15:00:00Z' });
  expect(answer(snap([fog]), '0201').text).toBe('Zapowiedź: gęsta mgła od dziś, 16:00.');
  expect(answer(snap([]), null)).toMatchObject({ title: 'Brak alertów', text: 'Nie ma alertów RCB ani ostrzeżeń pogodowych.' });
  expect(answer(snap([], ['m']), null)).toMatchObject({ title: 'Brak alertów RCB', text: 'Nie mamy aktualnych ostrzeżeń pogodowych.' });
  expect(answer(snap([{ ...fog, state: 'active' }]), '0201')).toMatchObject({ title: 'Brak alertów RCB', text: 'Obowiązuje ostrzeżenie pogodowe: gęsta mgła.' });
  expect(answer(snap([alert('h', 'h', ['02'], { level: '3' })]), '0201')).toMatchObject({ title: 'Brak alertów RCB', text: expect.stringContaining('najwyższego stopnia') });
});

it('names a river warning, but not a drought', () => {
  const high = alert('h', 'h', ['02'], { title: 'Gwałtowne wzrosty stanów wody', level: '1' });
  const drought = alert('d', 'h', ['02'], { title: 'Susza hydrologiczna', level: '-1' });
  const s = snap([high, drought]);
  expect(answer(s, null)).toMatchObject({ title: 'Brak alertów RCB', text: 'Nie ma ostrzeżeń pogodowych. W części kraju obowiązuje ostrzeżenie hydrologiczne: gwałtowne wzrosty stanów wody.' });
  expect(answer(s, '0201').text).toBe('Nie ma ostrzeżeń pogodowych. W województwie obowiązuje ostrzeżenie hydrologiczne: gwałtowne wzrosty stanów wody.');
  expect(answer(s, '0662').title).toBe('Brak alertów');
  expect(answer(snap([drought]), null).title).toBe('Brak alertów');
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

it('only alerts of the very same title and words read as one', () => {
  const cards = panelModel(
    snap([
      alert('a', 'r', ['0662'], { title: THREAT }),
      alert('b', 'r', ['1863'], { title: THREAT }),
      alert('c', 'r', ['1861'], { title: THREAT, text: 't.' }),
      alert('d', 'r', ['0201'], { title: 'Atak powietrzny na Ukrainę' }),
      alert('e', 'r', [], { title: THREAT }),
    ]),
    sources,
    null,
  ).own;
  expect(sameMessage(cards).map((g) => g.map((c) => c.alert.key).sort().join()).sort()).toEqual(['a,b', 'c', 'd', 'e']);
});

it('cancelled RCB alerts of one title are one row, those in force are not touched', () => {
  const over = { state: 'cancelled', title: THREAT } as const;
  const cards = [alert('a', 'r', ['0662'], over), alert('b', 'r', ['1863'], { ...over, text: 'inny' }), alert('c', 'r', ['1861'], { title: THREAT }), alert('d', 'r', ['0201'], { ...over, title: 'Wichura' }), alert('e', 'm', ['0201'], over)].map(
    (a) => ({ alert: a, coversNow: a.state === 'active', history: [] }),
  );
  expect(cancelledTogether(cards, (c) => c.alert.source === 'r').map((g) => g.map((c) => c.alert.key).join())).toEqual(['a,b', 'c', 'd', 'e']);
});

it('only alerts in force or ahead are listed as without a place', () => {
  const states = ['active', 'upcoming', 'expired', 'cancelled', 'withdrawn'] as const;
  const s = snap([...states.map((state) => alert(state, 'r', [], { state, unassigned: ['?'] })), alert('placed', 'r', ['0662'])]);
  expect(withoutPlace(s).map((a) => a.key)).toEqual(['active', 'upcoming']);
});
