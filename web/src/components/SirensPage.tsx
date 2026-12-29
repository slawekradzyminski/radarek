import { useEffect, useMemo, useRef, useState } from 'react';
import counties from '../../../wasm/powiaty-index.json';
import { useCommunes } from '../hooks/useCommunes';
import { useHistoryFile } from '../hooks/useHistoryFile';
import { linkOf } from '../app/reading';
import { useLiveData } from '../hooks/useLiveData';
import { useSirenFile } from '../hooks/useSirenFile';
import { atNow } from '../model/ageing';
import { placeText } from '../model/brief';
import { agoText, formatDateTime, formatShortDay, formatTime } from '../model/format';
import { dayWord, isAbout, marksOf, sirenEvents, sirensModel, type Mark, type SirenEvent, type SirenMessage, type SirensModel, type Verdict, type When } from '../model/sirens';
import { fromRso } from '../model/wording';
import { countyPlaces, pageTitle, placePath, VOIVODESHIP_SLUGS, type Place } from '../model/slugs';
import type { Alert, AreaInfo, DemoData } from '../types';
import { Search } from './Search';
import { Signals } from './Signals';
import { SirensMap } from './SirensMap';

const AREAS = counties as AreaInfo[];
const COUNTIES = new Map(countyPlaces(AREAS).map((p) => [p.code, p]));
const BY_CODE = new Map(AREAS.map((a) => [a.teryt, a]));
const VOIVODESHIPS: Record<string, string> = {
  '02': 'dolnośląskie', '04': 'kujawsko-pomorskie', '06': 'lubelskie', '08': 'lubuskie', '10': 'łódzkie', '12': 'małopolskie', '14': 'mazowieckie', '16': 'opolskie',
  '18': 'podkarpackie', '20': 'podlaskie', '22': 'pomorskie', '24': 'śląskie', '26': 'świętokrzyskie', '28': 'warmińsko-mazurskie', '30': 'wielkopolskie', '32': 'zachodniopomorskie',
};
const nameOf = (code: string) => BY_CODE.get(code)?.label ?? (VOIVODESHIPS[code] ? `województwo ${VOIVODESHIPS[code]}` : code);

const KIND: Record<Mark | 'end', string> = { drill: 'Trening', threat: 'Zagrożenie z powietrza', watch: 'Atak na Ukrainę', read: 'Przeczytaj', end: 'Odwołanie' };

function headline(v: Verdict, place: string | null, m: SirensModel): { title: string; text: string; url?: string } {
  const running = m.drills.filter((a) => a.state === 'active' && a.valid_from);
  const drill = v === 'drill-now' ? running[0] : (m.drills.find((a) => a.valid_from) ?? m.drills[0]);
  // One hour for several exercises would be wrong for most of them.
  const until = running.length === 1 && drill?.valid_until && !drill.end_assumed ? ` do ${formatTime(drill.valid_until)}` : '';
  // One message to read: lead straight to it.
  const of = v === 'threat' || v === 'watch' ? m.threats : m.drills;
  const url = of.length === 1 ? (of[0].url ?? undefined) : undefined;
  const where = [...new Set(running.map((a) => placeText(a, nameOf)))].join(', ');
  switch (v) {
    case 'threat':
      return { title: 'Obowiązuje alert o zagrożeniu z powietrza', text: `${place ? '' : `Miejsce: ${[...new Set(m.threats.map((a) => placeText(a, nameOf)))].join(', ')}. `}Kieruj się SMS-em od RCB i poleceniami służb. Nie zakładaj, że syrena to ćwiczenia.`, url };
    case 'threat-region':
      return { title: 'Wojewoda ostrzega o zagrożeniu z powietrza', text: 'Komunikat dotyczy województwa. Dokładny obszar jest w jego treści, na liście pod mapą.' };
    case 'drill-now':
      return { title: `Trwa zapowiedziany trening syren${until}`, text: `${place ? 'Sprawdź w treści, której gminy dotyczy.' : `Miejsce: ${where}.`} Syrena wyje o innej porze? Nie zakładaj, że to ćwiczenia.`, url };
    case 'drill-today':
      return { title: `Dziś zapowiedziano trening syren${drill?.valid_from ? `, od ${formatTime(drill.valid_from)}` : ''}`, text: 'Jeśli syrena wyje o innej godzinie, nie zakładaj, że to ćwiczenia.', url };
    case 'drill-region':
      return { title: 'Wojewoda zapowiedział trening syren', text: `Miejsce i godziny są w treści komunikatu${place ? '. Sprawdź, czy dotyczy Twojej gminy' : ''}.` };
    case 'watch':
      return { title: 'RCB informuje o ataku powietrznym na Ukrainę', text: 'To informacja o sytuacji za granicą. W tych powiatach nie ogłoszono zagrożenia.', url };
    case 'read':
      return { title: 'Jest komunikat, który trzeba przeczytać', text: 'Nie umiemy ustalić, czego lub jakiego obszaru dotyczy. Jego treść jest na liście pod mapą.' };
    case 'none':
      return { title: 'Nie znaleźliśmy zapowiedzi treningu ani alertu o zagrożeniu z powietrza', text: 'To nie znaczy, że alarmu nie ma. Syrenę może też uruchomić gmina lub straż pożarna, a my o tym nie wiemy.' };
    case 'unknown':
      return { title: 'Nie wiemy, bo nie mamy aktualnych danych', text: `Ostatni odczyt się nie udał${m.rcbCurrent ? ' (komunikaty wojewodów)' : ' (Alert RCB)'}. Sprawdź bezpośrednio u źródła.` };
  }
}

