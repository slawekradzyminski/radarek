import { expect, it } from 'vitest';
import { dayWord, isAbout, marksOf, sirenEvents, sirensModel, type SirenFile, type SirenMessage } from './sirens';
import type { HistoryFile } from './history';
import type { Alert, Snapshot } from '../types';

const now = new Date('2026-12-22T10:00:00Z');
const fresh = '2026-12-22T09:55:00Z';
const alert = (x: Partial<Alert>) =>
  ({ key: 'a', source: 'rcb-alert', state: 'active', title: 'Zagrożenie atakiem z powietrza', areas: ['0662'], unassigned: [], issued_at: '2026-12-22T09:00:00Z', valid_from: '2026-12-22T09:00:00Z', valid_until: null, ...x }) as Alert;
const drill = (x: Partial<Alert> = {}) => alert({ key: 'd', title: 'Trening', exercise: true, valid_until: '2026-12-22T14:00:00Z', ...x });
const msg = (kind: SirenMessage['kind'], x: Partial<SirenMessage> = {}): SirenMessage => ({ id: kind, kind, title: '', text: '', from: '2026-12-22T06:00:00Z', to: '2026-12-22T14:00:00Z', published: '2026-12-22T06:00:00Z', voivodeships: ['06'], ...x });
const file = (messages: SirenMessage[] = [], last_success: string | null = fresh): SirenFile => ({ since: fresh, last_check: fresh, last_success, last_error: null, messages });
const model = (alerts: Alert[], rso: SirenFile | null = file(), code: string | null = '0662', rcb = 'current') =>
  sirensModel({ at: fresh, alerts, sources: [{ id: 'rcb-alert', state: rcb }] } as unknown as Snapshot, rso, code, now);
const verdict = (...a: Parameters<typeof model>) => model(...a).verdict;

it('a threat goes before an exercise', () => {
  expect(verdict([alert({}), drill()])).toBe('threat');
  expect(verdict([drill()], file([msg('threat')]))).toBe('threat-region');
  expect(verdict([drill()])).toBe('drill-now');
  expect(verdict([drill({ state: 'upcoming', valid_from: '2026-12-22T12:00:00Z' })])).toBe('drill-today');
  expect(verdict([], file([msg('drill')]))).toBe('drill-region');
});

it('a drill tomorrow or in another county is no reason today', () => {
  expect(verdict([drill({ state: 'upcoming', valid_from: '2026-12-23T12:00:00Z' })])).toBe('none');
  expect(verdict([drill()], file(), '0201')).toBe('none');
  expect(verdict([], file([msg('drill')]), '0201')).toBe('none');
});

it("a voivode's threat ends with a later end, its own time or when taken down", () => {
  expect(verdict([], file([msg('threat'), msg('end', { published: '2026-12-22T07:00:00Z' })]))).toBe('none');
  expect(verdict([], file([msg('threat', { published: '2026-12-22T08:00:00Z' }), msg('end', { published: '2026-12-22T07:00:00Z' })]))).toBe('threat-region');
  expect(verdict([], file([msg('threat', { to: '2026-12-22T09:00:00Z' })]))).toBe('none');
  expect(verdict([], file([msg('threat', { gone_at: fresh })]))).toBe('none');
});

it('"nothing" needs both sources read lately', () => {
  expect(verdict([], null)).toBe('unknown');
  expect(verdict([], file([], '2026-12-22T08:00:00Z'))).toBe('unknown');
  expect(verdict([], file(), '0662', 'stale')).toBe('unknown');
  expect(verdict([alert({})], null)).toBe('threat');
});

it('an alert without a recognised county is always listed', () => {
  const m = model([alert({ areas: [], unassigned: ['?'] })], file(), '0201');
  expect(m.unplaced).toHaveLength(1);
  expect(m.verdict).toBe('read');
  expect(verdict([], file([msg('siren')]))).toBe('read');
});

it('the map marks counties of RCB and whole voivodeships of the voivodes, a threat first', () => {
  const map = (alerts: Alert[], m: SirenMessage[]) => marksOf(sirenEvents({ at: fresh, alerts, sources: [] } as unknown as Snapshot, null, file(m), now).filter((e) => e.when === 'current'));
  const a = map([drill({ areas: ['0662', '1610'] }), alert({}), alert({ title: 'Atak powietrzny na Ukrainę', areas: ['1863', '1610'] }), drill({ state: 'expired', areas: ['0201'] })], [msg('drill'), msg('threat', { voivodeships: ['06'] }), msg('drill', { voivodeships: ['16'] })]);
  expect(Object.fromEntries(a.counties)).toEqual({ '0662': 'threat', '1610': 'drill', '1863': 'watch' });
  expect(Object.fromEntries(a.regions)).toEqual({ '06': 'threat', '16': 'drill' });
  expect(map([], [msg('threat', { gone_at: fresh })]).regions.size).toBe(0);
  // No voivodeship given: the whole country.
  expect(map([], [msg('threat', { voivodeships: [] })]).regions.size).toBe(16);
  expect(verdict([], file([msg('threat', { voivodeships: [] })]), '0201')).toBe('threat-region');
});

