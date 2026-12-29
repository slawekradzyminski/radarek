import { isOld, kindName, type DroneKind, type ShownDrone } from '../model/drones';

export interface DronesOnMap {
  list: ShownDrone[];
  now: Date;
  /** The whole list is out of date. */
  stale: boolean;
}

const dot = (x: number, y: number, r: number) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;
/** What kind of drone it is; always upright, whatever its course. */
const SHAPES: Record<DroneKind, string> = {
  uav: 'M0-8 1.8-4.5 8 5V7.5H3.2L2.4 6H-2.4L-3.2 7.5H-8V5L-1.8-4.5Z',
  recon: 'M0-8C1-8 1.4-6.5 1.4-3.6L9-2V.6L1.4 .4 1 5 3.8 6.2V8H-3.8V6.2L-1 5-1.4 .4-9 .6V-2L-1.4-3.6C-1.4-6.5-1-8 0-8Z',
  fpv: `M-5.6-3.8-3.8-5.6 0-1.8 3.8-5.6 5.6-3.8 1.8 0 5.6 3.8 3.8 5.6 0 1.8-3.8 5.6-5.6 3.8-1.8 0Z${[[-5.2, -5.2], [5.2, -5.2], [-5.2, 5.2], [5.2, 5.2]].map(([x, y]) => dot(x, y, 2.9)).join('')}`,
};
/** The beak on the disc tells the course; without it the course is not known. */
const BEAK = 'M0-22.5 6.2-10H-6.2Z';
export const DRONE_SIZE = 46;
const BOX = '-23 -23 46 46';
export const droneClass = (kind: DroneKind, old?: boolean) => `drone-mark drone-mark--${kind}${old ? ' drone-mark--old' : ''}`;

/** What a mark is drawn of: the halo lies under both the beak and the disc. */
export function droneShapes(kind: DroneKind, heading: number | null): string {
  const beak = (name: string) => (heading === null ? '' : `<path class="${name}" d="${BEAK}" transform="rotate(${heading})" />`);
  return `${beak('drone-mark__halo')}<circle class="drone-mark__halo" r="12" />${beak('drone-mark__beak')}<circle class="drone-mark__disc" r="12" /><path class="drone-mark__shape" d="${SHAPES[kind]}" transform="scale(.95)" />`;
}
/** The same as DroneMark, for Leaflet. */
export const droneHtml = (kind: DroneKind, heading: number | null, old: boolean) =>
  `<svg class="${droneClass(kind, old)}" viewBox="${BOX}" aria-hidden="true">${droneShapes(kind, heading)}</svg>`;

export const DroneMark = ({ kind, old }: { kind: DroneKind; old?: boolean }) => (
  <span className="drone-key" dangerouslySetInnerHTML={{ __html: droneHtml(kind, 45, !!old) }} />
);

/** Rows of a legend for the drones now on the map. */
export function droneKey(drones: DronesOnMap | null) {
  const drawn = drones?.list.filter((d) => d.at) ?? [];
  const old = drawn.filter((d) => drones!.stale || isOld(d, drones!.now));
  return [
    ...(['uav', 'recon', 'fpv'] satisfies DroneKind[]).map((k) => drawn.some((d) => d.kind === k && !old.includes(d)) && { text: `${kindName(k)}, pozycja przybliżona`, mark: <DroneMark kind={k} /> }),
    old.length > 0 && { text: 'Dron, pozycja starsza niż kilka minut', mark: <DroneMark kind="uav" old /> },
  ].filter((r) => !!r);
}