function alertTime(a: Alert, now: Date): string {
  const from = a.valid_from ?? a.issued_at;
  const day = dayWord(from, now) ?? formatShortDay(from);
  if (a.state === 'cancelled') return `${day}, odwołano`;
  if (!a.valid_from) return `${day}, godziny w treści`;
  if (a.end_assumed || !a.valid_until) return `${day} od ${formatTime(from)}, wydawca nie podał końca`;
  return `${day}, ${formatTime(from)}–${formatTime(a.valid_until)}`;
}

/** A voivode's words with their source. */
function MessageBody({ message }: { message: SirenMessage }) {
  return (
    <>
      <p className="siren__text">{message.text}</p>
      <span className="siren__meta">
        Opublikowano {formatDateTime(message.published)}, {message.gone_at ? `zniknął z listy ${formatDateTime(message.gone_at)}` : `ważny do ${formatDateTime(message.to)}`}
      </span>
      <a href={`https://komunikaty.tvp.pl/komunikaty/${VOIVODESHIP_SLUGS[message.voivodeships[0]] ?? 'wszystkie'}/wszystkie`} target="_blank" rel="noopener">
        Źródło: MSWiA, Regionalny System Ostrzegania ↗
      </a>
    </>
  );
}

/** One line per announcement; the issuer's text and the source are a tap away. */
function EventRow({ e, now }: { e: SirenEvent; now: Date }) {
  const { alert, message } = e;
  const place = alert ? placeText(alert, nameOf) : message!.voivodeships.map(nameOf).join(', ') || 'cały kraj';
  const time = alert ? alertTime(alert, now) : `${dayWord(message!.from, now) ?? formatShortDay(message!.from)}, godziny w treści`;
  return (
    <li>
      <details className={`siren siren--${e.mark}`} open={e.when === 'current' && (e.mark === 'threat' || e.mark === 'read')}>
        <summary>
          <span className="siren__swatch" />
          <span className="siren__lines">
            <strong>
              {KIND[e.mark]}: {place}
            </strong>
            <span>{time}</span>
          </span>
        </summary>
        <div className="siren__body">
          {alert && (
            <>
              <p className="siren__text">{alert.text}</p>
              <a href={alert.url ?? 'https://www.gov.pl/web/rcb/komunikaty'} target="_blank" rel="noopener">
                {fromRso(alert) ? 'Treść w RSO ↗' : 'Oryginał w RCB ↗'}
              </a>
            </>
          )}
          {message && <MessageBody message={message} />}
          {e.also?.map((m) => (
            <div className="siren__also" key={m.id}>
              <strong>O tych samych ćwiczeniach informuje wojewoda</strong>
              <MessageBody message={m} />
            </div>
          ))}
        </div>
      </details>
    </li>
  );
}

const TABS: { when: When; label: string }[] = [
  { when: 'current', label: 'Aktualne' },
  { when: 'next', label: 'Nadchodzące' },
  { when: 'past', label: 'Minione' },
];
/** Longer lists wait for a tap. */
const SHOWN = 6;

