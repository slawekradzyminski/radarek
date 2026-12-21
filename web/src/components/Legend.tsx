import { COLORS, REGIONAL_FILL } from '../app/config';
import { scopeOf } from '../model/alerts';
import { CATEGORY_LABEL } from '../model/categories';
import type { Source } from '../types';

/** Folded: the filter buttons already pair each colour with its name. */
export function Legend({ sources }: { sources: Source[] }) {
  // Hydro marks whole voivodeships, not counties, so it has its own row.
  const hydro = sources.some((s) => scopeOf(s) === 'voivodeship');
  const coloured = [...new Set(sources.filter((s) => scopeOf(s) === 'county').map((s) => s.category))];
  const air = sources.some((s) => scopeOf(s) === 'station');
  return (
    <details className="legend" id="legend">
      <summary>Legenda</summary>
      <div id="legend-body" className="legend__body">
        {coloured.map((c) => (
          <div className="legend__row" key={c}>
            <span className="legend__swatch" style={{ background: COLORS[c].fill, borderColor: COLORS[c].stroke }} />
            {CATEGORY_LABEL[c]}
          </div>
        ))}
        <div className="legend__row">
          <span className="legend__swatch" style={{ background: `repeating-linear-gradient(45deg,${COLORS.meteo.fill} 0 4px,${COLORS.rcb.fill} 4px 8px)` }} />
          Kilka rodzajów naraz
        </div>
        <div className="legend__row">
          <span className="legend__swatch" style={{ background: 'repeating-linear-gradient(45deg,#cbd5e1 0 3px,#f8fafc 3px 6px)', borderStyle: 'dashed' }} />
          Dane nieaktualne
        </div>
        <div className="legend__row">
          <span className="count-pin legend__pin">2</span>Kilka obowiązujących alertów
        </div>
        {hydro && (
          <div className="legend__row">
            <span className="region-pin legend__pin" style={{ background: REGIONAL_FILL, color: COLORS.hydro.stroke, borderColor: COLORS.hydro.stroke }}>
              2
            </span>
            Rzeki: ostrzeżenia w województwie
          </div>
        )}
        {air && (
          <div className="legend__row">
            <span className="legend__station">
              <span className="station-pin station-pin--dot" />
            </span>
            Stacja GIOŚ: poziom informowania
          </div>
        )}
        {air && (
          <div className="legend__row">
            <span className="legend__station">
              <span className="station-pin station-pin--dot station-pin--alarm" />
            </span>
            Stacja GIOŚ: poziom alarmowy
          </div>
        )}
        <p className="legend__note">
          Kolor powiatu oznacza rodzaj, nie stopień. Stopnie podajemy w skali wydawcy.
          {hydro && ' Ostrzeżenia o rzekach dotyczą zlewni, więc nie muszą obejmować każdego powiatu w zaznaczonym województwie.'}
        </p>
      </div>
    </details>
  );
}
