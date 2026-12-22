import type { AreaCard } from '../model/alerts';
import { basinOf, inVoivodeships, timeText } from '../model/brief';
import { plural } from '../model/format';
import { isDrought, meaningOf } from '../model/hydro';
import { stateLabel } from '../model/wording';
import { AlertCard, type CardContext } from './AlertCard';

interface Group {
  key: string;
  title: string;
  cards: AreaCard[];
}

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
    <div className={`card card--hydro${isDrought(first) ? ' card--drought' : ''}`} role="group" aria-label={title}>
      <details open={open}>
        <summary className="card__head">
          <span className="card__swatch" />
          <span className="card__lines">
            {first.state !== 'active' && <span className="state">{stateLabel(first)}</span>}
            <strong className="card__title">{title}</strong>
            {meaningOf(first) && <span className="card__line card__meaning">{meaningOf(first)}</span>}
            <span className="card__line">
              {cards.length} {plural(cards.length, 'ostrzeżenie', 'ostrzeżenia', 'ostrzeżeń')} {inVoivodeships(voivodeships)}
            </span>
            <span className="card__line">{times.size === 1 ? [...times][0] : 'Różne terminy'}</span>
          </span>
        </summary>
        <div className="card__group">
          {sorted.map((c) => (
            <AlertCard key={c.alert.key} card={c} ctx={ctx} heading={name(c)} open={open} />
          ))}
        </div>
      </details>
    </div>
  );
}

const Groups = ({ cards, ctx, open = false }: { cards: AreaCard[]; ctx: CardContext; open?: boolean }) =>
  groups(cards).map((g) => (g.cards.length > 1 ? <GroupCard key={g.key} group={g} ctx={ctx} open={open} /> : <AlertCard key={g.cards[0].alert.key} card={g.cards[0]} ctx={ctx} open={open} />));

interface Props {
  cards: AreaCard[];
  county: boolean;
  current: boolean;
  ctx: CardContext;
  /** Whether a warning concerns the selected county; null: its areas are not known. */
  reach: (card: AreaCard) => boolean | null;
  /** The shapes are still being read: say nothing about counties yet. */
  loading: boolean;
}

/** Warnings issued per voivodeship and river basin (IMGW hydro), those of one name folded into a group. */
export function RegionalSection({ cards, county, current, ctx, reach, loading }: Props) {
  if (!cards.length) {
    return <p className="fold__empty">{current ? `IMGW nie ogłasza teraz ostrzeżeń hydrologicznych${county ? ' w tym województwie' : ''}.` : 'Nie mamy aktualnego odczytu ostrzeżeń hydrologicznych.'}</p>;
  }
  const known = cards.map((c) => [c, reach(c)] as const);
  const elsewhere = county ? known.filter(([, r]) => r === false).map(([c]) => c) : [];
  const unplaced = known.some(([, r]) => r === null) && !loading;
  const placed = known.some(([, r]) => r !== null);
  const here = cards.filter((c) => !elsewhere.includes(c));
  // Known to concern the county: read it at once, like its other alerts.
  const certain = county && known.every(([, r]) => r !== null);
  return (
    <section id="regional" aria-label="Ostrzeżenia hydrologiczne dla województw">
      {here.length > 0 ? <Groups key={String(certain)} cards={here} ctx={ctx} open={certain} /> : <p className="fold__empty">Żadne z ostrzeżeń hydrologicznych w województwie nie obejmuje tego powiatu.</p>}
      {elsewhere.length > 0 && (
        <details className="card__more regional__elsewhere">
          <summary>W województwie, poza tym powiatem · {elsewhere.length}</summary>
          <Groups cards={elsewhere} ctx={ctx} />
        </details>
      )}
      {placed && (
        <details className="regional__note">
          <summary>Dotyczy rzek i zlewni, nie całych powiatów</summary>
          IMGW-PIB wydaje te ostrzeżenia dla odcinków rzek i zlewni. Obszary i ich powiaty bierzemy z mapy IMGW-PIB, a granice upraszczamy, więc przy ich krawędzi mapa jest przybliżona. Ostrzeżenie może obejmować tylko
          część powiatu.
        </details>
      )}
      {unplaced && (
        <details className="regional__note">
          <summary>{placed ? 'Nie każdy obszar znamy' : 'Dotyczy zlewni rzek, nie powiatów'}</summary>
          IMGW-PIB wydaje te ostrzeżenia dla zlewni. {placed ? 'Dla części z nich' : 'Dla tych ostrzeżeń'} Radarek nie ma granic, więc nie wie, czy ostrzeżenie obejmuje{' '}
          {county ? 'ten powiat' : 'dany powiat'}. Sprawdź opis zlewni. Na mapie zaznaczone jest wtedy całe województwo.
        </details>
      )}
    </section>
  );
}
