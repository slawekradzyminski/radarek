import L from 'leaflet';
import { useEffect, useImperativeHandle, useRef, type Ref, type RefObject } from 'react';
import { BASE_FILL, BASE_STROKE, COLORS, FIRE, HYDRO_SHAPES, PLANNED, REGION_STROKE, REGIONAL_FILL, RIVER, THREAT, UKRAINE } from '../app/config';
import type { CoverageInfo, Planned, StationPin } from '../model/alerts';
import type { Degree, FireAreas } from '../model/fire';
import { droneLines, isOld } from '../model/drones';
import { gaugeState, type Gauge } from '../model/gauges';
import type { HydroGeo, HydroShape } from '../model/hydro';
import { beside, besidePoland, citiesAt, clearest, fitting, type Box, type WarningLabel } from '../model/mapLabels';
import { REGIONS } from '../model/raions';
import type { PlaceState, Standing, UaBrief } from '../model/ukraine';
import type { AreaInfo } from '../types';
import { DRONE_SIZE, droneHtml, type DronesOnMap } from './DroneMark';

const POLAND_BOUNDS = L.latLngBounds([49.0, 14.1], [54.85, 24.15]);

const ALL_UKRAINE = L.latLngBounds([44.3, 22.1], [52.4, 40.3]);
/** With most of Poland beside it, where there is room. */
const WITH_POLAND = L.latLngBounds([44.3, 17.5], [54, 40.3]);
/** As far as the map can be dragged. The land in sasiedzi.json ends at 2° E; the rest of the west is room for the column. */
const EVERYTHING = L.latLngBounds([40.5, -6], [62.8, 46]);
const MIN_ZOOM = 5;

/** Where the left edge of the button goes: around Lviv, clear of the Polish border. */
const UKRAINE_BUTTON: L.LatLngTuple = [49.7, 23.6];

/** The oblasts of Ukraine and the alarms in them. */
export interface UkraineOnMap {
  geo: RegionGeo | null;
  states: PlaceState[];
  /** Regions under an alarm that has stood for weeks or years. */
  standing: Standing[];
  /** The last check is too old to say what is in force. */
  stale: boolean;
  picked: string | null;
}
export type FireGeo = FireAreas & GeoJSON.FeatureCollection<GeoJSON.Geometry, { zone: string; counties: string[] }>;
export type RegionGeo = GeoJSON.FeatureCollection<GeoJSON.Geometry, { uid: string; lx: number; ly: number }>;

export interface MapHandle {
  fitPoland(): void;
  /** `keep`: leave a map that is already close as it is. */
  focusArea(code: string, animate?: boolean, keep?: boolean): void;
}

export type Rivers = GeoJSON.FeatureCollection<GeoJSON.Geometry, { name: string; main: boolean }>;

/** The land around Poland and the names on it (points). */
export type Land = GeoJSON.FeatureCollection<GeoJSON.Geometry, { name: string; sea?: boolean; near?: GeoJSON.Position }>;

/** Below this zoom the pins lose their text. */
const CLOSE = 7.5;
/** From this zoom the oblasts under an alarm are named. */
const REGION_NAMES = 6.75;
/** Leaflet thins out each shape on its own; at its default of 1 the curves get corners. */
const SMOOTH = 0.4;
/** From this zoom the counties are named. */
const NAMES = 8;

