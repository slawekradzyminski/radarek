import type { AreaCard } from '../model/alerts';
import { AlertCard, type CardContext } from './AlertCard';

/** Announced siren exercises: apart from alerts, so a test is never taken for an alarm. */
export function ExerciseSection({ cards, ctx }: { cards: AreaCard[]; ctx: CardContext }) {
  if (!cards.length) return null;
  const ahead = cards.filter((c) => c.alert.state === 'active' || c.alert.state === 'upcoming');
  const past = cards.filter((c) => !ahead.includes(c));
  const list = (some: AreaCard[]) => some.map((c) => <AlertCard key={c.alert.key} card={c} ctx={ctx} />);
  return (
    <section className="regional" id="exercises" aria-label="Treningi syren">
      <h3 className="regional__title">Treningi syren · {ahead.length}</h3>
      <p className="regional__note">Zapowiedziane ćwiczenia, nie alarm. Nie liczymy ich do alertów i nie zaznaczamy na mapie.</p>
      {list(ahead)}
      {past.length > 0 && (
        <details className="card__more">
          <summary>Zakończone treningi · {past.length}</summary>
          {list(past)}
        </details>
      )}
    </section>
  );
}
