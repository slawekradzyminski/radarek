import { useMemo } from 'react';
import { placeText } from '../model/brief';
import { dayTitle, eventsByDay, historyDays, type HistoryEvent, type HistoryFile } from '../model/history';
import { formatDay, formatTime, plural } from '../model/format';
import type { Source } from '../types';

interface Props {
  file: HistoryFile | null;
  failed: boolean;
  events: HistoryEvent[];
  day: string;
  /** The event whose moment the map shows. */
  picked: string | null;
  now: Date;
  county: boolean;
  sourceOf: (id: string) => Source;
  nameOf: (code: string) => string;
  onDay: (day: string) => void;
  onEvent: (e: HistoryEvent) => void;
}

const changesWord = (n: number) => plural(n, 'zmiana', 'zmiany', 'zmian');
/** Bars grow up to this many changes. */
const TALL = 12;

/** Two weeks of what was issued, changed and called off; each line puts the map back to its moment. */
export function HistoryView({ file, failed, events, day, picked, now, county, sourceOf, nameOf, onDay, onEvent }: Props) {
  const byDay = useMemo(() => eventsByDay(events), [events]);
  if (!file) {
    return (
      <div className="empty" role="status">
        {failed ? 'Nie udało się wczytać historii. Spróbuj ponownie za kilka minut.' : 'Wczytuję historię…'}
      </div>
    );
  }
  const first = historyDays(new Date(file.since), 1)[0];
  const list = byDay.get(day) ?? [];
  return (
    <section id="history" className="past" aria-label="Historia alertów">
      <div className="past__days" role="group" aria-label="Dzień">
        {historyDays(now, file.days).map((d) => {
          const n = byDay.get(d)?.length ?? 0;
          return (
            <button
              key={d}
              type="button"
              data-day={d}
              disabled={d < first}
              aria-pressed={d === day}
              aria-label={d < first ? `${dayTitle(d)}: brak zapisu` : `${dayTitle(d)}: ${n} ${changesWord(n)}`}
              onClick={() => onDay(d)}
            >
              <span className="past__bar" style={{ height: 4 + (Math.min(n, TALL) * 44) / TALL }} />
              {Number(d.slice(8))}
            </button>
          );
        })}
      </div>
      <h2 className="past__title">{dayTitle(day)}</h2>
      {list.length > 0 && <p className="past__hint">Kliknij wpis, a mapa pokaże stan z tej chwili.</p>}
      {list.length ? (
        <ol className="past__list">
          {list.map((e) => (
            <li key={e.id}>
              <button type="button" aria-pressed={e.id === picked} onClick={() => onEvent(e)}>
                <time dateTime={e.at}>{e.dateOnly ? '—' : formatTime(e.at)}</time>
                <span className={`card__swatch past__swatch--${e.alert.exercise ? 'exercise' : sourceOf(e.alert.source).category}`} />
                <span className="card__lines">
                  <strong>{e.alert.title ?? `Komunikat ${e.alert.event}`}</strong>
                  <span className="card__line">{e.text}</span>
                  {!county && <span className="card__line">{placeText({ ...e.alert, areas: e.areas }, nameOf)}</span>}
                </span>
              </button>
            </li>
          ))}
        </ol>
      ) : (
        <div className="empty">{county ? 'Tego dnia nie było nowych alertów ani zmian w tym powiecie.' : 'Tego dnia nie było nowych alertów ani zmian.'}</div>
      )}
      <p className="regional__note">
        Historia obejmuje ostatnie {file.days} dni. Zapisujemy ją od {formatDay(file.since)}.
      </p>
    </section>
  );
}
