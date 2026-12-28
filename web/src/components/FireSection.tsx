import { formatDateTime, formatTime } from '../model/format';
import { DEGREES, countyFire, countyFireText, type Degree, type FireAreas, type FireNow } from '../model/fire';

interface Props {
  now: FireNow;
  geo: FireAreas | null;
  /** The shapes could not be read: the list works, the map stays empty. */
  noShapes: boolean;
  county: string | null;
}

const capital = (s: string) => s[0].toUpperCase() + s.slice(1);

const FireMark = ({ degree }: { degree: Degree }) => <span className={`fire-mark fire-mark--${degree}`} aria-hidden="true" />;

const sources = (
  <>
    Źródło:{' '}
    <a href="https://www.bdl.lasy.gov.pl/portal/zagrozenie-pozarowe" target="_blank" rel="noopener">
      Bank Danych o Lasach
    </a>{' '}
    i{' '}
    <a href="https://bazapozarow.ibles.pl/zagrozenie/" target="_blank" rel="noopener">
      Instytut Badawczy Leśnictwa
    </a>
    .
  </>
);

/** The danger of forest fires: the county's degree, or how many zones have each. */
export function FireSection({ now, geo, noShapes, county }: Props) {
  if (now.state !== 'fresh')
    return (
      <p className="fold__empty" id="fire">
        {now.state === 'off'
          ? 'Sezon prognoz zakończony. Stopień zagrożenia pożarowego lasów jest zwykle ogłaszany od 1 marca do 30 września. To nie znaczy, że zagrożenia nie ma.'
          : 'Nie mamy aktualnych danych o zagrożeniu pożarowym lasów, więc nie wiemy, jakie jest teraz.'}{' '}
        {sources}
      </p>
    );
  const here = county && geo ? countyFire(now, geo, county) : null;
  const all = [...now.degrees.values()];
  return (
    <section id="fire" className="fire" aria-label="Zagrożenie pożarowe lasów">
      {county ? (
        <>
          {here ? (
            <>
              <p className="fire__here">
                {here.degrees.length > 0 && <FireMark degree={here.degrees[0]} />}
                <strong>{capital(countyFireText(here))}</strong>
              </p>
              {here.degrees.length > 1 && <p>W pozostałej części: {here.degrees.slice(1).map((d) => DEGREES[d]).join(', ')}.</p>}
              {here.uncovered && <p>Prognoza nie obejmuje tego powiatu.</p>}
            </>
          ) : (
            <p>{noShapes ? 'Nie udało się wczytać granic stref, więc nie wiemy, jaki stopień dotyczy powiatu.' : 'Wczytuję strefy…'}</p>
          )}
        </>
      ) : (
        <>
          <ul className="fire__list">
            {([3, 2, 1, 0] as const).map((d) => {
              const n = all.filter((x) => x === d).length;
              return (
                n > 0 && (
                  <li key={d}>
                    <FireMark degree={d} />
                    <span>{capital(DEGREES[d])}</span>
                    <span>
                      {n} z {all.length} stref
                    </span>
                  </li>
                )
              );
            })}
          </ul>
          {noShapes && <p>Nie udało się wczytać granic stref, więc nie ma ich na mapie.</p>}
        </>
      )}
      <p>
        Stan na {formatDateTime(now.at!)}. {sources}
      </p>
      <details className="regional__note">
        <summary>To stopień zagrożenia, nie informacja o pożarze</summary>
        Instytut Badawczy Leśnictwa ustala w sezonie, jak łatwo może zapalić się las, osobno dla każdej strefy. Strefa obejmuje zwykle kilka lub kilkanaście powiatów, a jej granice nie pokrywają się z granicami powiatów. Zakazów wstępu do lasu tu nie pokazujemy.
      </details>
    </section>
  );
}

export const fireTooltip = (now: FireNow, geo: FireAreas, county: string) => `Lasy: ${countyFireText(countyFire(now, geo, county))}${now.at ? `, ${formatTime(now.at)}` : ''}`;
