import { useLayoutEffect, useRef, type PointerEvent, type ReactNode } from 'react';
import { LIVE } from '../app/config';
import { scopeOf } from '../model/alerts';
import { filterName } from '../model/categories';
import { airWord, hydroWord, plural } from '../model/format';
import { hasProblem, hiddenText, sourceHealthText } from '../model/wording';
import type { PanelModel } from '../model/panel';
import type { AreaInfo, DemoData, Snapshot } from '../types';
import { AlertCard, type CardContext } from './AlertCard';
import { Attribution } from './Attribution';
import { ExerciseSection } from './ExerciseSection';
import { CloseIcon, LinkIcon, StarIcon } from './Icons';
import { RegionalSection } from './RegionalSection';
import { StationSection } from './StationSection';

interface Props {
  data: DemoData;
  snap: Snapshot;
  model: PanelModel;
  area: AreaInfo | null;
  categories: Set<string>;
  ctx: CardContext;
  phone: boolean;
  open: boolean;
  setOpen: (open: boolean) => void;
  /** The county this browser opens with. */
  home: { code: string; label: string } | null;
  /** Null in the demo. */
  onToggleHome: (() => void) | null;
  onClear: () => void;
  onCopyLink: () => void;
  onShowAll: () => void;
  onSelect: (code: string) => void;
  onShowCountry: (category: 'hydro' | 'air' | 'rcb') => void;
  /** The history list shown instead of the alerts; null: the present. */
  history: ReactNode | null;
  /** Null in the demo, which has no history. */
  onMode: ((history: boolean) => void) | null;
}

/** Peek height of the closed sheet on phones, in px. */
const PEEK = 128;

/** Drag the handle to open or close the phone sheet; a short flick is enough. */
function useSheetDrag(panel: React.RefObject<HTMLElement | null>, open: boolean, setOpen: (o: boolean) => void, phone: boolean) {
  const drag = useRef({ active: false, startY: 0, dy: 0, startOpen: false });
  // A drag ends with pointerup and then a click on the same handle; the drag
  // already decided the state, so that one click is ignored.
  const swallowClick = useRef(false);
  return {
    onClick: () => {
      if (swallowClick.current) {
        swallowClick.current = false;
        return;
      }
      setOpen(!open);
    },
    onPointerDown: (e: PointerEvent<HTMLButtonElement>) => {
      if (!phone || !panel.current) return;
      swallowClick.current = false;
      drag.current = { active: true, startY: e.clientY, dy: 0, startOpen: open };
      e.currentTarget.setPointerCapture(e.pointerId);
      panel.current.classList.add('is-dragging');
    },
    onPointerMove: (e: PointerEvent<HTMLButtonElement>) => {
      const d = drag.current;
      if (!d.active || !panel.current) return;
      d.dy = e.clientY - d.startY;
      const h = panel.current.offsetHeight;
      const base = d.startOpen ? 0 : h - PEEK;
      panel.current.style.transform = `translateY(${Math.min(h - PEEK, Math.max(0, base + d.dy))}px)`;
    },
    onEnd: () => {
      const d = drag.current;
      if (!d.active || !panel.current) return;
      d.active = false;
      panel.current.classList.remove('is-dragging');
      panel.current.style.transform = '';
      if (Math.abs(d.dy) > 40) {
        setOpen(d.dy < 0);
        swallowClick.current = true;
        // If the browser sends no click (e.g. the pointer left the handle), forget it.
        setTimeout(() => (swallowClick.current = false), 400);
      }
      d.dy = 0;
    },
  };
}

type HeadProps = Pick<Props, 'history' | 'model' | 'area' | 'home' | 'onToggleHome' | 'onSelect' | 'onClear' | 'onCopyLink'>;

function PanelHead({ history, model, area, home, onToggleHome, onSelect, onClear, onCopyLink }: HeadProps) {
  const isHome = !!area && home?.code === area.teryt;
  if (!area) {
    return (
      <>
        <div className="panel__title-row">
          <h1 tabIndex={-1}>{history ? 'Historia w Polsce' : 'Teraz w Polsce'}</h1>
          {home && (
            <button className="btn btn--home" id="go-home" type="button" onClick={(e) => (e.stopPropagation(), onSelect(home.code))}>
              <StarIcon filled />
              {home.label}
            </button>
          )}
        </div>
        {!history && <p className="panel__summary">{model.summary}</p>}
      </>
    );
  }
  return (
    <>
      <div className="panel__title-row">
        <h1 tabIndex={-1}>{area.label}</h1>
        {onToggleHome && (
          <button
            className="btn btn--icon"
            id="toggle-home"
            type="button"
            aria-pressed={isHome}
            aria-label="Otwieraj Radarek na tym powiecie"
            title={isHome ? 'Radarek otwiera się na tym powiecie' : 'Zapamiętaj ten powiat w tej przeglądarce'}
            onClick={(e) => (e.stopPropagation(), onToggleHome())}
          >
            <StarIcon filled={isHome} />
          </button>
        )}
        <button className="btn" id="copy-link" type="button" aria-label={`Kopiuj link do: ${area.label}`} title="Kopiuj link" onClick={(e) => (e.stopPropagation(), onCopyLink())}>
          <LinkIcon />
          <span className="label">Kopiuj link</span>
        </button>
        <button className="btn btn--ghost" id="clear" type="button" aria-label="Wróć do całej Polski" onClick={(e) => (e.stopPropagation(), onClear())}>
          <CloseIcon />
        </button>
      </div>
      {!history && <p className="panel__summary">{model.summary}</p>}
    </>
  );
}

