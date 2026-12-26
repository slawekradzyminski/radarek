import { describe, expect, it } from 'vitest';
import { badgeText, basinOf, lastCancelledText, placeText, relativeTime, timeText, titleText } from './brief';
import type { Alert, Source } from '../types';

const now = new Date('2026-12-21T20:30:00Z');
const src = (id: string, category: string, scope: string) => ({ id, category, scope, name: id, publisher: id, url: '', stale_after_minutes: 90 }) as Source;
const meteo = src('m', 'meteo', 'county');
const hydro = src('h', 'hydro', 'voivodeship');
const alert = (x: Partial<Alert>) => ({ state: 'active', areas: [], unassigned: [], history: [], level: null, valid_from: null, valid_until: null, ...x }) as unknown as Alert;
const nameOf = (c: string) => ({ '22': 'województwo pomorskie', '14': 'województwo mazowieckie', '0662': 'Chełm', '06': 'województwo lubelskie' })[c] ?? `powiat ${c}`;

describe('short lines of an alert', () => {
  it('names the day in words, by the Polish calendar', () => {
    expect(relativeTime('2026-12-21T22:30:00Z', now)).toBe('dziś, 23:30');
    expect(relativeTime('2026-12-21T23:30:00Z', now)).toBe('jutra, 00:30');
    expect(relativeTime('2026-12-23T09:00:00Z', now)).toBe('23 grudnia 10:00');
  });

  it('says until when and at what level', () => {
    expect(timeText(alert({ valid_until: '2026-12-22T09:00:00Z', level: '1' }), meteo, now)).toBe('Do jutra, 10:00 · stopień 1');
    expect(timeText(alert({ state: 'upcoming', valid_from: '2026-12-22T05:00:00Z', valid_until: '2026-12-22T09:00:00Z' }), meteo, now)).toBe('Od jutra, 06:00 do jutra, 10:00');
    expect(timeText(alert({ level: '-1' }), hydro, now)).toBe('Do odwołania');
    expect(timeText(alert({ valid_until: '2026-12-22T09:00:00Z', end_assumed: true }), meteo, now)).toBe('Wydawca nie podał końca');
    expect(timeText(alert({ valid_from: '2026-12-21T16:28:00Z', valid_until: '2026-12-22T16:28:00Z', end_assumed: true }), meteo, now)).toBe('Od dziś, 17:28, wydawca nie podał końca');
  });

  it('tells a cancelled alert as over', () => {
    const rev = (time: string, status = 'active', x = {}) => ({ time, status, text: status, ...x });
    const over = (start: string, end: string, x = {}) =>
      alert({ state: 'cancelled', title: 'Zagrożenie atakiem z powietrza', valid_from: start, valid_until: '2026-12-22T18:23:00Z', end_assumed: true, history: [rev(start), rev(end, 'cancelled', x)] as never });
    expect(titleText(over('2026-12-21T18:23:00Z', '2026-12-21T19:04:00Z'))).toBe('Odwołano: zagrożenie atakiem z powietrza');
    expect(titleText(alert({ state: 'cancelled', title: 'RCB: test' }))).toBe('Odwołano: RCB: test');
    expect(titleText(alert({ title: 'Mróz' }))).toBe('Mróz');
    expect(timeText(over('2026-12-21T18:23:00Z', '2026-12-21T19:04:00Z'), meteo, now)).toBe('Trwało dziś od 19:23 do 20:04');
    expect(timeText(over('2026-12-20T18:23:00Z', '2026-12-20T19:04:00Z'), meteo, now)).toBe('Trwało 20 grudnia od 19:23 do 20:04');
    expect(timeText(over('2026-12-20T22:23:00Z', '2026-12-21T00:04:00Z'), meteo, now)).toBe('Trwało od 20 grudnia, 23:23 do dziś, 01:04');
    expect(timeText({ ...over('2026-12-21T18:00:00Z', '2026-12-21T19:04:00Z'), valid_from: '2026-12-22T05:00:00Z' }, meteo, now)).toBe('Odwołano dziś o 20:04');
    // No hour of the issuer: ours, and said so.
    expect(timeText(over('2026-12-21T18:23:00Z', '2026-12-21T18:23:00Z', { observed_at: '2026-12-21T19:20:00Z' }), meteo, now)).toBe('Odwołanie zauważyliśmy dziś o 20:20');
  });

  it('names up to three counties and counts more', () => {
    expect(placeText(alert({ areas: ['0662'] }), nameOf)).toBe('Chełm');
    expect(placeText(alert({ areas: ['0201', '0202', '0601', '1201'] }), nameOf)).toBe('4 powiaty w 3 województwach');
    expect(placeText(alert({ areas: ['0601', '0602', '0603', '0604'] }), nameOf)).toBe('4 powiaty w województwie lubelskim');
    expect(placeText(alert({ areas: ['22', '14'] }), nameOf)).toBe('mazowieckie, pomorskie');
    expect(placeText(alert({}), nameOf)).toBe('Obszar podany w treści komunikatu');
  });

  it('takes the basin out of the IMGW area description', () => {
    const title = 'Susza hydrologiczna';
    expect(basinOf(alert({ title, area_notes: { '22': 'pomorskie, Wda od Czarnej Wody do ujścia, susza hydrologiczna' } }), nameOf)).toBe('Wda od Czarnej Wody do ujścia');
    expect(basinOf(alert({ title, area_notes: { '14': 'mazowieckie, Bug, susza hydrologiczna', '22': 'pomorskie, Bug, susza hydrologiczna' } }), nameOf)).toBe('Bug');
    // Another shape is kept whole.
    expect(basinOf(alert({ title, area_notes: { '22': 'Zlewnia X, część północna' } }), nameOf)).toBe('Zlewnia X, część północna');
    expect(basinOf(alert({ title }), nameOf)).toBeNull();
  });

  it('labels only what is not simply in force', () => {
    expect(badgeText(alert({}), true)).toBeNull();
    expect(badgeText(alert({}), false)).toBe('Nie obejmuje już obszaru');
    expect(badgeText(alert({ state: 'cancelled' }), true)).toBeNull();
    expect(badgeText(alert({ state: 'active', exercise: true }), true)).toBe('Ćwiczenia, nie alarm');
  });
});

it('names two voivodeships when asked', () => {
  const a = alert({ areas: ['2201', '2202', '1401', '1402'] });
  expect(placeText(a, nameOf, true)).toBe('4 powiaty w województwach mazowieckim i pomorskim');
  expect(placeText(a, nameOf)).toBe('4 powiaty w 2 województwach');
});

it('several cancelled alerts: the common hours or the last end', () => {
  const over = (from: string, to: string) => alert({ state: 'cancelled', valid_from: `2026-12-21T${from}:00Z`, history: [{ time: `2026-12-21T${from}:00Z`, status: 'active' }, { time: `2026-12-21T${to}:00Z`, status: 'cancelled' }] as never });
  expect(lastCancelledText([over('18:00', '19:04'), over('18:00', '19:04')], now)).toBe('Trwało dziś od 19:00 do 20:04');
  expect(lastCancelledText([over('18:30', '19:04'), over('18:00', '19:02')], now)).toBe('Ostatnie odwołanie dziś o 20:04');
});
