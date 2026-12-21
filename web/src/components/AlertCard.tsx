import { describeRevision, formatDateTime, formatTime, measuredText, sourceHealthText, stateLabel, validityText, type AreaCard } from '../logic';
import { TextDiff as TextDiffSlot } from './TextDiff';
import type { Alert, Snapshot, Source } from '../types';

export interface CardContext {
  snap: Snapshot;
  sourceOf: (id: string) => Source;
  nameOf: (code: string) => string;
  /** The moment source health is relative to. */
  healthNow: Date;
  /** A county is selected: the history is the one seen from it. */
  countySelected: boolean;
}

function AreaList({ alert, nameOf }: { alert: Alert; nameOf: (code: string) => string }) {
  const notes = alert.area_notes ?? {};
  return (
    <>
      {alert.areas.map((x, i) => (
        <span key={x}>
          {i > 0 && ', '}
          {nameOf(x)}
          {notes[x] && <span className="area-note"> ({notes[x]})</span>}
        </span>
      ))}
      {alert.unassigned.length > 0 && (
        <>
          {' · bez przypisania: '}
          {alert.unassigned.map((u) => (notes[u] ? `${u} (${notes[u]})` : u)).join(', ')}
        </>
      )}
    </>
  );
}

/** Longer issuer texts fold, so a list of many stations stays readable. */
const LONG_TEXT = 400;

function MeasurementFacts({ alert }: { alert: Alert }) {
  const m = alert.measurement!;
  return (
    <>
      <dt>Stacja</dt>
      <dd>{m.station ?? `nr ${m.station_id} (spoza naszego spisu)`}</dd>
      <dt>Pomiar</dt>
      <dd>{measuredText(m)}</dd>
      <dt>Stężenie</dt>
      <dd className={m.value === null ? 'missing' : ''}>
        {m.value === null ? 'Wydawca nie podał wartości' : `${m.pollutant}: ${m.value.toLocaleString('pl-PL')} µg/m³`}
      </dd>
      <dt>Poziom</dt>
      <dd>{m.definition ?? m.threshold}</dd>
    </>
  );
}

export function AlertCard({ card, ctx }: { card: AreaCard; ctx: CardContext }) {
  const a = card.alert;
  const src = ctx.sourceOf(a.source);
  const health = ctx.snap.sources.find((x) => x.id === a.source);
  const v = validityText(a);
  const stateText = a.state === 'active' && !card.coversNow && !card.station ? 'Nie obejmuje już obszaru' : stateLabel(a);
  const title = a.title ?? `Komunikat ${a.event}`;
  const lastRev = card.history.at(-1)?.revision;

  const text = a.measurement && a.text.length > LONG_TEXT ? (
      <details className="card__more">
        <summary>Opis i zalecenia GIOŚ</summary>
        <p className="card__text">{a.text}</p>
      </details>
    ) : (
      <p className="card__text">{a.text}</p>
    );

  return (
    <article className={`card card--${src.category}${card.coversNow ? '' : ' is-inactive'}`} aria-label={title}>
      <div className="card__band">
        <span className="state">{stateText}</span>
        <span className="card__source">{src.name}</span>
        <span className="card__rev">wersja {a.revision}</span>
      </div>
      <div className="card__body">
        <h2 className="card__title">{title}</h2>
        {!a.measurement && text}
        <dl className="facts">
          <dt>{a.measurement ? 'Powiat stacji' : 'Obszar'}</dt>
          <dd>
            <AreaList alert={a} nameOf={ctx.nameOf} />
          </dd>
          {a.measurement ? (
            <MeasurementFacts alert={a} />
          ) : (
            <>
              <dt>Od</dt>
              <dd>{v.from}</dd>
              <dt>Do</dt>
              <dd className={v.missingEnd ? 'missing' : ''}>{v.until}</dd>
              <dt>Stopień</dt>
              <dd>
                {a.level ? `${a.level} w skali wydawcy` : 'Wydawca nie podał stopnia'}
                {a.probability ? ` · prawdopodobieństwo ${a.probability}%` : ''}
              </dd>
            </>
          )}
          <dt>Wydawca</dt>
          <dd>
            {src.publisher}
            {a.issued_by ? ` · ${a.issued_by}` : ''}
          </dd>
          {a.comment && (
            <>
              <dt>Komentarz</dt>
              <dd>{a.comment}</dd>
            </>
          )}
          <dt>Opublikowano</dt>
          <dd>{formatDateTime(a.issued_at)}</dd>
        </dl>
        {a.measurement && text}
        {/* One version of a measurement has no changes to tell. */}
        {!(a.measurement && card.history.length === 1) && <div className="history">
          <h4>Zmiany{ctx.countySelected && !card.regional ? ' dla tego obszaru' : ''}</h4>
          <ol>
            {card.history.map((h) => (
              <li key={h.revision} className={h.revision === lastRev ? 'is-current' : ''}>
                <time dateTime={h.time}>{formatTime(h.time)}</time>
                <span>
                  {describeRevision(h, ctx.nameOf, h.revision === a.history[0].revision)}
                  <TextDiffSlot alert={a} entry={h} />
                </span>
              </li>
            ))}
          </ol>
        </div>}
        {health && health.state === 'current' ? (
          <p className="card__health">
            <span className="dot" />
            Źródło sprawdzone {formatTime(health.last_success!)}
          </p>
        ) : health ? (
          <p className="card__health card__health--warn">{sourceHealthText(health, src, ctx.healthNow)}. To ostatni poprawny stan.</p>
        ) : null}
        <div className="card__links">
          <a href={src.url} target="_blank" rel="noopener">
            Oryginał u wydawcy ↗
          </a>
        </div>
      </div>
    </article>
  );
}