const NO_STATION = 'W tym powiecie nie ma stacji GIOŚ z naszego spisu, więc nie wiemy, jakie jest tu powietrze.';

function CardList({ data, snap, model, area, categories, ctx, onShowAll, onShowCountry, onSelect }: Props) {
  const showAll = (
    <button className="btn" type="button" data-show-all onClick={onShowAll}>
      Pokaż wszystkie rodzaje
    </button>
  );
  const { gap } = model;
  // Sources of the shown kinds without current data: an empty list is then not "no alerts".
  const unread = snap.sources.filter((x) => x.state !== 'current' && categories.has(ctx.sourceOf(x.id).category));
  // No station in the county: no notice then says nothing about its air.
  const measured = data.sources.find((s) => scopeOf(s) === 'station')?.counties;
  const unmeasured = !!area && !!measured && !measured.includes(area.teryt);
  // Alerts whose area our rules did not recognise: a county must not look free of them.
  const unplaced = snap.alerts.filter((a) => a.state === 'active' && !a.areas.length && ctx.sourceOf(a.source).category === 'rcb');
  const onlyHydro = categories.size === 1 && categories.has('hydro');
  const onlyAir = categories.size === 1 && categories.has('air');
  const airUnread = unread.some((x) => ctx.sourceOf(x.id).category === 'air');
  let body: ReactNode;
  if (model.empty && gap.total) {
    body = (
      <div className="empty empty--filter" role="status">
        <strong>Brak wyników dla filtra {filterName(categories)}</strong>Ukryto {hiddenText(gap)}. {showAll}
      </div>
    );
  } else if (model.empty && unread.length) {
    body = (
      <div className="empty empty--nodata" role="status">
        <strong>Brak alertów w dostępnych danych</strong>
        {unread.map((x) => ctx.sourceOf(x.id).name).join(', ')}: brak aktualnych danych. Brak danych nie oznacza braku zagrożeń.
      </div>
    );
  } else if (model.empty && onlyAir && unmeasured) {
    body = (
      <div className="empty">
        <strong>Brak stacji w tym powiecie</strong>
        {NO_STATION}
      </div>
    );
  } else if (model.empty) {
    body = area ? (
      <div className="empty">
        <strong>Brak alertów dla tego obszaru</strong>Podłączone źródła nie zgłaszają ostrzeżeń dla tego powiatu w wybranym momencie.
      </div>
    ) : (
      <div className="empty">
        <strong>Brak alertów</strong>Żadne z podłączonych źródeł nie zgłasza ostrzeżeń w wybranym momencie.
      </div>
    );
  } else {
    body = (
      <>
        {gap.total > 0 && (
          <div className="filter-note" role="status">
            Filtr {filterName(categories)} ukrywa {hiddenText(gap)}. {showAll}
          </div>
        )}
        {model.own.map((c) => (
          <AlertCard key={c.alert.key} card={c} ctx={ctx} />
        ))}
        <ExerciseSection cards={model.exercises} ctx={ctx} />
        <RegionalSection
          cards={model.regional}
          county={area?.teryt ?? null}
          voivodeship={area ? (data.areas[area.teryt.slice(0, 2)]?.label ?? null) : null}
          open={onlyHydro}
          ctx={ctx}
        />
        <StationSection cards={model.stations} county={!!area} ctx={ctx} onSelect={onSelect} />
      </>
    );
  }
  return (
    <div id="cards" className="cards">
      {body}
      {/* The Hydro filter counts the whole country; a county shows only its voivodeship. */}
      {model.countryHydro > model.regionalActive && (
        <div className="filter-note">
          {model.regionalActive ? 'To ostrzeżenia tylko dla tego województwa.' : 'W tym województwie nie ma ostrzeżeń hydrologicznych.'}
          <button className="btn" type="button" id="country-hydro" onClick={() => onShowCountry('hydro')}>
            Cała Polska: {model.countryHydro} {hydroWord(model.countryHydro)}
          </button>
        </div>
      )}
      {model.countryAir > model.stationsActive && (
        <div className="filter-note">
          {model.stationsActive
            ? 'To powiadomienia tylko dla stacji w tym powiecie.'
            : unmeasured
              ? !model.empty && NO_STATION
              : !airUnread && 'Dla stacji w tym powiecie nie ma nowych powiadomień.'}
          <button className="btn" type="button" id="country-air" onClick={() => onShowCountry('air')}>
            Cała Polska: {model.countryAir} {airWord(model.countryAir)}
          </button>
        </div>
      )}
      {area && unplaced.length > 0 && (
        <div className="filter-note" id="unplaced">
          {`${unplaced.length} ${plural(unplaced.length, 'komunikat RCB', 'komunikaty RCB', 'komunikatów RCB')} bez rozpoznanego obszaru. Może dotyczyć także tego powiatu. `}
          <button className="btn" type="button" onClick={() => onShowCountry('rcb')}>
            Zobacz na liście całej Polski
          </button>
        </div>
      )}
      {data.unassigned.length > 0 && !area && (
        <div className="empty">
          <strong>Bez przypisanego obszaru</strong>
          {data.unassigned.map((u) => (
            <div key={`${u.source}/${u.event}/${u.revision}/${u.area}`}>{`${snap.alerts.find((a) => a.source === u.source && a.event === u.event)?.title ?? `${u.source}/${u.event}`}: „${u.area}”`}</div>
          ))}
        </div>
      )}
    </div>
  );
}

