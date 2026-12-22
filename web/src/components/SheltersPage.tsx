import { useEffect, useRef, useState, type FormEvent } from 'react';
import { FETCH_TIMEOUT_MS } from '../app/config';
import { readJson } from '../hooks/useLiveData';
import { findAddress, findPick, type FoundPlace } from '../model/address';
import { formatDay, plural } from '../model/format';
import { distanceText, nearest, type Access, type Shelter, type ShelterIndex, type ShelterRow } from '../model/shelters';
import { devicePosition, type PositionProblem } from '../model/position';
import { numberFor, type Pick, type Suggestion } from '../model/suggest';
import { AddressField } from './AddressField';
import { ShelterMap } from './ShelterMap';

const OFFICIAL = 'https://gdziesieukryc.pl/';
const ACCESS: Record<Access, string> = { always: 'Całodobowo', request: 'Na żądanie', hours: 'W określonych godzinach' };
/** The publisher renews the file every week; a much older copy is worth a word. */
const OLD_MS = 30 * 86_400_000;
/** A position less exact than this may put the points in a wrong order. */
const ROUGH_M = 150;

const NO_POSITION: Record<PositionProblem, { title: string; text: string }> = {
  denied: { title: 'Przeglądarka nie udostępniła lokalizacji', text: 'Wpisz adres powyżej. Zgodę możesz zmienić w ustawieniach tej strony w przeglądarce, a na telefonie także w ustawieniach lokalizacji.' },
  unavailable: { title: 'Nie udało się ustalić lokalizacji', text: 'Urządzenie nie podało położenia. Spróbuj jeszcze raz albo wpisz adres powyżej.' },
  abroad: { title: 'Jesteś poza Polską', text: 'Mamy tylko punkty schronienia w Polsce. Możesz wpisać polski adres.' },
};

