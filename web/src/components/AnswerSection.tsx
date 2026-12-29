import type { Link } from '../app/reading';
import { sameMessage, type Answer } from '../model/answer';
import type { AreaInfo } from '../types';
import { AlertCard, type CardContext } from './AlertCard';
import { HealthLine } from './Health';
import { SharedCard } from './SharedCard';
import { CloseIcon, LinkIcon, StarIcon } from './Icons';

interface Props {
  answer: Answer;
  area: AreaInfo | null;
  /** The alerts in numbers, for screen readers. */
  summary: string;
  ctx: CardContext;
  following: boolean;
  link: Link;
  /** The county this browser opens with. */
  home: { code: string; label: string } | null;
  /** Null in the demo. */
  onToggleHome: (() => void) | null;
  onHome: (code: string) => void;
  onClear: () => void;
  onCopyLink: () => void;
  onShowUnplaced: () => void;
  unplaced: number;
}

export function PlaceRow({ area, title, home, onToggleHome, onHome, onClear, onCopyLink }: Pick<Props, 'area' | 'home' | 'onToggleHome' | 'onHome' | 'onClear' | 'onCopyLink'> & { title: string }) {
  if (!area) {
    return (
      <div className="place">
        <span className="flag flag--pl" aria-hidden="true" />
        <h1 tabIndex={-1}>{title}</h1>
        {home && (
          <button className="btn" id="go-home" type="button" onClick={() => onHome(home.code)}>
            <StarIcon filled />
            {home.label}
          </button>
        )}
      </div>
    );
  }
  const isHome = home?.code === area.teryt;
  return (
    <div className="place">
      <h1 tabIndex={-1}>{area.label}</h1>
      {onToggleHome && (
        <button
          className="btn btn--icon"
          id="toggle-home"
          type="button"
          aria-pressed={isHome}
          aria-label="Otwieraj Radarek na tym powiecie"
          title={isHome ? 'Radarek otwiera się na tym powiecie' : 'Zapamiętaj ten powiat w tej przeglądarce'}
          onClick={onToggleHome}
        >
          <StarIcon filled={isHome} />
        </button>
      )}
      <button className="btn btn--icon" id="copy-link" type="button" aria-label={`Kopiuj link do: ${area.label}`} title="Kopiuj link" onClick={onCopyLink}>
        <LinkIcon />
      </button>
      <button className="btn btn--icon" id="clear" type="button" aria-label="Wróć do całej Polski" title="Cała Polska" onClick={onClear}>
        <CloseIcon />
      </button>
    </div>
  );
}

/** The answer before anything else: is there an alert here, and what to expect. */
export function AnswerSection({ answer, summary, ctx, following, link, onShowUnplaced, unplaced, ...place }: Props) {
  return (
    <section className={`answer answer--${answer.tone}`} id="answer" aria-label="Najważniejsze teraz">
      <PlaceRow {...place} title="Teraz w Polsce" />
      <p className="panel__summary visually-hidden" role="status">
        {summary}
      </p>
      {(ctx.countySelected ? answer.cards.map((c) => [c]) : sameMessage(answer.cards)).map((same) =>
        same.length > 1 ? <SharedCard key={same[0].alert.key} cards={same} ctx={ctx} /> : <AlertCard key={same[0].alert.key} card={same[0]} ctx={ctx} />,
      )}
      {answer.title && <h2 className="answer__title">{answer.title}</h2>}
      {answer.text && <p className="answer__text">{answer.text}</p>}
      {place.area && unplaced > 0 && (
        <button className="btn" type="button" id="unplaced" onClick={onShowUnplaced}>
          Przeczytaj alert bez rozpoznanego obszaru
        </button>
      )}
      {answer.tone === 'unknown' && (
        <a className="answer__link" href="https://www.gov.pl/web/rcb/komunikaty" target="_blank" rel="noopener">
          Komunikaty RCB ↗
        </a>
      )}
      <p id="health" className="health">
        <HealthLine snap={ctx.snap} sourceOf={ctx.sourceOf} following={following} now={ctx.healthNow} link={link} />
      </p>
    </section>
  );
}
