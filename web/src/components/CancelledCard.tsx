import type { AreaCard } from '../model/alerts';
import { lastCancelledText, placeText, titleText } from '../model/brief';
import { cancelledAt } from '../model/wording';
import { AlertCard, type CardContext } from './AlertCard';
import { DoneIcon } from './Icons';

/** Cancelled RCB alerts of one title (`cancelledTogether`): one row, each place inside with its own hours. */
export function CancelledCard({ cards, ctx }: { cards: AreaCard[]; ctx: CardContext }) {
  const first = cards[0].alert;
  const all = { ...first, areas: [...new Set(cards.flatMap((c) => c.alert.areas))] };
  const sameText = cards.every((c) => c.alert.text === first.text);
  const end = (c: AreaCard) => cancelledAt(c.alert)?.at ?? '';
  return (
    <article className="card card--rcb is-inactive" aria-label={titleText(first)}>
      <details>
        <summary className="card__head">
          <DoneIcon />
          <span className="card__lines">
            <strong className="card__title">{titleText(first)}</strong>
            <span className="card__line">{placeText(all, ctx.nameOf, true)}</span>
            <span className="card__line">{lastCancelledText(cards.map((c) => c.alert), ctx.healthNow)}</span>
          </span>
        </summary>
        <div className="card__body">
          {sameText && <p className="card__text">{first.text}</p>}
          <div className="card__group card__group--flat">
            {[...cards]
              .sort((x, y) => end(y).localeCompare(end(x)))
              .map((c) => (
                <AlertCard key={c.alert.key} card={c} ctx={ctx} heading={placeText(c.alert, ctx.nameOf)} part ownText={!sameText} />
              ))}
          </div>
        </div>
      </details>
    </article>
  );
}