const file = (name: string) => readJson(`/schronienie/${name}.json`, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
const counties = new Map<string, Promise<ShelterRow[]>>();
function readCounty(code: string): Promise<ShelterRow[]> {
  let read = counties.get(code);
  if (!read) {
    read = file(code) as Promise<ShelterRow[]>;
    counties.set(code, read);
    // A failed read must not stay for the next search.
    read.catch(() => counties.delete(code));
  }
  return read;
}

type State =
  | { step: 'start' | 'searching' | 'none' | 'no-geocoder' | 'no-data' }
  | { step: 'locating' }
  | { step: 'no-position'; why: PositionProblem }
  | { step: 'choose'; places: FoundPlace[]; sure: boolean }
  | { step: 'found'; place: FoundPlace; shelters: Shelter[] };

export function SheltersPage() {
  const [text, setText] = useState('');
  // The last pick from the list; it counts while the text is still about it.
  const picks = useRef<Pick>(null);
  const [hint, setHint] = useState<string | null>(null);
  const [state, setState] = useState<State>({ step: 'start' });
  const [index, setIndex] = useState<ShelterIndex | null>(null);
  const [only, setOnly] = useState<Access | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const answer = useRef<HTMLElement>(null);
  const search = useRef<AbortController>(null);

  const readIndex = async () => {
    const read = index ?? ((await file('index')) as ShelterIndex);
    setIndex(read);
    return read;
  };
  useEffect(() => {
    readIndex().catch((err) => console.warn('shelter index failed', err));
  }, []);

  const show = async (place: FoundPlace, access: Access | null, signal: AbortSignal) => {
    try {
      const shelters = await nearest(place, await readIndex(), readCounty, access);
      if (signal.aborted) return;
      setPicked(null);
      setState({ step: 'found', place, shelters });
    } catch (err) {
      console.warn('shelters failed', err);
      if (!signal.aborted) setState({ step: 'no-data' });
    }
  };

  /** Only the newest search may answer. */
  const begin = () => {
    search.current?.abort();
    search.current = new AbortController();
    return search.current.signal;
  };

  const run = async (query: string) => {
    if (query.trim().length < 2) return;
    const signal = begin();
    setHint(null);
    setState({ step: 'searching' });
    const limit = AbortSignal.any([signal, AbortSignal.timeout(FETCH_TIMEOUT_MS)]);
    let result: Awaited<ReturnType<typeof findAddress>>;
    try {
      const pick = picks.current;
      const number = pick ? numberFor(pick, query) : undefined;
      const exact = pick && number !== undefined ? await findPick(pick, number, limit) : null;
      result = exact ? { found: [exact], sure: true } : await findAddress(query, limit);
    } catch (err) {
      console.warn('geocoder failed', err);
      if (!signal.aborted) setState({ step: 'no-geocoder' });
      return;
    }
    if (signal.aborted) return;
    const { found, sure } = result;
    if (!found.length) setState({ step: 'none' });
    else if (sure && found.length === 1) await show(found[0], only, signal);
    else setState({ step: 'choose', places: found, sure });
    if (!signal.aborted) answer.current?.focus();
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run(text);
  };

  const pick = (s: Suggestion, filled: string, ready: boolean) => {
    picks.current = s;
    setText(filled);
    if (ready) void run(filled);
    else setHint(s.street ? 'Dopisz numer domu i naciśnij „Szukaj”.' : s.streets ? 'Dopisz ulicę i numer albo od razu naciśnij „Szukaj”.' : 'Dopisz numer domu albo od razu naciśnij „Szukaj”.');
  };

  const locate = async () => {
    const signal = begin();
    setHint(null);
    setState({ step: 'locating' });
    const position = await devicePosition();
    if (signal.aborted) return;
    if (typeof position === 'string') setState({ step: 'no-position', why: position });
    else {
      setText('');
      await show({ ...position, label: 'Twoja lokalizacja', region: '', exact: 'here' }, only, signal);
    }
    if (!signal.aborted) answer.current?.focus();
  };

  const choose = async (place: FoundPlace) => {
    await show(place, only, begin());
    answer.current?.focus();
  };

  const filter = (access: Access | null) => {
    setOnly(access);
    if (state.step === 'found') void show(state.place, access, begin());
  };

  const pickOnMap = (i: number) => {
    setPicked(i);
    document.getElementById(`shelter-${i}`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  };

  const old = index && Date.now() - Date.parse(index.date) > OLD_MS;
  return (
    <div className="shelters">
      <form className="shelter-search" role="search" onSubmit={submit}>
        <label htmlFor="address">Twój adres</label>
        <div className="shelter-search__row">
          <AddressField
            value={text}
            onType={(typed) => {
              setText(typed);
              setHint(null);
            }}
            onPick={pick}
          />
          <button type="submit" className="shelter-search__go" disabled={state.step === 'searching'}>
            {state.step === 'searching' ? 'Szukam…' : 'Szukaj'}
          </button>
        </div>
        <p className="shelter-hint" id="address-hint" role="status">
          {hint}
        </p>
        {'geolocation' in navigator && (
          <button type="button" className="btn shelter-locate" onClick={locate} disabled={state.step === 'locating'}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="12" cy="12" r="6" />
              <circle cx="12" cy="12" r="1.5" />
              <path d="M12 2v4M12 18v4M2 12h4M18 12h4" strokeLinecap="round" />
            </svg>
            {state.step === 'locating' ? 'Ustalam położenie…' : 'Użyj mojej lokalizacji'}
          </button>
        )}
        <p className="note" id="address-note">
          Lokalizacja zostaje w przeglądarce, a szukany adres trafia z niej wprost do państwowej wyszukiwarki (GUGiK). Radarek nie dostaje ani jednego, ani drugiego.
        </p>
      </form>

      <section className="shelter-answer" id="answer" aria-live="polite" tabIndex={-1} ref={answer}>
        {state.step === 'no-position' && (
          <>
            <h2>{NO_POSITION[state.why].title}</h2>
            <p>{NO_POSITION[state.why].text}</p>
          </>
        )}
        {state.step === 'none' && (
          <>
            <h2>Nie znaleźliśmy tego adresu</h2>
            <p>Sprawdź pisownię i wpisz ulicę, numer i miejscowość, na przykład „Długa 5, Kraków”.</p>
          </>
        )}
        {state.step === 'no-geocoder' && (
          <>
            <h2>Wyszukiwarka adresów nie odpowiada</h2>
            <p>
              Spróbuj za chwilę albo użyj <a href={OFFICIAL}>oficjalnej mapy PSP</a>.
            </p>
          </>
        )}
        {state.step === 'no-data' && (
          <>
            <h2>Nie udało się wczytać punktów schronienia</h2>
            <p>
              Spróbuj za chwilę albo użyj <a href={OFFICIAL}>oficjalnej mapy PSP</a>.
            </p>
          </>
        )}
        {state.step === 'choose' && (
          <>
            <h2>{state.sure ? 'Które miejsce?' : 'Nie ma dokładnie takiego adresu. Czy chodzi o któryś z tych?'}</h2>
            <ul className="shelter-choice">
              {state.places.map((p) => (
                <li key={p.label + p.region}>
                  <button type="button" onClick={() => choose(p)}>
                    <strong>{p.label}</strong>
                    {p.region && <span>{p.region}</span>}
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
        {state.step === 'found' && (
          <>
            <h2>{state.place.exact === 'here' ? 'Najbliżej Ciebie' : `Najbliżej: ${state.place.label}`}</h2>
            {state.place.region && <p className="note">{state.place.region}</p>}
            {(state.place.accuracy ?? 0) > ROUGH_M && (
              <p className="shelter-rough" id="rough-position">
                Twoje położenie znamy z dokładnością do około {distanceText(state.place.accuracy!)}, więc kolejność może być inna. Dokładniejszy będzie adres.
              </p>
            )}
            {(state.place.exact === 'street' || state.place.exact === 'city') && (
              <p className="shelter-rough" id="rough">
                {state.place.exact === 'street' ? 'Liczymy od punktu na tej ulicy, bo nie znamy numeru domu.' : 'Liczymy od środka miejscowości, bo nie znamy dokładnego adresu.'} Z pełnym adresem odległości będą dokładniejsze.
              </p>
            )}
            <div className="tabs" role="group" aria-label="Dostępność">
              <button type="button" aria-pressed={only === null} onClick={() => filter(null)}>
                Wszystkie
              </button>
              <button type="button" aria-pressed={only === 'always'} onClick={() => filter('always')}>
                Tylko całodobowe
              </button>
            </div>
            <div className="shelter-result">
              <ShelterMap from={state.place} label={state.place.label} shelters={state.shelters} picked={picked} onPick={pickOnMap} />
              <ol className="shelter-list" id="shelter-list">
                {state.shelters.map((s, i) => (
                  <li key={`${s.lat} ${s.lon} ${s.address} ${s.access}`} id={`shelter-${i}`} className={i === picked ? 'is-picked' : undefined}>
                    <button type="button" className={`shelter-number shelter-pin--${s.access}`} aria-label={`Pokaż na mapie punkt ${i + 1}`} onClick={() => setPicked(i)}>
                      {i + 1}
                    </button>
                    <div>
                      <strong>{s.address}</strong>
                      <span>
                        {ACCESS[s.access]}
                        {s.count > 1 && `, ${s.count} ${plural(s.count, 'punkt', 'punkty', 'punktów')} pod tym adresem`}
                      </span>
                      <a href={`https://www.google.com/maps/dir/?api=1&travelmode=walking&destination=${s.lat},${s.lon}`} target="_blank" rel="noopener noreferrer" aria-label={`Trasa w Mapach Google: ${s.address}`}>
                        Trasa w Mapach Google ↗
                      </a>
                    </div>
                    <span className="shelter-far">{distanceText(s.metres)}</span>
                  </li>
                ))}
              </ol>
            </div>
            <p className="note">Odległość w linii prostej. Droga pieszo jest dłuższa.</p>
          </>
        )}
      </section>

      {index && (
        <p className="note" id="shelter-date">
          Dane PSP z {formatDay(index.date)}: {index.total.toLocaleString('pl-PL')} punktów.
          {old && ' Ta kopia jest stara. Nowsze dane są na oficjalnej mapie PSP.'}
        </p>
      )}
    </div>
  );
}
