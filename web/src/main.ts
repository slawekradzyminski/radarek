import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import '@fontsource-variable/inter';
import '@fontsource/space-grotesk/500.css';
import '@fontsource/space-grotesk/600.css';
import '@fontsource/space-grotesk/700.css';
import './style.css';

import {
  CATEGORY_LABEL,
  KNOWN_CATEGORIES,
  alertsWord,
  appliesWord,
  agoText,
  atNow,
  areaKindLabel,
  cardsFor,
  coverage,
  describeRevision,
  filterGap,
  filterName,
  hiddenText,
  formatDateTime,
  formatDay,
  formatShortDay,
  formatTime,
  searchAreas,
  sourceHealthText,
  spansDays,
  stateLabel,
  validityText,
  isCounty,
  wordDiff,
  type AreaCard,
} from './logic';
import type { Alert, AreaInfo, DemoData, HistoryEntry, Snapshot, Source } from './types';

// ---------- constants ----------

const COLORS: Record<string, { fill: string; stroke: string }> = {
  meteo: { fill: '#FBBF24', stroke: '#92400E' },
  rcb: { fill: '#C4B5FD', stroke: '#5B21B6' },
  hydro: { fill: '#7DD3FC', stroke: '#075985' },
};
const BASE_FILL = '#FFFFFF';
const BASE_STROKE = '#C3CDD8';
const POLAND_BOUNDS = L.latLngBounds([49.0, 14.1], [54.85, 24.15]);
const phone = window.matchMedia('(max-width: 760px)');

const ICON = {
  link: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1"/><path d="M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1"/></svg>',
  close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  warn: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 2 20h20Z"/><path d="M12 10v4M12 17h.01"/></svg>',
  ext: '↗',
};

// ---------- state ----------

interface State {
  time: string;
  selected: string | null;
  categories: Set<string>;
}

let data: DemoData;
let areas: AreaInfo[] = [];
const areaByCode = new Map<string, AreaInfo>();
const layerByCode = new Map<string, L.Path>();
let state: State;
let map: L.Map;
let pins: L.LayerGroup;
let labels: L.LayerGroup;
let hovered: string | null = null;
let initialFitDone = false;
let userMoved = false;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/**
 * Live mode follows the newest check unless the person picked an earlier one
 * on the clock. Only the followed snapshot is aged by the clock; a picked
 * moment shows exactly what was known then.
 */
const following = () => LIVE && state.time === data.default_time;
const snap = (): Snapshot => {
  const raw = data.snapshots.find((s) => s.at === state.time)!;
  return following() ? atNow(raw, data.sources, new Date()) : raw;
};
const sourceOf = (id: string): Source => data.sources.find((s) => s.id === id)!;
const nameOf = (code: string) => areaByCode.get(code)?.label ?? data.areas[code]?.label ?? code;
const availableCategories = () => new Set(data.sources.map((s) => s.category));

// ---------- boot ----------

/**
 * IMGW meteo warnings by default (served by the Worker from KV, or in dev from
 * data/imgw/view.json); the fictional demo with `?dane=demo`.
 */
const DEMO = new URLSearchParams(location.search).get('dane') === 'demo';
const LIVE = !DEMO;
const PROCESSING_DOC = 'https://github.com/slawekradzyminski/radarek/blob/main/docs/przetwarzanie-danych.md';

async function boot() {
  if (DEMO) document.title = 'Radarek · demo mapy ostrzeżeń';
  if (LIVE) {
    const badge = document.querySelector('.demo-badge') as HTMLElement;
    badge.textContent = 'Dane IMGW-PIB';
    badge.title = 'Ostrzeżenia meteorologiczne i hydrologiczne IMGW-PIB, sprawdzane co 10 minut';
    badge.classList.add('demo-badge--live');
    $('attribution').hidden = false;
  }
  const [demo, counties, voivodeships] = await Promise.all([
    fetch(LIVE ? '/data/imgw.json' : '/data/demo.json').then(ok),
    fetch('/geo/powiaty.geojson').then(ok),
    fetch('/geo/wojewodztwa.geojson').then(ok),
  ]);
  data = demo as DemoData;
  const fc = counties as GeoJSON.FeatureCollection<GeoJSON.Geometry, AreaInfo>;
  areas = fc.features.map((f) => f.properties);
  areas.forEach((a) => areaByCode.set(a.teryt, a));

  state = readUrl();
  buildPatterns();
  buildMap(fc, voivodeships as GeoJSON.FeatureCollection);
  buildFilters();
  buildLegend();
  buildSearch();
  buildSheet();
  render();
  if (LIVE) keepFresh();
  if (state.selected) ($('search') as HTMLInputElement).value = areaByCode.get(state.selected)!.label;
  // Frame the view once layout has settled (fonts, banner, phone header).
  await document.fonts.ready;
  requestAnimationFrame(() => {
    map.invalidateSize();
    if (state.selected) focusArea(state.selected, false);
    else fitPoland();
    initialFitDone = true;
  });
}

// ---------- live refresh ----------

/** The Worker checks IMGW every 10 minutes; the page asks for its file every 5. */
const REFETCH_MS = 5 * 60_000;
/** How often the open page re-ages the followed snapshot against the clock. */
const AGE_MS = 60_000;
let lastFetch = Date.now();
let shown = '';

