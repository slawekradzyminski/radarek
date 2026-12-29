import { useState } from 'react';
import { UA_REFETCH_MS } from '../app/config';
import { useJsonFile } from '../hooks/useJsonFile';
import { useSky, useUkraine } from '../hooks/useUkraine';
import { droneLines, type ShownDrone } from '../model/drones';
import { agoText, formatTime } from '../model/format';
import { REGIONS } from '../model/raions';
import { LEVELS, abroadText, alarmText, isStanding, onlyLevel, regionStates, sinceText, standingStates, standingText, uaAnswer, uaFreshness, type RegionState } from '../model/ukraine';
import { ALL_LAYERS, ReportsFold, UaKey, UaSources, reportsBeside } from './UaKey';
import { LevelsHelp } from './UkraineLayer';
import { UkraineMap } from './UkraineMap';

const capital = (s: string) => s[0].toUpperCase() + s.slice(1);

function PlaceRow({ s, now, known, picked, reports }: { s: RegionState; now: Date; known: boolean; picked: boolean; reports: ShownDrone[] }) {
  const top = s.alarms.filter((a) => a.level === s.level);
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
          {s.partial ? ', część obwodu' : ''}, {sinceText(s.alarms[0], now, known)}
        </span>
        <ReportsFold list={reports} now={now} />
      </span>
    </li>
  );
}

export function UkrainePage() {
  const { file, failed, now } = useUkraine(true, UA_REFETCH_MS);
  const [picked, setPicked] = useState<string | null>(null);
  const [droneId, setDroneId] = useState<string | null>(null);
  const [on, setOn] = useState(ALL_LAYERS);
  const poland = useJsonFile<GeoJSON.FeatureCollection>('/geo/wojewodztwa.geojson', true);
  const sky = useSky(true, on, poland.data);
  const objects = sky.onMap?.list ?? [];
  const drone = objects.find((d) => d.id === droneId);
  const fresh = uaFreshness(file, now);
  const known = fresh === 'fresh';
  // The list for the whole country may be missing from a good read.
  const country = fresh === 'gone' ? null : file?.country;
  const states = country ? regionStates(file, now) : [];
  const unplaced = country?.filter((a) => !a.region && !isStanding(a, now)) ?? [];
  const standing = country?.filter((a) => isStanding(a, now)) ?? [];
  const stands = country ? standingStates(file, now) : [];
  const old = stands.find((s) => s.uid === picked);
  // The alerts of Poland are on the other pages, read from RCB.
  const abroad = known ? (file!.abroad ?? []).filter((a) => !a.poland) : [];
  const beside = reportsBeside(states, objects);
  const answer = uaAnswer(file, failed, now);
  const place = REGIONS.find((r) => r.uid === picked);
  const state = states.find((s) => s.uid === picked);
  return (
    <div className="ua-page">
      <section className={`verdict verdict--plain verdict--ua-${answer.level}`} id="verdict">
        <h2 aria-live="polite">{answer.title}</h2>
        {answer.text && <p>{answer.text}</p>}
        {file?.last_success && (
          <p className="verdict__read">
            Sprawdzone: {formatTime(file.last_success)}, {agoText(file.last_success, now)}
          </p>
        )}
      </section>

      <section className="ua-page__map" aria-label="Mapa i lista alarmów na Ukrainie">
        <UkraineMap
          file={file}
          now={now}
          states={states}
          standing={stands}
          data={!country || !on.alarms ? 'none' : known ? 'known' : 'last'}
          picked={picked}
          onPick={(uid) => {
            setDroneId(null);
            setPicked(uid === picked && !drone ? null : uid);
          }}
          poland={poland.data}
          drones={sky.onMap}
          onDrone={(id) => setDroneId(id === droneId ? null : id)}
        />
        <p className="note" id="ua-picked" aria-live="polite">
          {drone ? `${droneLines(drone, sky.data.now).join('. ')}.` : place ? `${capital(place.name)}: ${!country ? 'nie wiemy' : state ? `${LEVELS[state.level]}${state.partial ? ', część obwodu' : ''}` : old ? standingText(old, known) : known ? 'bez alarmu' : 'przy ostatnim odczycie bez alarmu'}` : 'Dotknij mapy lub znaku, aby sprawdzić szczegóły.'}
        </p>
        <UaKey
          states={states}
          standing={stands}
          alarms={!file && !failed ? 'wait' : !country ? 'none' : known ? 'known' : 'last'}
          sky={sky}
          on={on}
          onToggle={setOn}
          part={
            states.some((s) => s.alarms.some((a) => a.part && !a.raion)) && (
              <li>
                <span className="ua__mark ua__mark--pale" aria-hidden="true" />
                <span>część rejonu</span>
              </li>
            )
          }
        />
        {states.length + beside.length + unplaced.length + standing.length > 0 && (
          <details className="ua__more" id="ua-regions">
            <summary>Lista według obwodów</summary>
        {states.length + beside.length > 0 && (
          <ul className="ua-rows" id="ua-list">
            {states.map((s) => (
              <PlaceRow key={s.uid} s={s} now={now} known={known} picked={s.uid === picked} reports={objects.filter((d) => d.region === s.uid)} />
            ))}
            {beside.map((r) => (
              <li key={r.name} className={r.uid && r.uid === picked ? 'is-picked' : undefined}>
                <span className="ua__mark ua__mark--none" aria-hidden="true" />
                <span>
                  <strong>{capital(r.name)}</strong>
                  <ReportsFold list={r.list} now={now} />
                </span>
              </li>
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
          </details>
        )}
        <LevelsHelp />
        <UaSources />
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
      </section>
    </div>
  );
}
