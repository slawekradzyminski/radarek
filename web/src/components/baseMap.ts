import L from 'leaflet';
import { droneLines, isOld } from '../model/drones';
import { DRONE_SIZE, droneHtml, type DronesOnMap } from './DroneMark';

// What the map of the home page and the map of /ukraina have in common: how
// they move and zoom, the land around, and the drones. Each adds what it colours.

export const ALL_UKRAINE = L.latLngBounds([44.3, 22.1], [52.4, 40.3]);
/** As far as the map can be dragged. The land in sasiedzi.json ends at 2° E; the rest of the west is room for the column. */
export const EVERYTHING = L.latLngBounds([40.5, -6], [62.8, 46]);
/** All of Ukraine needs a wider view than Poland does. */
export const UKRAINE_MIN_ZOOM = 4.25;
/** From this zoom the oblasts under an alarm are named. */
export const REGION_NAMES = 6.75;
/** Leaflet thins out each shape on its own; at its default of 1 the curves get corners. */
export const SMOOTH: L.PolylineOptions = { smoothFactor: 0.4 } as L.PolylineOptions;
/** The note at the pointer, about the area under it. */
export const AREA_TIP: L.TooltipOptions = { sticky: true, direction: 'top', offset: [0, -8], className: 'area-tip', opacity: 1 };

/** The land around Poland and the names on it (points). */
export type Land = GeoJSON.FeatureCollection<GeoJSON.Geometry, { name: string; sea?: boolean; near?: GeoJSON.Position }>;

export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const tipHtml = ([name, ...more]: string[]) => `${esc(name)}${more.map((x) => `<small>${esc(x)}</small>`).join('')}`;

/** `inset`: how much of the map, from its left edge, is under something. */
export function createMap(el: HTMLElement, { phone, minZoom, inset = () => 0 }: { phone: boolean; minZoom: number; inset?: () => number }): L.Map {
  const m = L.map(el, {
    zoomControl: false,
    minZoom,
    maxZoom: 11,
    zoomSnap: 0.25,
    zoomDelta: 0.5,
    maxBounds: EVERYTHING,
    maxBoundsViscosity: 0.8,
    renderer: L.svg({ padding: 0.5 }),
    attributionControl: false,
    // On a phone one finger scrolls the page; two move and zoom the map.
    dragging: !phone,
  });
  for (const [name, z] of [['land', 390], ['ukraine', 390], ['land-names', 391], ['drones', 610]] as const) {
    const pane = m.createPane(name);
    pane.style.zIndex = String(z);
    if (name.startsWith('land')) pane.style.pointerEvents = 'none';
  }
  // Zoom about the middle of what is in sight, not of what is covered too.
  const zoomBy = (d: number) => m.setZoomAround(m.getSize().add([inset(), 0]).divideBy(2), m.getZoom() + d);
  m.zoomIn = (d = m.options.zoomDelta!) => zoomBy(d);
  m.zoomOut = (d = m.options.zoomDelta!) => zoomBy(-d);
  L.control.zoom({ position: 'topright', zoomInTitle: 'Przybliż', zoomOutTitle: 'Oddal' }).addTo(m);
  return m;
}

export interface Framing {
  ready: boolean;
  /** The person moved the map: a resize leaves it as it is. */
  userMoved: boolean;
}

/** Frames the map again when its size changes, until the person moves it. */
export function keepFramed(m: L.Map, framing: Framing, frame: () => void): () => void {
  const resize = new ResizeObserver(() => {
    m.invalidateSize();
    if (framing.ready && !framing.userMoved) frame();
  });
  const box = m.getContainer();
  resize.observe(box);
  m.on('dragstart', () => (framing.userMoved = true));
  // Every way to zoom by hand; Leaflet's own events do not tell it from ours.
  const byHand = (e: Event) => {
    if (e.type === 'touchstart' && (e as TouchEvent).touches.length < 2) return;
    if (e.type === 'click' && !(e.target as Element).closest('.leaflet-control-zoom')) return;
    framing.userMoved = true;
  };
  const ways = ['wheel', 'touchstart', 'dblclick', 'click'];
  // Captured: Leaflet stops the clicks on its buttons.
  for (const way of ways) box.addEventListener(way, byHand, { passive: true, capture: true });

  // Frame the view once layout has settled (fonts, banner, phone header).
  let cancelled = false;
  void document.fonts.ready.then(() =>
    requestAnimationFrame(() => {
      if (cancelled) return;
      m.invalidateSize();
      frame();
      framing.ready = true;
    }),
  );
  return () => {
    cancelled = true;
    resize.disconnect();
    for (const way of ways) box.removeEventListener(way, byHand, { capture: true });
  };
}

/** Land under everything; what is left of the background is the sea. */
export function addLand(m: L.Map, land: Land, inset: () => number = () => 0): () => void {
  const layer = L.geoJSON(land, {
    pane: 'land',
    interactive: false,
    ...SMOOTH,
    style: (f) =>
      f!.geometry.type === 'MultiLineString'
        ? { className: 'land-border', color: 'var(--map-abroad-line)', weight: f!.properties.name === 'granice' ? 1.4 : 0.8, fill: false }
        : { className: 'land', fillColor: 'var(--map-abroad)', fillOpacity: 1, stroke: false },
    filter: (f) => f.geometry.type !== 'Point',
  }).addTo(m);
  const names = L.layerGroup().addTo(m);
  // Each name in the first of its places with room for it, or not at all.
  const draw = () => {
    names.clearLayers();
    const { x: width, y: height } = m.getSize();
    for (const { geometry, properties: p } of land.features) {
      if (geometry.type !== 'Point') continue;
      const half = p.name.length * 3.5 + 6;
      const fits = ([lon, lat]: GeoJSON.Position) => {
        const { x, y } = m.latLngToContainerPoint([lat, lon]);
        return x > inset() + half && x < width - half && y > 10 && y < height - 10;
      };
      const at = [geometry.coordinates, ...(p.near ? [p.near] : [])].find(fits);
      if (!at) continue;
      const icon = L.divIcon({ className: '', html: `<span class="land-label${p.sea ? ' land-label--sea' : ''}" data-name="${esc(p.name)}">${esc(p.name)}</span>`, iconSize: [0, 0] });
      L.marker([at[1], at[0]], { icon, pane: 'land-names', interactive: false, keyboard: false }).addTo(names);
    }
  };
  draw();
  m.on('moveend resize', draw);
  return () => {
    m.off('moveend resize', draw);
    layer.remove();
    names.remove();
  };
}

/**
 * Drones: a mark at the last reported position. It is not moved along its
 * course, which the source mostly presumes. The page lists them for the keyboard.
 */
export function addDrones(m: L.Map, drones: DronesOnMap, onPick?: (id: string) => void): () => void {
  const group = L.layerGroup().addTo(m);
  for (const d of drones.list) {
    if (!d.at) continue;
    const old = drones.stale || isOld(d, drones.now);
    const icon = L.divIcon({ className: 'drone', html: droneHtml(d.kind, d.heading, old), iconSize: [DRONE_SIZE, DRONE_SIZE] });
    const mark = L.marker([d.at.lat, d.at.lon], { icon, pane: 'drones', keyboard: false, zIndexOffset: old ? -1000 : 0 })
      .bindTooltip(tipHtml(droneLines(d, drones.now)), { ...AREA_TIP, sticky: false, offset: [0, -16] })
      .addTo(group);
    if (onPick) mark.on('click', () => onPick(d.id));
  }
  return () => void group.remove();
}
