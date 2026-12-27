import { useMemo } from 'react';
import { RAIONS_URL, REGIONS_URL } from '../app/config';
import { useJsonFile } from '../hooks/useJsonFile';
import { drawn, projection, type Drawn } from '../model/drawing';
import { RAIONS, REGIONS } from '../model/raions';
import { LEVELS, type PlaceState } from '../model/ukraine';

const point = projection(21.6, 52.5, 50);
type City = [name: string, lon: number, lat: number, end?: boolean];
/** To find one's way; `end`: the name goes before the dot. */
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
  ['Odesa', 30.72, 46.48],
  ['Dniepr', 35.04, 48.46],
];

interface Props {
  /** All of Ukraine by oblast, not the raions next to Poland. */
  all: boolean;
  states: PlaceState[];
  /** `known`: in force now; `last`: as of a read that is out of date; `none`: nothing to colour by. */
  data: 'known' | 'last' | 'none';
  picked: string | null;
  onPick: (uid: string) => void;
}

/** Where the alarms are declared. The list under it is the way in by keyboard. */
export function UkraineMap({ all, states, data, picked, onPick }: Props) {
  const shapes = useJsonFile<unknown>(all ? REGIONS_URL : RAIONS_URL, true);
  const poland = useJsonFile<unknown>('/geo/wojewodztwa.geojson', true);
  const places = useMemo(() => (shapes.data ? drawn<{ uid: string }>(shapes.data, point) : []), [shapes.data]);
  const regions = useMemo(() => (poland.data ? drawn<{ woj: string }>(poland.data, point) : []), [poland.data]);
  if (shapes.failed) return <p className="note">Nie udało się wczytać mapy. Lista niżej jest kompletna.</p>;
  // The shapes of the other view stay until the new ones come.
  const names = new Map((all ? REGIONS : RAIONS).map((r) => [r.uid, r.name]));
  if (!places.length || !places.every((p) => names.has(p.props.uid))) return <div className={`ua-map ua-map--wait${all ? ' ua-map--all' : ''}`} />;

  const edge = (i: 0 | 1 | 2 | 3) => Math[i < 2 ? 'min' : 'max'](...places.map((p) => p.box[i]));
  const pad = all ? 12 : 8;
  // Next to Poland the view also takes in the Polish side of the border.
  const left = all ? edge(0) - pad : 0;
  const view = [left, edge(1) - pad, edge(2) - left + pad, edge(3) - edge(1) + 2 * pad];
  const unit = view[2] / 600;
  const classOf = (p: Drawn<{ uid: string }>) => {
    const s = states.find((x) => x.uid === p.props.uid);
    if (!s || data === 'none') return '';
    return ` um-place--${data === 'last' ? 'stale' : s.level}${s.partial ? ' um-place--part' : ''}`;
  };
  const said = (uid: string) => {
    const s = states.find((x) => x.uid === uid);
    return [names.get(uid), data === 'known' && (s ? LEVELS[s.level] : 'bez alarmu')].filter(Boolean).join(' · ');
  };
  return (
    <svg className={`ua-map${all ? ' ua-map--all' : ''}`} viewBox={view.map((n) => n.toFixed(1)).join(' ')} role="img" aria-label={`Mapa alarmów ${all ? 'na Ukrainie według obwodów' : 'w rejonach Ukrainy przy Polsce'}. Te same informacje są na liście poniżej.`}>
      {regions.map((r) => (
        <path key={r.props.woj} d={r.d} className="um-poland" />
      ))}
      {places.map((p) => (
        <path key={p.props.uid} d={p.d} data-uid={p.props.uid} className={`um-place${classOf(p)}`} onClick={() => onPick(p.props.uid)}>
          <title>{said(p.props.uid)}</title>
        </path>
      ))}
      {places
        .filter((p) => p.props.uid === picked)
        .map((p) => (
          <path key="picked" d={p.d} className="sm-selected" />
        ))}
      {(all ? FAR_CITIES : NEAR_CITIES).map(([name, lon, lat, end]) => {
        const [x, y] = point([lon, lat]);
        return (
          <g key={name} className="um-city">
            <circle cx={x} cy={y} r={3 * unit} />
            <text x={x + (end ? -7 : 7) * unit} y={y + 5 * unit} fontSize={17 * unit} strokeWidth={4 * unit} textAnchor={end ? 'end' : 'start'}>
              {name}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
