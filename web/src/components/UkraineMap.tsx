import { useMemo, type CSSProperties } from 'react';
import { ALL_RAIONS_URL, NEIGHBOURS_URL, REGIONS_URL } from '../app/config';
import { useJsonFile } from '../hooks/useJsonFile';
import { drawn, projection, shapesOnly } from '../model/drawing';
import { REGIONS } from '../model/raions';
import { droneLines, isOld } from '../model/drones';
import { LEVELS, raionMarks, standingText, type PlaceState, type RaionPlace, type Standing, type UaFile } from '../model/ukraine';
import { droneClass, droneShapes, type DronesOnMap } from './DroneMark';

const point = projection(21.6, 52.5, 50);
type City = [name: string, lon: number, lat: number, end?: boolean];
/** Polish names as in the list of KSNG. To find one's way; `end`: the name goes before the dot. */
const CITIES: City[] = [
  ['Lwów', 24.03, 49.84],
  ['Kijów', 30.52, 50.45],
  ['Charków', 36.23, 49.99, true],
  ['Odessa', 30.72, 46.48],
  ['Dniepr', 35.04, 48.46],
];
/** Where its name goes; it is no city, so it has no dot. */
const CRIMEA = [34.3, 45.3];
/** `edge`: only a strip of it is in view, so the name starts at the edge. */
type Name = [name: string, lon: number, lat: number, kind?: 'sea' | 'edge'];
/** What lies around, named where the view has room for it. */
const LANDS: Name[] = [
  ['Polska', 21.9, 51.2, 'edge'],
  ['Białoruś', 27.6, 52.2],
  ['Rosja', 38.2, 51.3],
  ['Słowacja', 21.15, 48.95, 'edge'],
  ['Węgry', 20.8, 47.65, 'edge'],
  ['Rumunia', 25.4, 46.8],
  ['Mołdawia', 28.2, 47.3],
  ['Morze Czarne', 31.5, 44.7, 'sea'],
];
interface Props {
  file: UaFile | null;
  now: Date;
  /** What is told of each region. */
  states: PlaceState[];
  /** Regions under an alarm that has stood for weeks or years. */
  standing: Standing[];
  /** `known`: in force now; `last`: as of a read that is out of date; `none`: nothing to colour by. */
  data: 'known' | 'last' | 'none';
  picked: string | null;
  onPick: (uid: string) => void;
  /** The shape of Poland; null until it is read. */
  poland: unknown;
  /** Null while no drones are drawn. */
  drones: DronesOnMap | null;
  onDrone: (id: string) => void;
}

/**
 * Where the alarms are declared, drawn as the map of Poland on /syreny: raions
 * in thin lines, the oblasts over them. The list under it is the way in by keyboard.
 */