/** What the followed view shows, so ageing re-renders only when it changes. */
function signature(): string {
  const s = snap();
  return [data.default_time, state.time, ...s.sources.map((x) => x.state), ...s.alerts.map((a) => a.state)].join('|');
}

/** At most one request at a time, so an answer can never arrive after a newer one. */
let inFlight: Promise<void> | null = null;
const FETCH_TIMEOUT_MS = 20_000;

function refetch(): Promise<void> {
  inFlight ??= (async () => {
    lastFetch = Date.now();
    let next: DemoData;
    try {
      next = (await fetch('/data/imgw.json', { cache: 'no-store', signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) }).then(
        ok,
      )) as DemoData;
    } catch (err) {
      // Keep the last data; ageing marks the source stale after stale_after_minutes.
      console.warn('IMGW refresh failed', err);
      return;
    }
    // Any different file is taken, older ones too: a rollback publishes an earlier check.
    if (next.default_time === data.default_time) return;
    const wasFollowing = following();
    data = next;
    if (wasFollowing || !data.clock.includes(state.time)) state.time = data.default_time;
    $('clock').innerHTML = '';
    writeUrl();
    render();
    shown = signature();
  })().finally(() => {
    inFlight = null;
  });
  return inFlight;
}

/** Re-render if the followed view has aged; otherwise just refresh "N min temu". */
function age() {
  if (!following()) return;
  if (signature() !== shown) {
    render();
    shown = signature();
  } else renderHealth();
}

/** Age the view at once, then fetch when due and age again with what came. */
async function tick(fetchAfterMs: number) {
  age();
  if (!inFlight && Date.now() - lastFetch >= fetchAfterMs) {
    await refetch();
    age();
  }
}

function keepFresh() {
  shown = signature();
  setInterval(() => void tick(REFETCH_MS), AGE_MS);
  // Back to a tab that slept in the background: catch up at once.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void tick(30_000);
  });
}

async function ok(r: Response) {
  if (!r.ok) throw new Error(`${r.url}: HTTP ${r.status}`);
  return r.json();
}

function readUrl(): State {
  const p = new URLSearchParams(location.search);
  const time = data.clock.includes(p.get('czas') ?? '') ? p.get('czas')! : data.default_time;
  const sel = p.get('powiat');
  return {
    time,
    selected: sel && areaByCode.has(sel) ? sel : null,
    categories: availableCategories(),
  };
}

function writeUrl() {
  const p = new URLSearchParams();
  if (DEMO) p.set('dane', 'demo');
  if (state.selected) p.set('powiat', state.selected);
  if (state.time !== data.default_time) p.set('czas', state.time);
  const q = p.toString();
  history.replaceState(null, '', q ? `?${q}` : location.pathname);
}

function shareUrl(): string {
  const p = new URLSearchParams();
  if (DEMO) p.set('dane', 'demo');
  if (state.selected) p.set('powiat', state.selected);
  // Demo only: the clock is part of what the person saw. Live check times expire.
  if (DEMO) p.set('czas', state.time);
  return `${location.origin}${location.pathname}?${p}`;
}

// ---------- map ----------

/** SVG patterns for counties covered by several kinds of alerts or by stale data. */
function buildPatterns() {
  const defs: string[] = [];
  const combos = [['meteo', 'rcb'], ['meteo', 'hydro'], ['rcb', 'hydro'], ['meteo', 'rcb', 'hydro']];
  for (const c of combos) {
    const w = 7 * c.length;
    const stripes = c.map((k, i) => `<rect x="${i * 7}" width="7" height="${w}" fill="${COLORS[k].fill}"/>`).join('');
    defs.push(`<pattern id="p-${c.join('-')}" patternUnits="userSpaceOnUse" width="${w}" height="${w}" patternTransform="rotate(45)">${stripes}</pattern>`);
  }
  for (const k of Object.keys(COLORS)) {
    defs.push(
      `<pattern id="p-stale-${k}" patternUnits="userSpaceOnUse" width="8" height="8" patternTransform="rotate(45)"><rect width="8" height="8" fill="${COLORS[k].fill}" opacity=".45"/><rect width="3" height="8" fill="#64748B" opacity=".55"/></pattern>`,
    );
  }
  $('patterns').innerHTML = `<defs>${defs.join('')}</defs>`;
}

function fillFor(info: { categories: string[]; staleOnly: boolean } | undefined): string {
  if (!info) return BASE_FILL;
  if (info.staleOnly) return `url(#p-stale-${info.categories[0]})`;
  if (info.categories.length === 1) return COLORS[info.categories[0]].fill;
  return `url(#p-${info.categories.join('-')})`;
}

