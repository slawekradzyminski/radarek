import { useEffect, useState } from 'react';
import { alertsWord } from '../model/format';
import { searchAreas } from '../model/search';
import type { AreaInfo } from '../types';
import { SearchIcon } from './Icons';

interface Props {
  areas: AreaInfo[];
  /** The selected area's name, shown in the field. */
  selectedLabel: string;
  counts: (code: string) => number;
  phone: boolean;
  onChoose: (code: string) => void;
  onFocus: () => void;
}

/** Combobox over county, city and commune names (ARIA 1.2 pattern). */
export function Search({ areas, selectedLabel, counts, phone, onChoose, onFocus }: Props) {
  // null: the field shows the selection; text: the person is typing.
  const [typed, setTyped] = useState<string | null>(null);
  const [active, setActive] = useState(-1);
  const [open, setOpen] = useState(false);
  // A selection made elsewhere (the map, "back to Poland") replaces what was typed.
  useEffect(() => setTyped(null), [selectedLabel]);
  const value = typed ?? selectedLabel;
  const results = open ? searchAreas(areas, value) : [];

  const close = () => {
    setOpen(false);
    setActive(-1);
  };
  const choose = (a: AreaInfo, input?: HTMLInputElement | null) => {
    setTyped(null);
    close();
    input?.blur();
    onChoose(a.teryt);
  };

  return (
    <div className="search" role="search">
      <label className="search__field">
        <SearchIcon />
        <span className="visually-hidden">Szukaj powiatu, miasta lub gminy</span>
        <input
          id="search"
          type="search"
          autoComplete="off"
          spellCheck={false}
          placeholder={phone ? 'Szukaj miasta, gminy, powiatu' : 'Szukaj miasta, gminy lub powiatu, np. Tarnów'}
          role="combobox"
          aria-expanded={open}
          aria-controls="search-results"
          aria-autocomplete="list"
          aria-activedescendant={open && active >= 0 && results[active] ? `opt-${active}` : undefined}
          value={value}
          onChange={(e) => {
            const v = e.target.value;
            setTyped(v);
            const long = v.trim().length >= 2;
            setOpen(long);
            setActive(long && searchAreas(areas, v).length ? 0 : -1);
          }}
          onKeyDown={(e) => {
            if (!open) return;
            if (e.key === 'ArrowDown' && results.length) {
              setActive((active + 1) % results.length);
              e.preventDefault();
            } else if (e.key === 'ArrowUp' && results.length) {
              setActive((active - 1 + results.length) % results.length);
              e.preventDefault();
            } else if (e.key === 'Enter' && active >= 0 && results[active]) {
              choose(results[active], e.currentTarget);
              e.preventDefault();
            } else if (e.key === 'Escape') close();
          }}
          onBlur={() => setTimeout(close, 100)}
          onFocus={onFocus}
        />
      </label>
      <ul id="search-results" className="search__results" role="listbox" aria-label="Wyniki wyszukiwania" hidden={!open}>
        {open && !results.length && (
          <li className="r-empty" role="option" aria-disabled="true" aria-selected={false}>
            Nie znaleziono powiatu, miasta ani gminy
          </li>
        )}
        {results.map((a, i) => {
          const n = counts(a.teryt);
          return (
            <li
              key={`${a.teryt}-${a.label}`}
              id={`opt-${i}`}
              role="option"
              data-i={i}
              aria-selected={i === active}
              onMouseDown={(e) => {
                e.preventDefault();
                choose(a, document.getElementById('search') as HTMLInputElement);
              }}
            >
              <span>
                <span className="r-name">{a.label}</span>
                <br />
                <span className="r-kind">
                  {a.kind === 'commune' ? `gmina · ${a.within}` : `${a.kind === 'city' ? 'miasto na prawach powiatu' : 'powiat'} · ${a.teryt}`}
                </span>
              </span>
              {n > 0 && <span className="r-count">{`${n} ${alertsWord(n)}`}</span>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