export function UkraineMap({ file, now, states, standing, data, picked, onPick, poland, drones, onDrone }: Props) {
  const raions = useJsonFile<unknown>(ALL_RAIONS_URL, true);
  const oblasts = useJsonFile<unknown>(REGIONS_URL, true);
  // Only for orientation, as Poland: without them the alarms still show.
  const around = useJsonFile<unknown>(NEIGHBOURS_URL, true);
  const places = useMemo(() => (raions.data ? drawn<RaionPlace>(raions.data, point) : []), [raions.data]);
  const outlines = useMemo(() => (oblasts.data ? drawn<{ uid: string }>(oblasts.data, point) : []), [oblasts.data]);
  // One shape: the voivodeships would look like oblasts without an alarm.
  const polish = useMemo(() => (poland ? drawn<{ woj: string }>(poland, point).map((r) => r.d).join('') : ''), [poland]);
  const lands = useMemo(() => (around.data ? drawn<{ name: string }>(shapesOnly(around.data), point) : []), [around.data]);
  const marks = useMemo(() => raionMarks(file, now, places.map((p) => p.props)), [file, now, places]);
  if (raions.failed || oblasts.failed) return <p className="note">Nie udało się wczytać mapy. Wszystkie alarmy są na liście niżej.</p>;
  if (!places.length || !outlines.length) return <div className="ua-map ua-map--wait" />;

  const names = new Map(REGIONS.map((r) => [r.uid, r.name]));
  const edge = (i: 0 | 1 | 2 | 3) => Math[i < 2 ? 'min' : 'max'](...places.map((p) => p.box[i]));
  const pad = 28;
  // Room for the names of the neighbours in the west.
  const left = edge(0) - 105;
  const view = [left, edge(1) - pad, edge(2) - left + pad, edge(3) - edge(1) + 2 * pad];
  const unit = view[2] / 600;
  const said = (uid: string) => {
    const s = states.find((x) => x.uid === uid);
    const old = standing.find((x) => x.uid === uid);
    const part = s?.partial ? ', część obwodu' : '';
    return [names.get(uid), data === 'known' && (s ? `${LEVELS[s.level]}${part}` : old ? standingText(old, true) : 'bez alarmu')].filter(Boolean).join(' · ');
  };
  return (
    <svg className="ua-map" style={{ '--unit': `${unit}px`, '--unit-n': unit } as CSSProperties} viewBox={view.map((n) => n.toFixed(1)).join(' ')} role="img" aria-label="Mapa alarmów na Ukrainie według rejonów. Alarmy są też na liście poniżej.">
      <defs>
        <pattern id="um-standing" patternUnits="userSpaceOnUse" width={8 * unit} height={8 * unit} patternTransform="rotate(-45)">
          <rect width={8 * unit} height={8 * unit} className="um-hatch-base" />
          <rect width={2.5 * unit} height={8 * unit} className="um-hatch" />
        </pattern>
        <clipPath id="um-land">
          <path d={(lands.find((l) => l.props.name === 'ląd')?.d ?? '') + polish} />
        </clipPath>
      </defs>
      {lands.map((l) => (
        <path key={l.props.name} d={l.d} className={l.props.name === 'ląd' ? 'um-land' : `um-border${l.props.name === 'granice' ? '' : ' um-border--coast'}`} />
      ))}
      {polish && <path d={polish} className="um-poland" />}
      {/* The neighbours come from a coarser map: their line along Ukraine would show beside ours. */}
      {outlines.map((o) => (
        <path key={o.props.uid} d={o.d} className="um-edge" clipPath="url(#um-land)" />
      ))}
      {places.map((p, i) => {
        const uid = p.props.region;
        const mark = data === 'none' ? null : marks[i];
        // Hatched, unless a new alarm gives it a colour.
        const stands = data !== 'none' && !mark && standing.some((s) => s.uid === uid && !s.partial);
        const look = mark ? ` um-place--${data === 'last' ? 'stale' : mark.level}${mark.partial ? ' um-place--part' : ''}` : stands ? ' um-place--standing' : '';
        return (
          <path key={i} d={p.d} data-uid={uid} className={`um-place${look}`} style={stands ? { fill: 'url(#um-standing)' } : undefined} onClick={() => onPick(uid)}>
            <title>{said(uid)}</title>
          </path>
        );
      })}
      {outlines.map((o) => (
        <path key={o.props.uid} d={o.d} className="um-oblast" />
      ))}
      {outlines
        .filter((p) => p.props.uid === picked)
        .map((p) => (
          <path key="picked" d={p.d} className="sm-selected" />
        ))}
      {lands.length > 0 &&
        LANDS.map(([name, lon, lat, kind]) => {
          const [x, y] = point([lon, lat]);
          return (
            <text key={name} x={kind === 'edge' ? left + 5 * unit : x} y={y} dy=".35em" textAnchor={kind === 'edge' ? 'start' : 'middle'} className={`um-land-name${kind === 'sea' ? ' um-land-name--sea' : ''}`}>
              {name}
            </text>
          );
        })}
      {CITIES.map(([name, lon, lat, end]) => {
        const [x, y] = point([lon, lat]);
        return (
          <g key={name} className="um-city">
            <circle cx={x} cy={y} />
            <text x={x} y={y} dx={end ? '-.45em' : '.45em'} dy=".35em" textAnchor={end ? 'end' : 'start'}>
              {name}
            </text>
          </g>
        );
      })}
      <g className="um-city">
        <text x={point(CRIMEA)[0]} y={point(CRIMEA)[1]} dy=".35em" textAnchor="middle">
          Krym
        </text>
      </g>
      {/* The old ones lie under the others. */}
      {(drones?.list ?? [])
        .filter((d) => d.at)
        .map((d) => ({ d, old: drones!.stale || isOld(d, drones!.now) }))
        .sort((a, b) => Number(b.old) - Number(a.old))
        .map(({ d, old }) => {
          const [x, y] = point([d.at!.lon, d.at!.lat]);
          return (
            <g key={d.id} transform={`translate(${x.toFixed(1)} ${y.toFixed(1)})`} className="um-drone" onClick={() => onDrone(d.id)}>
              <title>{droneLines(d, drones!.now).join('\n')}</title>
              <g className={`um-drone__mark ${droneClass(d.kind, old)}`} dangerouslySetInnerHTML={{ __html: droneShapes(d.kind, d.heading) }} />
            </g>
          );
        })}
    </svg>
  );
}