function buildMap(counties: GeoJSON.FeatureCollection<GeoJSON.Geometry, AreaInfo>, voiv: GeoJSON.FeatureCollection) {
  map = L.map('map', {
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
  map.attributionControl.setPrefix(false);
  map.attributionControl.addAttribution('Granice: <a href="https://www.geoportal.gov.pl/pl/dane/panstwowy-rejestr-granic-prg/" target="_blank" rel="noopener">PRG, GUGiK</a> (uproszczone)');
  if (LIVE) {
    map.attributionControl.addAttribution(`Ostrzeżenia: <a href="https://danepubliczne.imgw.pl/" target="_blank" rel="noopener">IMGW-PIB</a> (<a href="${PROCESSING_DOC}" target="_blank" rel="noopener">dane przetworzone</a>)`);
  }
  L.control.zoom({ position: 'topright', zoomInTitle: 'Przybliż', zoomOutTitle: 'Oddal' }).addTo(map);

  L.geoJSON(counties, {
    style: (f) => ({
      color: BASE_STROKE,
      weight: 0.7,
      fillColor: BASE_FILL,
      fillOpacity: 1,
      className: `area area-${(f?.properties as AreaInfo).teryt}`,
    }),
    onEachFeature: (f, layer) => {
      const a = f.properties as AreaInfo;
      const path = layer as L.Path;
      layerByCode.set(a.teryt, path);
      path.bindTooltip(() => tooltipFor(a.teryt), { sticky: true, direction: 'top', offset: [0, -8], className: 'area-tip', opacity: 1 });
      path.on('mouseover', () => { hovered = a.teryt; styleArea(a.teryt); });
      path.on('mouseout', () => { hovered = null; styleArea(a.teryt); });
      path.on('click', () => select(a.teryt, { fly: false }));
    },
  }).addTo(map);

  L.geoJSON(voiv, { interactive: false, style: () => ({ color: '#7B8A9C', weight: 1.4, fill: false }) }).addTo(map);
  labels = L.layerGroup();
  for (const a of areas) {
    const icon = L.divIcon({
      className: '',
      html: `<span class="area-label${a.kind === 'city' ? ' area-label--city' : ''}">${esc(a.kind === 'city' ? a.label : a.label.replace(/^powiat /, 'pow. '))}</span>`,
      iconSize: [0, 0],
    });
    L.marker([a.ly, a.lx], { icon, interactive: false, keyboard: false }).addTo(labels);
  }
  const toggleLabels = () => {
    if (map.getZoom() >= 8) labels.addTo(map);
    else labels.remove();
  };
  map.on('zoomend', toggleLabels);
  pins = L.layerGroup().addTo(map);
  fitPoland();
  toggleLabels();
  // The banner and the phone header change the map's size; keep the view centred.
  new ResizeObserver(() => {
    map.invalidateSize();
    // Until the person moves the map, keep the intended framing.
    if (initialFitDone && !userMoved) {
      if (state.selected) focusArea(state.selected, false);
      else fitPoland();
    }
  }).observe($('map'));
  map.on('dragstart', () => (userMoved = true));
  map.getContainer().addEventListener('wheel', () => (userMoved = true), { passive: true });
}

function fitPoland() {
  const pad: L.FitBoundsOptions = phone.matches
    ? { paddingTopLeft: [8, 56], paddingBottomRight: [8, 250] }
    : { paddingTopLeft: [24, 24], paddingBottomRight: [24, 90] };
  map.fitBounds(POLAND_BOUNDS, pad);
}

function tooltipFor(code: string): string {
  const a = areaByCode.get(code)!;
  const info = coverage(snap(), data.sources, state.categories).get(code);
  const n = info?.count ?? 0;
  const gap = filterGap(snap(), data.sources, code, state.categories);
  let line = n ? `${n} ${alertsWord(n)} ${appliesWord(n)}` : 'Brak alertów w podłączonych źródłach';
  if (gap.inForce) line = n ? `${line} · filtr ukrywa ${gap.inForce}` : `Brak wyników dla filtra · ukryto ${hiddenText(gap)}`;
  return `${esc(a.label)}<small>${line}</small>`;
}

function styleArea(code: string) {
  const layer = layerByCode.get(code);
  if (!layer) return;
  const info = coverage(snap(), data.sources, state.categories).get(code);
  const sel = state.selected === code;
  const hot = hovered === code;
  const cat = info?.categories[0];
  layer.setStyle({
    fillColor: fillFor(info),
    fillOpacity: 1,
    color: sel ? '#0F172A' : hot ? '#334155' : info && cat ? COLORS[cat].stroke : BASE_STROKE,
    weight: sel ? 3 : hot ? 2 : info ? 1.1 : 0.7,
    dashArray: info?.staleOnly && !sel ? '4 3' : undefined,
  });
  if (sel || hot) layer.bringToFront();
}

function renderMap() {
  const cov = coverage(snap(), data.sources, state.categories);
  for (const code of layerByCode.keys()) styleArea(code);
  // Selected and covered areas on top so their outlines are not hidden.
  for (const code of cov.keys()) layerByCode.get(code)?.bringToFront();
  if (state.selected) layerByCode.get(state.selected)?.bringToFront();

  pins.clearLayers();
  for (const [code, info] of cov) {
    const a = areaByCode.get(code);
    if (!a) continue;
    const icon = L.divIcon({
      className: '',
      html: `<span class="count-pin${info.staleOnly ? ' count-pin--stale' : ''}" aria-hidden="true">${info.count}</span>`,
      iconSize: [26, 26],
      iconAnchor: [13, 13],
    });
    L.marker([a.ly, a.lx], { icon, interactive: false, keyboard: false }).addTo(pins);
  }
}

function focusArea(code: string, animate = true) {
  const layer = layerByCode.get(code) as unknown as L.Polygon | undefined;
  if (!layer) return;
  const b = layer.getBounds();
  const opts: L.FitBoundsOptions = phone.matches
    ? { paddingTopLeft: [24, 24], paddingBottomRight: [24, 300], maxZoom: 8.5 }
    : { paddingTopLeft: [290, 60], paddingBottomRight: [70, 130], maxZoom: 8.5 };
  if (animate) map.flyToBounds(b, { ...opts, duration: 0.6 });
  else map.fitBounds(b, opts);
}

// ---------- selection ----------

function select(code: string | null, opts: { fly?: boolean } = {}) {
  const prev = state.selected;
  state.selected = code;
  if (prev) styleArea(prev);
  if (code) {
    styleArea(code);
    layerByCode.get(code)?.bringToFront();
    if (opts.fly) focusArea(code);
  } else {
    fitPoland();
  }
  ($('search') as HTMLInputElement).value = code ? areaByCode.get(code)!.label : '';
  writeUrl();
  renderPanel();
  if (code && phone.matches) setSheet(true);
}

// ---------- filters, legend, clock, health ----------

function buildFilters() {
  const el = $('filters');
  const label = document.createElement('span');
  label.className = 'visually-hidden';
  label.textContent = 'Rodzaj ostrzeżenia:';
  el.append(label);
  const avail = availableCategories();
  for (const cat of KNOWN_CATEGORIES) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip';
    b.dataset.cat = cat;
    if (!avail.has(cat)) {
      b.disabled = true;
      b.title = 'To źródło nie jest jeszcze podłączone';
      b.innerHTML = `${CATEGORY_LABEL[cat]} · niepodłączone`;
    }
    b.addEventListener('click', () => {
      if (state.categories.has(cat) && state.categories.size === 1) {
        state.categories = availableCategories(); // last one off → show all again
      } else if (state.categories.size === avail.size) {
        state.categories = new Set([cat]); // from "all" → only this kind
      } else if (state.categories.has(cat)) {
        state.categories.delete(cat);
      } else {
        state.categories.add(cat);
      }
      render();
    });
    el.append(b);
  }
}

function renderFilters() {
  const s = snap();
  const avail = availableCategories();
  const all = state.categories.size === avail.size;
  for (const b of $('filters').querySelectorAll<HTMLButtonElement>('.chip')) {
    const cat = b.dataset.cat!;
    if (!avail.has(cat)) continue;
    const n = s.alerts.filter((a) => a.state === 'active' && sourceOf(a.source).category === cat).length;
    b.setAttribute('aria-pressed', String(!all && state.categories.has(cat)));
    b.innerHTML = `<span class="chip__swatch" style="background:${COLORS[cat].fill}"></span>${CATEGORY_LABEL[cat]} <span class="chip__count">${n}</span>`;
    b.setAttribute('aria-label', `${CATEGORY_LABEL[cat]}: ${n} ${alertsWord(n)}${!all && state.categories.has(cat) ? ', filtr włączony' : ''}`);
  }
}

function buildLegend() {
  // Hydro is listed per voivodeship in the panel and has no colour on the map.
  const hydro = data.sources.some((s) => s.category === 'hydro');
  const rows = data.sources
    .map((s) => s.category)
    .filter((c, i, arr) => arr.indexOf(c) === i && c !== 'hydro')
    .map((c) => `<div class="legend__row"><span class="legend__swatch" style="background:${COLORS[c].fill};border-color:${COLORS[c].stroke}"></span>${CATEGORY_LABEL[c]}</div>`)
    .join('');
  $('legend-body').innerHTML = `
    ${rows}
    <div class="legend__row"><span class="legend__swatch" style="background:repeating-linear-gradient(45deg,${COLORS.meteo.fill} 0 4px,${COLORS.rcb.fill} 4px 8px)"></span>Kilka rodzajów naraz</div>
    <div class="legend__row"><span class="legend__swatch" style="background:repeating-linear-gradient(45deg,#cbd5e1 0 3px,#f8fafc 3px 6px);border-style:dashed"></span>Dane nieaktualne</div>
    <div class="legend__row"><span class="count-pin legend__pin">2</span>Liczba obowiązujących alertów</div>
    <p class="legend__note">Kolor oznacza rodzaj, nie stopień. Stopnie podajemy w skali wydawcy.${hydro ? ' Ostrzeżenia hydrologiczne nie mają koloru: są na liście po wybraniu powiatu.' : ''}</p>`;
  const legend = $('legend') as HTMLDetailsElement;
  legend.open = !phone.matches;
}

function buildClock() {
  const el = $('clock');
  el.innerHTML = `
    <div class="clock__label"><strong>${LIVE ? 'Sprawdzenia IMGW' : 'Zegar demo'}</strong> <span class="long" id="clock-day-long"></span><span class="short" id="clock-day-short"></span><span class="clock__health" id="clock-health"></span></div>
    <div class="clock__steps"></div>
    <div class="clock__note" id="clock-note"></div>`;
  const steps = el.querySelector('.clock__steps')!;
  // Around midnight the moments fall on two days: each button then names its day.
  const days = spansDays(data.clock);
  for (const t of data.clock) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'clock__step';
    b.dataset.time = t;
    b.textContent = days ? `${formatShortDay(t)} ${formatTime(t)}` : formatTime(t);
    b.setAttribute(
      'aria-label',
      `Pokaż stan o ${formatTime(t)} czasu polskiego${days ? `, ${formatDay(t)}` : ''}`,
    );
    b.addEventListener('click', () => {
      state.time = t;
      writeUrl();
      render();
    });
    b.addEventListener('keydown', (e) => {
      const i = data.clock.indexOf(state.time);
      const next = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : -1;
      if (next >= 0 && next < data.clock.length && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
        e.preventDefault();
        state.time = data.clock[next];
        writeUrl();
        render();
        (steps.children[next] as HTMLElement).focus();
      }
    });
    steps.append(b);
  }
}

