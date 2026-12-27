import { useEffect, useLayoutEffect, useRef } from 'react';
import type { UkraineData } from '../hooks/useUkraine';
import { agoText, formatTime } from '../model/format';
import { OBLASTS, RAIONS, REGIONS } from '../model/raions';
import { LEVELS, LEVEL_MEANS, alarmText, isStanding, onlyLevel, sinceText, standingStates, standingText, uaFreshness, type PlaceState, type UaAlarm, type UaRegionAlarm } from '../model/ukraine';

interface Props {
  onClose: () => void;
  data: UkraineData;
  /** The shapes could not be read: the list works, the map stays empty. */
  noShapes: boolean;
  /** Raions, or with `all` oblasts, under an alarm at the last check. */
  states: PlaceState[];
  /** All of Ukraine by oblast, not the raions next to Poland. */
  all: boolean;
  onAll: (all: boolean) => void;
  picked: string | null;
  onPick: (uid: string | null) => void;
}

const source = (
  <a href="https://alerts.in.ua/" target="_blank" rel="noopener">
    alerts.in.ua
  </a>
);

const capital = (s: string) => s[0].toUpperCase() + s.slice(1);

type AnyAlarm = Omit<UaAlarm, 'raions'>;

function Alarm({ a, now, known }: { a: AnyAlarm; now: Date; known: boolean }) {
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

/** The levels as the source explains them, for a reader who does not know them. */
export const LevelsHelp = () => (
  <details className="ua__more" id="ua-more">
    <summary>Co oznaczają te alarmy?</summary>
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
      Znaczenie poziomów podajemy za {source}. Mapa pokazuje, gdzie ogłoszono alarm, a nie gdzie lecą drony lub rakiety.
    </p>
  </details>
);

/** While the layer is on: what the alarms are and how fresh. The button that opens it is on the map. */
export function UkraineLayer({ onClose, data, noShapes, states, all, onAll, picked, onPick }: Props) {
  const { file, failed, now } = data;
  // The button that opened the panel is gone, so the keyboard goes on from here.
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => close.current!.focus({ preventScroll: true }), []);
  // The list and a raion replace each other, and the pressed button goes with
  // them: go on from the raion's name, and on the way back from its row.
  const panel = useRef<HTMLElement>(null);
  const before = useRef(picked);
  useLayoutEffect(() => {
    const was = before.current;
    if (was === picked) return;
    before.current = picked;
    if (document.activeElement !== document.body) return;
    const next = panel.current!.querySelector<HTMLElement>(picked ? 'h2' : `[data-raion="${was}"]`);
    // A raion can also be picked on the map: the page must not jump away from it.
    (next ?? close.current!).focus({ preventScroll: !!picked });
  }, [picked]);
  const fresh = uaFreshness(file, now);
  const known = fresh === 'fresh';
  const oblast = all ? undefined : OBLASTS[RAIONS.find((r) => r.uid === picked)?.oblast ?? ''];
  const place = (all ? REGIONS : RAIONS).find((r) => r.uid === picked);
  const country = file?.country;
  // The rest of the country may be unknown while the oblasts next to Poland are not.
  const read = fresh !== 'gone' && (!all || !!country);
  const state = states.find((s) => s.uid === picked);
  const unplaced: AnyAlarm[] = !read ? [] : all ? country!.filter((a) => !a.region && !isStanding(a, now)) : file!.alarms.filter((a) => !a.raions.length);
  const standing: UaRegionAlarm[] = read && all ? country!.filter((a) => isStanding(a, now)) : [];
  const old = read && all ? standingStates(file, now).find((s) => s.uid === picked) : undefined;
  const where = (a: UaRegionAlarm) => {
    const region = REGIONS.find((r) => r.uid === a.region)?.name;
    return capital([region, a.part].filter(Boolean).join(', '));
  };
  return (
    <section className="ua__panel" id="ua-panel" aria-label="Alarmy na Ukrainie" ref={panel}>
      <div className="ua__head">
        <span className="ua__flag" aria-hidden="true" />
        <strong>Alarmy na Ukrainie</strong>
        <button type="button" className="ua__close" id="ua-close" aria-label="Ukryj alarmy na Ukrainie" ref={close} onClick={onClose}>
          ×
        </button>
      </div>
      <p className={`ua__check${known || (!file && !failed) ? '' : ' ua__check--old'}`} role="status">
        {fresh === 'gone'
          ? !file && !failed
            ? 'Wczytuję alarmy…'
            : 'Nie wiemy, czy trwają alarmy, bo nie mamy aktualnych danych.'
          : known
            ? `Sprawdzono ${agoText(file!.last_success!, now)}`
            : `Dane nieaktualne, z ${formatTime(file!.last_success!)}. Alarmy mogły się już zmienić.`}
      </p>
      <div className="ua__scope" role="group" aria-label="Obszar">
        <button type="button" aria-pressed={!all} onClick={() => onAll(false)}>
          Przy Polsce
        </button>
        <button type="button" aria-pressed={all} onClick={() => onAll(true)}>
          Cała Ukraina
        </button>
      </div>
      {all && fresh !== 'gone' && !country && <p>Nie mamy teraz listy alarmów dla całej Ukrainy.</p>}
      {noShapes && <p>Nie udało się wczytać granic {all ? 'obwodów' : 'rejonów'}, więc nie ma ich na mapie. Wyłącz i włącz warstwę, aby spróbować ponownie.</p>}
      {place ? (
        <>
          <h2 tabIndex={-1}>{capital(place.name)}</h2>
          {oblast && <p className="ua__where">{oblast.name}</p>}
          {read &&
            (state ? (
              <ul className="ua__alarms">
                {(state.alarms as AnyAlarm[]).map((a) => (
                  <Alarm key={a.id} a={a} now={now} known={known} />
                ))}
              </ul>
            ) : (
              <p>{old ? `${capital(standingText(old, known))}.` : known ? 'Bez alarmu.' : 'Przy ostatnim odczycie bez alarmu.'}</p>
            ))}
          {old && <p>Są tu alarmy, które trwają ponad dwa tygodnie. Źródło nie liczy ich jako bieżących.</p>}
          <button type="button" className="btn" onClick={() => onPick(null)}>
            {all ? 'Wszystkie obwody' : 'Wszystkie rejony'}
          </button>
        </>
      ) : (
        read && (
          <>
            {states.length > 0 && (
              <ul className="ua__list">
                {states.map((s) => (
                  <li key={s.uid}>
                    <button type="button" data-raion={s.uid} onClick={() => onPick(s.uid)}>
                      <span className={`ua__mark ua__mark--${known ? s.level : 'stale'}`} aria-hidden="true" />
                      <span>
                        <strong>{capital(s.name)}</strong>
                        <span>{alarmText({ ...s.alarms[0], threats: s.alarms.filter((a) => a.level === s.level).flatMap((a) => a.threats) })}</span>
                        <span>
                          {capital(LEVELS[s.level])}
                          {s.partial ? (all ? ', część obwodu' : ', część rejonu') : ''}, {sinceText(s.alarms[0], now, known)}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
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
            {!states.length && !unplaced.length && <p>{known ? (all ? 'Brak bieżących alarmów.' : 'Brak alarmów w obwodach wołyńskim, lwowskim i zakarpackim.') : 'Przy ostatnim odczycie nie było alarmów.'}</p>}
          </>
        )
      )}
      {!place && standing.length > 0 && (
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
      <LevelsHelp />
      <p>
        <a href="/ukraina">Alarmy na Ukrainie na osobnej stronie</a>
      </p>
      <p className="ua__note">To alarmy dla Ukrainy, nie dla Polski. O zagrożeniu w Polsce informuje RCB. Źródło: {source}</p>
    </section>
  );
}
