import { describe, expect, it } from 'vitest';
import { errorText, loadErrorText } from './errors';

describe('backend error codes become Polish on the page', () => {
  it.each([
    ['http: HTTP 500', 'błąd serwera źródła, HTTP 500'],
    ['HTTP 503', 'błąd serwera źródła, HTTP 503'],
    ['timeout: no answer within 20 s', 'przekroczony czas odpowiedzi'],
    ['network: offline', 'błąd połączenia'],
    ['invalid_response: invalid JSON: EOF', 'niepoprawna odpowiedź źródła'],
    ['stale_response: X published at …', 'odpowiedź starsza niż znana wersja'],
    ['future_publication: X', 'czas publikacji późniejszy niż czas sprawdzenia'],
    ['clock_went_back: X', 'czas sprawdzenia wcześniejszy niż poprzedni'],
    ['something new: detail', 'odpowiedź odrzucona'],
    ['brak odpowiedzi w 20 s', 'odpowiedź odrzucona'],
  ])('%s', (error, text) => expect(errorText(error)).toBe(text));

  it('a page that cannot start says which file is missing', () => {
    expect(loadErrorText('data', 'no_data_yet: the first IMGW check has not run yet')).toContain('pierwsze sprawdzenie jeszcze się nie odbyło');
    expect(loadErrorText('data', null)).toContain('Nie udało się wczytać ostrzeżeń IMGW');
    expect(loadErrorText('map', null)).toContain('granic powiatów');
  });

  it('never shows the English detail', () => {
    expect(errorText('invalid_response: W1: empty text')).not.toMatch(/empty|text|W1/);
  });
});

it('an HTTP status keeps its Polish text when the error names the page', () => {
  expect(errorText('http: HTTP 503 (/web/rcb/komunikaty, 2 tries)')).toBe('błąd serwera źródła, HTTP 503');
});
