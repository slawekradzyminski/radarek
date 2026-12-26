import type { AreaCard } from '../model/alerts';
import { placeText, titleText } from '../model/brief';
import { hasProblem, sourceHealthText, stateLabel } from '../model/wording';
import { AlertCard, DelayNote, type CardContext } from './AlertCard';

/**
 * RCB alerts of the same words in force in different places (`sameMessage`):
 * the text once, then each place with its own hours, link and changes.
 */
export function SharedCard({ cards, ctx }: { cards: AreaCard[]; ctx: CardContext }) {
  const first = cards[0].alert;
  const src = ctx.sourceOf(first.source);
  const health = ctx.snap.sources.find((x) => x.id === first.source);
  const all = { ...first, areas: [...new Set(cards.flatMap((c) => c.alert.areas))] };
  const start = (c: AreaCard) => c.alert.valid_from ?? c.alert.issued_at;
  return (
    <article className="card card--rcb card--urgent card--shared" aria-label={titleText(first)}>
      <details open>
        <summary className="card__head">
          <span className="card__lines">
            <span className="state visually-hidden">{stateLabel(first)}</span>
            <strong className="card__title">{titleText(first)}</strong>
            <span className="card__line">{placeText(all, ctx.nameOf, true)}</span>
          </span>
        </summary>
        <div className="card__body">
          <p className="card__text">{first.text}</p>
          <div className="card__group">
            {[...cards]
              .sort((x, y) => start(x).localeCompare(start(y)))
              .map((c) => (
                <AlertCard key={c.alert.key} card={c} ctx={ctx} heading={placeText(c.alert, ctx.nameOf)} part />
              ))}
          </div>
          <DelayNote />
          {health && hasProblem(health) && <p className="card__health card__health--warn">{sourceHealthText(health, src, ctx.healthNow)}. To ostatni poprawny stan.</p>}
        </div>
      </details>
    </article>
  );
}
