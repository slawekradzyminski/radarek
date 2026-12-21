import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { agoText, appliesWord, alertsWord, atNow, cardsFor, formatDay, spansDays, coverage, describeRevision, filterGap, filterName, hiddenText, normalize, regionalCoverage, searchAreas, sourceHealthText, stateLabel, validityText, wordDiff } from './logic';
import type { Alert, AreaInfo, DemoData, Snapshot, Source } from './types';

// public/data/demo.json is written by the Rust importer (`npm test` runs it first).
const data: DemoData = JSON.parse(readFileSync(new URL('../public/data/demo.json', import.meta.url), 'utf8'));
const areas: AreaInfo[] = JSON.parse(
  readFileSync(new URL('../public/geo/powiaty.geojson', import.meta.url), 'utf8'),
).features.map((f: { properties: AreaInfo }) => f.properties);

const at = (hhmm: string) => data.snapshots.find((s) => s.at === `2026-01-01T${hhmm}:00Z`)!;
const all = new Set(data.sources.map((s) => s.category));
const name = (c: string) => areas.find((a) => a.teryt === c)!.label;

describe('search', () => {
  it('ignores case and Polish letters', () => {
    expect(normalize('ŁÓDŹ')).toBe('lodz');
    expect(searchAreas(areas, 'lodz')[0].label).toBe('Łódź');
  });

  it('puts the city before the county of the same stem', () => {
    const r = searchAreas(areas, 'tarnow').map((a) => a.label);
    expect(r[0]).toBe('Tarnów');
    expect(r).toContain('powiat tarnowski');
  });

  it('accepts "powiat …" and TERYT codes', () => {
    expect(searchAreas(areas, 'powiat krakowski')[0].teryt).toBe('1206');
    expect(searchAreas(areas, '1216')[0].label).toBe('powiat tarnowski');
  });

  it('keeps leading zeros of codes', () => {
    expect(searchAreas(areas, 'bolesławiec')[0].teryt).toBe('0201');
  });
});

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
    expect(validityText(meteo)).toMatchObject({ until: 'Wydawca nie podał terminu końca', missingEnd: true });
  });
});

describe('map coverage', () => {
  it('colours counties covered now and marks stale-only ones', () => {
    expect([...coverage(at('10:00'), data.sources, all).keys()].sort()).toEqual(['1201', '1216']);
    const late = coverage(at('11:30'), data.sources, all);
    expect(late.get('1216')).toEqual({ count: 1, categories: ['rcb'], staleOnly: true });
    expect(late.has('1206')).toBe(false);
  });
});

describe('Polish number agreement', () => {
  it.each([
    [1, 'alert', 'obowiązuje'],
    [2, 'alerty', 'obowiązują'],
    [5, 'alertów', 'obowiązuje'],
    [12, 'alertów', 'obowiązuje'],
    [22, 'alerty', 'obowiązują'],
  ])('%i', (n, noun, verb) => {
    expect(alertsWord(n)).toBe(noun);
    expect(appliesWord(n)).toBe(verb);
  });
});

