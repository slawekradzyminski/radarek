import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import counties from '../../../wasm/powiaty-index.json';
import { useCommunes } from '../hooks/useCommunes';
import { useHistoryFile } from '../hooks/useHistoryFile';
import { useLiveData } from '../hooks/useLiveData';
import { useSirenFile } from '../hooks/useSirenFile';
import { atNow } from '../model/ageing';
import { placeText } from '../model/brief';
import { agoText, formatDateTime, formatShortDay, formatTime } from '../model/format';
import { dayTitle } from '../model/history';
import { dayWord, sirensMap, sirensModel, type SirenKind, type SirenMessage, type SirensModel, type Verdict } from '../model/sirens';
import { countyPlaces, pageTitle, placePath, VOIVODESHIP_SLUGS, type Place } from '../model/slugs';
import type { Alert, AreaInfo, DemoData } from '../types';
import { Search } from './Search';
import { SirensMap } from './SirensMap';

const AREAS = counties as AreaInfo[];
const COUNTIES = new Map(countyPlaces(AREAS).map((p) => [p.code, p]));
const BY_CODE = new Map(AREAS.map((a) => [a.teryt, a]));
const VOIVODESHIPS: Record<string, string> = {
  '02': 'dolnośląskie', '04': 'kujawsko-pomorskie', '06': 'lubelskie', '08': 'lubuskie', '10': 'łódzkie', '12': 'małopolskie', '14': 'mazowieckie', '16': 'opolskie',
  '18': 'podkarpackie', '20': 'podlaskie', '22': 'pomorskie', '24': 'śląskie', '26': 'świętokrzyskie', '28': 'warmińsko-mazurskie', '30': 'wielkopolskie', '32': 'zachodniopomorskie',
};
const nameOf = (code: string) => BY_CODE.get(code)?.label ?? (VOIVODESHIPS[code] ? `województwo ${VOIVODESHIPS[code]}` : code);

const KIND: Record<SirenKind, string> = { drill: 'Trening', threat: 'Zagrożenie', end: 'Odwołanie', siren: 'Syreny', unclear: 'Przeczytaj treść' };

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
      return { title: 'Wojewoda ostrzega o zagrożeniu z powietrza', text: 'Komunikat dotyczy województwa. Dokładny obszar jest w jego treści, niżej na tej stronie.' };
    case 'drill-now':
      return { title: `Trwa zapowiedziany trening syren${until}`, text: place ? 'RCB wysłało zapowiedź do tego powiatu. Sprawdź w treści, której gminy dotyczy.' : `Miejsce: ${where}.`, url };
    case 'drill-today':
      return { title: `Dziś zapowiedziano trening syren${drill?.valid_from ? `, od ${formatTime(drill.valid_from)}` : ''}`, text: 'Jeśli syrena wyje o innej godzinie, nie zakładaj, że to ćwiczenia.', url };
    case 'drill-region':
      return { title: 'Wojewoda zapowiedział trening syren', text: `Miejsce i godziny są w treści komunikatu${place ? '. Sprawdź, czy dotyczy Twojej gminy' : ''}.` };
    case 'watch':
      return { title: 'RCB informuje o ataku powietrznym na Ukrainę', text: 'To informacja o sytuacji za granicą. W tych powiatach nie ogłoszono zagrożenia.', url };
    case 'read':
      return { title: 'Jest komunikat, który trzeba przeczytać', text: 'Nie umiemy ustalić, czego lub jakiego obszaru dotyczy. Jego treść jest niżej na tej stronie.' };
    case 'none':
      return { title: 'Nie znaleźliśmy zapowiedzi treningu ani alertu o zagrożeniu z powietrza', text: 'To nie znaczy, że alarmu nie ma. Syrenę może też uruchomić gmina lub straż pożarna, a my o tym nie wiemy.' };
    case 'unknown':
      return { title: 'Nie wiemy, bo nie mamy aktualnych danych', text: `Ostatni odczyt się nie udał${m.rcbCurrent ? ' (komunikaty wojewodów)' : ' (Alert RCB)'}. Sprawdź bezpośrednio u źródła.` };
  }
}

