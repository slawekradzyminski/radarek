import { describe, expect, it } from 'vitest';
import { data, at, all, name } from './demoData';
import { cardsFor, coverage, filterGap, regionalCoverage, scopeOf } from './alerts';
import { filterName } from './categories';
import { cancelledAt, describeRevision, hiddenText, validityText } from './wording';
import type { Alert, Snapshot, Source } from '../types';

describe('cards for a county', () => {
  it('shows two independent alerts in powiat tarnowski', () => {
    const cards = cardsFor(at('10:30'), data.sources, '1216', all);
    expect(cards.map((c) => c.alert.key).sort()).toEqual(['demo-rcb/test-2', 'demo/test-1']);
    expect(cards.every((c) => c.coversNow)).toBe(true);
  });

  it('keeps the RCB card in force after the meteo cancellation', () => {
    const cards = cardsFor(at('11:00'), data.sources, '1216', all);
    expect(cards[0].alert.key).toBe('demo-rcb/test-2');
    expect(cards[0].coversNow).toBe(true);
    expect(cards[1].alert.state).toBe('cancelled');
    expect(cards[1].coversNow).toBe(false);
  });

  it('leaves a cancelled alert to the history after six hours', () => {
    const snap = at('11:00');
    const end = Date.parse(cancelledAt(snap.alerts.find((a) => a.state === 'cancelled')!)!.at);
    const states = (ms: number) => cardsFor({ ...snap, at: new Date(end + ms).toISOString() }, data.sources, '1216', all).map((c) => c.alert.state);
    expect(states(6 * 3_600_000 - 1)).toContain('cancelled');
    expect(states(6 * 3_600_000)).toEqual(['active']);
  });

  it('shows area B only the update and the cancellation', () => {
    const [card] = cardsFor(at('11:00'), data.sources, '1206', all);
    expect(card.history.map((h) => h.revision)).toEqual([2, 3]);
    expect(describeRevision(card.history[0], name, false)).toBe('Dodano powiat krakowski; zmieniono treść');
    expect(describeRevision(card.history[1], name, false)).toBe('Odwołano');
  });

  it('filters by kind of alert', () => {
    const cards = cardsFor(at('10:30'), data.sources, '1216', new Set(['rcb']));
    expect(cards.map((c) => c.alert.key)).toEqual(['demo-rcb/test-2']);
  });

  it('says plainly when the issuer gave no end time', () => {
    const meteo = at('10:30').alerts.find((a) => a.key === 'demo/test-1')!;
    expect(validityText(meteo, data.sources[0])).toMatchObject({ until: 'Wydawca nie podał terminu końca', missingEnd: true });
  });
});

describe('map coverage', () => {
  it('colours counties covered now and marks stale-only ones', () => {
    expect([...coverage(at('10:00'), data.sources, all).keys()].sort()).toEqual(['1201', '1216']);
    const late = coverage(at('11:30'), data.sources, all);
    expect(late.get('1216')).toEqual({ count: 1, hazards: 1, categories: ['rcb'], staleOnly: true, threat: false });
    expect(late.has('1206')).toBe(false);
  });
});

describe('filter gap', () => {
  it('reports the RCB alert hidden by the Meteo filter in powiat bocheński', () => {
    const meteo = new Set(['meteo']);
    expect(cardsFor(at('10:30'), data.sources, '1201', meteo)).toEqual([]);
    const gap = filterGap(at('10:30'), data.sources, '1201', meteo);
    expect(gap).toMatchObject({ total: 1, inForce: 1 });
    expect(hiddenText(gap)).toBe('1 alert RCB');
    expect(filterName(meteo)).toBe('Pogoda');
  });

  it('hides nothing when every kind is shown', () => {
    expect(filterGap(at('10:30'), data.sources, '1201', all).total).toBe(0);
  });

  it('counts the whole country too and says which hidden ones are in force', () => {
    const gap = filterGap(at('11:00'), data.sources, null, new Set(['rcb']));
    expect(gap).toMatchObject({ total: 1, inForce: 0 });
    expect(hiddenText(gap)).toBe('1 alert meteo');
  });
});

// Review 1, bug 2: the web side names the state the importer computes.

