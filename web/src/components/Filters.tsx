import { COLORS } from '../app/config';
import { CATEGORY_LABEL, KNOWN_CATEGORIES, alertsWord } from '../logic';
import type { Snapshot, Source } from '../types';

interface Props {
  snap: Snapshot;
  sourceOf: (id: string) => Source;
  available: Set<string>;
  categories: Set<string>;
  onChange: (next: Set<string>, picked: string) => void;
}

/** Next filter after a click: from "all" → only this kind; the last one off → all again. */
export function toggleCategory(categories: Set<string>, available: Set<string>, cat: string): Set<string> {
  if (categories.has(cat) && categories.size === 1) return new Set(available);
  if (categories.size === available.size) return new Set([cat]);
  const next = new Set(categories);
  if (next.has(cat)) next.delete(cat);
  else next.add(cat);
  return next;
}

export function Filters({ snap, sourceOf, available, categories, onChange }: Props) {
  const all = categories.size === available.size;
  return (
    <div className="filters" role="group" aria-label="Rodzaj ostrzeżenia" id="filters">
      <span className="visually-hidden">Rodzaj ostrzeżenia:</span>
      {KNOWN_CATEGORIES.map((cat) => {
        if (!available.has(cat)) {
          return (
            <button key={cat} type="button" className="chip" data-cat={cat} disabled title="To źródło nie jest jeszcze podłączone">
              {CATEGORY_LABEL[cat]} · niepodłączone
            </button>
          );
        }
        const n = snap.alerts.filter((a) => a.state === 'active' && sourceOf(a.source).category === cat).length;
        const on = !all && categories.has(cat);
        return (
          <button
            key={cat}
            type="button"
            className="chip"
            data-cat={cat}
            aria-pressed={on}
            aria-label={`${CATEGORY_LABEL[cat]}: ${n} ${alertsWord(n)}${on ? ', filtr włączony' : ''}`}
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