export function SirensPage({ initial, first }: { initial: DemoData; first: Place | null }) {
  const { data, now, link, retry } = useLiveData(initial);
  const [at, setAt] = useState(first);
  const code = at?.code ?? null;
  const { places, load } = useCommunes(AREAS);
  const { file: history, failed: historyFailed } = useHistoryFile(true, data.default_time);
  const rso = useSirenFile(data.default_time);
  const snap = useMemo(() => atNow(data.snapshots.at(-1)!, data.sources, now), [data, now]);
  const m = sirensModel(snap, rso.file, code, now);
  const events = useMemo(() => sirenEvents(snap, history, rso.file, now), [snap, history, rso.file, now]);
  const here = events.filter((e) => isAbout(e, code));
  const count = (w: When) => here.filter((e) => e.when === w).length;
  // Until a tab is picked, the first that has something to show; the past never by itself.
  const [picked, setPicked] = useState<When | null>(null);
  const when = picked ?? (!count('current') && count('next') ? 'next' : 'current');
  const [all, setAll] = useState(false);
  const list = here.filter((e) => e.when === when);
  const marks = useMemo(() => marksOf(events.filter((e) => e.when === when)), [events, when]);
  // Messages name counties, so a commune is always shown with its county.
  const place = at ? (at.within ? `${at.label}, ${at.within}` : at.label) : null;
  const slug = at?.slug ?? null;
  const answer = useRef<HTMLElement>(null);

  useEffect(() => {
    window.history.replaceState(null, '', placePath(true, slug));
    document.title = pageTitle(true, place);
  }, [slug, place]);

  // The page slept, or has no connection: the sources are not to blame.
  const links = [!m.rcbCurrent && link, !!rso.file && !m.rsoCurrent && linkOf(now, rso.readAt, rso.failures)];
  const behind = m.verdict !== 'unknown' ? null : links.includes('failed') ? 'failed' : links.includes('reading') ? 'reading' : null;
  // Or the first read of the voivodes' messages is still on its way.
  const loading = (!rso.file && !rso.failed) || behind === 'reading';
  const h = behind === 'failed' ? { title: 'Nie wiemy, bo nie udało się pobrać nowych danych', text: 'Sprawdź połączenie z internetem albo komunikaty bezpośrednio u źródła.' } : headline(m.verdict, place, m);
  const tone = m.verdict.startsWith('threat') ? 'threat' : m.verdict.startsWith('drill') ? 'drill' : 'plain';
  const rcb = snap.sources.find((s) => s.id === 'rcb-alert');
  const read = (at: string | null | undefined) => (at ? `${formatTime(at)}, ${agoText(at, now)}` : 'brak odczytu');

  const complete = m.rcbCurrent && m.rsoCurrent;
  const empty = {
    current: complete ? 'Brak aktualnych komunikatów. To nie znaczy, że alarmu nie ma.' : 'Nie mamy aktualnego odczytu wszystkich źródeł.',
    next: complete ? 'Nie ma zapowiedzi na później. RCB zwykle publikuje je w dniu ćwiczeń.' : 'Nie mamy aktualnego odczytu wszystkich źródeł.',
    past: historyFailed ? 'Nie udało się wczytać historii.' : history ? 'Nic nie zapisaliśmy.' : 'Wczytuję historię…',
  }[when];
  const note = {
    current: complete ? 'Powiat bez koloru oznacza brak komunikatu, a nie brak alarmu.' : 'Mapa może być niepełna, bo nie mamy aktualnego odczytu wszystkich źródeł.',
    next: complete ? 'Powiat bez koloru oznacza brak zapowiedzi.' : 'Mapa może być niepełna, bo nie mamy aktualnego odczytu wszystkich źródeł.',
    past: `Ostatnie 14 dni${history ? `, zapis od ${formatDateTime(history.since)}` : ''}.`,
  }[when];

  return (
    <div className="sirens-layout">
      <div className="sirens-answer">
        <Search
          areas={places}
          selectedLabel={at?.label ?? ''}
          counts={() => 0}
          onFocus={load}
          onChoose={(a) => {
            setAt(a.slug ? { code: a.teryt, label: a.label, slug: a.slug, within: a.within } : COUNTIES.get(a.teryt)!);
            answer.current?.focus();
          }}
        />
        <section className={`verdict verdict--${tone}`} id="verdict" aria-live="polite" tabIndex={-1} ref={answer}>
          <p className="verdict__place">
            {place ?? 'Cała Polska'}
            {code && (
              <button type="button" className="btn" onClick={() => setAt(null)}>
                Cała Polska
              </button>
            )}
          </p>
          <h2>{loading ? 'Sprawdzam komunikaty…' : h.title}</h2>
          {!loading && <p>{h.text}</p>}
          {behind === 'failed' && (
            <button type="button" className="btn" onClick={() => (retry(), rso.retry())}>
              Spróbuj ponownie
            </button>
          )}
          {!loading && h.url && (
            <a className="answer__link" href={h.url} target="_blank" rel="noopener">
              Zobacz komunikat RCB ↗
            </a>
          )}
          <p className="verdict__read">
            Sprawdzone: RCB {read(rcb?.last_success)}; wojewodowie {read(rso.file?.last_success)}
          </p>
        </section>
      </div>

      <section className="sirens-map" aria-label="Mapa i lista komunikatów o syrenach">
        <div className="tabs" role="group" aria-label="Które komunikaty">
          {TABS.map((x) => (
            <button key={x.when} type="button" aria-pressed={x.when === when} onClick={() => (setPicked(x.when), setAll(false))}>
              {x.label} <span>{count(x.when)}</span>
            </button>
          ))}
        </div>
        <SirensMap marks={marks} selected={code} past={when === 'past'} note={note} onSelect={(c) => setAt(COUNTIES.get(c)!)} />
        {list.length ? (
          <ul className="sirens" id="siren-list">
            {(all ? list : list.slice(0, SHOWN)).map((e) => (
              <EventRow key={e.id} e={e} now={now} />
            ))}
          </ul>
        ) : (
          <p className="note" id="siren-list">
            {empty}
          </p>
        )}
        {!all && list.length > SHOWN && (
          <button type="button" className="btn" onClick={() => setAll(true)}>
            Pokaż wszystkie: {list.length}
          </button>
        )}
      </section>

      <Signals />
      <div className="sirens-home">
        <a href="/schronienie">Znajdź najbliższy punkt schronienia</a>
        <a href="/ukraina">Alarmy na Ukrainie</a>
        <a href={placePath(false, slug)}>{place ? `Wszystkie ostrzeżenia: ${place}` : 'Wszystkie ostrzeżenia na mapie'}</a>
      </div>
    </div>
  );
}
