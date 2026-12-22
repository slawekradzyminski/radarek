import { useEffect, useRef, useState } from 'react';
import { FETCH_TIMEOUT_MS } from '../app/config';
import { readJson } from '../hooks/useLiveData';
import { fill, suggest, type AddressIndex, type AddressShard, type Suggestion } from '../model/suggest';
import { SearchIcon } from './Icons';

/** Read once; a failed read is tried again by the next letter. */
const files = new Map<string, Promise<unknown>>();
function file<T>(name: string): Promise<T> {
  let read = files.get(name);
  if (!read) {
    read = readJson(`/adresy/${name}.json`, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    files.set(name, read);
    read.catch(() => files.delete(name));
  }
  return read as Promise<T>;
}
/** A letter typed quickly after another needs no list of its own. */
const PAUSE_MS = 80;

interface Props {
  value: string;
  onType: (text: string) => void;
  /** `ready`: a whole address, nothing more to type. */
  onPick: (s: Suggestion, text: string, ready: boolean) => void;
}

/** Combobox with a list (ARIA 1.2). Without the names it is a plain field: the search does not need them. */
export function AddressField({ value, onType, onPick }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [list, setList] = useState<Suggestion[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const turn = useRef(0);
  const timer = useRef(0);
  const caret = useRef<number | null>(null);
  useEffect(() => () => clearTimeout(timer.current), []);

  // After a pick the caret stands where the number goes.
  useEffect(() => {
    if (caret.current === null) return;
    input.current!.focus();
    input.current!.setSelectionRange(caret.current, caret.current);
    caret.current = null;
  }, [value]);

  const close = () => {
    turn.current++;
    clearTimeout(timer.current);
    setOpen(false);
    setActive(-1);
  };

  const look = (text: string) => {
    const mine = ++turn.current;
    clearTimeout(timer.current);
    timer.current = window.setTimeout(async () => {
      try {
        const found = await suggest(text, await file<AddressIndex>('index'), file<AddressShard>);
        // An older list must not cover a newer one.
        if (mine !== turn.current) return;
        setList(found);
        setActive(-1);
        setOpen(found.length > 0);
      } catch (err) {
        console.warn('suggestions failed', err);
        if (mine === turn.current) close();
      }
    }, PAUSE_MS);
  };

  const pick = (s: Suggestion) => {
    close();
    const next = fill(s);
    const ready = s.number !== null;
    if (!ready) caret.current = next.caret;
    onPick(s, next.text, ready);
  };

  const shown = open && list.length > 0;
  return (
    <div className="address">
      <div className="search__field">
        <SearchIcon />
        <input
          id="address"
          ref={input}
          type="text"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="search"
          maxLength={120}
          placeholder="np. Długa 5, Kraków"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={shown}
          aria-controls="address-list"
          aria-activedescendant={shown && active >= 0 ? `address-${active}` : undefined}
          aria-describedby="address-note"
          value={value}
          onFocus={() => void file('index').catch(() => {})}
          onChange={(e) => {
            onType(e.target.value);
            look(e.target.value);
          }}
          onBlur={close}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault();
              if (!shown) return look(value);
              // -1 is the field itself.
              const n = list.length + 1;
              setActive(((active + 1 + (e.key === 'ArrowDown' ? 1 : n - 1)) % n) - 1);
            } else if (e.key === 'Enter' && shown && active >= 0) {
              e.preventDefault();
              pick(list[active]);
            } else if (e.key === 'Enter') close();
            else if (e.key === 'Escape' && shown) {
              e.preventDefault();
              close();
            }
          }}
        />
      </div>
      <ul id="address-list" className="search__results" role="listbox" aria-label="Podpowiedzi adresów" hidden={!shown}>
        {shown &&
          list.map((s, i) => (
            <li
              key={`${s.simc}${s.city}${s.ulic}`}
              id={`address-${i}`}
              role="option"
              aria-selected={i === active}
              // The field keeps the focus, so the list is not closed before the click.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(s)}
            >
              <span>
                <span className="r-name">{s.street ? `${s.street}${s.number ? ` ${s.number}` : ''}, ${s.city}` : `${s.city}${s.number ? ` ${s.number}` : ''}`}</span>
                {s.region && (
                  <>
                    <br />
                    <span className="r-kind">{s.region}</span>
                  </>
                )}
              </span>
            </li>
          ))}
      </ul>
      <span className="visually-hidden" role="status">
        {shown ? `Podpowiedzi: ${list.length}. Wybierz strzałkami.` : ''}
      </span>
    </div>
  );
}
