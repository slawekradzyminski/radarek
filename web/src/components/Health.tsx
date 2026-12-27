import { CATEGORY_LABEL } from '../model/categories';
import { agoText, formatTime, plural } from '../model/format';
import { failingInSight, sourceHealthText } from '../model/wording';
import type { Snapshot, Source } from '../types';
import { WarnIcon } from './Icons';

interface LineProps {
  snap: Snapshot;
  sourceOf: (id: string) => Source;
  following: boolean;
  now: Date;
}

/**
 * Short status of all sources. It is the only one in sight, so it
 * speaks for the worst source: a failing one is named at once, not after the
 * limit, and the time is that of the source read longest ago. Air is read
 * less often and past days are all it tells, so its time is only in the list
 * below, and it is named here after two failures in a row.
 */
export function HealthLine({ snap, sourceOf, following, now }: LineProps) {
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
