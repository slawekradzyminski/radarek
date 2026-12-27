import { useMemo } from 'react';
import { ALL_RAIONS_URL, NEIGHBOURS_URL, NEAR_REGIONS_URL, RAIONS_URL, REGIONS_URL } from '../app/config';
import { useJsonFile } from '../hooks/useJsonFile';
import { drawn, projection, shapesOnly } from '../model/drawing';
import { RAIONS, REGIONS } from '../model/raions';
import { LEVELS, raionMarks, standingText, type PlaceState, type RaionMark, type RaionPlace, type Standing, type UaFile } from '../model/ukraine';

const point = projection(21.6, 52.5, 50);
type City = [name: string, lon: number, lat: number, end?: boolean];
/** Polish names as in the list of KSNG. To find one's way; `end`: the name goes before the dot. */
const NEAR_CITIES: City[] = [
  ['Lublin', 22.57, 51.25],
  ['Rzeszów', 22.0, 50.04],
  ['Kowel', 24.71, 51.22],
  ['Łuck', 25.33, 50.75, true],
  ['Lwów', 24.03, 49.84],
  ['Użhorod', 22.29, 48.62],
];
const FAR_CITIES: City[] = [
  ['Lwów', 24.03, 49.84],
  ['Kijów', 30.52, 50.45],
  ['Charków', 36.23, 49.99, true],
  ['Odessa', 30.72, 46.48],
  ['Dniepr', 35.04, 48.46],
];
/** Where its name goes; it is no city, so it has no dot. */
const CRIMEA = [34.3, 45.3];
type Name = [name: string, lon: number, lat: number, sea?: boolean];
/** What lies around, named where this view has room for it. */
const FAR_LANDS: Name[] = [
  ['Polska', 21.9, 51.2],
  ['Białoruś', 27.6, 52.2],
  ['Rosja', 38.2, 51.3],
  ['Słowacja', 21.15, 48.95],
  ['Węgry', 20.8, 47.65],
  ['Rumunia', 25.4, 46.8],
  ['Mołdawia', 28.2, 47.3],
  ['Morze Czarne', 31.5, 44.7, true],
];
const NEAR_LANDS: Name[] = [
  ['Polska', 22.8, 50.85],
  ['Białoruś', 24.6, 52.02],
  ['Ukraina', 25.9, 49.6],
  ['Słowacja', 21.95, 48.95],
  ['Węgry', 21.9, 48.15],
  ['Rumunia', 23.5, 47.8],
];

interface Props {
  /** All of Ukraine, not the raions next to Poland. */
  all: boolean;
  file: UaFile | null;
  now: Date;
  /** What is told of each region, or of each raion next to Poland. */
  states: PlaceState[];
  /** Regions under an alarm that has stood for weeks or years. */
  standing: Standing[];
  /** `known`: in force now; `last`: as of a read that is out of date; `none`: nothing to colour by. */
  data: 'known' | 'last' | 'none';
  picked: string | null;
  onPick: (uid: string) => void;
}

/**
 * Where the alarms are declared, drawn as the map of Poland on /syreny: raions
 * in thin lines, the oblasts over them. The list under it is the way in by keyboard.
 */
