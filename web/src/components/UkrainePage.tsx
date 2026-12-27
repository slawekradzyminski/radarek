import { useMemo, useState } from 'react';
import counties from '../../../wasm/powiaty-index.json';
import { DATA_URL, UA_REFETCH_MS } from '../app/config';
import { useJsonFile } from '../hooks/useJsonFile';
import { useLiveData } from '../hooks/useLiveData';
import { useUkraine } from '../hooks/useUkraine';
import { atNow } from '../model/ageing';
import { isAirThreat, isAirWatch } from '../model/alerts';
import { placeText } from '../model/brief';
import { agoText, formatTime } from '../model/format';
import { KM_TO_POLAND, OBLASTS, RAIONS, REGIONS } from '../model/raions';
import { LEVELS, abroadText, alarmText, isStanding, onlyLevel, raionStates, regionStates, sinceText, standingStates, standingText, uaAnswer, uaFreshness, type PlaceState, type UaRegionAlarm } from '../model/ukraine';
import type { Alert, AreaInfo, DemoData } from '../types';
import { LevelsHelp } from './UkraineLayer';
import { UkraineMap } from './UkraineMap';

const LABELS = new Map((counties as AreaInfo[]).map((a) => [a.teryt, a.label]));
const capital = (s: string) => s[0].toUpperCase() + s.slice(1);

/** "przy granicy z Polską", "ok. 30 km od Polski" */
const distance = (uid: string) => (KM_TO_POLAND[uid] ? `ok. ${Math.max(10, Math.round(KM_TO_POLAND[uid] / 10) * 10)} km od Polski` : 'przy granicy z Polską');

/** What RCB says for Poland: always apart from the alarms in Ukraine. */
function Poland({ initial }: { initial: DemoData }) {
  const { data, now } = useLiveData(initial);
  const snap = useMemo(() => atNow(data.snapshots.at(-1)!, data.sources, now), [data, now]);
  const current = snap.sources.find((s) => s.id === 'rcb-alert')?.state === 'current';
  const inForce = snap.alerts.filter((a) => a.source === 'rcb-alert' && a.state === 'active' && !a.exercise);
  const threats = inForce.filter(isAirThreat);
  const row = (a: Alert) => (
    <li key={a.key}>
      <strong>{placeText(a, (code) => LABELS.get(code) ?? code)}</strong>
      <a href={a.url ?? 'https://www.gov.pl/web/rcb/komunikaty'} target="_blank" rel="noopener">
        Treść komunikatu ↗
      </a>
    </li>
  );
  if (threats.length)
    return (
      <section className="verdict verdict--threat" id="poland">
        <p className="verdict__place">Polska</p>
        <h2>Obowiązuje alert RCB o zagrożeniu z powietrza</h2>
        <p>Kieruj się SMS-em od RCB i poleceniami służb.</p>
        <ul className="ua-poland">{threats.map(row)}</ul>
        <a className="answer__link" href="/schronienie">
          Znajdź najbliższy punkt schronienia
        </a>
      </section>
    );
  const watches = inForce.filter(isAirWatch);
  return (
    <section className="ua-side" id="poland">
      <h2>A w Polsce?</h2>
      {watches.length > 0 ? (
        <>
          <p>RCB informuje o ataku powietrznym na Ukrainę. W tych powiatach nie ogłoszono zagrożenia:</p>
          <ul className="ua-poland">{watches.map(row)}</ul>
        </>
      ) : (
        <p>{current ? 'Nie znaleźliśmy obowiązującego alertu RCB o zagrożeniu z powietrza.' : 'Nie wiemy, czy obowiązuje alert RCB, bo nie mamy aktualnego odczytu.'}</p>
      )}
      <a href="/syreny">Alerty i syreny w Polsce</a>
    </section>
  );
}

