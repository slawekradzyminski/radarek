// The backend (Rust adapter, Worker) records a failed check as
// "<code>: <English detail>". The page shows only Polish: the code becomes a
// fixed Polish phrase; the English detail is for logs and is not shown,
// except an HTTP status, which reads the same in both languages.

const PHRASES: Record<string, string> = {
  timeout: 'przekroczony czas odpowiedzi',
  network: 'błąd połączenia',
  invalid_response: 'niepoprawna odpowiedź źródła',
  stale_response: 'odpowiedź starsza niż znana wersja',
  future_publication: 'czas publikacji późniejszy niż czas sprawdzenia',
  clock_went_back: 'czas sprawdzenia wcześniejszy niż poprzedni',
  no_data_yet: 'pierwsze sprawdzenie jeszcze się nie odbyło',
};

/** Why the page could not start; `coded` is the backend's error for the data file. */
export function loadErrorText(file: 'data' | 'map', coded: string | null): string {
  if (file === 'map') return 'Nie udało się wczytać granic powiatów, więc mapa się nie pokaże. To nie oznacza braku ostrzeżeń. Odśwież stronę.';
  if (coded?.startsWith('no_data_yet:')) return 'Nie ma jeszcze danych IMGW: pierwsze sprawdzenie jeszcze się nie odbyło. Spróbuj za kilka minut.';
  return 'Nie udało się wczytać ostrzeżeń IMGW. To nie oznacza braku ostrzeżeń. Spróbuj za kilka minut.';
}

/** Polish text for a backend error; unknown codes get a generic phrase. */
export function errorText(error: string): string {
  const http = /^(?:http: )?(HTTP \d{3})(?: \(.*\))?$/.exec(error.trim());
  if (http) return `błąd serwera źródła, ${http[1]}`;
  const code = /^([a-z_]+):/.exec(error)?.[1];
  return (code && PHRASES[code]) ?? 'odpowiedź odrzucona';
}
