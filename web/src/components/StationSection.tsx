import type { AreaCard } from '../logic';
import { AlertCard, type CardContext } from './AlertCard';

/** Measurements at GIOŚ stations: apart from alerts, because they describe a past day at one place. */
export function StationSection({ cards, county, ctx }: { cards: AreaCard[]; county: boolean; ctx: CardContext }) {
  if (!cards.length) return null;
  return (
    <section className="regional regional--air" id="air" aria-label="Jakość powietrza">
      <h3 className="regional__title">Jakość powietrza · {cards.length}</h3>
      <p className="regional__note">
        GIOŚ powiadamia, że stacja zmierzyła przekroczenie, zwykle dla poprzedniej doby. To nie jest bieżący pomiar ani prognoza, a wynik
        jednej stacji nie opisuje {county ? 'całego powiatu' : 'całych powiatów'}. Dane GIOŚ są niezweryfikowane i mogą się zmienić.
      </p>
      {cards.map((c) => (
        <AlertCard key={c.alert.key} card={c} ctx={ctx} />
      ))}
    </section>
  );
}