function renderClock() {
  if (!$('clock').childElementCount) buildClock();
  for (const b of $('clock').querySelectorAll<HTMLButtonElement>('.clock__step')) {
    b.setAttribute('aria-pressed', String(b.dataset.time === state.time));
  }
  // The day of the moment shown, not of the newest check.
  $('clock-day-long').textContent = `${formatDay(state.time)}, czas polski`;
  // Phones: day and month only, so the check time and delay fit beside it.
  $('clock-day-short').textContent = `${formatShortDay(state.time)}, czas polski`;
  const s = snap();
  const active = s.alerts.filter((a) => a.state === 'active').length;
  const upcoming = s.alerts.filter((a) => a.state === 'upcoming').length;
  const ended = s.alerts.length - active - upcoming;
  const parts = [`${active} ${alertsWord(active)} ${appliesWord(active)}`];
  if (ended) parts.push(`${ended} ${ended === 1 ? 'odwołany lub zakończony' : 'odwołane lub zakończone'}`);
  if (upcoming) parts.push(`${upcoming} ${upcoming === 1 ? 'zaplanowany' : 'zaplanowane'}`);
  $('clock-note').textContent = parts.join(' · ');
}

/** The moment health texts are relative to: now when following, else the picked check. */
const healthNow = () => (following() ? new Date() : new Date(state.time));

