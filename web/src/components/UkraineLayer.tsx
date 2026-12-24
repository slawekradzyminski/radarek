import { useEffect, useLayoutEffect, useRef } from 'react';
import type { UkraineData } from '../hooks/useUkraine';
import { agoText, formatTime } from '../model/format';
import { OBLASTS, RAIONS } from '../model/raions';
import { LEVELS, sinceText, threatText, typeText, uaFreshness, type RaionState, type UaAlarm } from '../model/ukraine';

interface Props {
  onClose: () => void;
  data: UkraineData;
  /** The shapes could not be read: the list works, the map stays empty. */
  noShapes: boolean;
  /** Raions under an alarm at the last check. */
  states: RaionState[];
  picked: string | null;
  onPick: (uid: string | null) => void;
}

const source = (
  <a href="https://alerts.in.ua/" target="_blank" rel="noopener">
    alerts.in.ua
  </a>
);

const capital = (s: string) => s[0].toUpperCase() + s.slice(1);

function Alarm({ a, now, known }: { a: UaAlarm; now: Date; known: boolean }) {
  return (
    <li>
      <strong>
        {typeText(a)}, {LEVELS[a.level]}
      </strong>
      {a.part && <span>Tylko część: {a.part}</span>}
      <span>{threatText(a)}</span>
      <span>{capital(sinceText(a, now, known))}</span>
    </li>
  );
}

/** While the layer is on: what the alarms are and how fresh. The button that opens it is on the map. */
export function UkraineLayer({ onClose, data, noShapes, states, picked, onPick }: Props) {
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
  const raion = RAIONS.find((r) => r.uid === picked);
  const state = states.find((s) => s.uid === picked);
  const unplaced = fresh === 'gone' ? [] : (file?.alarms.filter((a) => !a.raions.length) ?? []);
  return (
    <section className="ua__panel" id="ua-panel" aria-label="Alarmy na Ukrainie przy granicy z Polską" ref={panel}>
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
      {noShapes && <p>Nie udało się wczytać granic rejonów, więc nie ma ich na mapie. Wyłącz i włącz warstwę, aby spróbować ponownie.</p>}
      {raion ? (
        <>
          <h2 tabIndex={-1}>{capital(raion.name)}</h2>
          <p className="ua__where">{OBLASTS[raion.oblast].name}</p>
          {fresh !== 'gone' &&
            (state ? (
              <ul className="ua__alarms">
                {state.alarms.map((a) => (
                  <Alarm key={a.id} a={a} now={now} known={known} />
                ))}
              </ul>
            ) : (
              <p>{known ? 'Bez alarmu.' : 'Przy ostatnim odczycie bez alarmu.'}</p>
            ))}
          <button type="button" className="btn" onClick={() => onPick(null)}>
            Wszystkie rejony
          </button>
        </>
      ) : (
        fresh !== 'gone' && (
          <>
            {states.length > 0 && (
              <ul className="ua__list">
                {states.map((s) => (
                  <li key={s.uid}>
                    <button type="button" data-raion={s.uid} onClick={() => onPick(s.uid)}>
                      <span className={`ua__mark ua__mark--${known ? s.level : 'stale'}`} aria-hidden="true" />
                      <span>
                        <strong>{capital(s.name)}</strong>
                        <span>
                          {capital(LEVELS[s.level])}
                          {s.partial ? ', część rejonu' : ''}, {sinceText(s.alarms[0], now, known)}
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
                      {typeText(a)}, {LEVELS[a.level]}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {!states.length && !unplaced.length && <p>{known ? 'Brak alarmów w obwodach wołyńskim, lwowskim i zakarpackim.' : 'Przy ostatnim odczycie nie było alarmów.'}</p>}
          </>
        )
      )}
      <p className="ua__note">To alarmy dla Ukrainy, nie dla Polski. O zagrożeniu w Polsce informuje RCB. Źródło: {source}</p>
    </section>
  );
}
