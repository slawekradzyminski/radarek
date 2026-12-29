import L from 'leaflet';
import { useEffect, useMemo, useRef } from 'react';
import { ALL_RAIONS_URL, NEIGHBOURS_URL, PHONE_QUERY, REGIONS_URL, UKRAINE } from '../app/config';
import { useJsonFile } from '../hooks/useJsonFile';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { fitting, type Box } from '../model/mapLabels';
import { REGIONS } from '../model/raions';
import { LEVELS, raionMarks, standingText, type PlaceState, type RaionPlace, type Standing, type UaFile } from '../model/ukraine';
import { ALL_UKRAINE, AREA_TIP, REGION_NAMES, SMOOTH, UKRAINE_MIN_ZOOM, addDrones, addLand, createMap, esc, keepFramed, tipHtml, type Framing, type Land } from './baseMap';
import type { DronesOnMap } from './DroneMark';
import type { RegionGeo } from './MapView';
import { Patterns } from './Patterns';

type RaionGeo = GeoJSON.FeatureCollection<GeoJSON.Geometry, RaionPlace>;
type PolandGeo = GeoJSON.FeatureCollection;

/** Polish names as in the list of KSNG. To find one's way. */
const CITIES: [name: string, lon: number, lat: number][] = [
  ['Kijów', 30.52, 50.45],
  ['Lwów', 24.03, 49.84],
  ['Charków', 36.23, 49.99],
  ['Odessa', 30.72, 46.48],
  ['Dniepr', 35.04, 48.46],
];
/** Places in this view for the names of neighbours whose middle is out of it. */
const NEAR: Record<string, GeoJSON.Position> = { Białoruś: [27.6, 52.2], Rosja: [38.4, 51.5], Słowacja: [21.4, 48.95], Węgry: [21.2, 47.6], 'Morze Czarne': [31.5, 45] };
/** The home page has no name for its own country. */
const POLAND: Land['features'][number] = { type: 'Feature', geometry: { type: 'Point', coordinates: [19.3, 52.1] }, properties: { name: 'Polska', near: [22.5, 51.3] } };

function withNames(land: Land): Land {
  const left = { ...NEAR };
  const features = land.features.map((f) => {
    const { name } = f.properties;
    const near = f.geometry.type === 'Point' ? left[name] : undefined;
    delete left[name];
    return near ? { ...f, properties: { ...f.properties, near } } : f;
  });
  return { ...land, features: [...features, POLAND] };
}

interface Props {
  file: UaFile | null;
  now: Date;
  /** What is told of each region. */
  states: PlaceState[];
  /** Regions under an alarm that has stood for weeks or years. */
  standing: Standing[];
  /** `known`: in force now; `last`: as of a read that is out of date; `none`: nothing to colour by. */
  data: 'known' | 'last' | 'none';
  picked: string | null;
  onPick: (uid: string) => void;
  /** The shape of Poland; null until it is read. */
  poland: PolandGeo | null;
  /** Null while no drones are drawn. */
  drones: DronesOnMap | null;
  onDrone: (id: string) => void;
}

/**
 * Where the alarms are declared: raions in thin lines, the oblasts over them.
 * It moves and zooms as the map of the home page, on the same base. The list
 * under it is the way in by keyboard.
 */
export function UkraineMap(props: Props) {
  const raions = useJsonFile<RaionGeo>(ALL_RAIONS_URL, true);
  const oblasts = useJsonFile<RegionGeo>(REGIONS_URL, true);
  // Only for orientation, as Poland: without them the alarms still show.
  const around = useJsonFile<Land>(NEIGHBOURS_URL, true);
  if (raions.failed || oblasts.failed) return <p className="note">Nie udało się wczytać mapy. Wszystkie alarmy są na liście niżej.</p>;
  if (!raions.data || !oblasts.data) return <div className="ua-map" />;
  return <AlarmMap {...props} raions={raions.data} oblasts={oblasts.data} around={around.data ?? null} />;
}

