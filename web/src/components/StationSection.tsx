import { isAlarmLevel, type AreaCard } from '../model/alerts';
import { measuredText } from '../model/wording';
import { AlertCard, type CardContext } from './AlertCard';

interface Props {
  cards: AreaCard[];
  /** A county is selected: full cards. Otherwise one row per notice, leading to its county. */
  county: boolean;
  current: boolean;
  ctx: CardContext;
  onSelect: (code: string) => void;
}

function StationRow({ card, ctx, onSelect }: { card: AreaCard } & Pick<Props, 'ctx' | 'onSelect'>) {
  const { alert } = card;
  const m = alert.measurement!;
  const county = alert.areas[0];
  return (
    <button type="button" className="station-row" data-key={alert.key} onClick={() => onSelect(county)}>
      <strong>{m.station}</strong>
      <span>{m.value === null ? m.pollutant : `${m.pollutant} ${m.value.toLocaleString('pl-PL')} µg/m³`}</span>
      <small>
        {ctx.nameOf(county)} · {measuredText(m, true)}
      </small>
      <small className={isAlarmLevel(m) ? 'is-alarm' : ''}>{m.threshold.toLowerCase()}</small>
    </button>
  );
}

function StationList({ cards, county, ctx, onSelect }: Omit<Props, 'current'>) {
  // A station outside the index has no county to open, so it keeps its full card.
  const rows = county ? [] : cards.filter((c) => c.alert.areas.length && c.alert.measurement?.station);
  return (
    <>
      {rows.length > 0 && (
        <ul className="station-list">
          {rows.map((c) => (
            <li key={c.alert.key}>
              <StationRow card={c} ctx={ctx} onSelect={onSelect} />
            </li>
          ))}
        </ul>
      )}
      {cards
        .filter((c) => !rows.includes(c))
        .map((c) => (
          <AlertCard key={c.alert.key} card={c} ctx={ctx} />
        ))}
    </>
  );
}

/** Measurements at GIOŚ stations: apart from alerts, because they describe a past day at one place. */
export function StationSection({ cards, county, current: read, ctx, onSelect }: Props) {
  if (!cards.length) {
    return <p className="fold__empty">{read ? `GIOŚ nie zgłosił nowych przekroczeń${county ? ' na stacjach w tym powiecie' : ''}.` : 'Nie mamy aktualnego odczytu powiadomień GIOŚ.'}</p>;
  }
  const current = cards.filter((c) => c.coversNow);
  const earlier = cards.filter((c) => !c.coversNow);
  const list = { county, ctx, onSelect };
  return (
    <section id="air" aria-label="Jakość powietrza">
      <StationList cards={current} {...list} />
      <details className="regional__note">
        <summary>To pomiar z jednej stacji, nie prognoza</summary>
        GIOŚ powiadamia, że stacja zmierzyła przekroczenie, zwykle dla poprzedniej doby. To nie jest bieżący pomiar ani prognoza, a wynik
        jednej stacji nie opisuje {county ? 'całego powiatu' : 'całych powiatów'}. Dane GIOŚ są niezweryfikowane i mogą się zmienić.
      </details>
      {earlier.length > 0 && (
        <details className="card__more station-earlier">
          <summary>Wcześniejsze powiadomienia · {earlier.length}</summary>
          <StationList cards={earlier} {...list} />
        </details>
      )}
    </section>
  );
}
