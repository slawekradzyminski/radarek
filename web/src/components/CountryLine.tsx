import type { Answer } from '../model/answer';
import { plural } from '../model/format';
import { uaFreshness, type PlaceState, type UaBrief } from '../model/ukraine';
import type { UkraineData } from '../hooks/useUkraine';
import type { AreaInfo } from '../types';
import { ChevronIcon } from './Icons';

/** Poland folded, while Ukraine is open: what is in force here stays in sight. */
export function PolandLine({ answer, area, stale, onOpen }: { answer: Answer; area: AreaInfo | null; stale: boolean; onOpen: () => void }) {
  const name = area?.label ?? 'Polska';
  const titles = [...new Set(answer.cards.flatMap((c) => c.alert.title ?? []))].join(', ');
  const n = new Set(answer.cards.flatMap((c) => c.alert.areas)).size;
  return (
    <div className={`box line line--${answer.tone}`} role="status">
      <button type="button" id="pl-open" aria-expanded={false} onClick={onOpen}>
        <span className="flag flag--pl" aria-hidden="true" />
        {answer.cards.length ? (
          <span className="line__alert">
            <strong>{area ? `Alert RCB, ${name}` : n ? `Alert RCB w ${n} ${plural(n, 'powiecie', 'powiatach', 'powiatach')}` : 'Alert RCB'}</strong>
            <span>{titles}</span>
          </span>
        ) : (
          <>
            <strong>{name}</strong>
            <span className="line__note">
              <span className={`dot${stale || answer.tone === 'unknown' ? ' dot--warn' : ''}`} /> {answer.title}
            </span>
          </>
        )}
        <ChevronIcon />
      </button>
    </div>
  );
}

/** Ukraine folded: how many oblasts, and whether there is an alarm near Poland. */
export function UkraineLine({ data, states, brief, onOpen }: { data: UkraineData; states: PlaceState[]; brief: UaBrief; onOpen: () => void }) {
  const known = uaFreshness(data.file, data.now) === 'fresh' && !!data.file?.country;
  return (
    <div className="box line">
      <button type="button" id="ua-toggle" aria-expanded={false} onClick={onOpen}>
        <span className="flag flag--ua" aria-hidden="true" />
        <strong>Ukraina teraz</strong>
        <span className="line__note line__note--two">
          {known && <span>{states.length ? `alarm: ${states.length} ${plural(states.length, 'obwód', 'obwody', 'obwodów')}` : 'bez nowych alarmów'}</span>}
          <span className="line__near">
            <span className={`ua__mark ua__mark--${brief.level}`} aria-hidden="true" /> {brief.near ? `przy Polsce: ${brief.text}` : brief.text}
          </span>
        </span>
        <ChevronIcon />
      </button>
    </div>
  );
}