describe('phase 4: voivodeship-wide hydro warnings', () => {
  const hydro: Source = { id: 'imgw-hydro', name: 'H', publisher: 'P', category: 'hydro', url: '', stale_after_minutes: 90 };
  const meteo: Source = { ...hydro, id: 'imgw-meteo', category: 'meteo' };
  const alert = (key: string, source: string, areas: string[]): Alert => ({
    key, source, event: key, state: 'active', revision: 1, issued_at: '2026-12-21T10:00:00Z', title: key, level: null,
    text: 't', valid_from: null, valid_until: null, areas, unassigned: [],
    history: [{ revision: 1, time: '2026-12-21T10:00:00Z', status: 'active', areas, text: 't', change: null }],
  });
  const snap: Snapshot = {
    at: '2026-12-21T12:00:00Z',
    sources: [],
    alerts: [alert('m', 'imgw-meteo', ['1061']), alert('h', 'imgw-hydro', ['10'])],
    by_area: {
      '1061': [{ key: 'm', covers_now: true, revisions: [1] }],
      '10': [{ key: 'h', covers_now: true, revisions: [1] }],
    },
  };
  const all = new Set(['meteo', 'hydro']);
  it('never colours a county', () => {
    expect([...coverage(snap, [meteo, hydro], all).keys()]).toEqual(['1061']);
  });
  it('lists the voivodeship warning after the county ones, marked regional', () => {
    const cards = cardsFor(snap, [meteo, hydro], '1061', all);
    expect(cards.map((c) => [c.alert.key, !!c.regional])).toEqual([['m', false], ['h', true]]);
    expect(cardsFor(snap, [meteo, hydro], '1209', all).map((c) => c.alert.key)).toEqual([]);
  });
  it('marks the voivodeship on the map, only while its kind is shown', () => {
    expect([...regionalCoverage(snap, [meteo, hydro], all)].map(([c, i]) => [c, i.count])).toEqual([['10', 1]]);
    expect(regionalCoverage(snap, [meteo, hydro], new Set(['meteo'])).size).toBe(0);
  });
  it('is out of date only when no source of its warnings was read lately', () => {
    const two = (states: string[]): Snapshot => ({
      ...snap,
      sources: ['imgw-meteo', 'rcb-alert'].map((id, i) => ({ id, state: states[i] })) as Snapshot['sources'],
      alerts: [alert('m', 'imgw-meteo', ['1061']), alert('r', 'rcb-alert', ['1061'])],
      by_area: { '1061': ['m', 'r'].map((key) => ({ key, covers_now: true, revisions: [1] })) },
    });
    const rcb = { ...meteo, id: 'rcb-alert', category: 'rcb' };
    const staleOnly = (...states: string[]) => coverage(two(states), [meteo, rcb], new Set(['meteo', 'rcb'])).get('1061')!.staleOnly;
    expect([staleOnly('current', 'current'), staleOnly('stale', 'current'), staleOnly('stale', 'stale')]).toEqual([false, false, true]);
    const river = (state: string) => regionalCoverage({ ...snap, sources: [{ id: 'imgw-hydro', state }] as Snapshot['sources'] }, [meteo, hydro], all).get('10')!.stale;
    expect([river('current'), river('stale')]).toEqual([false, true]);
  });
  it('a warning its issuer no longer lists is left to the history', () => {
    const snap = at('10:30');
    const gone = { ...snap, alerts: snap.alerts.map((a) => ({ ...a, state: 'withdrawn' as const })) };
    expect(cardsFor(snap, data.sources, '1216', all)).not.toEqual([]);
    expect(cardsFor(gone, data.sources, '1216', all)).toEqual([]);
    expect(cardsFor(gone, data.sources, null, all)).toEqual([]);
  });
  it('"until withdrawn" for hydro without an end', () => {
    expect(validityText(alert('h', 'imgw-hydro', ['10']), hydro).until).toBe('Do odwołania');
    expect(validityText(alert('m', 'imgw-meteo', ['1061']), meteo).missingEnd).toBe(true);
  });
});

it('the scope comes from the source; a file from before that field falls back to the category', () => {
  expect(scopeOf({ scope: 'voivodeship', category: 'meteo' })).toBe('voivodeship');
  expect(['meteo', 'hydro', 'air', 'rcb'].map((category) => scopeOf({ category }))).toEqual(['county', 'voivodeship', 'station', 'county']);
});
