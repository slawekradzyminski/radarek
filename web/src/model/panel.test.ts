import { describe, expect, it } from 'vitest';
import type { Alert, Snapshot, Source } from '../types';
import { hydroWord, panelModel, tooltipLines } from './panel';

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
  alerts: [alert('m', 'imgw-meteo', ['1061']), alert('h', 'imgw-hydro', ['10']), alert('x', 'imgw-hydro', [])],
  by_area: {
    '1061': [{ key: 'm', covers_now: true, revisions: [1] }],
    '10': [{ key: 'h', covers_now: true, revisions: [1] }],
  },
};
const all = new Set(['meteo', 'hydro']);

describe('panel model', () => {
  it('country: hydro, also unassigned, is grouped apart and not counted as counties', () => {
    const m = panelModel(snap, [meteo, hydro], null, all);
    expect(m.own.map((c) => c.alert.key)).toEqual(['m']);
    expect(m.regional.map((c) => c.alert.key).sort()).toEqual(['h', 'x']);
    expect(m.summary).toBe('1 alert obowiązuje w 1 powiecie, 2 ostrzeżenia hydrologiczne w województwach. Kliknij obszar na mapie lub wyszukaj nazwę.');
  });
  it('hydro only: the summary starts with hydro', () => {
    expect(panelModel(snap, [meteo, hydro], null, new Set(['hydro'])).summary).toBe(
      '2 ostrzeżenia hydrologiczne w województwach (filtr ukrywa 1). Kliknij obszar na mapie lub wyszukaj nazwę.',
    );
  });
  it('hydro shown, own meteo hidden: neither text claims "no results"', () => {
    const both: Snapshot = { ...snap, by_area: { ...snap.by_area, '1001': [{ key: 'm', covers_now: true, revisions: [1] }] } };
    const only = new Set(['hydro']);
    expect(panelModel(both, [meteo, hydro], '1001', only).summary).toBe('1 ostrzeżenie hydrologiczne w województwie · ukryto 1 alert meteo');
    expect(tooltipLines(both, [meteo, hydro], '1001', only)).toEqual([
      '1 ostrzeżenie hydrologiczne w województwie (lista w panelu)',
      'Filtr ukrywa 1 alert meteo',
    ]);
  });
  it('a county with only the hydro filter knows how much hydro the country has', () => {
    const only = new Set(['hydro']);
    expect(panelModel(snap, [meteo, hydro], '0264', only)).toMatchObject({ regionalActive: 0, countryHydro: 2 });
    expect(panelModel(snap, [meteo, hydro], '1001', only)).toMatchObject({ regionalActive: 1, countryHydro: 2 });
    expect(panelModel(snap, [meteo, hydro], '0264', all).countryHydro).toBe(0);
  });
  it('the tooltip of a county with only hydro does not say "no alerts" alone', () => {
    expect(tooltipLines(snap, [meteo, hydro], '1001', all)).toEqual([
      'Brak alertów dla powiatu w podłączonych źródłach',
      '1 ostrzeżenie hydrologiczne w województwie (lista w panelu)',
    ]);
    expect(tooltipLines(snap, [meteo, hydro], '1001', new Set(['meteo']))).toEqual(['Brak alertów dla powiatu w podłączonych źródłach']);
  });
  it.each([[1, 'ostrzeżenie hydrologiczne'], [3, 'ostrzeżenia hydrologiczne'], [5, 'ostrzeżeń hydrologicznych'], [12, 'ostrzeżeń hydrologicznych'], [22, 'ostrzeżenia hydrologiczne']])(
    '%i %s',
    (n, w) => expect(hydroWord(n)).toBe(w),
  );
});
