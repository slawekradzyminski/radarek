import type { ReactNode } from 'react';
import type { Sky, SkyKey } from '../hooks/useUkraine';
import { DRONES, KIND_SHORT, MISSILES, droneLines, isMissile, isOld, nearest, skyWords, type ShownDrone, type SkyKind } from '../model/drones';
import { agoText, plural } from '../model/format';
import { REGIONS } from '../model/raions';
import type { PlaceState, Standing } from '../model/ukraine';
import { DroneMark } from './DroneMark';

export type LayerKey = 'alarms' | SkyKey;
export type Layers = Record<LayerKey, boolean>;
export const ALL_LAYERS: Layers = { alarms: true, drones: true, missiles: true };

interface Props {
  states: PlaceState[];
  standing: Standing[];
  /** `known`: in force now; `last`: as of a read that is out of date; `none`: nothing is known; `wait`: the first read is on its way. */
  alarms: 'known' | 'last' | 'none' | 'wait';
  sky: Sky;
  on: Layers;
  onToggle: (on: Layers) => void;
  /** How the map marks an alarm in a part of a place, when there is one. */
  part: ReactNode;
}

const Item = ({ mark, text, count }: { mark: ReactNode; text: string; count?: number }) => (
  <li>
    {mark}
    <span>
      {text}
      {count !== undefined && <strong> {count}</strong>}
    </span>
  </li>
);
const Mark = ({ kind }: { kind: string }) => <span className={`ua__mark ua__mark--${kind}`} aria-hidden="true" />;

/** What is on the map of Ukraine: at once the switches, the counts and the legend. */
export function UaKey({ states, standing, alarms, sky, on, onToggle, part }: Props) {
  const { file, failed, now } = sky.data;
  const stale = sky.state !== 'fresh';
  const row = (key: LayerKey, name: string, count: string, body: ReactNode) => (
    <div className="ua-key__row" id={`ua-key-${key}`}>
      <label>
        <input type="checkbox" checked={on[key]} onChange={(e) => onToggle({ ...on, [key]: e.target.checked })} />
        <strong>{name}</strong>
        <span className="ua-key__count">{on[key] ? count : 'ukryte'}</span>
      </label>
      {on[key] && body}
    </div>
  );
  const level = (l: string) => states.filter((s) => s.level === l).length;
  const whole = standing.filter((s) => !s.partial && !states.some((x) => x.uid === s.uid)).length;
  const objects = (key: SkyKey, name: string, none: string, kinds: readonly SkyKind[]) => {
    const list = sky.list?.filter((d) => isMissile(d.kind) === (key === 'missiles'));
    const old = list?.filter((d) => stale || isOld(d, now)) ?? [];
    const placeless = list?.filter((d) => !d.at).length ?? 0;
    const count = !list ? (!file && !failed ? 'wczytuję…' : 'nie wiemy') : list.length ? String(list.length) : 'brak zgłoszeń';
    return row(
      key,
      name,
      count,
      list &&
        (list.length ? (
          <ul>
            {kinds.map((k) => {
              const n = list.filter((d) => d.kind === k).length;
              return n > 0 && <Item key={k} mark={<DroneMark kind={k} />} text={KIND_SHORT[k]} count={n} />;
            })}
            {old.length > 0 && <Item mark={<DroneMark kind={old[0].kind} old />} text="bez świeżej pozycji" count={old.length} />}
            {placeless > 0 && <Item mark={null} text="bez miejsca na mapie" count={placeless} />}
          </ul>
        ) : (
          <p>{none}</p>
        )),
    );
  };
  const near = !stale && sky.onMap ? nearest(sky.onMap.list, now) : null;
  return (
    <div className="ua-key">
      {row(
        'alarms',
        'Alarmy',
        alarms === 'wait' ? 'wczytuję…' : alarms === 'none' ? 'nie wiemy' : alarms === 'last' ? 'nieaktualne' : states.length ? `${states.length} ${plural(states.length, 'obwód', 'obwody', 'obwodów')}` : 'brak bieżących',
        (states.length > 0 || whole > 0) && (
          <ul>
            {alarms === 'last' ? (
              states.length > 0 && <Item mark={<Mark kind="stale" />} text="ostatnie znane" count={states.length} />
            ) : (
              <>
                {level('red') > 0 && <Item mark={<Mark kind="red" />} text="rakiety" count={level('red')} />}
                {level('yellow') > 0 && <Item mark={<Mark kind="yellow" />} text="drony" count={level('yellow')} />}
                {part}
              </>
            )}
            {whole > 0 && <Item mark={<Mark kind="standing" />} text="stałe" count={whole} />}
          </ul>
        ),
      )}
      {objects('drones', 'Drony', 'Nie znaczy to, że dronów nie ma.', DRONES)}
      {objects('missiles', 'Rakiety', 'Nie znaczy to, że rakiet nie ma.', MISSILES)}
      {!!sky.list && stale && <p className="ua__check ua__check--old">Pozycje nieaktualne: {agoText(file!.source_time, now)}.</p>}
      {!!sky.list && file!.missed > 0 && <p>Nie umieliśmy odczytać części zgłoszeń: {file!.missed}.</p>}
      {near && (
        <p className="ua-key__near">
          Najbliżej Polski: {near.what}, <strong>{near.far}</strong>
        </p>
      )}
    </div>
  );
}

/** Each report in words: also the way to them by keyboard. */
export const Reports = ({ list, now }: { list: ShownDrone[]; now: Date }) => (
  <ul className="ua__reports">
    {list.map((d) => (
      <li key={d.id}>{droneLines(d, now).join('. ')}.</li>
    ))}
  </ul>
);

/** Drones and missiles in places without an alarm of their own on the list; null: the place is not known. */
export function reportsBeside(states: PlaceState[], list: ShownDrone[]): { uid: string | null; name: string; list: ShownDrone[] }[] {
  const uids = [...new Set(list.map((d) => d.region))].filter((uid) => !states.some((s) => s.uid === uid));
  return uids
    .map((uid) => ({ uid, name: REGIONS.find((r) => r.uid === uid)?.name ?? 'inne miejsce', list: list.filter((d) => d.region === uid) }))
    .sort((a, b) => Number(!a.uid) - Number(!b.uid) || a.name.localeCompare(b.name, 'pl'));
}

/** "Zgłoszenia: 2 drony", opened to each of them. */
export const ReportsFold = ({ list, now }: { list: ShownDrone[]; now: Date }) =>
  list.length > 0 && (
    <details className="ua__fold">
      <summary>Zgłoszenia: {skyWords(list)}</summary>
      <Reports list={list} now={now} />
    </details>
  );

/** The source asks for a link that is always in view, beside its data. */
export const UaSources = ({ children }: { children?: ReactNode }) => (
  <p className="ua__note">
    Dotyczy Ukrainy, nie Polski. Źródła:{' '}
    <a href="https://alerts.in.ua/" target="_blank" rel="noopener">
      alerts.in.ua
    </a>{' '}
    i{' '}
    <a href="https://neptun.in.ua/" target="_blank" rel="noopener">
      NEPTUN
    </a>
    . Pozycje są szacunkowe, to nie jest oficjalne ostrzeżenie.{children}
  </p>
);