function PlaceRow({ s, all, now, known, picked }: { s: PlaceState; all: boolean; now: Date; known: boolean; picked: boolean }) {
  const top = s.alarms.filter((a) => a.level === s.level);
  const oblast = OBLASTS[RAIONS.find((r) => r.uid === s.uid)?.oblast ?? ''];
  return (
    <li data-uid={s.uid} className={picked ? 'is-picked' : undefined}>
      <span className={`ua__mark ua__mark--${known ? s.level : 'stale'}`} aria-hidden="true" />
      <span>
        <strong>{capital(s.name)}</strong>
        <span>
          {alarmText({ ...s.alarms[0], threats: top.flatMap((a) => a.threats) })}
          {top.every(onlyLevel) && ' (źródło podało tylko poziom)'}
        </span>
        <span>
          {capital(LEVELS[s.level])}
          {s.partial ? (all ? ', część obwodu' : ', część rejonu') : ''}, {sinceText(s.alarms[0], now, known)}
        </span>
        {!all && oblast && (
          <span>
            {capital(oblast.name)}, {distance(s.uid)}
          </span>
        )}
      </span>
    </li>
  );
}

export function UkrainePage() {
  const { file, failed, now } = useUkraine(true, UA_REFETCH_MS);
  const rcb = useJsonFile<DemoData>(DATA_URL, true);
  const [all, setAll] = useState(true);
  const [picked, setPicked] = useState<string | null>(null);
  const fresh = uaFreshness(file, now);
  const known = fresh === 'fresh';
  const country = file?.country;
  // The rest of the country may be unknown while the oblasts next to Poland are not.
  const read = fresh !== 'gone' && (!all || !!country);
  const states: PlaceState[] = !read ? [] : all ? regionStates(file, now) : raionStates(file);
  const unplaced = !read ? [] : all ? country!.filter((a) => !a.region && !isStanding(a, now)) : file!.alarms.filter((a) => !a.raions.length);
  const standing = read && all ? country!.filter((a) => isStanding(a, now)) : [];
  const stands = read && all ? standingStates(file, now) : [];
  const old = stands.find((s) => s.uid === picked);
  // Radarek reads the alerts for Poland itself.
  const abroad = known ? (file!.abroad ?? []).filter((a) => !a.poland) : [];
  const answer = uaAnswer(file, failed, now);
  const place = (all ? REGIONS : RAIONS).find((r) => r.uid === picked);
  const state = states.find((s) => s.uid === picked);
  const scope = (to: boolean) => {
    setAll(to);
    setPicked(null);
  };
  return (
    <div className="ua-page">
      <div className="ua-page__answer">
        <section className={`verdict verdict--plain verdict--ua-${answer.level}`} id="verdict">
          <p className="verdict__place">Ukraina przy granicy z Polską</p>
          <h2 aria-live="polite">{answer.title}</h2>
          {answer.text && <p>{answer.text}</p>}
          {file?.last_success && (
            <p className="verdict__read">
              Sprawdzone: {formatTime(file.last_success)}, {agoText(file.last_success, now)}
            </p>
          )}
        </section>
        {rcb.data ? <Poland initial={rcb.data} /> : rcb.failed && (
          <section className="ua-side" id="poland">
            <h2>A w Polsce?</h2>
            <p>Nie udało się wczytać alertów RCB. Sprawdź je bezpośrednio u źródła.</p>
            <a href="https://www.gov.pl/web/rcb/komunikaty">Komunikaty RCB ↗</a>
          </section>
        )}
      </div>

      <section className="ua-page__map" aria-label="Mapa i lista alarmów na Ukrainie">
        <div className="tabs" role="group" aria-label="Obszar">
          <button type="button" aria-pressed={all} onClick={() => scope(true)}>
            Cała Ukraina
          </button>
          <button type="button" aria-pressed={!all} onClick={() => scope(false)}>
            Przy Polsce
          </button>
        </div>
        <UkraineMap key={String(all)} all={all} file={file} now={now} states={states} standing={stands} data={!read ? 'none' : known ? 'known' : 'last'} picked={picked} onPick={(uid) => setPicked(uid === picked ? null : uid)} />
        <ul className="sm-legend">
          <li>
            <span className="ua__mark ua__mark--red" /> Czerwony: rakiety lub zmasowany atak
          </li>
          <li>
            <span className="ua__mark ua__mark--yellow" /> Żółty: drony
          </li>
          {states.some((s) => (all ? s.alarms.some((a) => a.part && !(a as UaRegionAlarm).raion) : s.partial)) && <li>Jaśniejszy kolor: część rejonu</li>}
          {stands.some((s) => !s.partial && !states.some((x) => x.uid === s.uid)) && (
            <li>
              <span className="ua__mark ua__mark--standing" /> Alarm trwa stale, ponad dwa tygodnie
            </li>
          )}
        </ul>
        <p className="note" id="ua-picked" aria-live="polite">
          {place ? `${capital(place.name)}: ${!read ? 'nie wiemy' : state ? `${LEVELS[state.level]}${state.partial ? `, ${all ? 'część obwodu' : 'część rejonu'}` : ''}` : old ? standingText(old, known) : known ? 'bez alarmu' : 'przy ostatnim odczycie bez alarmu'}` : 'Dotknij mapy, aby sprawdzić miejsce.'}
        </p>
        {!read && <p className="note">{fresh !== 'gone' ? 'Nie mamy teraz listy alarmów dla całej Ukrainy.' : !file && !failed ? 'Wczytuję alarmy…' : 'Nie wiemy, gdzie trwają alarmy, bo nie mamy aktualnych danych.'}</p>}
        {read && !known && <p className="note">To stan z {formatTime(file!.last_success!)}. Alarmy mogły się już zmienić.</p>}
        {states.length > 0 && (
          <ul className="ua-rows" id="ua-list">
            {states.map((s) => (
              <PlaceRow key={s.uid} s={s} all={all} now={now} known={known} picked={s.uid === picked} />
            ))}
          </ul>
        )}
        {unplaced.length > 0 && (
          <ul className="ua-rows" id="ua-unplaced">
            {unplaced.map((a) => (
              <li key={a.id}>
                <span className={`ua__mark ua__mark--${known ? a.level : 'stale'}`} aria-hidden="true" />
                <span>
                  <strong lang="uk">{a.part}</strong>
                  <span>{alarmText(a)}</span>
                  <span>Nie umiemy pokazać tego miejsca na mapie.</span>
                </span>
              </li>
            ))}
          </ul>
        )}
        {read && !states.length && !unplaced.length && <p>{!known ? 'Przy ostatnim odczycie nie było alarmów.' : all ? 'Brak bieżących alarmów.' : 'Brak alarmów w obwodach wołyńskim, lwowskim i zakarpackim.'}</p>}
        {standing.length > 0 && (
          <details className="ua__more" id="ua-standing">
            <summary>Alarmy dłuższe niż dwa tygodnie: {standing.length}</summary>
            <p>Trwają stale, głównie przy froncie i na terytorium okupowanym. Źródło nie liczy ich jako bieżących, więc na mapie nie mają koloru. Kreskujemy obwody, które obejmują w całości.</p>
            <ul>
              {standing.map((a) => (
                <li key={a.id}>
                  {capital([REGIONS.find((r) => r.uid === a.region)?.name, a.part].filter(Boolean).join(', '))}, {sinceText(a, now, false)}
                </li>
              ))}
            </ul>
          </details>
        )}
        {abroad.length > 0 && (
          <section id="ua-abroad">
            <h2>Alerty w innych krajach</h2>
            <p className="note">Podaje je alerts.in.ua. Nazwy zostawiamy tak, jak są w źródle.</p>
            <ul className="ua-rows">
              {abroad.map((a) => (
                <li key={a.id}>
                  <span className="ua__mark ua__mark--unknown" aria-hidden="true" />
                  <span>
                    <strong>{[a.place, a.within].filter(Boolean).join(', ')}</strong>
                    <span>
                      {abroadText(a)}, {sinceText(a, now, true)}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}
        <LevelsHelp />
      </section>
    </div>
  );
}
