import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Sky, UkraineData } from '../hooks/useUkraine';
import { skyWords } from '../model/drones';
import { formatTime } from '../model/format';
import { REGIONS } from '../model/raions';
import { LEVELS, LEVEL_MEANS, alarmText, isStanding, onlyLevel, sinceText, standingText, uaFreshness, type PlaceState, type Standing, type UaRegionAlarm } from '../model/ukraine';
import { ChevronIcon } from './Icons';
import { Reports, ReportsFold, UaKey, UaSources, reportsBeside, type Layers } from './UaKey';

interface Props {
  /** Null on a phone: its switch between the countries closes the panel. */
  onClose: (() => void) | null;
  data: UkraineData;
  /** The shapes could not be read: the list works, the map stays empty. */
  noShapes: boolean;
  /** Oblasts under an alarm at the last check. */
  states: PlaceState[];
  picked: string | null;
  onPick: (uid: string | null) => void;
  standing: Standing[];
  sky: Sky;
  on: Layers;
  onToggle: (on: Layers) => void;
}

const source = (
  <a href="https://alerts.in.ua/" target="_blank" rel="noopener">
    alerts.in.ua
  </a>
);

const capital = (s: string) => s[0].toUpperCase() + s.slice(1);

function Alarm({ a, now, known }: { a: UaRegionAlarm; now: Date; known: boolean }) {
  return (
    <li>
      <strong>{alarmText(a)}</strong>
      <span>
        {capital(LEVELS[a.level])}, {sinceText(a, now, known)}
      </span>
      {a.part && <span>Tylko część: {a.part}</span>}
      {onlyLevel(a) && <span>Źródło podało tylko poziom alarmu.</span>}
    </li>
  );
}

/** What the colours and marks mean, for a reader who does not know them. */
export const LevelsHelp = () => (
  <details className="ua__more" id="ua-more">
    <summary>Co znaczą kolory i znaki</summary>
    <ul>
      <li>
        <span className="ua__mark ua__mark--yellow" aria-hidden="true" />
        <span>
          <strong>Poziom żółty: {LEVEL_MEANS.yellow}.</strong> Firmy i transport mogą działać, jeśli spełniają zasady bezpieczeństwa.
        </span>
      </li>
      <li>
        <span className="ua__mark ua__mark--red" aria-hidden="true" />
        <span>
          <strong>Poziom czerwony: {LEVEL_MEANS.red}.</strong> Trzeba od razu zejść do schronu, a firmy i transport powinny przerwać pracę. Czerwony pokazujemy też wtedy, gdy źródło nie podało poziomu.
        </span>
      </li>
    </ul>
    <p>Czasem źródło podaje dokładniejsze zagrożenie, na przykład rakiety balistyczne. Piszemy je wtedy przy alarmie.</p>
    <p>
      Znaczenie poziomów podajemy za {source}. Kolory na mapie pokazują, gdzie ogłoszono alarm, a nie gdzie lecą drony lub rakiety.
    </p>
    <p>
      Kółko to dron, a romb to rakieta lub bomba. Dziób znaku pokazuje kurs, gdy jest znany. Znak z przerywaną obwódką nie ma świeżej pozycji: dron po 7 minutach, rakieta manewrująca po 5, bomba po 4, a rakieta balistyczna po półtorej minuty.
    </p>
    <p>Pozycje szacuje NEPTUN na podstawie komunikatów, więc są przybliżone i niepełne. To nie jest radar. Odległość od Polski liczymy w linii prostej od ostatniej zgłoszonej pozycji. Nie pokazujemy pozycji nad Polską.</p>
  </details>
);

