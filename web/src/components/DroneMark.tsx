import { isMissile, type ShownDrone, type SkyKind } from '../model/drones';

export interface DronesOnMap {
  list: ShownDrone[];
  now: Date;
  /** The whole list is out of date. */
  stale: boolean;
}

const dot = (x: number, y: number, r: number) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;
/** What it is; always upright, whatever its course. */
const SHAPES: Record<SkyKind, string> = {
  uav: 'M0-8 1.8-4.5 8 5V7.5H3.2L2.4 6H-2.4L-3.2 7.5H-8V5L-1.8-4.5Z',
  recon: 'M0-8C1-8 1.4-6.5 1.4-3.6L9-2V.6L1.4 .4 1 5 3.8 6.2V8H-3.8V6.2L-1 5-1.4 .4-9 .6V-2L-1.4-3.6C-1.4-6.5-1-8 0-8Z',
  missile: 'M0-9C1.3-7.5 1.6-6 1.6-4.5V-1.5L6.5 1.8V3.6L1.6 2.4V6L3.6 8V9H-3.6V8L-1.6 6V2.4L-6.5 3.6V1.8L-1.6-1.5V-4.5C-1.6-6-1.3-7.5 0-9Z',
  ballistic: 'M0-9.5C2-7 2.7-5 2.7-3V3.5L5.4 6.5V9H-5.4V6.5L-2.7 3.5V-3C-2.7-5-2-7 0-9.5Z',
  kab: 'M0 9C2.6 6.5 3.4 4 3.4 1.5C3.4-1 2.2-3 1.5-4.5H4.4V-8H-4.4V-4.5H-1.5C-2.2-3-3.4-1-3.4 1.5C-3.4 4-2.6 6.5 0 9Z',
  fpv: `M-5.6-3.8-3.8-5.6 0-1.8 3.8-5.6 5.6-3.8 1.8 0 5.6 3.8 3.8 5.6 0 1.8-3.8 5.6-5.6 3.8-1.8 0Z${[[-5.2, -5.2], [5.2, -5.2], [-5.2, 5.2], [5.2, 5.2]].map(([x, y]) => dot(x, y, 2.9)).join('')}`,
};
/** The beak on the disc tells the course; without it the course is not known. */
const BEAK = 'M0-22.5 6.2-10H-6.2Z';
const MISSILE_BEAK = 'M0-26 6-15H-6Z';
export const DRONE_SIZE = 46;
export const droneClass = (kind: SkyKind, old?: boolean) => `drone-mark drone-mark--${kind}${old ? ' drone-mark--old' : ''}`;

/** What a mark is drawn of: the halo lies under both the beak and the disc. */
export function droneShapes(kind: SkyKind, heading: number | null): string {
  const beak = (name: string) => (heading === null ? '' : `<path class="${name}" d="${isMissile(kind) ? MISSILE_BEAK : BEAK}" transform="rotate(${heading})" />`);
  // Missiles on a square stood on its corner: told apart by shape, not only by colour.
  const disc = (name: string) => (isMissile(kind) ? `<rect class="${name}" x="-11.5" y="-11.5" width="23" height="23" rx="3" transform="rotate(45)" />` : `<circle class="${name}" r="12" />`);
  return `${beak('drone-mark__halo')}${disc('drone-mark__halo')}${beak('drone-mark__beak')}${disc('drone-mark__disc')}<path class="drone-mark__shape" d="${SHAPES[kind]}" transform="scale(.95)" />`;
}
/** For Leaflet. */
export const droneHtml = (kind: SkyKind, heading: number | null, old: boolean) =>
  `<svg class="${droneClass(kind, old)}" viewBox="-23 -23 46 46" aria-hidden="true">${droneShapes(kind, heading)}</svg>`;

/** In a legend: without a course. */
export const DroneMark = ({ kind, old }: { kind: SkyKind; old?: boolean }) => (
  <svg className={`drone-key ${droneClass(kind, old)}`} viewBox="-17 -17 34 34" aria-hidden="true" dangerouslySetInnerHTML={{ __html: droneShapes(kind, null) }} />
);
