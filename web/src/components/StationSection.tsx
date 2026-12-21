import { isAlarmLevel, measuredText, stateLabel, type AreaCard } from '../logic';
import { AlertCard, type CardContext } from './AlertCard';

interface Props {
  cards: AreaCard[];
  /** A county is selected: full cards. Otherwise one row per notice, leading to its county. */
  county: boolean;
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
        {ctx.nameOf(county)} · {measuredText(m)}
        {alert.state !== 'active' && ` · ${stateLabel(alert).toLowerCase()}`}
      </small>
      <small className={isAlarmLevel(m) ? 'is-alarm' : ''}>{m.threshold.toLowerCase()}</small>
    </button>
  );
}

/** Measurements at GIOŚ stations: apart from alerts, because they describe a past day at one place. */
export function StationSection({ cards, county, ctx, onSelect }: Props) {
  if (!cards.length) return null;
  // A station outside the index has no county to open, so it keeps its full card.
  const rows = county ? [] : cards.filter((c) => c.alert.areas.length && c.alert.measurement?.station);
  const full = cards.filter((c) => !rows.includes(c));
  return (
    <section className="regional regional--air" id="air" aria-label="Jakość powietrza">
      <h3 className="regional__title">Jakość powietrza · {cards.length}</h3>
      <p className="regional__note">
        GIOŚ powiadamia, że stacja zmierzyła przekroczenie, zwykle dla poprzedniej doby. To nie jest bieżący pomiar ani prognoza, a wynik
        jednej stacji nie opisuje {county ? 'całego powiatu' : 'całych powiatów'}. Dane GIOŚ są niezweryfikowane i mogą się zmienić.
      </p>
      {rows.length > 0 && (
        <ul className="station-list">
          {rows.map((c) => (
            <li key={c.alert.key}>
              <StationRow card={c} ctx={ctx} onSelect={onSelect} />
            </li>
          ))}
        </ul>
      )}
      {full.map((c) => (
        <AlertCard key={c.alert.key} card={c} ctx={ctx} />
      ))}
    </section>
  );
}
