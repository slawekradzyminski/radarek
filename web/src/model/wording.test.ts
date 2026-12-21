import { describe, expect, it } from 'vitest';
import { at } from './demoData';
import { describeRevision, sourceHealthText, stateLabel } from './wording';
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

describe('a source that never answered', () => {
  const src: Source = { id: 'x', name: 'X', publisher: 'P', category: 'meteo', url: '', stale_after_minutes: 90 };
  const status = (last_error: string | null) => ({ id: 'x', state: 'never' as const, last_success: null, last_check: null, alert_count: 0, last_error });
  it('gives the reason in Polish when there is one', () => {
    expect(sourceHealthText(status('timeout: no answer within 20 s'), src)).toBe('X: brak danych, żaden odczyt się nie udał (przekroczony czas odpowiedzi)');
    expect(sourceHealthText(status(null), src)).toBe('X: brak danych, źródło jeszcze nie odpowiedziało');
  });
});
