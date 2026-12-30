import type { Answer } from '../model/answer';
import { plural } from '../model/format';
import { uaFreshness, type PlaceState, type UaBrief } from '../model/ukraine';
import type { UkraineData } from '../hooks/useUkraine';
import type { AreaInfo } from '../types';
import { ChevronIcon } from './Icons';

/** What is in force in Poland, or in the picked county, in a few words. */
function polandNow(answer: Answer, area: AreaInfo | null) {
  const n = new Set(answer.cards.flatMap((c) => c.alert.areas)).size;
  return {
    name: area?.label ?? 'Polska',
    titles: [...new Set(answer.cards.flatMap((c) => c.alert.title ?? []))].join(', '),
    alert: !area && n ? `Alert RCB w ${n} ${plural(n, 'powiecie', 'powiatach', 'powiatach')}` : 'Alert RCB',
  };
}

/** The number of oblasts under an alarm; null when we do not know it now. */
function oblastsNow(data: UkraineData, states: PlaceState[]): string | null {
  if (uaFreshness(data.file, data.now) !== 'fresh' || !data.file?.country) return null;
  return states.length ? `alarm: ${states.length} ${plural(states.length, 'obwód', 'obwody', 'obwodów')}` : 'bez nowych alarmów';
}

const nearNow = (brief: UaBrief) => (brief.near ? `przy Polsce: ${brief.text}` : brief.text);

interface PolandProps {
  answer: Answer;
  area: AreaInfo | null;
  /** Some source was not read lately. */
  stale: boolean;
}
interface UkraineProps {
  data: UkraineData;
  states: PlaceState[];
  brief: UaBrief;
}

/** A phone: one switch in one place, instead of a button to open and another to go back. Both countries stay in sight. */
export function CountrySwitch({ answer, area, stale, data, states, brief, ukraine, onPick }: PolandProps & UkraineProps & { ukraine: boolean; onPick: (ukraine: boolean) => void }) {
  const { name, titles, alert } = polandNow(answer, area);
  const oblasts = oblastsNow(data, states);
  return (
    <div className="switch" role="group" aria-label="Kraj na mapie">
      <button type="button" id="pl-open" className={`switch__side switch__side--${answer.tone}`} aria-pressed={!ukraine} onClick={() => onPick(false)}>
        <span className="switch__name">
          <span className="flag flag--pl" aria-hidden="true" />
          <strong>{name}</strong>
        </span>
        {answer.cards.length ? (
          <>
            <span>{alert}</span>
            <span className="switch__cut">{titles}</span>
          </>
        ) : (
          <span>
            <span className={`dot${stale || answer.tone === 'unknown' ? ' dot--warn' : ''}`} /> {answer.title}
          </span>
        )}
      </button>
      <button type="button" id="ua-toggle" className="switch__side" aria-pressed={ukraine} onClick={() => onPick(true)}>
        <span className="switch__name">
          <span className="flag flag--ua" aria-hidden="true" />
          <strong>Ukraina</strong>
        </span>
        {oblasts && <span>{oblasts}</span>}
        <span className="switch__near">
          <span className={`ua__mark ua__mark--${brief.level}`} aria-hidden="true" /> {nearNow(brief)}
        </span>
      </button>
    </div>
  );
}

/** Poland folded, while Ukraine is open: what is in force here stays in sight. */
export function PolandLine({ answer, area, stale, onOpen }: PolandProps & { onOpen: () => void }) {
  const { name, titles, alert } = polandNow(answer, area);
  return (
    <div className={`box line line--${answer.tone}`} role="status">
      <button type="button" id="pl-open" aria-expanded={false} onClick={onOpen}>
        <span className="flag flag--pl" aria-hidden="true" />
        {answer.cards.length ? (
          <span className="line__alert">
            <strong>{area ? `${alert}, ${name}` : alert}</strong>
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
export function UkraineLine({ data, states, brief, onOpen }: UkraineProps & { onOpen: () => void }) {
  const oblasts = oblastsNow(data, states);
  return (
    <div className="box line">
      <button type="button" id="ua-toggle" aria-expanded={false} onClick={onOpen}>
        <span className="flag flag--ua" aria-hidden="true" />
        <strong>Ukraina teraz</strong>
        <span className="line__note line__note--two">
          {oblasts && <span>{oblasts}</span>}
          <span className="line__near">
            <span className={`ua__mark ua__mark--${brief.level}`} aria-hidden="true" /> {nearNow(brief)}
          </span>
        </span>
        <ChevronIcon />
      </button>
    </div>
  );
}
