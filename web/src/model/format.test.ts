import { describe, expect, it } from 'vitest';
import { agoText, alertsWord, appliesWord, formatDay, spansDays } from './format';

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
