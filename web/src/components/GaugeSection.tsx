import { formatDateTime } from '../model/format';
import { gaugeState, type Gauge } from '../model/gauges';

const STATE = { alarm: 'stan alarmowy', warning: 'stan ostrzegawczy', normal: 'poniżej stanu ostrzegawczego' };

function GaugeRow({ gauge: g }: { gauge: Gauge }) {
  const state = gaugeState(g);
  return (
    <li className="gauge-row" data-gauge={g.id}>
      <strong>{g.river ? `${g.river}, ${g.name}` : g.name}</strong>
      <span>{g.level} cm</span>
      <small>
        {formatDateTime(g.at)} · ostrzegawczy {g.warning}, alarmowy {g.alarm}
      </small>
      <small className={state === 'normal' ? '' : `is-${state}`}>{STATE[state]}</small>
    </li>
  );
}

interface Props {
  /** Recent levels of this place, the highest state first; null: not read. */
  gauges: Gauge[] | null;
  failed: boolean;
  county: boolean;
}

/** Measured water levels under the river warnings: all in a county, for the country those over a threshold. */
export function GaugeSection({ gauges, failed, county }: Props) {
  if (!gauges) return failed ? <p className="fold__empty gauges__empty">Nie mamy aktualnych stanów wody z wodowskazów.</p> : null;
  const high = gauges.filter((g) => gaugeState(g) !== 'normal');
  const list = county ? gauges : high;
  return (
    <section id="gauges" className="gauges" aria-label="Stan wody na wodowskazach">
      <h3>Stan wody</h3>
      {!gauges.length ? (
        <p className="fold__empty">{county ? 'W tym powiecie nie ma wodowskazu z progami i świeżym pomiarem.' : 'Nie mamy świeżych pomiarów z wodowskazów.'}</p>
      ) : (
        !high.length && <p className="fold__empty">{county ? 'Żaden wodowskaz w powiecie nie osiągnął stanu ostrzegawczego.' : `Żaden z ${gauges.length} wodowskazów nie osiągnął stanu ostrzegawczego.`}</p>
      )}
      {list.length > 0 && (
        <ul className="station-list">
          {list.map((g) => (
            <GaugeRow key={g.id} gauge={g} />
          ))}
        </ul>
      )}
      {gauges.length > 0 && (
        <details className="regional__note">
          <summary>To pomiar, nie ostrzeżenie</summary>
          Stany wody pochodzą z IMGW-PIB i porównujemy je z progami danego wodowskazu. To dane operacyjne, publikowane z opóźnieniem do kilku godzin. Pokazujemy tylko wodowskazy, które mają
          oba progi i pomiar z ostatnich 6 godzin.
        </details>
      )}
    </section>
  );
}
