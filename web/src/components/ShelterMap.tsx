import L from 'leaflet';
import { useEffect, useRef } from 'react';
import { fromGrid, toGrid } from '../model/puwg1992';
import type { Shelter, Spot } from '../model/shelters';

// The state map for phones and web (GUGiK), served in the Polish grid only.
const TILES = 'https://mapy.geoportal.gov.pl/wss/service/WMTS/guest/wmts/G2_MOBILE_500?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=G2_MOBILE_500&STYLE=default&FORMAT=image/png&TILEMATRIXSET=EPSG:2180&TILEMATRIX=EPSG:2180:{z}&TILEROW={y}&TILECOL={x}';
/** Pixels per metre at each level, from the service's scale denominators. */
const SCALES = [30238155.714285716, 15119077.857142858, 7559538.928571429, 3779769.4642857146, 1889884.7321428573, 944942.3660714286, 472471.1830357143, 236235.59151785716, 94494.23660714286, 47247.11830357143, 23623.559151785714, 9449.423660714287, 4724.711830357143, 1889.8847321428573, 944.9423660714286].map((d) => 1 / (d * 0.00028));

const CRS = L.extend({}, L.CRS, {
  code: 'EPSG:2180',
  infinite: false,
  projection: {
    project: (p: L.LatLng) => {
      const { x, y } = toGrid(p.lat, p.lng);
      return L.point(x, y);
    },
    unproject: (p: L.Point) => {
      const { lat, lon } = fromGrid(p.x, p.y);
      return L.latLng(lat, lon);
    },
    bounds: L.bounds([100_000, 100_000], [900_000, 850_000]),
  },
  transformation: new (L.Transformation as unknown as new (a: number, b: number, c: number, d: number) => L.Transformation)(1, -100_000, -1, 850_000),
  scale: (zoom: number) => {
    const low = Math.max(0, Math.min(SCALES.length - 1, Math.floor(zoom)));
    const high = Math.min(SCALES.length - 1, low + 1);
    return SCALES[low] * (SCALES[high] / SCALES[low]) ** (zoom - low);
  },
  zoom: (scale: number) => {
    const high = SCALES.findIndex((s) => s >= scale);
    if (high === 0) return 0;
    if (high < 0) return SCALES.length - 1;
    return high - 1 + Math.log(scale / SCALES[high - 1]) / Math.log(SCALES[high] / SCALES[high - 1]);
  },
  distance: (a: L.LatLng, b: L.LatLng) => L.CRS.Earth.distance(a, b),
}) as unknown as L.CRS;

interface Props {
  from: Spot & { accuracy?: number };
  /** What the blue dot is. */
  label: string;
  shelters: Shelter[];
  picked: number | null;
  onPick: (i: number) => void;
}

/** The searched place and the numbered points of the list; the list is the way in by keyboard. */
export function ShelterMap({ from, label, shelters, picked, onPick }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map>(null);
  const layer = useRef<L.LayerGroup>(null);
  const pick = useRef(onPick);
  pick.current = onPick;

  useEffect(() => {
    // One finger scrolls the page on a phone; two move the map.
    const m = L.map(el.current!, { crs: CRS, minZoom: 6, maxZoom: 14, scrollWheelZoom: false, dragging: !L.Browser.mobile, keyboard: false, zoomControl: false });
    L.control.zoom({ zoomInTitle: 'Przybliż', zoomOutTitle: 'Oddal' }).addTo(m);
    m.attributionControl.setPrefix(false);
    L.tileLayer(TILES, { tileSize: 512, minZoom: 6, maxZoom: 14, attribution: 'Mapa: <a href="https://www.geoportal.gov.pl/" target="_blank" rel="noopener">GUGiK</a>' }).addTo(m);
    layer.current = L.layerGroup().addTo(m);
    map.current = m;
    return () => void m.remove();
  }, []);

  useEffect(() => {
    const near = [from, ...shelters].map((s) => L.latLng(s.lat, s.lon));
    map.current!.fitBounds(L.latLngBounds(near), { padding: [36, 36], maxZoom: 13, animate: false });
  }, [from, shelters]);

  useEffect(() => {
    const g = layer.current!.clearLayers();
    // The nearest is drawn last, over the others.
    shelters.forEach((s, i) => {
      const icon = L.divIcon({ className: `shelter-pin shelter-pin--${s.access}${i === picked ? ' is-picked' : ''}`, html: String(i + 1), iconSize: [30, 30] });
      L.marker([s.lat, s.lon], { icon, keyboard: false, title: s.address, zIndexOffset: (i === picked ? 1000 : 0) + (shelters.length - i) * 10 }).on('click', () => pick.current(i)).addTo(g);
    });
    L.marker([from.lat, from.lon], { icon: L.divIcon({ className: 'shelter-home', iconSize: [20, 20] }), keyboard: false, title: label, zIndexOffset: 500 }).addTo(g);
    if (from.accuracy) L.circle([from.lat, from.lon], { radius: from.accuracy, color: '#1d4ed8', weight: 1, fillOpacity: 0.1, interactive: false }).addTo(g);
  }, [from, label, shelters, picked]);

  useEffect(() => {
    if (picked !== null && shelters[picked]) map.current!.panInside([shelters[picked].lat, shelters[picked].lon], { padding: [40, 40] });
  }, [picked, shelters]);

  return <div className="shelter-map" ref={el} role="group" aria-label="Mapa punktów schronienia. Te same punkty są na liście." />;
}
