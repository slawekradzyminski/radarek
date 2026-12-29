import { COLORS, FIRE, HYDRO_SHAPES, PLANNED, REGIONAL_FILL, THREAT, UKRAINE } from '../app/config';
import type { CoverageInfo, Planned, StationPin } from '../model/alerts';
import { isOld, kindName, type DroneKind } from '../model/drones';
import { DEGREES, type Degree } from '../model/fire';
import { gaugeState, type Gauge } from '../model/gauges';
import type { HydroShape } from '../model/hydro';
import { HYDRO_NAMES } from '../model/mapLabels';
import type { PlaceState, Standing } from '../model/ukraine';
import { DroneMark, type DronesOnMap } from './DroneMark';
import type { Snapshot, Source } from '../types';

interface Props {
  snap: Snapshot;
  sourceOf: (id: string) => Source;
  coverage: Map<string, CoverageInfo>;
  planned: Map<string, Planned>;
  regional: Map<string, unknown>;
  stations: StationPin[];
  shapes: Map<string, HydroShape>;
  gauges: Gauge[];
  /** Degrees of the danger of forest fires by zone; null while they are not drawn. */
  fire: Map<string, Degree> | null;
  /** Null while the layer of alarms in Ukraine is off. */
  ukraine: { states: PlaceState[]; standing: Standing[]; stale: boolean } | null;
  /** Null while no drones are drawn. */
  drones: DronesOnMap | null;
}

const Swatch = ({ fill, stroke, dashed }: { fill: string; stroke: string; dashed?: boolean }) => (
  <span className="legend__swatch" style={{ background: fill, borderColor: stroke, borderStyle: dashed ? 'dashed' : undefined }} />
);

const UaSwatch = ({ kind }: { kind: keyof typeof UKRAINE }) => (
  <Swatch
    fill={`repeating-linear-gradient(-45deg,${UKRAINE[kind].fill} 0 ${kind === 'red' ? 5 : 3}px,color-mix(in srgb,${UKRAINE[kind].fill} 30%,transparent) 0 8px)`}
    stroke={UKRAINE[kind].stroke}
    dashed={kind === 'stale'}
  />
);

/** Only what is on the map now, named after the warning when there is just one. */
export function Legend({ snap, sourceOf, coverage, planned, regional, stations, shapes, gauges, fire, ukraine, drones }: Props) {
  const infos = [...coverage.values()];
  const kinds = new Set(planned.values());
  const weather = (state: string) => {
    const titles = new Set(snap.alerts.filter((a) => a.state === state && sourceOf(a.source).category === 'meteo').map((a) => a.title));
    return titles.size === 1 ? ([...titles][0] ?? 'Pogoda') : 'Ostrzeżenia pogodowe';
  };
  const has = (cat: string) => infos.some((i) => !i.staleOnly && !i.threat && i.categories.includes(cat));
  const abroad = (level: string) => !!ukraine && !ukraine.stale && ukraine.states.some((s) => s.level === level);
  const drawn = drones?.list.filter((d) => d.at) ?? [];
  const faded = drawn.filter((d) => drones!.stale || isOld(d, drones!.now));
  const rows = [
    infos.some((i) => i.threat) && { text: 'Zagrożenie z powietrza', mark: <Swatch {...THREAT} /> },
    has('rcb') && { text: 'Alert RCB', mark: <Swatch {...COLORS.rcb} /> },
    has('meteo') && { text: weather('active'), mark: <Swatch {...COLORS.meteo} /> },
    kinds.has('rcb') && { text: 'Zapowiedź RCB', mark: <Swatch {...PLANNED.rcb} /> },
    kinds.has('meteo') && { text: `Zapowiedź: ${weather('upcoming').toLowerCase()}`, mark: <Swatch {...PLANNED.meteo} /> },
    kinds.has('drill') && { text: 'Trening syren', mark: <Swatch {...PLANNED.drill} /> },
    infos.some((i) => i.staleOnly) && { text: 'Dane nieaktualne', mark: <Swatch fill="repeating-linear-gradient(45deg,var(--edge) 0 3px,var(--soft) 3px 6px)" stroke="var(--ink-3)" dashed /> },
    [...shapes.values()].some((s) => s.kind === 'high') && { text: `Rzeki: ${HYDRO_NAMES.high.toLowerCase()}`, mark: <Swatch {...HYDRO_SHAPES.high} /> },
    [...shapes.values()].some((s) => s.kind === 'drought') && { text: `Rzeki: ${HYDRO_NAMES.drought.toLowerCase()}`, mark: <Swatch {...HYDRO_SHAPES.drought} /> },
    gauges.some((g) => gaugeState(g) === 'warning') && { text: 'Wodowskaz: stan ostrzegawczy', mark: <span className="gauge-pin" /> },
    gauges.some((g) => gaugeState(g) === 'alarm') && { text: 'Wodowskaz: stan alarmowy', mark: <span className="gauge-pin gauge-pin--alarm" /> },
    ...([3, 2, 1] as const).map((d) => !!fire && [...fire.values()].includes(d) && { text: `Lasy: ${DEGREES[d]}`, mark: <Swatch {...FIRE[d]} /> }),
    regional.size > 0 && { text: 'Rzeki: liczba ostrzeżeń w województwie, nie w każdym powiecie', mark: <Swatch fill={REGIONAL_FILL} stroke={COLORS.hydro.stroke} /> },
    stations.some((s) => !s.alarm) && { text: 'Stacja GIOŚ: poziom informowania', mark: <span className="station-pin station-pin--dot" /> },
    stations.some((s) => s.alarm) && { text: 'Stacja GIOŚ: poziom alarmowy', mark: <span className="station-pin station-pin--dot station-pin--alarm" /> },
    abroad('red') && { text: 'Ukraina: poziom czerwony (rakiety lub zmasowany atak)', mark: <UaSwatch kind="red" /> },
    abroad('yellow') && { text: 'Ukraina: poziom żółty (drony)', mark: <UaSwatch kind="yellow" /> },
    !!ukraine && !ukraine.stale && ukraine.states.some((s) => s.partial) && { text: 'Ukraina: linia przerywana, alarm w części obwodu', mark: <Swatch fill="transparent" stroke="var(--ink-3)" dashed /> },
    !!ukraine?.standing.some((s) => !s.partial && !ukraine.states.some((x) => x.uid === s.uid)) && { text: 'Ukraina: alarm trwa stale, ponad dwa tygodnie', mark: <UaSwatch kind="standing" /> },
    !!ukraine?.stale && ukraine.states.length > 0 && { text: 'Ukraina: ostatnie znane alarmy, dane nieaktualne', mark: <UaSwatch kind="stale" /> },
    ...(['uav', 'recon', 'fpv'] satisfies DroneKind[]).map((k) => drawn.some((d) => d.kind === k && !faded.includes(d)) && { text: `Ukraina: ${kindName(k).replace('Dron', 'dron')}, pozycja przybliżona`, mark: <DroneMark kind={k} /> }),
    faded.length > 0 && { text: 'Ukraina: dron, pozycja starsza niż kilka minut', mark: <DroneMark kind="uav" old /> },
  ].filter((r) => !!r);
  if (!rows.length) return null;
  return (
    <ul className="legend" id="legend" aria-label="Legenda mapy">
      {rows.map((r) => (
        <li key={r.text}>
          {r.mark}
          {r.text}
        </li>
      ))}
    </ul>
  );
}
