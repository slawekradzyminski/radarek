import type { AreaCard } from '../model/alerts';
import { placeText, relativeTime, titleText } from '../model/brief';
import { plural } from '../model/format';
import { hazardRows, timeline, type HazardRow } from '../model/hazards';
import { hasProblem, sourceHealthText, stateLabel } from '../model/wording';
import { AlertCard, DelayNote, type CardContext } from './AlertCard';

const countiesText = (codes: string[]) => `${codes.length} ${plural(codes.length, 'powiat', 'powiaty', 'powiatów')}`;
const union = (cards: AreaCard[]) => [...new Set(cards.flatMap((c) => c.alert.areas))];

/**
 * One hazard (`hazardGroups`): its whole area, the words of RCB if it warns of
 * it, a line for each issuer, degree and end, and inside every warning as it
 * was published.
 */
export function HazardCard({ cards, ctx }: { cards: AreaCard[]; ctx: CardContext }) {
  const now = ctx.healthNow;
  const county = ctx.countySelected;
  const isRcb = (c: AreaCard) => ctx.sourceOf(c.alert.source).category === 'rcb';
  const issuer = (source: string) => ctx.sourceOf(source).name.split(' · ')[0].replace('-PIB', '');
  const first = cards[0].alert;
  const title = titleText(first);
  const rcb = cards.filter(isRcb);
  const texts = [...new Set(rcb.map((c) => c.alert.text))];
  const rows = hazardRows(cards, isRcb);
  const bars = timeline(rows, cards, now);
  const name = (r: Pick<HazardRow, 'source' | 'level'>) => `${issuer(r.source)}${Number(r.level) > 0 ? `, stopień ${r.level}` : ''}`;
  const urgent = rcb.length > 0;

  // The list says in one line what the answer shows at once.
  const ends = rows.map((r) => r.end);
  const last = ends.every((e) => e !== null) ? ends.reduce((x, y) => (Date.parse(y) > Date.parse(x) ? y : x)) : null;
  const levels = [...new Set(rows.map((r) => Number(r.level) || 0))].filter((n) => n > 0);
  const degree = levels.length ? ` · ${levels.length > 1 ? 'najwyższy ' : ''}stopień ${Math.max(...levels)}` : '';
  const brief = `${last ? `${bars ? 'Najdłużej do' : 'Do'} ${relativeTime(last, now)}` : 'Wydawca nie podał końca'}${degree}`;

  const failing = [...new Set(cards.map((c) => c.alert.source))].flatMap((id) => ctx.snap.sources.find((x) => x.id === id && hasProblem(x)) ?? []);

  return (
    <article className={`card card--hazard card--${urgent ? 'rcb card--urgent card--shared' : ctx.sourceOf(first.source).category}`} aria-label={title}>
      <details open={urgent || county}>
        <summary className="card__head">
          {!urgent && <span className="card__swatch" />}
          <span className="card__lines">
            <span className="state visually-hidden">{stateLabel(first)}</span>
            <strong className="card__title">{title}</strong>
            {!county && <span className="card__line">{placeText({ ...first, areas: union(cards) }, ctx.nameOf, true)}</span>}
            {!urgent && <span className="card__line">{brief}</span>}
          </span>
        </summary>
        <div className="card__body">
          {texts.map((text) => (
            <div key={text} className="card__text">
              {/* Whose words they are, and for how much of the area above. */}
              <span className="hazard__from">
                Alert RCB{!county && `, ${countiesText(union(rcb.filter((c) => c.alert.text === text)))}`}
              </span>
              {text}
            </div>
          ))}
          <div className="hazard__times">
            <ul>
              {rows.map((r, i) => (
                <li key={r.key}>
                  <span>
                    {name(r)}
                    {!county && ` · ${countiesText(r.areas)}`}
                  </span>
                  <span>{r.end ? `do ${relativeTime(r.end, now).replace('dziś, ', '')}` : 'koniec niepodany'}</span>
                  {bars && (
                    <span className="hazard__track" aria-hidden="true">
                      <span className={`hazard__bar hazard__bar--${ctx.sourceOf(r.source).category}${bars.widths[i] === null ? ' hazard__bar--open' : ''}`} style={{ width: `${bars.widths[i] ?? 100}%` }} />
                    </span>
                  )}
                </li>
              ))}
            </ul>
            {bars && (
              <p className="hazard__axis" aria-hidden="true">
                <span>teraz</span>
                <span>{relativeTime(bars.until, now).replace('jutra', 'jutro')}</span>
              </p>
            )}
          </div>
          {urgent && <DelayNote />}
          {failing.map((h) => (
            <p key={h.id} className="card__health card__health--warn">{sourceHealthText(h, ctx.sourceOf(h.id), now)}. To ostatni poprawny stan.</p>
          ))}
          <details className="card__more hazard__all" open={county}>
            <summary>
              {county ? 'Treść i źródła' : 'Powiaty, treść i źródła'} ({cards.length})
            </summary>
            <div className="card__group card__group--flat">
              {cards.map((c) => (
                <AlertCard key={c.alert.key} card={c} ctx={ctx} heading={[issuer(c.alert.source), ...(county ? [] : [placeText(c.alert, ctx.nameOf)])].join(' · ')} part ownText={!isRcb(c) || texts.length > 1} />
              ))}
            </div>
          </details>
        </div>
      </details>
    </article>
  );
}
