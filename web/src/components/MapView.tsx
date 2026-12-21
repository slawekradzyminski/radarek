import L from 'leaflet';
import { useEffect, useImperativeHandle, useRef, type Ref } from 'react';
import { BASE_FILL, BASE_STROKE, COLORS, LIVE, POLAND_BOUNDS, PROCESSING_DOC } from '../app/config';
import type { AreaInfo } from '../types';

export interface CoverageInfo {
  count: number;
  categories: string[];
  staleOnly: boolean;
}

export interface MapHandle {
  fitPoland(): void;
  focusArea(code: string, animate?: boolean): void;
}

interface Props {
  ref?: Ref<MapHandle>;
  counties: GeoJSON.FeatureCollection<GeoJSON.Geometry, AreaInfo>;
  voivodeships: GeoJSON.FeatureCollection;
  coverage: Map<string, CoverageInfo>;
  selected: string | null;
  phone: boolean;
  /** Tooltip lines for a county; called when the tooltip opens. */
  tooltip: (code: string) => string[];
  onSelect: (code: string) => void;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function fillFor(info: CoverageInfo | undefined): string {
  if (!info) return BASE_FILL;
  if (info.staleOnly) return `url(#p-stale-${info.categories[0]})`;
  if (info.categories.length === 1) return COLORS[info.categories[0]].fill;
  return `url(#p-${info.categories.join('-')})`;
}

/**
 * The county map. Leaflet owns its DOM; React passes in what to show and the
 * effects below apply it. Layers are built once per boundary file.
 */
export function MapView({ ref, counties, voivodeships, coverage, selected, phone, tooltip, onSelect }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layers = useRef(new Map<string, L.Path>());
  const pins = useRef<L.LayerGroup | null>(null);
  const hovered = useRef<string | null>(null);
  // Latest props for Leaflet callbacks, which are bound once.
  const latest = useRef({ coverage, selected, phone, tooltip, onSelect });
  latest.current = { coverage, selected, phone, tooltip, onSelect };
  // Until the person moves the map, a resize keeps the intended framing.
  const framing = useRef({ ready: false, userMoved: false });

  const styleArea = (code: string) => {
    const layer = layers.current.get(code);
    if (!layer) return;
    const { coverage: cov, selected: sel } = latest.current;
    const info = cov.get(code);
    const isSel = sel === code;
    const hot = hovered.current === code;
    const cat = info?.categories[0];
    layer.setStyle({
      fillColor: fillFor(info),
      fillOpacity: 1,
      color: isSel ? '#0F172A' : hot ? '#334155' : info && cat ? COLORS[cat].stroke : BASE_STROKE,
      weight: isSel ? 3 : hot ? 2 : info ? 1.1 : 0.7,
      dashArray: info?.staleOnly && !isSel ? '4 3' : undefined,
    });
    if (isSel || hot) layer.bringToFront();
  };

  const fitPoland = () => {
    const pad: L.FitBoundsOptions = latest.current.phone
      ? { paddingTopLeft: [8, 56], paddingBottomRight: [8, 250] }
      : { paddingTopLeft: [24, 24], paddingBottomRight: [24, 90] };
    map.current?.fitBounds(POLAND_BOUNDS, pad);
  };

  const focusArea = (code: string, animate = true) => {
    const layer = layers.current.get(code) as unknown as L.Polygon | undefined;
    if (!layer || !map.current) return;
    const b = layer.getBounds();
    const opts: L.FitBoundsOptions = latest.current.phone
      ? { paddingTopLeft: [24, 24], paddingBottomRight: [24, 300], maxZoom: 8.5 }
      : { paddingTopLeft: [290, 60], paddingBottomRight: [70, 130], maxZoom: 8.5 };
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
      attributionControl: true,
    });
    map.current = m;
    m.attributionControl.setPrefix(false);
    m.attributionControl.addAttribution(
      'Granice: <a href="https://www.geoportal.gov.pl/pl/dane/panstwowy-rejestr-granic-prg/" target="_blank" rel="noopener">PRG, GUGiK</a> (uproszczone)',
    );
    if (LIVE) {
      m.attributionControl.addAttribution(
        `Ostrzeżenia: <a href="https://danepubliczne.imgw.pl/" target="_blank" rel="noopener">IMGW-PIB</a> (<a href="${PROCESSING_DOC}" target="_blank" rel="noopener">dane przetworzone</a>)`,
      );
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
          hovered.current = a.teryt;
          styleArea(a.teryt);
        });
        path.on('mouseout', () => {
          hovered.current = null;
          styleArea(a.teryt);
        });
        path.on('click', () => latest.current.onSelect(a.teryt));
      },
    }).addTo(m);
    L.geoJSON(voivodeships, { interactive: false, style: () => ({ color: '#7B8A9C', weight: 1.4, fill: false }) }).addTo(m);

    const labels = L.layerGroup();
    for (const f of counties.features) {
      const a = f.properties;
      const text = a.kind === 'city' ? a.label : a.label.replace(/^powiat /, 'pow. ');
      const icon = L.divIcon({ className: '', html: `<span class="area-label${a.kind === 'city' ? ' area-label--city' : ''}">${esc(text)}</span>`, iconSize: [0, 0] });
      L.marker([a.ly, a.lx], { icon, interactive: false, keyboard: false }).addTo(labels);
    }
    const toggleLabels = () => (m.getZoom() >= 8 ? labels.addTo(m) : labels.remove());
    m.on('zoomend', toggleLabels);
    pins.current = L.layerGroup().addTo(m);
    fitPoland();
    toggleLabels();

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
    m.getContainer().addEventListener('wheel', onWheel, { passive: true });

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
      m.remove();
      map.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- built once per boundary file
  }, [counties, voivodeships]);

  // Colours, outlines and count pins follow coverage and selection.
  useEffect(() => {
    for (const code of layers.current.keys()) styleArea(code);
    // Selected and covered areas on top so their outlines are not hidden.
    for (const code of coverage.keys()) layers.current.get(code)?.bringToFront();
    if (selected) layers.current.get(selected)?.bringToFront();
    const group = pins.current;
    if (!group) return;
    group.clearLayers();
    const byCode = new Map(counties.features.map((f) => [f.properties.teryt, f.properties]));
    for (const [code, info] of coverage) {
      const a = byCode.get(code);
      if (!a) continue;
      const icon = L.divIcon({
        className: '',
        html: `<span class="count-pin${info.staleOnly ? ' count-pin--stale' : ''}" aria-hidden="true">${info.count}</span>`,
        iconSize: [26, 26],
        iconAnchor: [13, 13],
      });
      L.marker([a.ly, a.lx], { icon, interactive: false, keyboard: false }).addTo(group);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- styleArea reads latest
  }, [coverage, selected, counties]);

  // The phone layout changes the paddings: frame Poland again.
  const firstPhone = useRef(true);
  useEffect(() => {
    if (firstPhone.current) {
      firstPhone.current = false;
      return;
    }
    map.current?.invalidateSize();
    fitPoland();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phone]);

  return <div id="map" ref={el} aria-label="Mapa powiatów Polski. Kliknij powiat, aby zobaczyć alerty." />;
}