export function UkraineMap({ all, file, now, states, standing, data, picked, onPick }: Props) {
  const raions = useJsonFile<unknown>(all ? ALL_RAIONS_URL : RAIONS_URL, true);
  const oblasts = useJsonFile<unknown>(all ? REGIONS_URL : NEAR_REGIONS_URL, true);
  // Both only for orientation: without them the alarms still show.
  const poland = useJsonFile<unknown>('/geo/wojewodztwa.geojson', true);
  const around = useJsonFile<unknown>(NEIGHBOURS_URL, true);
  const places = useMemo(() => (raions.data ? drawn<Partial<RaionPlace> & { uid?: string }>(raions.data, point) : []), [raions.data]);
  const outlines = useMemo(() => (oblasts.data ? drawn<{ uid: string }>(oblasts.data, point) : []), [oblasts.data]);
  // One shape: the voivodeships would look like oblasts without an alarm.
  const polish = useMemo(() => (poland.data ? drawn<{ woj: string }>(poland.data, point).map((r) => r.d).join('') : ''), [poland.data]);
  const lands = useMemo(() => (around.data ? drawn<{ name: string }>(shapesOnly(around.data), point) : []), [around.data]);
  const marks = useMemo<(RaionMark | null)[]>(
    () => (all ? raionMarks(file, now, places.map((p) => p.props as RaionPlace)) : places.map((p) => states.find((s) => s.uid === p.props.uid) ?? null)),
    [all, file, now, places, states],
  );
  if (raions.failed || oblasts.failed) return <p className="note">Nie udało się wczytać mapy. Lista niżej jest kompletna.</p>;
  if (!places.length || !outlines.length) return <div className={`ua-map ua-map--wait${all ? ' ua-map--all' : ''}`} />;

  const names = new Map((all ? REGIONS : RAIONS).map((r) => [r.uid, r.name]));
  const edge = (i: 0 | 1 | 2 | 3) => Math[i < 2 ? 'min' : 'max'](...places.map((p) => p.box[i]));
  const pad = all ? 28 : 18;
  // The view takes in the Polish side of the border: more of it next to Poland.
  const left = all ? edge(0) - 145 : 0;
  const view = [left, edge(1) - pad, edge(2) - left + pad, edge(3) - edge(1) + 2 * pad];
  const unit = view[2] / 600;
  const said = (uid: string) => {
    const s = states.find((x) => x.uid === uid);
    const old = standing.find((x) => x.uid === uid);
    const part = s?.partial ? (all ? ', część obwodu' : ', część rejonu') : '';
    return [names.get(uid), data === 'known' && (s ? `${LEVELS[s.level]}${part}` : old ? standingText(old, true) : 'bez alarmu')].filter(Boolean).join(' · ');
  };
  return (
    <svg className={`ua-map${all ? ' ua-map--all' : ''}`} viewBox={view.map((n) => n.toFixed(1)).join(' ')} role="img" aria-label={`Mapa alarmów ${all ? 'na Ukrainie według rejonów' : 'w rejonach Ukrainy przy Polsce'}. Alarmy są też na liście poniżej.`}>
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
        const uid = (all ? p.props.region : p.props.uid)!;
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
      {(all ? outlines : places)
        .filter((p) => p.props.uid === picked)
        .map((p) => (
          <path key="picked" d={p.d} className="sm-selected" />
        ))}
      {lands.length > 0 &&
        (all ? FAR_LANDS : NEAR_LANDS).map(([name, lon, lat, sea]) => {
          const [x, y] = point([lon, lat]);
          return (
            <text key={name} x={x} y={y + 5 * unit} fontSize={15 * unit} strokeWidth={3 * unit} textAnchor="middle" className={`um-land-name${sea ? ' um-land-name--sea' : ''}`}>
              {name}
            </text>
          );
        })}
      {(all ? FAR_CITIES : NEAR_CITIES).map(([name, lon, lat, end]) => {
        const [x, y] = point([lon, lat]);
        return (
          <g key={name} className={`um-city${name === 'Lublin' || name === 'Rzeszów' ? ' um-city--abroad' : ''}`}>
            <circle cx={x} cy={y} r={3 * unit} />
            <text x={x + (end ? -7 : 7) * unit} y={y + 5 * unit} fontSize={17 * unit} strokeWidth={4 * unit} textAnchor={end ? 'end' : 'start'}>
              {name}
            </text>
          </g>
        );
      })}
      {all && (
        <g className="um-city">
          <text x={point(CRIMEA)[0]} y={point(CRIMEA)[1] + 5 * unit} fontSize={17 * unit} strokeWidth={4 * unit} textAnchor="middle">
            Krym
          </text>
        </g>
      )}
    </svg>
  );
}
