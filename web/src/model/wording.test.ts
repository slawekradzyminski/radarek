import { describe, expect, it } from 'vitest';
import { at } from './demoData';
import { describeRevision, failingInSight, sourceHealthText, stateLabel } from './wording';
import type { Alert, Source } from '../types';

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
    expect(stateLabel(a)).toBe('Wydawca już tego nie podaje');
  });
  it('describe disappearing and coming back in the history', () => {
    const h = at('10:30').alerts[0].history[0];
    const gone = { ...h, status: 'withdrawn', change: { added: [], removed: [], status_from: 'active', text_changed: false } } as typeof h;
    expect(describeRevision(gone, name, false)).toBe('Wydawca już tego nie podaje, ale nie ogłosił odwołania');
    const back = { ...h, status: 'updated', change: { added: [], removed: [], status_from: 'withdrawn', text_changed: false } } as typeof h;
    expect(describeRevision(back, name, false)).toBe('Ponownie na liście wydawcy');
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

describe('a failed check in the status line', () => {
  const src = (category: string) => ({ id: 'x', name: 'X', publisher: 'P', category, url: '', stale_after_minutes: 90 }) as Source;
  const status = (last_check: string, last_error: string | null = 'timeout: no answer within 20 s') => ({ id: 'x', state: 'current' as const, last_success: '2026-12-27T13:00:25Z', last_check, last_error, alert_count: 0 });
  it('names air only after two failures in a row', () => {
    expect(failingInSight(status('2026-12-27T13:30:24Z'), src('air'))).toBe(false);
    expect(failingInSight(status('2026-12-27T14:00:24Z'), src('air'))).toBe(true);
  });
  it('names every other source at once', () => {
    expect(failingInSight(status('2026-12-27T13:10:24Z'), src('meteo'))).toBe(true);
    expect(failingInSight(status('2026-12-27T13:00:25Z', null), src('meteo'))).toBe(false);
  });
});