function Row({ kind, label, title, lines, text, url, link }: { kind: string; label: string; title: string; lines: string[]; text: string; url: string; link: string }) {
  return (
    <li className={`siren siren--${kind}`}>
      <span className="siren__kind">{label}</span>
      <strong>{title}</strong>
      {lines.map((l) => (
        <span key={l} className="siren__line">
          {l}
        </span>
      ))}
      <p className="siren__text">{text}</p>
      <a href={url} target="_blank" rel="noopener">
        {link} ↗
      </a>
    </li>
  );
}

function alertTime(a: Alert, now: Date): string {
  const from = a.valid_from ?? a.issued_at;
  const day = dayWord(from, now) ?? formatShortDay(from);
  if (!a.valid_from) return `${day}, godziny w treści komunikatu`;
  if (a.end_assumed || !a.valid_until) return `${day} od ${formatTime(from)}, wydawca nie podał końca`;
  return `${day}, ${formatTime(from)}–${formatTime(a.valid_until)}`;
}

const AlertRow = ({ a, now }: { a: Alert; now: Date }) => (
  <Row
    kind={a.exercise ? 'drill' : 'threat'}
    label={a.exercise ? 'Trening' : 'Alert RCB'}
    title={a.exercise ? alertTime(a, now) : (a.title ?? 'Alert RCB')}
    lines={a.exercise ? [placeText(a, nameOf)] : [placeText(a, nameOf), alertTime(a, now)]}
    text={a.text}
    url={a.url ?? 'https://www.gov.pl/web/rcb/komunikaty'}
    link="Oryginał w RCB"
  />
);

const MessageRow = ({ m }: { m: SirenMessage }) => (
  <Row
    kind={m.kind}
    label={KIND[m.kind]}
    title={m.title}
    lines={[
      m.voivodeships.map(nameOf).join(', ') || 'cały kraj',
      `Opublikowano ${formatDateTime(m.published)}`,
      m.gone_at ? `Zniknął z listy ${formatDateTime(m.gone_at)}` : `Komunikat ważny do ${formatDateTime(m.to)}`,
    ]}
    text={m.text}
    url={`https://komunikaty.tvp.pl/komunikaty/${VOIVODESHIP_SLUGS[m.voivodeships[0]] ?? 'wszystkie'}/wszystkie`}
    link="Źródło: MSWiA, Regionalny System Ostrzegania"
  />
);

