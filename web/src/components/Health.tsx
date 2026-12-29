import { CATEGORY_LABEL } from '../model/categories';
import { agoText, formatTime, plural } from '../model/format';
import type { Link } from '../app/reading';
import { failingInSight, momentText, sourceHealthText } from '../model/wording';
import type { Snapshot, Source } from '../types';
import { WarnIcon } from './Icons';

interface LineProps {
  snap: Snapshot;
  sourceOf: (id: string) => Source;
  following: boolean;
  now: Date;
  link: Link;
}

/**
 * Short status of all sources. It is the only one in sight, so it
 * speaks for the worst source: a failing one is named at once, not after the
 * limit, and the time is that of the source read longest ago. Air is read
 * less often and past days are all it tells, so its time is only in the list
 * below, and it is named here after two failures in a row.
 */
export function HealthLine({ snap, sourceOf, following, now, link }: LineProps) {
  // The page has not reached our server: that says nothing of the sources.
  if (link !== 'ok') {
    return (
      <>
        <span className="dot dot--warn" />
        <span>
          {link === 'reading' ? 'Wczytuję najnowsze dane' : 'Nie udało się pobrać nowych danych'}
          <span className="ago"> · stan z {momentText(snap.at, now)}</span>
        </span>
      </>
    );
  }
  const kind = (id: string) => CATEGORY_LABEL[sourceOf(id).category] ?? sourceOf(id).name;
  const bad = snap.sources.filter((x) => x.state !== 'current');
  if (bad.length) {
    return (
      <>
        <span className="dot dot--warn" />
        <span>
          {bad.length} {plural(bad.length, 'źródło', 'źródła', 'źródeł')} bez aktualnych danych
        </span>
      </>
    );
  }
  const byAge = snap.sources.filter((x) => x.last_success).sort((x, y) => x.last_success!.localeCompare(y.last_success!));
  const failing = byAge.find((x) => failingInSight(x, sourceOf(x.id)));
  if (failing) {
    return (
      <>
        <span className="dot dot--warn" />
        <span>
          {kind(failing.id)}: ostatni odczyt {formatTime(failing.last_success!)}
          {following && <span className="ago"> · {agoText(failing.last_success!, now)}</span>}
        </span>
      </>
    );
  }
  const oldest = (byAge.find((x) => sourceOf(x.id).category !== 'air') ?? byAge[0])?.last_success;
  return (
    <>
      <span className="dot" />
      <span>
        Ostatnie sprawdzenie: {oldest ? formatTime(oldest) : '—'}
        {/* The delay of the data, not only the hour, while following the newest check. */}
        {oldest && following && <span className="ago"> · {agoText(oldest, now)}</span>}
      </span>
    </>
  );
}

interface BannerProps {
  snap: Snapshot;
  sourceOf: (id: string) => Source;
  healthNow: Date;
  link: Link;
  onRetry: () => void;
}

/**
 * Sources without current data: the page shows the last good state and says so.
 * When the page itself is behind, it says that instead, and can read again.
 */
export function Banner({ snap, sourceOf, healthNow, link, onRetry }: BannerProps) {
  const bad = snap.sources.filter((x) => x.state !== 'current');
  return (
    <div id="banner" className="banner" role="status" hidden={!bad.length}>
      {bad.length > 0 && (
        <>
          <WarnIcon />
          {link === 'ok' ? (
            <span>
              {bad.map((x, i) => (
                <span key={x.id}>
                  {i > 0 && <br />}
                  {sourceHealthText(x, sourceOf(x.id), healthNow)}
                </span>
              ))}
              . Pokazujemy ostatni poprawny stan — brak danych nie oznacza braku zagrożeń.
            </span>
          ) : link === 'reading' ? (
            <span>Wczytuję najnowsze dane. Na razie widzisz stan z {momentText(snap.at, healthNow)}.</span>
          ) : (
            <span>
              Nie udało się pobrać nowych danych. Widzisz stan z {momentText(snap.at, healthNow)} — brak danych nie oznacza braku zagrożeń. Sprawdź połączenie z internetem.
              <button className="btn" type="button" onClick={onRetry}>
                Spróbuj ponownie
              </button>
            </span>
          )}
        </>
      )}
    </div>
  );
}
