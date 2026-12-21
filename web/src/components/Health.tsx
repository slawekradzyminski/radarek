import { agoText, formatTime, sourceHealthText } from '../logic';
import type { Snapshot, Source } from '../types';
import { WarnIcon } from './Icons';

/** Short status: when the sources were checked, or how many have no current data. */
export function HealthLine({ snap, following, now }: { snap: Snapshot; following: boolean; now: Date }) {
  const bad = snap.sources.filter((x) => x.state !== 'current');
  if (bad.length) {
    return (
      <>
        <span className="dot dot--warn" />
        <span>
          <span className="long">{bad.length === 1 ? '1 źródło' : `${bad.length} źródła`} bez aktualnych danych</span>
          <span className="short">Dane nieaktualne</span>
        </span>
      </>
    );
  }
  const latest = snap.sources.map((x) => x.last_success).filter((x): x is string => !!x).sort().at(-1);
  return (
    <>
      <span className="dot" />
      <span>
        <span className="long">Źródła sprawdzone </span>
        <span className="short">Sprawdzono </span>
        {latest ? formatTime(latest) : '—'}
        {/* The delay of the data, not only the hour, while following the newest check. */}
        {latest && following && <span className="ago"> · {agoText(latest, now)}</span>}
      </span>
    </>
  );
}

/** Sources without current data: the page shows the last good state and says so. */
export function Banner({ snap, sourceOf, healthNow }: { snap: Snapshot; sourceOf: (id: string) => Source; healthNow: Date }) {
  const bad = snap.sources.filter((x) => x.state !== 'current');
  return (
    <div id="banner" className="banner" role="status" hidden={!bad.length}>
      {bad.length > 0 && (
        <>
          <WarnIcon />
          <span>
            {bad.map((x, i) => (
              <span key={x.id}>
                {i > 0 && <br />}
                {sourceHealthText(x, sourceOf(x.id), healthNow)}
              </span>
            ))}
            . Pokazujemy ostatni poprawny stan — brak danych nie oznacza braku zagrożeń.
          </span>
        </>
      )}
    </div>
  );
}
