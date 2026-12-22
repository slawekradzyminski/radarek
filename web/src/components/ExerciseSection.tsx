import type { AreaCard } from '../model/alerts';
import { AlertCard, type CardContext } from './AlertCard';

/** Announced siren exercises: apart from alerts, so a test is never taken for an alarm. */
export function ExerciseSection({ cards, ctx }: { cards: AreaCard[]; ctx: CardContext }) {
  if (!cards.length) return null;
  return (
    <section className="regional" id="exercises" aria-label="Treningi syren">
      <h3 className="regional__title">Treningi syren · {cards.length}</h3>
      <p className="regional__note">Zapowiedziane ćwiczenia, nie alarm. Nie liczymy ich do alertów i nie zaznaczamy na mapie.</p>
      {cards.map((c) => (
        <AlertCard key={c.alert.key} card={c} ctx={ctx} />
      ))}
    </section>
  );
}
