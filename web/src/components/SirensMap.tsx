import { useEffect, useMemo, useState } from 'react';
import { FETCH_TIMEOUT_MS } from '../app/config';
import { readJson } from '../hooks/useLiveData';
import type { Mark, SirensMapModel } from '../model/sirens';
import type { AreaInfo } from '../types';

type Rings = number[][][];
type Shape = { type: 'Polygon'; coordinates: Rings } | { type: 'MultiPolygon'; coordinates: Rings[] };
interface Drawn<P> {
  props: P;
  d: string;
  /** x0, y0, x1, y1 on the drawing. */
  box: [number, number, number, number];
}

const LON = 14.1;
const LAT = 54.9;
/** Degrees to a 600-wide drawing; a degree of longitude is shorter at 52° N. */
const Y = 100;
const X = Y * Math.cos((52 * Math.PI) / 180);
const point = ([lon, lat]: number[]) => [(lon - LON) * X, (LAT - lat) * Y];

function draw<P>(file: unknown): Drawn<P>[] {
  return (file as { features: { properties: P; geometry: Shape }[] }).features.map((f) => {
    const box: Drawn<P>['box'] = [Infinity, Infinity, -Infinity, -Infinity];
    const polygons = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
    const d = polygons
      .flat()
      .map((ring) => {
        const at = ring.map((c) => {
          const [x, y] = point(c);
          box[0] = Math.min(box[0], x);
          box[1] = Math.min(box[1], y);
          box[2] = Math.max(box[2], x);
          box[3] = Math.max(box[3], y);
          return `${x.toFixed(1)},${y.toFixed(1)}`;
        });
        return `M${at.join('L')}Z`;
      })
      .join('');
    return { props: f.properties, d, box };
  });
}

const WORD: Record<Mark, string> = { threat: 'zagrożenie z powietrza', drill: 'zapowiedziany trening', watch: 'informacja o ataku na Ukrainę', read: 'komunikat do przeczytania' };
const LEGEND: { mark: Mark; area: 'county' | 'region'; text: string }[] = [
  { mark: 'threat', area: 'county', text: 'Zagrożenie z powietrza (RCB)' },
  { mark: 'watch', area: 'county', text: 'Informacja o ataku na Ukrainę (RCB)' },
  { mark: 'drill', area: 'county', text: 'Zapowiedziany trening (RCB)' },
  { mark: 'threat', area: 'region', text: 'Zagrożenie: komunikat wojewody dla województwa' },
  { mark: 'drill', area: 'region', text: 'Trening: komunikat wojewody dla województwa' },
  { mark: 'read', area: 'region', text: 'Inny komunikat wojewody o syrenach' },
];

interface Props {
  marks: SirensMapModel;
  selected: string | null;
  /** Both sources were read lately. */
  current: boolean;
  onSelect: (code: string) => void;
}

/** Where the messages apply. The search and the lists are the way in by keyboard. */
export function SirensMap({ marks, selected, current, onSelect }: Props) {
  const [geo, setGeo] = useState<{ counties: unknown; regions: unknown } | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let left = false;
    const read = (name: string) => readJson(`/geo/${name}.geojson`, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    Promise.all([read('powiaty'), read('wojewodztwa')])
      .then(([counties, regions]) => !left && setGeo({ counties, regions }))
      .catch((err) => {
        console.warn('map failed', err);
        if (!left) setFailed(true);
      });
    return () => {
      left = true;
    };
  }, []);
  const counties = useMemo(() => (geo ? draw<AreaInfo>(geo.counties) : []), [geo]);
  const regions = useMemo(() => (geo ? draw<{ woj: string }>(geo.regions) : []), [geo]);

  if (failed) return <p className="note">Nie udało się wczytać mapy. Listy niżej są kompletne.</p>;
  if (!geo) return <div className="siren-map siren-map--wait" />;

  // A selected county is shown with its voivodeship around it.
  const near = regions.find((r) => r.props.woj === selected?.slice(0, 2))?.box;
  const view = near ? [near[0] - 12, near[1] - 12, near[2] - near[0] + 24, near[3] - near[1] + 24] : [-5, 0, 632, 600];
  const unit = view[2] / 600;
  const used = LEGEND.filter((l) => [...(l.area === 'county' ? marks.counties : marks.regions).values()].includes(l.mark));
  return (
    <figure className="siren-map">
      <svg viewBox={view.map((n) => n.toFixed(1)).join(' ')} role="img" aria-label="Mapa powiatów z komunikatami. Te same informacje są na listach poniżej.">
        {counties.map(({ props: a, d }) => {
          const mark = marks.counties.get(a.teryt);
          const region = marks.regions.get(a.teryt.slice(0, 2));
          return (
            <path key={a.teryt} d={d} data-code={a.teryt} className={`sm-county${mark ? ` sm-county--${mark}` : region ? ` sm-in--${region}` : ''}`} onClick={() => onSelect(a.teryt)}>
              <title>{[a.label, mark && WORD[mark], region && `województwo: ${WORD[region]}`].filter(Boolean).join(' · ')}</title>
            </path>
          );
        })}
        {regions.map((r) => {
          const mark = marks.regions.get(r.props.woj);
          return <path key={r.props.woj} d={r.d} className={`sm-region${mark ? ` sm-region--${mark}` : ''}`} />;
        })}
        {counties
          .filter((c) => c.props.teryt === selected)
          .map((c) => (
            <path key="selected" d={c.d} className="sm-selected" />
          ))}
        {/* A county is a few pixels wide on a phone, so each marked one also gets a dot. */}
        {counties.map(({ props: a }) => {
          const mark = marks.counties.get(a.teryt);
          if (!mark) return null;
          const [x, y] = point([a.lx, a.ly]);
          return <circle key={a.teryt} cx={x} cy={y} r={7 * unit} className={`sm-dot sm-dot--${mark}`} />;
        })}
      </svg>
      <figcaption>
        {used.length > 0 && (
          <ul className="sm-legend">
            {used.map((l) => (
              <li key={l.text}>
                <span className={`sm-key sm-key--${l.area}-${l.mark}`} />
                {l.text}
              </li>
            ))}
          </ul>
        )}
        <p className="note">
          {!current && 'Mapa może być niepełna, bo nie mamy aktualnego odczytu wszystkich źródeł. '}
          {used.length ? 'Biały powiat oznacza brak komunikatu, a nie brak alarmu.' : 'Brak komunikatów do zaznaczenia. To nie znaczy, że alarmu nie ma.'} Dotknij powiatu, aby go wybrać. Granice: PRG, GUGiK (uproszczone).
        </p>
      </figcaption>
    </figure>
  );
}
