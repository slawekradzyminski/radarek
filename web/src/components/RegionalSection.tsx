import type { AreaCard } from '../model/alerts';
import { AlertCard, type CardContext } from './AlertCard';

interface Group {
  key: string;
  title: string;
  cards: AreaCard[];
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Country view: one group per set of voivodeships a warning names. */
function groups(cards: AreaCard[], nameOf: (code: string) => string): Group[] {
  const out = new Map<string, Group>();
  for (const c of cards) {
    const codes = [...c.alert.areas].sort();
    const key = codes.join(',') || '-';
    const names = codes.map((x) => nameOf(x).replace(/^województwo /, ''));
    const title = !codes.length
      ? 'Bez przypisanego województwa'
      : codes.length === 1
        ? cap(nameOf(codes[0]))
        : `Województwa ${names.slice(0, -1).join(', ')} i ${names.at(-1)}`;
    const g = out.get(key) ?? { key, title, cards: [] };
    g.cards.push(c);
    out.set(key, g);
  }
  return [...out.values()].sort((a, b) => a.title.localeCompare(b.title, 'pl'));
}

/**
 * Warnings issued per voivodeship and river basin (IMGW hydro): below the
 * county's own alerts, or for the whole country grouped by voivodeship.
 */
export function RegionalSection({
  cards,
  county,
  voivodeship,
  ctx,
}: {
  cards: AreaCard[];
  county: string | null;
  voivodeship: string | null;
  ctx: CardContext;
}) {
  if (!cards.length) return null;
  const note = (
    <p className="regional__note">
      IMGW-PIB wydaje je dla zlewni rzek, nie dla powiatów. Radarek nie ma jeszcze granic zlewni, więc nie wie, czy ostrzeżenie
      obejmuje {county ? 'ten powiat' : 'dany powiat'}. Sprawdź opis zlewni. Na mapie zaznaczone jest całe województwo.
    </p>
  );
  if (county) {
    return (
      <section className="regional" id="regional" aria-label="Ostrzeżenia hydrologiczne dla województw">
        <h3 className="regional__title">{voivodeship ? cap(voivodeship) : 'Województwo'} · ostrzeżenia hydrologiczne</h3>
        {note}
        {cards.map((c) => (
          <AlertCard key={c.alert.key} card={c} ctx={ctx} />
        ))}
      </section>
    );
  }
  return (
    <section className="regional" id="regional" aria-label="Ostrzeżenia hydrologiczne dla województw">
      <h3 className="regional__title">Ostrzeżenia hydrologiczne · {cards.length}</h3>
      {note}
      {groups(cards, ctx.nameOf).map((g) => (
        <div className="regional__group" key={g.key} role="group" aria-label={g.title}>
          <h4 className="regional__group-title">
            {g.title} <span className="regional__count">{g.cards.length}</span>
          </h4>
          {g.cards.map((c) => (
            <AlertCard key={c.alert.key} card={c} ctx={ctx} />
          ))}
        </div>
      ))}
    </section>
  );
}