function AlarmMap({ file, now, states, standing, data, picked, onPick, poland, drones, onDrone, raions, oblasts, around }: Props & { raions: RaionGeo; oblasts: RegionGeo; around: Land | null }) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const places = useRef<L.Path[]>([]);
  const outlines = useRef(new Map<string, L.Path>());
  const phone = useMediaQuery(PHONE_QUERY);
  const marks = useMemo(() => raionMarks(file, now, raions.features.map((f) => f.properties)), [file, now, raions]);

  const said = (uid: string) => {
    const s = states.find((x) => x.uid === uid);
    const old = standing.find((x) => x.uid === uid);
    const name = REGIONS.find((r) => r.uid === uid)?.name ?? '';
    if (data !== 'known') return [name];
    return [name, s ? `${LEVELS[s.level]}${s.partial ? ', część obwodu' : ''}` : old ? standingText(old, true) : 'bez alarmu'];
  };
  // Latest props for Leaflet callbacks, which are bound once.
  const latest = useRef({ said, onPick, onDrone });
  latest.current = { said, onPick, onDrone };

  useEffect(() => {
    const m = createMap(el.current!, { phone, minZoom: UKRAINE_MIN_ZOOM });
    map.current = m;
    const frame = () => void m.fitBounds(ALL_UKRAINE, { padding: phone ? [4, 4] : [12, 12], animate: false });
    frame();
    places.current = [];
    L.geoJSON(raions, {
      pane: 'ukraine',
      ...SMOOTH,
      onEachFeature: (f, layer) => {
        const { region } = f.properties as RaionPlace;
        places.current.push(layer as L.Path);
        layer.bindTooltip(() => tipHtml(latest.current.said(region)), AREA_TIP);
        layer.on('click', () => latest.current.onPick(region));
      },
    }).addTo(m);
    raions.features.forEach((f, i) => {
      const path = places.current[i].getElement()!;
      // Leaflet's tooltip makes every shape a tab stop, unnamed.
      path.setAttribute('tabindex', '-1');
      path.setAttribute('data-uid', f.properties.region);
    });
    outlines.current.clear();
    L.geoJSON(oblasts, {
      pane: 'ukraine',
      interactive: false,
      ...SMOOTH,
      style: { className: 'um-oblast', fill: false },
      onEachFeature: (f, layer) => outlines.current.set((f.properties as { uid: string }).uid, layer as L.Path),
    }).addTo(m);
    const framing: Framing = { ready: false, userMoved: false };
    const stop = keepFramed(m, framing, frame);
    return () => {
      stop();
      m.remove();
      map.current = null;
    };
  }, [raions, oblasts, phone]);

  useEffect(() => {
    places.current.forEach((place, i) => {
      const mark = data === 'none' ? null : marks[i];
      const uid = raions.features[i].properties.region;
      // Hatched, unless a new alarm gives it a colour.
      const stands = data !== 'none' && !mark && standing.some((s) => s.uid === uid && !s.partial);
      const kind = mark ? (data === 'last' ? 'stale' : mark.level) : null;
      place.setStyle({ fillColor: kind ? UKRAINE[kind].fill : stands ? 'url(#p-ua-standing)' : 'var(--map-base)', fillOpacity: mark?.partial ? 0.5 : 1, color: 'var(--map-line)', weight: 0.7 });
      const look = kind ?? (stands ? 'standing' : null);
      place.getElement()!.setAttribute('class', `leaflet-interactive um-place${look ? ` um-place--${look}` : ''}`);
    });
  }, [marks, data, standing, raions, oblasts, phone]);

  useEffect(() => {
    for (const [uid, line] of outlines.current) line.setStyle(uid === picked ? { color: 'var(--ink)', weight: 3 } : { color: 'var(--map-region)', weight: 1.3 });
    if (picked) outlines.current.get(picked)?.bringToFront();
  }, [picked, raions, oblasts, phone]);

  const land = useMemo(() => around && withNames(around), [around]);
  useEffect(() => (map.current && land ? addLand(map.current, land) : undefined), [land, raions, oblasts, phone]);

  // Poland is a neighbour as the others: one shape, without its voivodeships.
  useEffect(() => {
    if (!map.current || !poland) return;
    const parts = poland.features.flatMap(({ geometry: g }) => (g.type === 'MultiPolygon' ? g.coordinates : g.type === 'Polygon' ? [g.coordinates] : []));
    const at = L.GeoJSON.coordsToLatLngs(parts, 2) as L.LatLng[][][];
    // The border, then the land over its inner half: that hides the lines of the voivodeships.
    const shapes = [
      { className: 'um-poland', fill: false, color: 'var(--map-abroad-line)', weight: 3.6 },
      { fillColor: 'var(--map-abroad)', fillOpacity: 1, color: 'var(--map-abroad)', weight: 1.2 },
    ].map((look) => L.polygon(at, { smoothFactor: 0, pane: 'land', interactive: false, ...look }).addTo(map.current!));
    return () => shapes.forEach((s) => s.remove());
    // Each point is kept: thinned out apart, the voivodeships would show gaps. After the land, which it covers.
  }, [poland, land, raions, oblasts, phone]);

  useEffect(() => (map.current && drones ? addDrones(map.current, drones, (id) => latest.current.onDrone(id)) : undefined), [drones, raions, oblasts, phone]);

  // The cities, and closer the oblasts under an alarm, where there is room.
  const named = data === 'none' ? '' : [...states, ...standing.filter((s) => !s.partial)].map((s) => s.uid).join();
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    const group = L.layerGroup().addTo(m);
    const draw = () => {
      group.clearLayers();
      const size = m.getSize();
      const label = (lat: number, lon: number, w: number, html: string): Box & { at: L.LatLngTuple; html: string } => {
        const p = m.latLngToContainerPoint([lat, lon]);
        return { x: p.x - w / 2, y: p.y - 9, w, h: 18, at: [lat, lon], html };
      };
      const names = CITIES.map(([name, lon, lat]) => [
        label(lat, lon, name.length * 14 + 12, `<span class="city-dot"></span><span class="area-label area-label--far um-city" style="transform:translate(6px,-50%)">${name}</span>`),
      ]);
      const uids = new Set(named.split(','));
      for (const { properties: p } of oblasts.features) {
        const name = REGIONS.find((r) => r.uid === p.uid)!.name.replace(/^obwód /, '');
        // Crimea is named at each zoom: it is no city, and most of it is hatched.
        if (p.uid !== '29' && (m.getZoom() < REGION_NAMES || !uids.has(p.uid))) continue;
        names.push([label(p.ly, p.lx, name.length * 7 + 8, `<span class="land-label raion-label">${esc(name)}</span>`)]);
      }
      for (const n of fitting(names, [], { x: 0, y: 0, w: size.x, h: size.y })) L.marker(n.at, { icon: L.divIcon({ className: '', html: n.html, iconSize: [0, 0] }), pane: 'land-names', interactive: false, keyboard: false }).addTo(group);
    };
    draw();
    m.on('moveend resize', draw);
    return () => {
      m.off('moveend resize', draw);
      group.remove();
    };
  }, [named, raions, oblasts, phone]);

  return (
    <>
      <Patterns />
      <div className="ua-map map--ukraine" ref={el} role="region" aria-label="Mapa alarmów na Ukrainie według rejonów. Alarmy są też na liście poniżej." />
    </>
  );
}