export function SirensPage({ initial, first }: { initial: DemoData; first: Place | null }) {
  const { data, now } = useLiveData(initial);
  const [at, setAt] = useState(first);
  const code = at?.code ?? null;
  const { places, load } = useCommunes(AREAS);
  const { file: history, failed: historyFailed } = useHistoryFile(true, data.default_time);
  const rso = useSirenFile(data.default_time);
  const snap = useMemo(() => atNow(data.snapshots.at(-1)!, data.sources, now), [data, now]);
  const m = sirensModel(snap, data.sources, history, rso.file, code, nameOf, now);
  const marks = useMemo(() => sirensMap(snap, rso.file, now), [snap, rso.file, now]);
  // Messages name counties, so a commune is always shown with its county.
  const place = at ? (at.within ? `${at.label}, ${at.within}` : at.label) : null;
  const slug = at?.slug ?? null;
  const answer = useRef<HTMLElement>(null);

  useEffect(() => {
    window.history.replaceState(null, '', placePath(true, slug));
    document.title = pageTitle(true, place);
  }, [slug, place]);

  // The first read of the voivodes' messages is still on its way.
  const loading = !rso.file && !rso.failed;
  const h = headline(m.verdict, place, m);
  const tone = m.verdict.startsWith('threat') ? 'threat' : m.verdict.startsWith('drill') ? 'drill' : 'plain';
  const rcb = snap.sources.find((s) => s.id === 'rcb-alert');
  const read = (at: string | null | undefined) => (at ? `${formatTime(at)}, ${agoText(at, now)}` : 'brak odczytu');

  return (
    <>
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
              Pokaż całą Polskę
            </button>
          )}
        </p>
        <h2>{loading ? 'Sprawdzam komunikaty…' : h.title}</h2>
        {!loading && <p>{h.text}</p>}
        {!loading && h.url && (
          <a className="answer__link" href={h.url} target="_blank" rel="noopener">
            Zobacz komunikat RCB ↗
          </a>
        )}
        <p className="verdict__read">
          Alert RCB: {read(rcb?.last_success)} · Komunikaty wojewodów: {read(rso.file?.last_success)}
        </p>
      </section>

      {/* After the signals, which are part of the page itself. */}
      {createPortal(
        <>
      <section aria-labelledby="where">
        <h2 id="where">Gdzie{code ? ` · ${VOIVODESHIPS[code.slice(0, 2)]}` : ''}</h2>
        <SirensMap marks={marks} selected={code} current={m.rcbCurrent && m.rsoCurrent} onSelect={(c) => setAt(COUNTIES.get(c)!)} />
      </section>

      {m.threats.length > 0 && (
        <section aria-labelledby="threats">
          <h2 id="threats">Alerty RCB</h2>
          <ul className="sirens">{m.threats.map((a) => <AlertRow key={a.key} a={a} now={now} />)}</ul>
        </section>
      )}
      {m.unplaced.length > 0 && (
        <section aria-labelledby="unplaced">
          <h2 id="unplaced">Alerty RCB bez rozpoznanego obszaru</h2>
          <p className="note">Nie udało się ustalić powiatów, więc przeczytaj, czy dotyczy to Ciebie.</p>
          <ul className="sirens">{m.unplaced.map((a) => <AlertRow key={a.key} a={a} now={now} />)}</ul>
        </section>
      )}

      <section aria-labelledby="drills">
        <h2 id="drills">Zapowiedziane treningi syren</h2>
        {m.drills.length ? (
          <ul className="sirens">{m.drills.map((a) => <AlertRow key={a.key} a={a} now={now} />)}</ul>
        ) : (
          <p className="note">{m.rcbCurrent ? `RCB nie zapowiedziało treningu${place ? ` dla: ${place}` : ''}. Zapowiedzi zwykle pojawiają się w dniu ćwiczeń.` : 'Brak aktualnych danych z RCB.'}</p>
        )}
      </section>

      <section aria-labelledby="regional">
        <h2 id="regional">Komunikaty wojewodów{code ? ` · ${VOIVODESHIPS[code.slice(0, 2)]}` : ''}</h2>
        {rso.failed && !rso.file && <p className="note">Nie udało się wczytać komunikatów wojewodów.</p>}
        {rso.file && !m.rsoCurrent && <p className="note">Komunikaty mogą być nieaktualne: ostatni odczyt {read(rso.file.last_success)}.</p>}
        {rso.file && !m.regional.length && <p className="note">Brak ważnych komunikatów o syrenach i zagrożeniu z powietrza.</p>}
        <ul className="sirens">{m.regional.map((x) => <MessageRow key={x.id} m={x} />)}</ul>
        {m.regionalPast.length > 0 && (
          <details>
            <summary>Zakończone z ostatnich 14 dni · {m.regionalPast.length}</summary>
            <ul className="sirens">{m.regionalPast.map((x) => <MessageRow key={x.id} m={x} />)}</ul>
          </details>
        )}
      </section>

      <section aria-labelledby="past" id="past-days">
        <h2 id="past">Ostatnie 14 dni w Alertach RCB</h2>
        {!history && <p className="note">{historyFailed ? 'Nie udało się wczytać historii.' : 'Wczytuję historię…'}</p>}
        {history && <p className="note">Treningi, zagrożenia i odwołania{place ? ` dla: ${place}` : ''}. Zapis od {formatDateTime(history.since)}.</p>}
        {history && !m.days.length && <p className="note">Nic nie zapisano.</p>}
        {m.days.map(([day, events]) => (
          <div key={day} className="siren-day">
            <h3>{dayTitle(day)}</h3>
            <ul>
              {events.map((e) => (
                <li key={e.id}>
                  <time dateTime={e.at}>{e.dateOnly ? '—' : formatTime(e.at)}</time>
                  <span>
                    <strong>{e.alert.title}</strong> {e.text}
                    {!place && !e.text.startsWith('Wydano') && ` (${placeText(e.alert, nameOf)})`}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </section>
      <p className="note">
        <a href={placePath(false, slug)}>{place ? `Wszystkie ostrzeżenia: ${place}` : 'Wszystkie ostrzeżenia na mapie'}</a>
      </p>
        </>,
        document.getElementById('rest')!,
      )}
    </>
  );
}
