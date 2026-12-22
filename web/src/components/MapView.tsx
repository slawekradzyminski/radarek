import L from 'leaflet';
import { useEffect, useImperativeHandle, useRef, type Ref } from 'react';
import { BASE_FILL, BASE_STROKE, COLORS, HYDRO_SHAPES, PLANNED, REGION_STROKE, REGIONAL_FILL, RIVER, THREAT } from '../app/config';
import type { CoverageInfo, Planned, StationPin } from '../model/alerts';
import { gaugeState, type Gauge } from '../model/gauges';
import type { HydroGeo, HydroShape } from '../model/hydro';
import type { AreaInfo } from '../types';
import { MapSources } from './MapSources';

const POLAND_BOUNDS = L.latLngBounds([49.0, 14.1], [54.85, 24.15]);

export interface MapHandle {
  fitPoland(): void;
  focusArea(code: string, animate?: boolean): void;
}

export type Rivers = GeoJSON.FeatureCollection<GeoJSON.Geometry, { name: string; main: boolean }>;

/** From this zoom the shorter rivers are drawn too. */
const CLOSE = 7.5;

interface Props {
  ref?: Ref<MapHandle>;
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
  rivers: Rivers | null;
  /** The river list is open: draw also the shorter rivers. */
  allRivers: boolean;
  /** River gauges over a threshold. */
  gauges: Gauge[];
  selected: string | null;
  phone: boolean;
  /** Tooltip lines for a county; called when the tooltip opens. */
  tooltip: (code: string) => string[];
  onSelect: (code: string) => void;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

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
export function MapView({ ref, counties, voivodeships, coverage, planned, regional, stations, shapes, hydroGeo, rivers, allRivers, gauges, selected, phone, tooltip, onSelect }: Props) {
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
  const latest = useRef({ coverage, planned, regional, selected, phone, tooltip, onSelect });
  latest.current = { coverage, planned, regional, selected, phone, tooltip, onSelect };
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

  const fitPoland = () => {
    const pad: L.FitBoundsOptions = { padding: latest.current.phone ? [4, 4] : [24, 24] };
    map.current?.fitBounds(POLAND_BOUNDS, pad);
  };

  const focusArea = (code: string, animate = true) => {
    const layer = layers.current.get(code) as unknown as L.Polygon | undefined;
    if (!layer || !map.current) return;
    const b = layer.getBounds();
    const opts: L.FitBoundsOptions = { padding: latest.current.phone ? [32, 32] : [90, 90], maxZoom: 8.5 };
    if (animate) map.current.flyToBounds(b, { ...opts, duration: 0.6 });
    else map.current.fitBounds(b, opts);
  };

  useImperativeHandle(ref, () => ({
    fitPoland,
    focusArea: (code, animate = true) => {
      focusArea(code, animate);
      framing.current.ready = true;
    },
  }));

  // Build the map once per boundary file.
  useEffect(() => {
    const m = L.map(el.current!, {
      zoomControl: false,
      minZoom: 5,
      maxZoom: 11,
      zoomSnap: 0.25,
      zoomDelta: 0.5,
      maxBounds: POLAND_BOUNDS.pad(1.2),
      maxBoundsViscosity: 0.8,
      renderer: L.svg({ padding: 0.5 }),
      attributionControl: false,
      // On a phone one finger scrolls the page; two move and zoom the map.
      dragging: !latest.current.phone,
    });
    map.current = m;
    // Above the counties, below the pins; a click goes through to the county.
    for (const [name, z] of [['hydro', 405], ['rivers', 410]] as const) {
      const pane = m.createPane(name);
      pane.style.zIndex = String(z);
      pane.style.pointerEvents = 'none';
    }
    L.control.zoom({ position: 'topright', zoomInTitle: 'Przybliż', zoomOutTitle: 'Oddal' }).addTo(m);

    layers.current.clear();
    L.geoJSON(counties, {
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
      style: () => ({ color: REGION_STROKE, weight: 1.4, fill: false }),
      onEachFeature: (f, layer) => regions.current.set((f.properties as { woj: string }).woj, layer as L.Polygon),
    }).addTo(m);

    const labels = L.layerGroup();
    for (const f of counties.features) {
      const a = f.properties;
      const text = a.kind === 'city' ? a.label : a.label.replace(/^powiat /, 'pow. ');
      const icon = L.divIcon({ className: '', html: `<span class="area-label${a.kind === 'city' ? ' area-label--city' : ''}">${esc(text)}</span>`, iconSize: [0, 0] });
      L.marker([a.ly, a.lx], { icon, interactive: false, keyboard: false }).addTo(labels);
    }
    const toggleLabels = () => {
      if (m.getZoom() >= 8) labels.addTo(m);
      else labels.remove();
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
    const onWheel = () => (framing.current.userMoved = true);
    const box = m.getContainer();
    box.addEventListener('wheel', onWheel, { passive: true });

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
      box.removeEventListener('wheel', onWheel);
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
      if (!a) continue;
      const icon = L.divIcon({
        className: '',
        html: `<span class="count-pin${info.count === 1 ? ' count-pin--one' : ''}${info.staleOnly ? ' count-pin--stale' : ''}" aria-hidden="true">${info.count}</span>`,
        iconSize: [26, 26],
        iconAnchor: [13, 13],
      });
      L.marker([a.ly, a.lx], { icon, interactive: false, keyboard: false }).addTo(group);
    }
    for (const [code, layer] of regions.current) {
      const info = regional.get(code);
      layer.setStyle(info ? { color: COLORS.hydro.stroke, weight: 1.8, dashArray: info.stale ? '4 3' : undefined } : { color: REGION_STROKE, weight: 1.4, dashArray: undefined });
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

  // Rivers for orientation, the shorter ones up close or with the river list.
  useEffect(() => {
    const m = map.current;
    if (!m || !rivers) return;
    const part = (main: boolean) =>
      L.geoJSON(rivers, { pane: 'rivers', interactive: false, filter: (f) => f.properties.main === main, style: () => ({ className: 'river', color: RIVER, weight: main ? 1.6 : 0.9, fill: false }) });
    const [long, short] = [part(true).addTo(m), part(false)];
    const follow = () => void (allRivers || m.getZoom() >= CLOSE ? short.addTo(m) : short.remove());
    follow();
    m.on('zoomend', follow);
    return () => {
      m.off('zoomend', follow);
      long.remove();
      short.remove();
    };
  }, [rivers, allRivers, counties, voivodeships]);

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

  // The phone layout changes the paddings: frame Poland again.
  const firstPhone = useRef(true);
  useEffect(() => {
    if (firstPhone.current) {
      firstPhone.current = false;
      return;
    }
    if (phone) map.current?.dragging.disable();
    else map.current?.dragging.enable();
    map.current?.invalidateSize();
    fitPoland();
  }, [phone]);

  return (
    <div className="map-frame">
      <div id="map" ref={el} role="region" aria-label="Mapa powiatów Polski. Kliknij powiat, aby zobaczyć alerty, albo znajdź go wyszukiwarką." />
      <MapSources />
    </div>
  );
}
