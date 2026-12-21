import type { AreaCard } from '../model/alerts';
import { basinOf, inVoivodeships, timeText } from '../model/brief';
import { plural } from '../model/format';
import { stateLabel } from '../model/wording';
import { AlertCard, type CardContext } from './AlertCard';

interface Group {
  key: string;
  title: string;
  cards: AreaCard[];
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Warnings of one name and state together: ten droughts are one line, not ten cards. */
export function groups(cards: AreaCard[]): Group[] {
  const out = new Map<string, Group>();
  for (const c of cards) {
    const title = c.alert.title ?? 'Ostrzeżenie hydrologiczne';
    const key = `${title}/${c.alert.state}/${c.alert.level}`;
    const g = out.get(key) ?? { key, title, cards: [] };
    g.cards.push(c);
    out.set(key, g);
  }
  return [...out.values()];
}

function GroupCard({ group, ctx, open }: { group: Group; ctx: CardContext; open: boolean }) {
  const { cards, title } = group;
  const first = cards[0].alert;
  const voivodeships = new Set(cards.flatMap((c) => c.alert.areas)).size;
  const times = new Set(cards.map((c) => timeText(c.alert, ctx.sourceOf(c.alert.source), ctx.healthNow)));
  const name = (c: AreaCard) => basinOf(c.alert, ctx.nameOf) ?? c.alert.event;
  const sorted = [...cards].sort((x, y) => name(x).localeCompare(name(y), 'pl'));
  return (
    <div className="card card--hydro" role="group" aria-label={title}>
      <details open={open}>
        <summary className="card__head">
          <span className="card__swatch" />
          <span className="card__lines">
            {first.state !== 'active' && <span className="state">{stateLabel(first)}</span>}
            <strong className="card__title">{title}</strong>
            <span className="card__line">
              {cards.length} {plural(cards.length, 'ostrzeżenie', 'ostrzeżenia', 'ostrzeżeń')} {inVoivodeships(voivodeships)}
            </span>
            <span className="card__line">{times.size === 1 ? [...times][0] : 'Różne terminy'}</span>
          </span>
        </summary>
        <div className="card__group">
          {sorted.map((c) => (
            <AlertCard key={c.alert.key} card={c} ctx={ctx} heading={name(c)} />
          ))}
        </div>
      </details>
    </div>
  );
}

/**
 * Warnings issued per voivodeship and river basin (IMGW hydro): below the
 * county's own alerts, those of one name folded into a group.
 */
export function RegionalSection({
  cards,
  county,
  voivodeship,
  open,
  ctx,
}: {
  cards: AreaCard[];
  county: string | null;
  voivodeship: string | null;
  /** Only this kind is shown, so its groups are the list the person asked for. */
  open: boolean;
  ctx: CardContext;
}) {
  if (!cards.length) return null;
  return (
    <section className="regional" id="regional" aria-label="Ostrzeżenia hydrologiczne dla województw">
      <h3 className="regional__title">
        {!county ? `Rzeki · ${cards.length}` : `${voivodeship ? cap(voivodeship) : 'Województwo'} · rzeki`}
      </h3>
      {groups(cards).map((g) =>
        g.cards.length > 1 ? (
          <GroupCard key={g.key} group={g} ctx={ctx} open={open} />
        ) : (
          <AlertCard key={g.cards[0].alert.key} card={g.cards[0]} ctx={ctx} />
        ),
      )}
      <details className="regional__note">
        <summary>Dotyczy zlewni rzek, nie powiatów</summary>
        IMGW-PIB wydaje te ostrzeżenia dla zlewni. Radarek nie ma jeszcze ich granic, więc nie wie, czy ostrzeżenie obejmuje{' '}
        {county ? 'ten powiat' : 'dany powiat'}. Sprawdź opis zlewni. Na mapie zaznaczone jest całe województwo.
      </details>
    </section>
  );
}