interface Props {
  ref?: Ref<MapHandle>;
  /** The column of cards over the left of the map; on a phone it is above the map. */
  column: RefObject<HTMLElement | null>;
  counties: GeoJSON.FeatureCollection<GeoJSON.Geometry, AreaInfo>;
  voivodeships: GeoJSON.FeatureCollection<GeoJSON.Geometry, { woj: string }>;
  coverage: Map<string, CoverageInfo>;
  /** Announced warnings and siren exercises, where nothing is in force. */
  planned: Map<string, Planned>;
  /** Voivodeships with regional (hydro) warnings, by two-digit code. */
  regional: Map<string, { count: number; stale: boolean }>;
  /** GIOŚ stations with a current notice. */
  stations: StationPin[];
  /** Areas of hydro warnings to draw, by code, and their shapes. */
  shapes: Map<string, HydroShape>;
  hydroGeo: HydroGeo | null;
  land: Land | null;
  /** Names of the warnings, for the areas they colour. */
  warnings: WarningLabel[];
  /** Null until the river list is opened. */
  rivers: Rivers | null;
  /** River gauges over a threshold. */
  gauges: Gauge[];
  /** The danger of forest fires by zone; null until its list is opened. */
  fire: { geo: FireGeo; degrees: Map<string, Degree> } | null;
  /** Null while the layer is off. */
  ukraine: UkraineOnMap | null;
  /** Null while they are off or not known. */
  drones: DronesOnMap | null;
  onRegion: (uid: string) => void;
  /** Opens Ukraine; null hides the button, when it is open or not offered. */
  onUkraine: (() => void) | null;
  /** What the button says about now. */
  uaBrief: UaBrief;
  selected: string | null;
  phone: boolean;
  /** Tooltip lines for a county; called when the tooltip opens. */
  tooltip: (code: string) => string[];
  onSelect: (code: string) => void;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** The rings of a county, of one part or more. */
function ringsOf(shape: L.Polygon): L.LatLng[][] {
  const parts = shape.getLatLngs() as L.LatLng[][] | L.LatLng[][][];
  return (Array.isArray(parts[0]?.[0]) ? parts.flat(1) : parts) as L.LatLng[][];
}

function fillFor(info: CoverageInfo): string {
  if (info.threat && !info.staleOnly) return THREAT.fill;
  if (info.staleOnly) return `url(#p-stale-${info.categories[0]})`;
  if (info.categories.length === 1) return COLORS[info.categories[0]].fill;
  return `url(#p-${info.categories.join('-')})`;
}

/**
 * The county map. Leaflet owns its DOM; React passes in what to show and the
 * effects below apply it. Layers are built once per boundary file.
 */
export function MapView({ ref, column, counties, voivodeships, coverage, planned, regional, stations, shapes, hydroGeo, land, warnings, rivers, gauges, fire, ukraine, drones, onRegion, onUkraine, uaBrief, selected, phone, tooltip, onSelect }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layers = useRef(new Map<string, L.Path>());
  const regions = useRef(new Map<string, L.Polygon>());
  const pins = useRef<L.LayerGroup | null>(null);
  const gaugePins = useRef<L.LayerGroup | null>(null);
  // The hover outline is its own layer. Raising the hovered path instead would
  // move it in the DOM under the pointer, and the browser may then drop the click.
  const outline = useRef<L.Polygon | null>(null);
  // Latest props for Leaflet callbacks, which are bound once.
  const latest = useRef({ coverage, planned, regional, selected, phone, tooltip, onSelect, onRegion, wide: !!ukraine });
  latest.current = { coverage, planned, regional, selected, phone, tooltip, onSelect, onRegion, wide: !!ukraine };
  // Until the person moves the map, a resize keeps the intended framing.
  const framing = useRef({ ready: false, userMoved: false });

  const styleArea = (code: string) => {
    const layer = layers.current.get(code);
    if (!layer) return;
    const { coverage: cov, planned: ahead, regional: reg, selected: sel } = latest.current;
    const next = ahead.get(code);
    const info = cov.get(code);
    const isSel = sel === code;
    const cat = info?.categories[0];
    layer.setStyle({
      fillColor: info ? fillFor(info) : next ? PLANNED[next].fill : reg.has(code.slice(0, 2)) ? REGIONAL_FILL : BASE_FILL,
      fillOpacity: 1,
      color: isSel ? 'var(--ink)' : info?.threat ? THREAT.stroke : info && cat ? COLORS[cat].stroke : next ? PLANNED[next].stroke : BASE_STROKE,
      weight: isSel ? 3 : info || next ? 1.1 : 0.7,
      dashArray: info?.staleOnly && !isSel ? '4 3' : undefined,
    });
  };

  /** The part of the map under the column, from its left edge. */
  const covered = () => (latest.current.phone ? 0 : (column.current?.offsetWidth ?? 0));

  const fitPoland = (animate = false) => {
    framing.current.userMoved = false;
    const { wide, phone } = latest.current;
    const room = (map.current?.getSize().x ?? 0) - covered();
    const bounds = !wide ? POLAND_BOUNDS : room < 600 ? ALL_UKRAINE : WITH_POLAND;
    const edge = phone ? 4 : wide ? 8 : 24;
    // A phone has no room east of Poland: a little to the left, the button fits.
    const right = phone && !wide ? 62 : edge;
    const pad: L.FitBoundsOptions = { paddingTopLeft: [covered() + edge, edge], paddingBottomRight: [right, edge] };
    // Flying also when animated: fitBounds in the middle of a flight to a
    // county is lost, and the map stays close.
    if (animate) map.current?.flyToBounds(bounds, { ...pad, duration: 0.4 });
    else map.current?.fitBounds(bounds, { ...pad, animate: false });
  };

  const focusArea = (code: string, animate = true) => {
    const layer = layers.current.get(code) as unknown as L.Polygon | undefined;
    if (!layer || !map.current) return;
    framing.current.userMoved = false;
    const b = layer.getBounds();
    const pad = latest.current.phone ? 32 : 90;
    const opts: L.FitBoundsOptions = { paddingTopLeft: [covered() + pad, pad], paddingBottomRight: [pad, pad], maxZoom: 9 };
    if (animate) map.current.flyToBounds(b, { ...opts, duration: 0.6 });
    // At once: an animated change is lost when the map is resized during it.
    else map.current.fitBounds(b, { ...opts, animate: false });
  };

  useImperativeHandle(ref, () => ({
    fitPoland: () => fitPoland(true),
    focusArea: (code, animate = true, keep = false) => {
      if (keep && (map.current?.getZoom() ?? 0) >= NAMES) return;
      focusArea(code, animate);
      framing.current.ready = true;
    },
  }));

  // Build the map once per boundary file.
  useEffect(() => {
    const m = L.map(el.current!, {
      zoomControl: false,
      minZoom: MIN_ZOOM,
      maxZoom: 11,
      zoomSnap: 0.25,
      zoomDelta: 0.5,
      maxBounds: EVERYTHING,
      maxBoundsViscosity: 0.8,
      renderer: L.svg({ padding: 0.5 }),
      attributionControl: false,
      // On a phone one finger scrolls the page; two move and zoom the map.
      dragging: !latest.current.phone,
    });
    map.current = m;
    // Above the counties, below the pins; a click goes through to the county.
    for (const [name, z] of [['land', 390], ['ukraine', 390], ['land-names', 391], ['fire', 402], ['hydro', 405], ['rivers', 410], ['veil', 415], ['drones', 610]] as const) {
      const pane = m.createPane(name);
      pane.style.zIndex = String(z);
      if (name !== 'ukraine' && name !== 'drones') pane.style.pointerEvents = 'none';
    }
    // Zoom about the middle of what is in sight, not of what is under the column too.
    const zoomBy = (d: number) => m.setZoomAround(m.getSize().add([covered(), 0]).divideBy(2), m.getZoom() + d);
    m.zoomIn = (d = m.options.zoomDelta!) => zoomBy(d);
    m.zoomOut = (d = m.options.zoomDelta!) => zoomBy(-d);
    L.control.zoom({ position: 'topright', zoomInTitle: 'Przybliż', zoomOutTitle: 'Oddal' }).addTo(m);

    layers.current.clear();
    L.geoJSON(counties, {
      ...({ smoothFactor: SMOOTH } as L.PolylineOptions),
      style: (f) => ({ color: BASE_STROKE, weight: 0.7, fillColor: BASE_FILL, fillOpacity: 1, className: `area area-${(f?.properties as AreaInfo).teryt}` }),
      onEachFeature: (f, layer) => {
        const a = f.properties as AreaInfo;
        const path = layer as L.Path;
        layers.current.set(a.teryt, path);
        path.bindTooltip(
          () => {
            const [line, ...more] = latest.current.tooltip(a.teryt);
            return `${esc(a.label)}<small>${esc(line)}</small>${more.map((x) => `<small>${esc(x)}</small>`).join('')}`;
          },
          { sticky: true, direction: 'top', offset: [0, -8], className: 'area-tip', opacity: 1 },
        );
        path.on('mouseover', () => {
          outline.current?.remove();
          if (latest.current.selected === a.teryt) return;
          const shape = (path as L.Polygon).getLatLngs() as L.LatLngExpression[][];
          outline.current = L.polygon(shape, { interactive: false, fill: false, color: 'var(--ink-2)', weight: 2, className: 'area-hover' }).addTo(m);
        });
        path.on('mouseout', () => {
          outline.current?.remove();
          outline.current = null;
        });
        path.on('click', () => latest.current.onSelect(a.teryt));
      },
    }).addTo(m);
    regions.current.clear();
    L.geoJSON(voivodeships, {
      interactive: false,
      ...({ smoothFactor: SMOOTH } as L.PolylineOptions),
      style: () => ({ color: REGION_STROKE, weight: 1.1, fill: false }),
      onEachFeature: (f, layer) => regions.current.set((f.properties as { woj: string }).woj, layer as L.Polygon),
    }).addTo(m);

    const toggleLabels = () => {
      // Far out a station is a dot; closer, it names the pollutant.
      m.getContainer().classList.toggle('map--far', m.getZoom() < CLOSE);
    };
    m.on('zoomend', toggleLabels);
    pins.current = L.layerGroup().addTo(m);
    gaugePins.current = L.layerGroup().addTo(m);
    fitPoland();
    toggleLabels();
    // Leaflet's tooltip listens for focus, which makes every county a tab stop:
    // 380 of them, unnamed. The search and the panel are the way in by keyboard.
    // Only here: the paths exist once the map has a view.
    for (const path of layers.current.values()) path.getElement()?.setAttribute('tabindex', '-1');

    // The banner and the phone header change the map's size; keep the view centred.
    const resize = new ResizeObserver(() => {
      m.invalidateSize();
      const f = framing.current;
      if (f.ready && !f.userMoved) {
        if (latest.current.selected) focusArea(latest.current.selected, false);
        else fitPoland();
      }
    });
    resize.observe(el.current!);
    m.on('dragstart', () => (framing.current.userMoved = true));
    // Every way to zoom by hand; Leaflet's own events do not tell it from ours.
    const byHand = (e: Event) => {
      if (e.type === 'touchstart' && (e as TouchEvent).touches.length < 2) return;
      if (e.type === 'click' && !(e.target as Element).closest('.leaflet-control-zoom')) return;
      framing.current.userMoved = true;
    };
    const box = m.getContainer();
    const ways = ['wheel', 'touchstart', 'dblclick', 'click'];
    // Captured: Leaflet stops the clicks on its buttons.
    for (const way of ways) box.addEventListener(way, byHand, { passive: true, capture: true });

    // Frame the view once layout has settled (fonts, banner, phone header).
    let cancelled = false;
    void document.fonts.ready.then(() =>
      requestAnimationFrame(() => {
        if (cancelled) return;
        m.invalidateSize();
        if (latest.current.selected) focusArea(latest.current.selected, false);
        else fitPoland();
        framing.current.ready = true;
      }),
    );
    return () => {
      cancelled = true;
      resize.disconnect();
      for (const way of ways) box.removeEventListener(way, byHand, { capture: true });
      m.remove();
      map.current = null;
    };
    // Built once per boundary file; the callbacks read `latest`.
  }, [counties, voivodeships]);

  // Colours, outlines and count pins follow coverage and selection.
  useEffect(() => {
    for (const code of layers.current.keys()) styleArea(code);
    // Selected and covered areas on top so their outlines are not hidden.
    for (const code of [...planned.keys(), ...coverage.keys()]) layers.current.get(code)?.bringToFront();
    // Voivodeship borders over the counties, the marked (hydro) ones last.
    for (const marked of [false, true])
      for (const [code, layer] of regions.current) if (regional.has(code) === marked) layer.bringToFront();
    if (selected) {
      layers.current.get(selected)?.bringToFront();
      outline.current?.remove();
    }
    const group = pins.current;
    if (!group) return;
    group.clearLayers();
    const byCode = new Map(counties.features.map((f) => [f.properties.teryt, f.properties]));
    for (const [code, info] of coverage) {
      const a = byCode.get(code);
      // The colour already says "one"; the number is for more.
      if (!a || info.count < 2) continue;
      const icon = L.divIcon({
        className: '',
        html: `<span class="count-pin${info.staleOnly ? ' count-pin--stale' : ''}" aria-hidden="true">${info.count}</span>`,
        iconSize: [26, 26],
        iconAnchor: [13, 13],
      });
      L.marker([a.ly, a.lx], { icon, interactive: false, keyboard: false }).addTo(group);
    }
    for (const [code, layer] of regions.current) {
      const info = regional.get(code);
      layer.setStyle(info ? { color: COLORS.hydro.stroke, weight: 1.8, dashArray: info.stale ? '4 3' : undefined } : { color: REGION_STROKE, weight: 1.1, dashArray: undefined });
      if (!info) continue;
      const icon = L.divIcon({
        className: '',
        html: `<span class="region-pin${info.stale ? ' region-pin--stale' : ''}" data-woj="${esc(code)}" aria-hidden="true">${info.count}</span>`,
        iconSize: [28, 24],
        iconAnchor: [14, 12],
      });
      L.marker(layer.getCenter(), { icon, interactive: false, keyboard: false, zIndexOffset: 1000 }).addTo(group);
    }
    // Below the numbers: a count of warnings in force matters more than a past day's dot.
    for (const s of stations) {
      const icon = L.divIcon({
        className: '',
        html: `<span class="station-pin${s.alarm ? ' station-pin--alarm' : ''}${s.stale ? ' station-pin--stale' : ''}" data-station="${s.id}" aria-hidden="true"><span>${esc(s.label)}</span></span>`,
        iconSize: [0, 0],
      });
      L.marker([s.lat, s.lon], { icon, interactive: false, keyboard: false, zIndexOffset: -1000 }).addTo(group);
    }
    // styleArea reads the latest props through `latest`.
  }, [coverage, planned, regional, stations, selected, counties, voivodeships]);

  // Areas of hydro warnings: only those in force are in the DOM.
  useEffect(() => {
    if (!map.current || !hydroGeo || !shapes.size) return;
    const layer = L.geoJSON(hydroGeo, {
      pane: 'hydro',
      interactive: false,
      filter: (f) => shapes.has(f.properties.code),
      style: (f) => {
        const { kind, stale } = shapes.get(f!.properties.code)!;
        const { fill, stroke } = HYDRO_SHAPES[kind];
        return { className: `hydro-area hydro-area--${kind}`, fillColor: fill, fillOpacity: stale ? 0.25 : 0.6, color: stroke, weight: 1.2, dashArray: stale ? '4 3' : undefined };
      },
    }).addTo(map.current);
    return () => void layer.remove();
  }, [shapes, hydroGeo, counties, voivodeships]);

  // Zones of the danger of forest fires; their borders are not those of counties.
  useEffect(() => {
    const m = map.current;
    if (!m || !fire) return;
    const degreeOf = (f?: GeoJSON.Feature) => fire.degrees.get(f!.properties!.zone);
    const layer = L.geoJSON(fire.geo, {
      pane: 'fire',
      interactive: false,
      filter: (f) => !!degreeOf(f),
      style: (f) => {
        const degree = degreeOf(f) as 1 | 2 | 3;
        return { className: `fire-zone fire-zone--${degree}`, fillColor: FIRE[degree].fill, fillOpacity: 0.85, color: FIRE[degree].stroke, weight: 0.8, opacity: 0.6 };
      },
    }).addTo(m);
    // A warning keeps its own colour: its counties again, above the zones.
    const alerts = L.layerGroup().addTo(m);
    for (const code of new Set([...planned.keys(), ...coverage.keys()])) {
      const county = layers.current.get(code) as L.Polygon | undefined;
      if (!county) continue;
      const { fillColor, color, weight, dashArray } = county.options;
      L.polygon(county.getLatLngs() as L.LatLng[][], { ...({ smoothFactor: SMOOTH } as L.PolylineOptions), pane: 'fire', interactive: false, fillColor, fillOpacity: 1, color, weight, dashArray, className: 'over-fire' }).addTo(alerts);
    }
    return () => {
      layer.remove();
      alerts.remove();
    };
    // After the effect that colours the counties, whose colours it copies.
  }, [fire, coverage, planned, selected, counties, voivodeships]);

  // Rivers for orientation, only with the river list open.
  useEffect(() => {
    if (!map.current || !rivers) return;
    const layer = L.geoJSON(rivers, { pane: 'rivers', interactive: false, style: (f) => ({ className: 'river', color: RIVER, weight: f!.properties.main ? 1.6 : 0.9, fill: false }) }).addTo(map.current);
    return () => void layer.remove();
  }, [rivers, counties, voivodeships]);

  useEffect(() => {
    const group = gaugePins.current;
    if (!group) return;
    group.clearLayers();
    for (const g of gauges) {
      const alarm = gaugeState(g) === 'alarm';
      const icon = L.divIcon({ className: '', html: `<span class="gauge-pin${alarm ? ' gauge-pin--alarm' : ''}" data-gauge="${esc(g.id)}" aria-hidden="true"><span>${esc(g.name)} ${g.level} cm</span></span>`, iconSize: [0, 0] });
      L.marker([g.lat, g.lon], { icon, interactive: false, keyboard: false, zIndexOffset: alarm ? -400 : -500 }).addTo(group);
    }
  }, [gauges, counties, voivodeships]);

  // Land under everything; what is left of the background is the sea.
  useEffect(() => {
    const m = map.current;
    if (!m || !land) return;
    const layer = L.geoJSON(land, {
      pane: 'land',
      interactive: false,
      ...({ smoothFactor: SMOOTH } as L.PolylineOptions),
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
          return x > covered() + half && x < width - half && y > 10 && y < height - 10;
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
  }, [land, counties, voivodeships]);

  // Oblasts of Ukraine: under the counties, so the Polish border stays ours.
  const regionGeo = ukraine?.geo ?? null;
  useEffect(() => {
    const m = map.current;
    if (!m || !regionGeo || !ukraine) return;
    const byUid = new Map(ukraine.states.map((s) => [s.uid, s]));
    const stands = new Set(ukraine.standing.filter((s) => !s.partial).map((s) => s.uid));
    const nameOf = (uid: string) => REGIONS.find((r) => r.uid === uid)!.name;
    const group = L.layerGroup().addTo(m);
    const layer = L.geoJSON(regionGeo, {
      pane: 'ukraine',
      style: (f) => {
        const { uid } = f!.properties as { uid: string };
        const s = byUid.get(uid);
        const kind = s && (ukraine.stale ? 'stale' : s.level);
        const fill = kind ?? (stands.has(uid) ? 'standing' : undefined);
        const picked = uid === ukraine.picked;
        return {
          className: `raion raion-${uid}${fill ? ` raion--${fill}` : ''}`,
          fillColor: fill ? `url(#p-ua-${fill})` : 'var(--map-base)',
          fillOpacity: kind ? (s!.partial ? 0.45 : 1) : fill ? 1 : 0.55,
          color: picked ? 'var(--ink)' : kind ? UKRAINE[kind].stroke : 'var(--map-abroad-line)',
          weight: picked ? 3 : kind ? 1.4 : 0.8,
          dashArray: !picked && kind && (ukraine.stale || s!.partial) ? '4 3' : undefined,
        };
      },
      onEachFeature: (f, path) => {
        const { uid } = f.properties as { uid: string };
        path.bindTooltip(`Ukraina, ${esc(nameOf(uid))}`, { sticky: true, direction: 'top', offset: [0, -8], className: 'area-tip', opacity: 1 });
        path.on('click', () => latest.current.onRegion(uid));
      },
    }).addTo(m);
    // As with the counties: the list in the panel is the way in by keyboard.
    layer.eachLayer((path) => (path as L.Path).getElement()?.setAttribute('tabindex', '-1'));
    layer.eachLayer((path) => {
      const { uid } = (path as unknown as { feature: { properties: { uid: string } } }).feature.properties;
      if (byUid.has(uid)) (path as L.Path).bringToFront();
    });
    layer.eachLayer((path) => {
      if ((path as unknown as { feature: { properties: { uid: string } } }).feature.properties.uid === ukraine.picked) (path as L.Path).bringToFront();
    });
    const names = () => {
      group.clearLayers();
      if (m.getZoom() < REGION_NAMES) return;
      for (const { properties: p } of regionGeo.features) {
        if (!byUid.has(p.uid) && !stands.has(p.uid)) continue;
        const icon = L.divIcon({ className: '', html: `<span class="land-label raion-label">${esc(nameOf(p.uid).replace(/^obwód /, ''))}</span>`, iconSize: [0, 0] });
        L.marker([p.ly, p.lx], { icon, pane: 'land-names', interactive: false, keyboard: false }).addTo(group);
      }
    };
    names();
    m.on('zoomend', names);
    return () => {
      m.off('zoomend', names);
      layer.remove();
      group.remove();
    };
  }, [regionGeo, ukraine, counties, voivodeships]);

  // Drones: a mark at the last reported position. It is not moved along its
  // course, which the source mostly presumes. The panel lists them for the keyboard.
  useEffect(() => {
    const m = map.current;
    if (!m || !drones) return;
    const group = L.layerGroup().addTo(m);
    for (const d of drones.list) {
      if (!d.at) continue;
      const old = drones.stale || isOld(d, drones.now);
      const icon = L.divIcon({ className: 'drone', html: droneHtml(d.kind, d.heading, old), iconSize: [DRONE_SIZE, DRONE_SIZE] });
      const [name, ...more] = droneLines(d, drones.now);
      L.marker([d.at.lat, d.at.lon], { icon, pane: 'drones', keyboard: false, zIndexOffset: old ? -1000 : 0 })
        .bindTooltip(`${esc(name)}${more.map((x) => `<small>${esc(x)}</small>`).join('')}`, { direction: 'top', offset: [0, -16], className: 'area-tip', opacity: 1 })
        .addTo(group);
    }
    return () => void group.remove();
  }, [drones, counties, voivodeships]);

  // The layer widens the view; without it the map goes back to its place.
  const wide = !!ukraine;
  const wasWide = useRef(wide);
  useEffect(() => {
    if (wasWide.current === wide) return;
    wasWide.current = wide;
    const m = map.current!;
    // All of Ukraine needs a wider view than Poland does; on the way back the limit waits for the map.
    // So do the limits of dragging: they would push Ukraine back under the panel.
    if (wide) m.setMinZoom(4.25).setMaxBounds(undefined);
    else m.once('moveend', () => void (!latest.current.wide && m.setMinZoom(MIN_ZOOM).setMaxBounds(EVERYTHING)));
    if (!wide && latest.current.selected) focusArea(latest.current.selected);
    else fitPoland(true);
  }, [wide]);

  // The button of the layer lies on Ukraine; when that is out of view, at the edge towards it.
  const uaButton = useRef<HTMLButtonElement>(null);
  const offered = !!onUkraine;
  useEffect(() => {
    const m = map.current;
    // The name of the country would lie under the button, or over the alarms of its oblasts.
    m?.getContainer().classList.toggle('map--ukraine', offered || wide);
    const button = uaButton.current;
    if (!m || !button) return;
    const place = () => {
      const { x: width, y: height } = m.getSize();
      const [w, h] = [button.offsetWidth, button.offsetHeight];
      const at = m.latLngToContainerPoint(UKRAINE_BUTTON);
      // Below the zoom buttons in the corner.
      const top = latest.current.phone ? 8 : 112;
      const { phone, selected } = latest.current;
      const low = height - h - 8;
      // Close to a county all around is Poland: the button stays at the edge towards Ukraine.
      const south = selected ? at.y - h / 2 - 8 : m.latLngToContainerPoint(POLAND_BOUNDS.getSouthEast()).y;
      const spot = besidePoland(at, south, { w, h }, { w: width, h: height }, top, covered() + 8);
      const x = spot.x;
      // A phone's map ends at the border: there the free corner is under Przemyśl.
      const y = phone && !selected ? low : spot.y;
      button.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    };
    m.on('move zoom resize', place);
    // Also at the start, and when the page's font arrives and changes the width.
    const size = new ResizeObserver(place);
    size.observe(button, { box: 'border-box' });
    return () => {
      size.disconnect();
      m.off('move zoom resize', place);
    };
  }, [offered, wide, phone, counties, voivodeships]);

  // Close to a county, the rest of the map steps back.
  useEffect(() => {
    const m = map.current;
    const shape = selected ? (layers.current.get(selected) as L.Polygon | undefined) : undefined;
    if (!m || !shape) return;
    const world: L.LatLngTuple[] = [[30, -20], [30, 60], [70, 60], [70, -20]];
    const veil = L.polygon([world, ...ringsOf(shape)], { pane: 'veil', interactive: false, stroke: false, fillColor: 'var(--map-veil)', fillOpacity: 1, className: 'focus-veil' }).addTo(m);
    // The border again, above the rivers and areas that cross it.
    const border = L.polygon(shape.getLatLngs() as L.LatLng[][], { pane: 'veil', interactive: false, fill: false, color: 'var(--ink)', weight: 3, className: 'focus-border' }).addTo(m);
    return () => {
      veil.remove();
      border.remove();
    };
  }, [selected, counties, voivodeships]);

  // Names, the most important first; one that would cover another, a number, a
  // button or the border of the selected county waits for a closer zoom.
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    const group = L.layerGroup().addTo(m);
    const pen = document.createElement('canvas').getContext('2d')!;
    const areas = new Map(counties.features.map((f) => [f.properties.teryt, f.properties]));
    const hydro = new Map((hydroGeo?.features ?? []).filter((f) => shapes.has(f.properties.code)).map((f) => [f.properties.code, L.geoJSON(f).getBounds()]));
    const boundsOf = (code: string) => (layers.current.get(code) as L.Polygon | undefined)?.getBounds() ?? hydro.get(code);
    type Name = Box & { at: L.LatLngTuple; html: string };
    /** The middle of a label, from the point it is about. */
    const moved = (dx: number, dy: number) => `transform:translate(calc(-50% + ${Math.round(dx)}px),calc(-50% + ${Math.round(dy)}px))`;

    const draw = () => {
      group.clearLayers();
      const zoom = m.getZoom();
      const size = m.getSize();
      const view = { x: covered() + 2, y: 2, w: size.x - covered() - 4, h: size.y - 4 };
      const widthOf = (text: string, px: number) => {
        pen.font = `600 ${px}px "Inter Variable", Inter, sans-serif`;
        return pen.measureText(text).width;
      };
      const boxOf = (b: L.LatLngBounds): Box => {
        const [p, q] = [m.latLngToContainerPoint(b.getNorthWest()), m.latLngToContainerPoint(b.getSouthEast())];
        return { x: p.x, y: p.y, w: q.x - p.x, h: q.y - p.y };
      };
      const around = (at: L.LatLngExpression, w: number, h: number): Box => {
        const p = m.latLngToContainerPoint(at);
        return { x: p.x - w / 2, y: p.y - h / 2, w, h };
      };

      const taken: Box[] = [];
      for (const [code, info] of coverage) if (info.count > 1 && areas.has(code)) taken.push(around([areas.get(code)!.ly, areas.get(code)!.lx], 28, 28));
      for (const code of regional.keys()) if (regions.current.has(code)) taken.push(around(regions.current.get(code)!.getCenter(), 32, 28));
      const frame = m.getContainer().getBoundingClientRect();
      for (const el of [m.getContainer().querySelector('.leaflet-control-zoom'), uaButton.current]) {
        const r = el?.getBoundingClientRect();
        if (r) taken.push({ x: r.x - frame.x - 4, y: r.y - frame.y - 4, w: r.width + 8, h: r.height + 8 });
      }
      const mine = zoom >= NAMES && selected ? areas.get(selected) : undefined;
      if (mine) {
        for (const line of ringsOf(layers.current.get(mine.teryt) as L.Polygon)) {
          const points = line.map((p) => m.latLngToContainerPoint(p));
          points.forEach((p, i) => {
            const q = points[(i + 1) % points.length];
            const steps = Math.max(1, Math.ceil(p.distanceTo(q) / 6));
            for (let k = 0; k < steps; k++) taken.push({ x: p.x + ((q.x - p.x) * k) / steps - 3, y: p.y + ((q.y - p.y) * k) / steps - 3, w: 6, h: 6 });
          });
        }
      }

      const names: Name[][] = [];
      const label = (at: L.LatLngTuple, text: string, name: string, b: Box, extra = ''): Name => {
        const p = m.latLngToContainerPoint(at);
        const [dx, dy] = [b.x + b.w / 2 - p.x, b.y + b.h / 2 - p.y];
        return { ...b, at, html: `${extra}<span class="${name}" style="${moved(dx, dy)}">${esc(text)}</span>` };
      };
      const county = (a: AreaInfo) => {
        const at: L.LatLngTuple = [a.ly, a.lx];
        const own = a === mine;
        const text = a.kind === 'city' ? a.label : a.label.replace(/^powiat /, 'pow. ');
        const box = around(at, widthOf(text, own ? 14 : 11) + 8, own ? 18 : 15);
        const spots = [0, 24, -24].map((dy) => ({ ...box, y: box.y + dy }));
        if (own) spots.push(...beside(boxOf(boundsOf(a.teryt)!), box.w, box.h, [], 6));
        names.push(spots.map((b) => label(at, text, `area-label${a.kind === 'city' ? ' area-label--city' : ''}${own ? ' area-label--selected' : ''}`, b)));
      };

      if (mine) county(mine);
      const coloured = [...coverage.keys(), ...planned.keys()].flatMap((code) => boundsOf(code) ?? []).map(boxOf);
      for (const w of warnings) {
        const at: L.LatLngTuple = [w.lat, w.lon];
        const [width, height] = [widthOf(w.text, 13) + 20, 24];
        const on = around(at, width, height);
        const all = w.codes.map(boundsOf).filter((b) => b !== undefined);
        const area = boxOf(all.reduce((sum, b) => sum.extend(b), L.latLngBounds(at, at)));
        const over = [0, 28, -28].map((dy) => label(at, w.text, 'warning-label', { ...on, y: on.y + dy }));
        // On a small area the name would hide the colour it explains: it goes beside, with a line.
        const next = beside(area, width, height, coloured).map((b) => {
          const p = m.latLngToContainerPoint(at);
          const end = [Math.max(b.x, Math.min(p.x, b.x + b.w)) - p.x, Math.max(b.y, Math.min(p.y, b.y + b.h)) - p.y];
          const line = `<svg class="label-line" width="1" height="1" aria-hidden="true"><line x2="${Math.round(end[0])}" y2="${Math.round(end[1])}" /><circle r="2.5" /></svg>`;
          return label(at, w.text, 'warning-label', b, line);
        });
        names.push(area.w >= 2 * width && area.h >= 3 * height ? over : [...next, ...over]);
      }
      if (zoom >= NAMES) for (const city of [true, false]) for (const a of areas.values()) if (a !== mine && (a.kind === 'city') === city) county(a);
      if (zoom < NAMES)
        for (const a of citiesAt(zoom).flatMap((code) => areas.get(code) ?? [])) {
          const at: L.LatLngTuple = [a.ly, a.lx];
          const p = m.latLngToContainerPoint(at);
          const w = widthOf(a.label, 11) + 4;
          // Each box holds the dot too; the text is its part beside the dot.
          const spot = (box: Box, dx: number, dy: number): Name => ({ ...box, at, html: `<span class="city-dot"></span><span class="area-label area-label--far" style="${moved(dx, dy)}">${esc(a.label)}</span>` });
          const spots = [
            spot({ x: p.x - 4, y: p.y - 8, w: w + 10, h: 16 }, w / 2 + 5, 0),
            spot({ x: p.x - w - 6, y: p.y - 8, w: w + 10, h: 16 }, -w / 2 - 5, 0),
            spot({ x: p.x - w / 2, y: p.y - 18, w, h: 22 }, 0, -11),
            spot({ x: p.x - w / 2, y: p.y - 4, w, h: 22 }, 0, 11),
          ];
          names.push(clearest(spots, coloured));
        }
      for (const n of fitting(names, taken, view)) L.marker(n.at, { icon: L.divIcon({ className: '', html: n.html, iconSize: [0, 0] }), interactive: false, keyboard: false, zIndexOffset: 500 }).addTo(group);
    };
    draw();
    // Also after a move: a name cut off at the edge gives way, one that came into view appears.
    m.on('moveend resize', draw);
    return () => {
      m.off('moveend resize', draw);
      group.remove();
    };
  }, [warnings, coverage, planned, regional, shapes, hydroGeo, selected, offered, phone, counties, voivodeships]);

  // The phone layout changes the paddings: frame the map again.
  const wasPhone = useRef(phone);
  useEffect(() => {
    if (wasPhone.current === phone) return;
    wasPhone.current = phone;
    if (phone) map.current?.dragging.disable();
    else map.current?.dragging.enable();
    map.current?.invalidateSize();
    if (latest.current.selected) focusArea(latest.current.selected, false);
    else fitPoland();
  }, [phone]);

  return (
    <div className="map-frame">
      <div id="map" ref={el} role="region" aria-label="Mapa powiatów Polski. Kliknij powiat, aby zobaczyć alerty, albo znajdź go wyszukiwarką." />
      {onUkraine && (
        <button type="button" className={`ua-toggle ua-toggle--${uaBrief.level}`} id="ua-map-toggle" ref={uaButton} onClick={onUkraine}>
          <span className="flag flag--ua" aria-hidden="true" /> Alarmy
          <br />
          na Ukrainie
          <span className="ua-toggle__now">
            <span className={`ua__mark ua__mark--${uaBrief.level}`} aria-hidden="true" />
            {uaBrief.near ? (
              <span>
                <span className="ua-toggle__near">przy Polsce</span>
                <span className="ua-toggle__near ua-toggle__near--phone">obok</span>: {uaBrief.text}
              </span>
            ) : (
              uaBrief.text
            )}
          </span>
        </button>
      )}
    </div>
  );
}
