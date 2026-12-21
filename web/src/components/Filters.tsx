import { COLORS } from '../app/config';
import { CATEGORY_LABEL, KNOWN_CATEGORIES } from '../model/categories';
import { airWord, alertsWord } from '../model/format';
import type { Snapshot, Source } from '../types';

interface Props {
  snap: Snapshot;
  sourceOf: (id: string) => Source;
  available: Set<string>;
  categories: Set<string>;
  onChange: (next: Set<string>, picked: string) => void;
}

/** Next filter after a click: only this kind; a click on the active one → all again. */
export function toggleCategory(categories: Set<string>, available: Set<string>, cat: string): Set<string> {
  const active = categories.has(cat) && categories.size === 1 && available.size > 1;
  return active ? new Set(available) : new Set([cat]);
}

export function Filters({ snap, sourceOf, available, categories, onChange }: Props) {
  const all = categories.size === available.size;
  return (
    <div className="filters" role="group" aria-label="Rodzaj ostrzeżenia" id="filters">
      <span className="visually-hidden">Rodzaj ostrzeżenia:</span>
      {/* Connected kinds first: on a phone the row scrolls and its end is cut off. */}
      {[...KNOWN_CATEGORIES].sort((a, b) => Number(available.has(b)) - Number(available.has(a))).map((cat) => {
        if (!available.has(cat)) {
          return (
            <button key={cat} type="button" className="chip" data-cat={cat} disabled title="To źródło nie jest jeszcze podłączone">
              {CATEGORY_LABEL[cat]} · niepodłączone
            </button>
          );
        }
        const n = snap.alerts.filter((a) => a.state === 'active' && !a.exercise && sourceOf(a.source).category === cat).length;
        const on = !all && categories.has(cat);
        return (
          <button
            key={cat}
            type="button"
            className="chip"
            data-cat={cat}
            aria-pressed={on}
            aria-label={`${CATEGORY_LABEL[cat]}: ${n} ${cat === 'air' ? airWord(n) : alertsWord(n)}${on ? ', filtr włączony' : ''}`}
            onClick={() => onChange(toggleCategory(categories, available, cat), cat)}
          >
            <span className="chip__swatch" style={{ background: COLORS[cat].fill }} />
            {CATEGORY_LABEL[cat]} <span className="chip__count">{n}</span>
          </button>
        );
      })}
    </div>
  );
}