function renderHealth() {
  const s = snap();
  const bad = s.sources.filter((x) => x.state !== 'current');
  const latest = s.sources.map((x) => x.last_success).filter(Boolean).sort().at(-1);
  $('health').innerHTML = bad.length
    ? `<span class="dot dot--warn"></span><span><span class="long">${bad.length === 1 ? '1 źródło' : `${bad.length} źródła`} bez aktualnych danych</span><span class="short">Dane nieaktualne</span></span>`
    : `<span class="dot"></span><span><span class="long">Źródła sprawdzone </span><span class="short">Sprawdzono </span>${latest ? formatTime(latest) : '—'}${
        // The delay of the data, not only the hour, while following the newest check.
        latest && following() ? `<span class="ago"> · ${agoText(latest, new Date())}</span>` : ''
      }</span>`;

  $('clock-health').innerHTML = $('health').innerHTML;
  const banner = $('banner');
  if (bad.length) {
    banner.hidden = false;
    banner.innerHTML = `${ICON.warn}<span>${bad.map((x) => esc(sourceHealthText(x, sourceOf(x.id), healthNow()))).join('<br>')}. Pokazujemy ostatni poprawny stan — brak danych nie oznacza braku zagrożeń.</span>`;
  } else {
    banner.hidden = true;
  }

  $('sources').innerHTML = s.sources
    .map((x) => `<div><span class="dot${x.state === 'current' ? '' : ' dot--warn'}"></span>${esc(sourceHealthText(x, sourceOf(x.id), healthNow()))}</div>`)
    .join('');
}

// ---------- panel ----------