// Review 1, bug 1: a filtered-out alert must not read as "no alerts".
describe('filter gap', () => {
  it('reports the RCB alert hidden by the Meteo filter in powiat bocheński', () => {
    const meteo = new Set(['meteo']);
    expect(cardsFor(at('10:30'), data.sources, '1201', meteo)).toEqual([]);
    const gap = filterGap(at('10:30'), data.sources, '1201', meteo);
    expect(gap).toMatchObject({ total: 1, inForce: 1 });
    expect(hiddenText(gap)).toBe('1 alert RCB');
    expect(filterName(meteo)).toBe('Meteo');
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
describe('upcoming alerts', () => {
  it('reads as starting later, not as in force', () => {
    const a = { ...at('10:30').alerts[0], state: 'upcoming', valid_from: '2026-01-01T12:00:00Z' } as Alert;
    expect(stateLabel(a)).toBe('Zacznie obowiązywać 1 stycznia 13:00');
  });
});

// Stage 2: a warning the IMGW feed stops listing before its end.
describe('withdrawn alerts', () => {
  const name = (c: string) => c;
  it('read as gone from the list, not as cancelled or expired', () => {
    const a = { ...at('10:30').alerts[0], state: 'withdrawn' } as Alert;
    expect(stateLabel(a)).toBe('Zniknęło z listy wydawcy przed końcem terminu');
  });
  it('describe disappearing and coming back in the history', () => {
    const h = at('10:30').alerts[0].history[0];
    const gone = { ...h, status: 'withdrawn', change: { added: [], removed: [], status_from: 'active', text_changed: false } } as typeof h;
    expect(describeRevision(gone, name, false)).toBe('Zniknęło z listy wydawcy (bez odwołania)');
    const back = { ...h, status: 'updated', change: { added: [], removed: [], status_from: 'withdrawn', text_changed: false } } as typeof h;
    expect(describeRevision(back, name, false)).toBe('Ponownie na liście wydawcy');
  });
});

describe('review 2: an open page ages the latest IMGW snapshot by the clock', () => {
  // Adapter output for examples/imgw/01-dwa-ostrzezenia.json read at 15:30 UTC:
  // fog in force until 22.12 09:00 UTC, frost from 21.12 19:00 UTC.
  const imgw: DemoData = JSON.parse(readFileSync(new URL('../e2e/fixtures/imgw-view.json', import.meta.url), 'utf8'));
  const latest = imgw.snapshots.at(-1)!;
  const fog = (s: typeof latest) => s.alerts.find((a) => a.title === 'Gęsta mgła')!;
  const frost = (s: typeof latest) => s.alerts.find((a) => a.title === 'Silny mróz')!;
  const later = (iso: string) => atNow(latest, imgw.sources, new Date(iso));

  it('leaves the snapshot alone at its own time', () => {
    expect(later('2026-12-21T15:30:00Z')).toBe(latest);
  });

  it('marks the source stale 90 minutes after the last successful check', () => {
    expect(later('2026-12-21T17:00:00Z').sources[0].state).toBe('current');
    expect(later('2026-12-21T17:06:00Z').sources[0].state).toBe('stale');
  });

  it('starts a planned warning and ends one past its term', () => {
    const evening = later('2026-12-21T19:00:00Z');
    expect(frost(evening).state).toBe('active');
    expect(evening.by_area['3064'].find((x) => x.key === frost(evening).key)!.covers_now).toBe(true);
    expect(evening.sources[0].alert_count).toBe(2);

    const morning = later('2026-12-22T09:16:00Z');
    expect(fog(morning).state).toBe('expired');
    expect(morning.by_area['1263'].every((x) => !x.covers_now)).toBe(true);
    expect(morning.sources[0].alert_count).toBe(1);
  });

  it('never changes the source data', () => {
    later('2026-12-22T09:16:00Z');
    expect(fog(latest).state).toBe('active');
    expect(latest.sources[0].state).toBe('current');
  });
});

describe('review 2: clock days around midnight', () => {
  it('names the Polish day of a moment, not the UTC one', () => {
    expect(formatDay('2026-12-21T22:50:00Z')).toBe('21 grudnia 2026');
    expect(formatDay('2026-12-21T23:00:00Z')).toBe('22 grudnia 2026');
  });
  it('knows when the clock spans two days', () => {
    expect(spansDays(['2026-12-21T22:50:00Z', '2026-12-21T23:00:00Z'])).toBe(true);
    expect(spansDays(['2026-12-21T15:30:00Z', '2026-12-21T15:40:00Z'])).toBe(false);
  });
});

describe('phase 3: the delay of the data in words', () => {
  const now = new Date('2026-12-21T18:00:00Z');
  it.each([
    ['2026-12-21T17:59:30Z', 'przed chwilą'],
    ['2026-12-21T17:55:00Z', '5 min temu'],
    ['2026-12-21T17:00:00Z', '1 godz. temu'],
    ['2026-12-21T15:55:00Z', '2 godz. 5 min temu'],
  ])('%s → %s', (iso, text) => expect(agoText(iso, now)).toBe(text));
});

describe('phase 4: word diff between versions', () => {
  const join = (parts: { op: string; text: string }[], keep: string) =>
    parts.filter((p) => p.op === 'same' || p.op === keep).map((p) => p.text).join('');
  it('marks added and removed words and rebuilds both texts', () => {
    const before = 'Wzrost stanów wody w zlewni rzeki B.';
    const after = 'Dalszy wzrost stanów wody w zlewni rzeki B, możliwe przekroczenie stanów alarmowych.';
    const d = wordDiff(before, after);
    expect(join(d, 'add')).toBe(after);
    expect(join(d, 'del')).toBe(before);
    expect(d.filter((p) => p.op === 'del').map((p) => p.text.trim())).toEqual(['Wzrost', 'B.']);
    expect(d.some((p) => p.op === 'same' && p.text.includes('stanów wody w zlewni rzeki'))).toBe(true);
  });
  it('same text has no changes', () => {
    expect(wordDiff('a b c', 'a b c')).toEqual([{ op: 'same', text: 'a b c' }]);
  });
});

describe('a source that never answered', () => {
  const src: Source = { id: 'x', name: 'X', publisher: 'P', category: 'meteo', url: '', stale_after_minutes: 90 };
  const status = (last_error: string | null) => ({ id: 'x', state: 'never' as const, last_success: null, last_check: null, alert_count: 0, last_error });
  it('gives the reason in Polish when there is one', () => {
    expect(sourceHealthText(status('timeout: no answer within 20 s'), src)).toBe('X: brak danych, żaden odczyt się nie udał (przekroczony czas odpowiedzi)');
    expect(sourceHealthText(status(null), src)).toBe('X: brak danych, źródło jeszcze nie odpowiedziało');
  });
});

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
  it('"until withdrawn" for hydro without an end', () => {
    expect(validityText(alert('h', 'imgw-hydro', ['10'])).until).toBe('Do odwołania');
    expect(validityText(alert('m', 'imgw-meteo', ['1061'])).missingEnd).toBe(true);
  });
});
