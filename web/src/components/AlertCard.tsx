import { isCounty, type AreaCard } from '../model/alerts';
import { formatShortDay, formatTime, plural, spansDays } from '../model/format';
import {
  MANY_AREAS,
  describeRevision,
  hasProblem,
  isOpenEnded,
  measuredText,
  publishedAt,
  revisionMoment,
  sourceHealthText,
  stateLabel,
  validityText,
} from '../model/wording';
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
  const names = (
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
  if (alert.areas.length <= MANY_AREAS || !alert.areas.every(isCounty)) return names;
  return (
    <details className="card__more">
      <summary>
        {alert.areas.length} {plural(alert.areas.length, 'powiat', 'powiaty', 'powiatów')}
      </summary>
      {names}
    </details>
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

function History({ card, ctx }: { card: AreaCard; ctx: CardContext }) {
  const a = card.alert;
  const rows = card.history.map((h) => ({ h, ...revisionMoment(h, a.history.find((x) => x.revision === h.revision - 1)) }));
  // An hour alone would be read as today: name the day unless all are the shown one.
  const days = spansDays([...rows.map((r) => r.at), ctx.snap.at]);
  return (
    <div className={`history${days ? ' history--days' : ''}`}>
      <h4>Zmiany{ctx.countySelected && !card.regional ? ' dla tego obszaru' : ''}</h4>
      <ol>
        {rows.map(({ h, at, seen }, i) => (
          <li key={h.revision} className={i === rows.length - 1 ? 'is-current' : ''}>
            <time dateTime={at}>
              {/* Without an hour from the issuer the day is all there is. */}
              {h.date_only && !seen ? formatShortDay(at) : `${days ? `${formatShortDay(at)} ` : ''}${formatTime(at)}`}
            </time>
            <span>
              {describeRevision(h, ctx.nameOf, h.revision === a.history[0].revision, isOpenEnded(ctx.sourceOf(a.source)))}
              {seen && <span className="history__seen"> (godzina naszego odczytu)</span>}
              <TextDiffSlot alert={a} entry={h} />
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

export function AlertCard({ card, ctx }: { card: AreaCard; ctx: CardContext }) {
  const a = card.alert;
  const src = ctx.sourceOf(a.source);
  const health = ctx.snap.sources.find((x) => x.id === a.source);
  const v = validityText(a, src);
  const stateText = a.state === 'active' && !card.coversNow && !card.station ? 'Nie obejmuje już obszaru' : stateLabel(a);
  const title = a.title ?? `Komunikat ${a.event}`;

  const text =
    a.measurement && a.text.length > LONG_TEXT ? (
      <details className="card__more">
        <summary>Opis i zalecenia GIOŚ</summary>
        <p className="card__text">{a.text}</p>
      </details>
    ) : (
      <p className="card__text">{a.text}</p>
    );

  return (
    <article className={`card card--${src.category}${card.exercise ? ' card--exercise' : ''}${card.coversNow ? '' : ' is-inactive'}`} aria-label={title}>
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
              {/* RCB alerts have no level at all, so there is nothing missing. */}
              {src.category !== 'rcb' && (
                <>
                  <dt>Stopień</dt>
                  <dd>
                    {a.level ? `${a.level} w skali wydawcy` : 'Wydawca nie podał stopnia'}
                    {a.probability ? ` · prawdopodobieństwo ${a.probability}%` : ''}
                  </dd>
                </>
              )}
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
          <dd>{publishedAt(a)}</dd>
        </dl>
        {a.measurement && text}
        {/* One version of a measurement has no changes to tell. */}
        {!(a.measurement && card.history.length === 1) && <History card={card} ctx={ctx} />}
        {src.category === 'rcb' && card.coversNow && !card.exercise && (
          <p className="card__warning">
            Odczytujemy RCB co 10 minut, więc zmiana lub odwołanie może pojawić się tu z opóźnieniem. Kieruj się SMS-em i poleceniami służb.
          </p>
        )}
        {health && !hasProblem(health) && (
          <p className="card__health">
            <span className="dot" />
            Źródło sprawdzone {formatTime(health.last_success!)}
          </p>
        )}
        {health && hasProblem(health) && (
          <p className="card__health card__health--warn">{sourceHealthText(health, src, ctx.healthNow)}. To ostatni poprawny stan.</p>
        )}
        <div className="card__links">
          <a href={a.url ?? src.url} target="_blank" rel="noopener">
            Oryginał u wydawcy ↗
          </a>
        </div>
      </div>
    </article>
  );
}