function renderPanel() {
  const s = snap();
  const code = state.selected;
  const cards = cardsFor(s, data.sources, code, state.categories);
  // Voivodeship-wide warnings (hydro) are listed apart and not counted as the county's.
  const regional = code
    ? cards.filter((c) => c.regional)
    : cards.filter((c) => c.alert.areas.length && !c.alert.areas.some(isCounty));
  const own = code ? cards.filter((c) => !c.regional) : cards.filter((c) => !regional.includes(c));
  const active = own.filter((c) => c.coversNow).length;
  const regionalActive = regional.filter((c) => c.coversNow).length;
  const gap = filterGap(s, data.sources, code, state.categories);
  const head = $('panel-head');

  if (code) {
    const a = areaByCode.get(code)!;
    const cancelled = own.filter((c) => c.alert.state === 'cancelled').length;
    const expired = own.filter((c) => c.alert.state === 'expired').length;
    const upcoming = own.filter((c) => c.alert.state === 'upcoming').length;
    const left = own.length - active - cancelled - expired - upcoming;
    const bits = [
      active
        ? `${active} ${active === 1 ? 'obowiązujący alert' : active <= 4 ? 'obowiązujące alerty' : 'obowiązujących alertów'}`
        : gap.inForce
          ? `Brak wyników dla filtra ${filterName(state.categories)}`
          : regionalActive
            ? 'Brak obowiązujących alertów dla powiatu'
            : 'Brak obowiązujących alertów',
      cancelled ? `${cancelled} ${cancelled === 1 ? 'odwołany' : 'odwołane'}` : '',
      expired ? `${expired} ${expired === 1 ? 'wygasły' : 'wygasłe'}` : '',
      upcoming ? `${upcoming} ${upcoming === 1 ? 'zaplanowany' : 'zaplanowane'}` : '',
      gap.total ? (active || !gap.inForce ? `filtr ukrywa ${gap.total}` : `ukryto ${hiddenText(gap)}`) : '',
      left ? `${left} już nie ${left === 1 ? 'obejmuje' : 'obejmują'} obszaru` : '',
      regionalActive ? `${regionalActive} ${hydroWord(regionalActive)} w województwie` : '',
    ].filter(Boolean);
    const summary = cards.length || gap.total ? bits.join(' · ') : 'Brak alertów z podłączonych źródeł';
    head.innerHTML = `
      <span class="kicker">${areaKindLabel(a)} · TERYT ${a.teryt}</span>
      <div class="panel__title-row">
        <h1>${esc(a.label)}</h1>
        <button class="btn" id="copy-link" type="button" aria-label="Kopiuj link do: ${esc(a.label)}">${ICON.link}<span class="label">Kopiuj link</span></button>
        <button class="btn btn--ghost" id="clear" type="button" aria-label="Wróć do całej Polski">${ICON.close}</button>
      </div>
      <p class="panel__summary">${summary}</p>`;
    $('copy-link').addEventListener('click', (e) => { e.stopPropagation(); copyLink(); });
    $('clear').addEventListener('click', (e) => { e.stopPropagation(); select(null); });
  } else {
    const areasCovered = coverage(s, data.sources, state.categories).size;
    head.innerHTML = `
      <span class="kicker">Cała Polska</span>
      <div class="panel__title-row"><h1>Wybierz powiat</h1></div>
      <p class="panel__summary">${active} ${alertsWord(active)} ${appliesWord(active)} w ${areasCovered} ${areasCovered === 1 ? 'powiecie' : 'powiatach'}${regionalActive ? `, ${regionalActive} ${hydroWord(regionalActive)} w województwach` : ''}${gap.total ? ` (filtr ukrywa ${gap.total})` : ''}. Kliknij obszar na mapie lub wyszukaj nazwę.</p>`;
  }

  const list = $('cards');
  const showAll = `<button class="btn" type="button" data-show-all>Pokaż wszystkie rodzaje</button>`;
  // Sources of the shown kinds without current data: an empty list is then not "no alerts".
  const unread = s.sources.filter(
    (x) => x.state !== 'current' && state.categories.has(sourceOf(x.id).category),
  );
  if (!cards.length && gap.total) {
    list.innerHTML = `<div class="empty empty--filter" role="status"><strong>Brak wyników dla filtra ${esc(filterName(state.categories))}</strong>Ukryto ${esc(hiddenText(gap))}. ${showAll}</div>`;
  } else if (!cards.length && unread.length) {
    list.innerHTML = `<div class="empty empty--nodata" role="status"><strong>Brak alertów w dostępnych danych</strong>${unread.map((x) => esc(sourceOf(x.id).name)).join(', ')}: brak aktualnych danych. Brak danych nie oznacza braku zagrożeń.</div>`;
  } else if (!cards.length) {
    list.innerHTML = code
      ? `<div class="empty"><strong>Brak alertów dla tego obszaru</strong>Podłączone źródła nie zgłaszają ostrzeżeń dla tego powiatu w wybranym momencie.</div>`
      : `<div class="empty"><strong>Brak alertów</strong>Żadne z podłączonych źródeł nie zgłasza ostrzeżeń w wybranym momencie.</div>`;
  } else {
    const note = gap.total
      ? `<div class="filter-note" role="status">Filtr ${esc(filterName(state.categories))} ukrywa ${esc(hiddenText(gap))}. ${showAll}</div>`
      : '';
    list.innerHTML = note + own.map((c) => cardHtml(c, s)).join('') + regionalHtml(regional, code, s);
  }
  list.querySelector('[data-show-all]')?.addEventListener('click', () => {
    state.categories = availableCategories();
    render();
  });
  if (data.unassigned.length && !code) {
    list.insertAdjacentHTML('beforeend', `<div class="empty"><strong>Bez przypisanego obszaru</strong>${data.unassigned.map((u) => esc(`${u.source}/${u.event}: „${u.area}”`)).join('<br>')}</div>`);
  }
}

function hydroWord(n: number): string {
  return n === 1 ? 'ostrzeżenie hydrologiczne' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? 'ostrzeżenia hydrologiczne' : 'ostrzeżeń hydrologicznych';
}

/** Warnings issued per voivodeship and river basin, listed below the county's own. */
function regionalHtml(cards: AreaCard[], code: string | null, s: Snapshot): string {
  if (!cards.length) return '';
  const voiv = code ? data.areas[code.slice(0, 2)]?.label : null;
  const where = voiv ? `${voiv[0].toUpperCase()}${voiv.slice(1)}` : 'Województwa';
  return `
  <section class="regional" aria-label="Ostrzeżenia hydrologiczne dla województw">
    <h3 class="regional__title">${esc(where)} · ostrzeżenia hydrologiczne</h3>
    <p class="regional__note">IMGW-PIB wydaje je dla zlewni rzek, nie dla powiatów. Radarek nie ma jeszcze granic zlewni, więc nie wie, czy ostrzeżenie obejmuje ${code ? 'ten powiat' : 'dany powiat'}. Sprawdź opis zlewni. Te ostrzeżenia nie kolorują mapy.</p>
    ${cards.map((c) => cardHtml(c, s)).join('')}
  </section>`;
}