/** While the layer is on: what the alarms are and how fresh. It takes the place of Poland, which folds to one line. */
export function UkraineLayer({ onClose, data, noShapes, states, standing: stands, picked, onPick, sky, on, onToggle }: Props) {
  const { file, failed, now } = data;
  // The button that opened the panel is gone, so the keyboard goes on from here.
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => close.current?.focus({ preventScroll: true }), []);
  // The list and an oblast replace each other, and the pressed button goes with
  // them: go on from the oblast's name, and on the way back from its row.
  const panel = useRef<HTMLElement>(null);
  const before = useRef(picked);
  const [listOpen, setListOpen] = useState(false);
  useLayoutEffect(() => {
    const was = before.current;
    if (was === picked) return;
    before.current = picked;
    if (document.activeElement !== document.body) return;
    const next = picked || listOpen ? panel.current!.querySelector<HTMLElement>(picked ? 'h2' : `[data-region="${was}"]`) : null;
    // An oblast can also be picked on the map: the page must not jump away from it.
    (next ?? close.current ?? panel.current!.querySelector('h1')!).focus({ preventScroll: !!picked });
  }, [picked]);
  const fresh = uaFreshness(file, now);
  const known = fresh === 'fresh';
  const place = REGIONS.find((r) => r.uid === picked);
  const country = file?.country;
  // A fresh check may still lack the list, when an alarm in it could not be read.
  const read = fresh !== 'gone' && !!country;
  const state = states.find((s) => s.uid === picked);
  const unplaced = read ? country!.filter((a) => !a.region && !isStanding(a, now)) : [];
  const standing = read ? country!.filter((a) => isStanding(a, now)) : [];
  const old = read ? stands.find((s) => s.uid === picked) : undefined;
  const reports = (uid: string | null) => sky.onMap?.list.filter((d) => d.region === uid) ?? [];
  const beside = reportsBeside(states, sky.onMap?.list ?? []);
  const where = (a: UaRegionAlarm) => {
    const region = REGIONS.find((r) => r.uid === a.region)?.name;
    return capital([region, a.part].filter(Boolean).join(', '));
  };
  return (
    <section className="box ua__panel" id="ua-panel" aria-label="Alarmy na Ukrainie" ref={panel}>
      <div className="ua__head">
        <span className="flag flag--ua" aria-hidden="true" />
        <h1 tabIndex={-1}>Ukraina teraz</h1>
        {known && (
          <span className="ua__time">
            <span className="visually-hidden">Sprawdzono </span>
            {formatTime(file!.last_success!)}
          </span>
        )}
        {onClose && (
          <button type="button" className="ua__close" id="ua-close" aria-label="Zwiń Ukrainę i pokaż Polskę" ref={close} onClick={onClose}>
            <ChevronIcon up />
          </button>
        )}
      </div>
      <div role="status">
        {!known && (file || failed) && (
          <p className="ua__check ua__check--old">
            {fresh === 'gone' ? 'Nie wiemy, czy trwają alarmy, bo nie mamy aktualnych danych.' : `Dane nieaktualne, z ${formatTime(file!.last_success!)}. Alarmy mogły się już zmienić.`}
          </p>
        )}
      </div>
      {fresh !== 'gone' && !country && <p>Nie mamy teraz listy alarmów dla całej Ukrainy.</p>}
      {noShapes && <p>Nie udało się wczytać granic obwodów, więc nie ma ich na mapie. {onClose ? 'Zwiń i rozwiń Ukrainę' : 'Przełącz na Polskę i z powrotem'}, aby spróbować ponownie.</p>}
      {place && (
        <div className="ua__place">
          <h2 tabIndex={-1}>{capital(place.name)}</h2>
          {read &&
            (state ? (
              <ul className="ua__alarms">
                {(state.alarms as UaRegionAlarm[]).map((a) => (
                  <Alarm key={a.id} a={a} now={now} known={known} />
                ))}
              </ul>
            ) : (
              <p>{old ? `${capital(standingText(old, known))}.` : known ? 'Bez alarmu.' : 'Przy ostatnim odczycie bez alarmu.'}</p>
            ))}
          {old && <p>Są tu alarmy, które trwają ponad dwa tygodnie. Źródło nie liczy ich jako bieżących.</p>}
          {reports(place.uid).length > 0 && <Reports list={reports(place.uid)} now={sky.data.now} />}
          <button type="button" className="btn" onClick={() => onPick(null)}>
            Wszystkie obwody
          </button>
        </div>
      )}
      <UaKey
        states={states}
        standing={stands}
        alarms={!file && !failed ? 'wait' : !read ? 'none' : known ? 'known' : 'last'}
        sky={sky}
        on={on}
        onToggle={onToggle}
        part={
          states.some((s) => s.partial) && (
            <li>
              <span className="ua__mark ua__mark--part" aria-hidden="true" />
              <span>część obwodu</span>
            </li>
          )
        }
      />
      {!place && (states.length > 0 || unplaced.length > 0 || beside.length > 0 || standing.length > 0) && (
        <details className="ua__more" id="ua-regions" open={listOpen} onToggle={(e) => e.target === e.currentTarget && setListOpen(e.currentTarget.open)}>
          {/* Known at once: the event of the fold comes later, and an oblast may be picked before it. */}
          <summary onClick={(e) => (e.preventDefault(), setListOpen(!listOpen))}>Lista według obwodów</summary>
          <ul className="ua__list">
            {states.map((s) => (
              <li key={s.uid}>
                <button type="button" data-region={s.uid} onClick={() => onPick(s.uid)}>
                  <span className={`ua__mark ua__mark--${known ? s.level : 'stale'}`} aria-hidden="true" />
                  <span>
                    <strong>{capital(s.name)}</strong>
                    <span>{alarmText({ ...s.alarms[0], threats: s.alarms.filter((a) => a.level === s.level).flatMap((a) => a.threats) })}</span>
                    <span>
                      {capital(LEVELS[s.level])}
                      {s.partial ? ', część obwodu' : ''}, {sinceText(s.alarms[0], now, known)}
                    </span>
                    {reports(s.uid).length > 0 && <span>Zgłoszenia: {skyWords(reports(s.uid))}</span>}
                  </span>
                </button>
              </li>
            ))}
            {beside.map((r) => (
              <li key={r.name}>
                {r.uid ? (
                  <button type="button" data-region={r.uid} onClick={() => onPick(r.uid)}>
                    <span className="ua__mark ua__mark--none" aria-hidden="true" />
                    <span>
                      <strong>{capital(r.name)}</strong>
                      <span>Zgłoszenia: {skyWords(r.list)}</span>
                    </span>
                  </button>
                ) : (
                  <>
                    <strong>{capital(r.name)}</strong>
                    <ReportsFold list={r.list} now={sky.data.now} />
                  </>
                )}
              </li>
            ))}
          </ul>
          {unplaced.length > 0 && (
            <ul className="ua__alarms">
              {unplaced.map((a) => (
                <li key={a.id}>
                  <strong>{a.part}</strong>
                  <span>Nie umiemy pokazać tego miejsca na mapie.</span>
                  <span>
                    {alarmText(a)}, {LEVELS[a.level]}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {standing.length > 0 && (
            <details className="ua__more" id="ua-standing">
              <summary>Alarmy dłuższe niż dwa tygodnie: {standing.length}</summary>
              <p>Trwają stale, głównie przy froncie i na terytorium okupowanym. Źródło nie liczy ich jako bieżących, więc na mapie nie mają koloru. Kreskujemy obwody, które obejmują w całości.</p>
              <ul>
                {standing.map((a) => (
                  <li key={a.id}>
                    {where(a)}, {sinceText(a, now, false)}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </details>
      )}
      <LevelsHelp />
      <UaSources>
        {' '}
        <a href="/ukraina">Osobna strona z większą mapą</a>
      </UaSources>
    </section>
  );
}