it('names today and tomorrow by the Polish day', () => {
  expect(dayWord('2026-12-22T22:30:00Z', now)).toBe('Dziś');
  expect(dayWord('2026-12-22T23:30:00Z', now)).toBe('Jutro');
  expect(dayWord('2026-12-24T12:00:00Z', now)).toBeNull();
});

it('splits announcements into current, ahead and past, also those only the history remembers', () => {
  const snap = { at: fresh, sources: [], alerts: [drill(), drill({ key: 'n', state: 'upcoming', valid_from: '2026-12-23T12:00:00Z' }), alert({ key: 'o', title: 'Silny wiatr' })] } as unknown as Snapshot;
  const history = { alerts: [drill({ state: 'active' }), drill({ key: 'p', state: 'active', valid_until: '2026-12-15T12:00:00Z' }), alert({ key: 'c', state: 'cancelled', history: [{ time: '2026-12-16T12:00:00Z' }] as Alert['history'] })] } as unknown as HistoryFile;
  const events = sirenEvents(snap, history, file([msg('drill'), msg('threat', { to: '2026-12-22T08:00:00Z' })]), now);
  const ids = (when: string) => events.filter((e) => e.when === when).map((e) => e.id);
  expect(ids('current')).toEqual(['rso/drill', 'd']);
  expect(ids('next')).toEqual(['n']);
  // Newest first.
  expect(ids('past')).toEqual(['rso/threat', 'c', 'p']);
});

it('a called-off threat is over where it was called off', () => {
  const both = msg('threat', { voivodeships: ['06', '18'] });
  const events = (voivodeships: string[]) => sirenEvents({ at: fresh, alerts: [], sources: [] } as unknown as Snapshot, null, file([both, msg('end', { published: '2026-12-22T07:00:00Z', voivodeships })]), now);
  expect(events(['06']).find((e) => e.mark === 'threat')).toMatchObject({ when: 'current', regions: ['18'] });
  expect(events(['06', '18']).find((e) => e.mark === 'threat')).toMatchObject({ when: 'past' });
});

it('an alert of unknown area is listed for every county', () => {
  const [e] = sirenEvents({ at: fresh, alerts: [alert({ areas: [], title: 'Komunikat' })], sources: [] } as unknown as Snapshot, null, null, now);
  expect(e).toMatchObject({ when: 'current', mark: 'read' });
  expect(isAbout(e, '0201')).toBe(true);
});

it('an exercise announced by RCB and the voivode is one entry, only in its county', () => {
  const text = 'Dnia 22.12.2026 r. w godz. 09:00-15:00 na terenie pow. prudnickiego odbędzie się trening syren.';
  const a = drill({ areas: ['1610'], text, valid_from: '2026-12-22T08:00:00Z' });
  const m = msg('drill', { text, voivodeships: ['16'] });
  const events = (message: SirenMessage) => sirenEvents({ at: fresh, alerts: [a], sources: [] } as unknown as Snapshot, null, file([message]), now);
  expect(events(m)).toMatchObject([{ id: 'd', counties: ['1610'], regions: [], also: [{ id: 'drill' }] }]);
  expect(marksOf(events(m)).regions.size).toBe(0);
  expect(events({ ...m, text: text.replace('15:00', '16:00') })).toHaveLength(2);
  expect(verdict([a], file([m]), '1610')).toBe('drill-now');
  expect(verdict([a], file([m]), '1601')).toBe('none');
  expect(verdict([{ ...a, state: 'expired' }], file([{ ...m, to: '2026-12-22T20:00:00Z' }]), '1610')).toBe('none');
});

it('an alert read from a message in RSO is not listed twice and is known by county', () => {
  const a = alert({ key: 'rcb-alert/rso-7/1' });
  const m = msg('threat', { id: '7' });
  const events = sirenEvents({ at: fresh, alerts: [a], sources: [] } as unknown as Snapshot, null, file([m]), now);
  expect(events.map((e) => e.id)).toEqual(['rcb-alert/rso-7/1']);
  expect(verdict([a], file([m]))).toBe('threat');
  expect(verdict([a], file([m]), '0601')).toBe('none');
});

it('a voivode\'s threat without readable counties speaks with its own message, for its voivodeship', () => {
  const copy = alert({ key: 'rcb-alert/rso-77/1', areas: [], unassigned: ['województwo podkarpackie, obszar podany w treści komunikatu'] });
  const said = file([msg('threat', { id: '77', voivodeships: ['18'] })]);
  expect(model([copy], said, '1861').verdict).toBe('threat-region');
  expect(model([copy], said, '0201').verdict).toBe('none');
  // Taken down without an end: we do not know.
  const gone = file([msg('threat', { id: '77', voivodeships: ['18'], gone_at: fresh })]);
  expect(model([copy], gone, '1861').verdict).toBe('read');
  expect(model([copy], gone, '0201').verdict).toBe('none');
});