/** What changed in the text since the previous version, word by word. */
function textChangeHtml(a: Alert, h: HistoryEntry): string {
  if (!h.change?.text_changed) return '';
  const prev = a.history.filter((x) => x.revision < h.revision && x.status !== 'withdrawn').at(-1);
  if (!prev) return '';
  const parts = wordDiff(prev.text, h.text)
    .map((p) => (p.op === 'same' ? esc(p.text) : p.op === 'add' ? `<ins>${esc(p.text)}</ins>` : `<del>${esc(p.text)}</del>`))
    .join('');
  return `<details class="diff"><summary>Pokaż zmiany w treści</summary><p>${parts}</p><p class="diff__legend"><ins>dodane</ins> <del>usunięte</del> · porównanie słowo po słowie z wersją ${prev.revision}, bez interpretacji</p></details>`;
}

function areaListHtml(a: Alert): string {
  return a.areas
    .map((x) => {
      const note = a.area_notes?.[x];
      return note ? `${esc(nameOf(x))} <span class="area-note">(${esc(note)})</span>` : esc(nameOf(x));
    })
    .join(', ');
}

function cardHtml(c: AreaCard, s: Snapshot): string {
  const a = c.alert;
  const src = sourceOf(a.source);
  const health = s.sources.find((x) => x.id === a.source)!;
  const v = validityText(a);
  const inactive = !c.coversNow;
  const stateText = a.state === 'active' && !c.coversNow ? 'Nie obejmuje już obszaru' : stateLabel(a);
  const title = a.title ?? `Komunikat ${a.event}`;
  const lastRev = c.history.at(-1)?.revision;
  const history = c.history
    .map((h) => {
      const first = h.revision === a.history[0].revision;
      return `<li class="${h.revision === lastRev ? 'is-current' : ''}"><time datetime="${h.time}">${formatTime(h.time)}</time><span>${esc(describeRevision(h, nameOf, first))}${textChangeHtml(a, h)}</span></li>`;
    })
    .join('');
  const healthLine = health.state === 'current'
    ? `<p class="card__health"><span class="dot"></span>Źródło sprawdzone ${formatTime(health.last_success!)}</p>`
    : `<p class="card__health card__health--warn">${esc(sourceHealthText(health, src, healthNow()))}. To ostatni poprawny stan.</p>`;

  return `
  <article class="card card--${src.category}${inactive ? ' is-inactive' : ''}" aria-label="${esc(title)}">
    <div class="card__band">
      <span class="state">${stateText}</span>
      <span class="card__source">${esc(src.name)}</span>
      <span class="card__rev">wersja ${a.revision}</span>
    </div>
    <div class="card__body">
      <h2 class="card__title">${esc(title)}</h2>
      <p class="card__text">${esc(a.text)}</p>
      <dl class="facts">
        <dt>Obszar</dt><dd>${areaListHtml(a)}${a.unassigned.length ? ` · bez przypisania: ${esc(a.unassigned.join(', '))}` : ''}</dd>
        <dt>Od</dt><dd>${v.from}</dd>
        <dt>Do</dt><dd class="${v.missingEnd ? 'missing' : ''}">${v.until}</dd>
        <dt>Stopień</dt><dd>${a.level ? `${esc(a.level)} w skali wydawcy` : 'Wydawca nie podał stopnia'}${a.probability ? ` · prawdopodobieństwo ${esc(a.probability)}%` : ''}</dd>
        <dt>Wydawca</dt><dd>${esc(src.publisher)}${a.issued_by ? ` · ${esc(a.issued_by)}` : ''}</dd>${a.comment ? `
        <dt>Komentarz</dt><dd>${esc(a.comment)}</dd>` : ''}
        <dt>Opublikowano</dt><dd>${formatDateTime(a.issued_at)}</dd>
      </dl>
      <div class="history">
        <h4>Zmiany${state.selected && !c.regional ? ' dla tego obszaru' : ''}</h4>
        <ol>${history}</ol>
      </div>
      ${healthLine}
      <div class="card__links"><a href="${esc(src.url)}" target="_blank" rel="noopener">Oryginał u wydawcy ${ICON.ext}</a></div>
    </div>
  </article>`;
}

async function copyLink() {
  const url = shareUrl();
  try {
    await navigator.clipboard.writeText(url);
    toast('Skopiowano link do powiatu');
  } catch {
    window.prompt('Skopiuj link:', url);
  }
}