export function Panel(props: Props) {
  const { snap, ctx, phone, open, setOpen } = props;
  const panel = useRef<HTMLElement>(null);
  const drag = useSheetDrag(panel, open, setOpen, phone);
  // Another area is another list: start at its top. A refresh keeps the place.
  const scroll = useRef<HTMLDivElement>(null);
  const areaCode = props.area?.teryt;
  const shown = useRef(areaCode);
  useLayoutEffect(() => {
    scroll.current!.scrollTop = 0;
    // The button that changed the area is often gone with the old list. Focus
    // then goes to the new heading instead of the top of the page.
    if (shown.current !== areaCode && document.activeElement === document.body) {
      panel.current!.querySelector('h1')!.focus({ preventScroll: true });
    }
    shown.current = areaCode;
  }, [areaCode]);
  // A closed sheet leaves its list below the screen: nothing there may take focus.
  const hidden = phone && !open;
  const failing = snap.sources.filter(hasProblem).length;
  return (
    <aside className={`panel${open ? ' is-open' : ''}`} id="panel" aria-label="Alerty dla wybranego obszaru" tabIndex={-1} ref={panel}>
      <button
        className="panel__handle"
        id="sheet-toggle"
        type="button"
        aria-expanded={open}
        aria-controls="panel-scroll"
        onClick={drag.onClick}
        onPointerDown={drag.onPointerDown}
        onPointerMove={drag.onPointerMove}
        onPointerUp={drag.onEnd}
        onPointerCancel={drag.onEnd}
      >
        <span className="visually-hidden">Rozwiń lub zwiń listę alertów</span>
      </button>
      <div
        className="panel__head"
        id="panel-head"
        onClick={(e) => {
          if (phone && !(e.target as HTMLElement).closest('button')) setOpen(!open);
        }}
      >
        <PanelHead {...props} />
        {props.onMode && (
          <div className="tabs" role="group" aria-label="Widok">
            <button type="button" aria-pressed={!props.history} onClick={() => props.onMode!(false)}>
              Teraz
            </button>
            <button type="button" aria-pressed={!!props.history} onClick={() => props.onMode!(true)}>
              Historia
            </button>
          </div>
        )}
      </div>
      <div className="panel__scroll" id="panel-scroll" ref={scroll} inert={hidden}>
        {props.history ?? <CardList {...props} />}
        <p className="disclaimer">
          Radarek pokazuje opublikowane ostrzeżenia i nie zastępuje komunikatów służb. Brak danych nie oznacza braku zagrożeń.
        </p>
        {LIVE && <Attribution sources={props.data.sources} />}
      </div>
      <footer className="panel__foot" id="sources" inert={hidden}>
        <details>
          <summary>
            <span className={`dot${failing ? ' dot--warn' : ''}`} />
            {failing ? `Kłopot z odczytem: ${failing} z ${snap.sources.length} źródeł` : 'Wszystkie źródła odczytane'}
          </summary>
          {snap.sources.map((x) => (
            <div key={x.id}>
              <span className={`dot${hasProblem(x) ? ' dot--warn' : ''}`} />
              {sourceHealthText(x, ctx.sourceOf(x.id), ctx.healthNow)}
            </div>
          ))}
        </details>
      </footer>
    </aside>
  );
}