let toastTimer = 0;
function toast(msg: string) {
  const t = $('toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (t.hidden = true), 2200);
}

// ---------- search ----------

function buildSearch() {
  const input = $('search') as HTMLInputElement;
  const list = $('search-results');
  let results: AreaInfo[] = [];
  let active = -1;

  const close = () => {
    list.hidden = true;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
    active = -1;
  };
  const choose = (a: AreaInfo) => {
    input.value = a.label;
    close();
    input.blur();
    select(a.teryt, { fly: true });
  };
  const paint = () => {
    const cov = coverage(snap(), data.sources, state.categories);
    list.innerHTML = results.length
      ? results
          .map((a, i) => {
            const n = cov.get(a.teryt)?.count ?? 0;
            return `<li id="opt-${a.teryt}" role="option" data-i="${i}" aria-selected="${i === active}"><span><span class="r-name">${esc(a.label)}</span><br><span class="r-kind">${a.kind === 'city' ? 'miasto na prawach powiatu' : 'powiat'} · ${a.teryt}</span></span>${n ? `<span class="r-count">${n} ${alertsWord(n)}</span>` : ''}</li>`;
          })
          .join('')
      : `<li class="r-empty" role="option" aria-disabled="true">Nie znaleziono powiatu ani miasta</li>`;
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    if (active >= 0) input.setAttribute('aria-activedescendant', `opt-${results[active].teryt}`);
    else input.removeAttribute('aria-activedescendant');
  };

  input.addEventListener('input', () => {
    results = searchAreas(areas, input.value);
    active = results.length ? 0 : -1;
    if (input.value.trim().length < 2) close();
    else paint();
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' && results.length) { active = (active + 1) % results.length; paint(); e.preventDefault(); }
    else if (e.key === 'ArrowUp' && results.length) { active = (active - 1 + results.length) % results.length; paint(); e.preventDefault(); }
    else if (e.key === 'Enter' && active >= 0) { choose(results[active]); e.preventDefault(); }
    else if (e.key === 'Escape') { close(); }
  });
  list.addEventListener('mousedown', (e) => {
    const li = (e.target as HTMLElement).closest('li[data-i]') as HTMLElement | null;
    if (li) { e.preventDefault(); choose(results[Number(li.dataset.i)]); }
  });
  input.addEventListener('blur', () => setTimeout(close, 100));
  input.addEventListener('focus', () => { if (phone.matches) setSheet(false); });
}

// ---------- mobile sheet ----------

function setSheet(open: boolean) {
  const panel = $('panel');
  panel.classList.toggle('is-open', open);
  $('sheet-toggle').setAttribute('aria-expanded', String(open));
}

function buildSheet() {
  const panel = $('panel');
  const handle = $('sheet-toggle');
  const toggle = () => setSheet(!panel.classList.contains('is-open'));
  // A drag ends with pointerup and then a click on the same handle; the drag
  // already decided the state, so that one click is ignored.
  let swallowClick = false;
  handle.addEventListener('click', () => {
    if (swallowClick) {
      swallowClick = false;
      return;
    }
    toggle();
  });
  $('panel-head').addEventListener('click', (e) => {
    if (!phone.matches || (e.target as HTMLElement).closest('button')) return;
    toggle();
  });

  // Drag the handle to open or close; a short flick is enough.
  let startY = 0;
  let startOpen = false;
  let dy = 0;
  let dragging = false;
  handle.addEventListener('pointerdown', (e) => {
    if (!phone.matches) return;
    swallowClick = false;
    dragging = true;
    startY = e.clientY;
    dy = 0;
    startOpen = panel.classList.contains('is-open');
    handle.setPointerCapture(e.pointerId);
    panel.classList.add('is-dragging');
  });
  handle.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    dy = e.clientY - startY;
    const h = panel.offsetHeight;
    const peek = 128;
    const base = startOpen ? 0 : h - peek;
    const y = Math.min(h - peek, Math.max(0, base + dy));
    panel.style.transform = `translateY(${y}px)`;
  });
  const end = () => {
    if (!dragging) return;
    dragging = false;
    panel.classList.remove('is-dragging');
    panel.style.transform = '';
    if (Math.abs(dy) > 40) {
      setSheet(dy < 0);
      swallowClick = true;
      // If the browser sends no click (e.g. the pointer left the handle), forget it.
      setTimeout(() => (swallowClick = false), 400);
    }
    dy = 0;
  };
  handle.addEventListener('pointerup', end);
  handle.addEventListener('pointercancel', end);

  // Keep the map below the header, whose height changes on phones.
  const header = document.querySelector('.topbar') as HTMLElement;
  const sync = () => {
    document.documentElement.style.setProperty('--top', `${header.offsetHeight}px`);
    $('legend').toggleAttribute('open', !phone.matches);
    ($('search') as HTMLInputElement).placeholder = phone.matches
      ? 'Szukaj powiatu lub miasta'
      : 'Szukaj powiatu lub miasta, np. Tarnów';
    map?.invalidateSize();
  };
  new ResizeObserver(sync).observe(header);
  phone.addEventListener('change', () => { sync(); fitPoland(); setSheet(false); });
  sync();
}

// ---------- render ----------

function render() {
  renderFilters();
  renderMap();
  renderClock();
  renderHealth();
  renderPanel();
}

boot().catch((err) => {
  console.error(err);
  document.body.insertAdjacentHTML(
    'afterbegin',
    `<div class="banner" id="load-error" style="position:fixed;z-index:4000">${
      LIVE
        ? 'Nie udało się wczytać ostrzeżeń IMGW. Jeśli strona działa od niedawna, pierwsze sprawdzenie źródła mogło się jeszcze nie odbyć. Spróbuj za kilka minut.'
        : `Nie udało się wczytać danych demo (${esc(String(err.message ?? err))}). Uruchom <code>npm run data</code> w katalogu web.`
    }</div>`,
  );
});
