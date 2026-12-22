import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Banner, HealthLine } from '../components/Health';
import { Clock } from '../components/Clock';
import { Filters } from '../components/Filters';
import { HistoryView } from '../components/HistoryView';
import { BrandMark } from '../components/Icons';
import { Legend } from '../components/Legend';
import { MapView, type MapHandle } from '../components/MapView';
import { Panel } from '../components/Panel';
import { Patterns } from '../components/Patterns';
import { Search } from '../components/Search';
import { useToast } from '../components/Toast';
import { readHome, useHomeCounty } from '../hooks/useHomeCounty';
import { useLiveData } from '../hooks/useLiveData';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { useCommunes } from '../hooks/useCommunes';
import { useHistoryFile } from '../hooks/useHistoryFile';
import { atNow } from '../model/ageing';
import { coverage as coverageOf, regionalCoverage, stationPins } from '../model/alerts';
import { formatDateTime } from '../model/format';
import { announcedStart, dayKey, endOfDay, historyEvents, snapshotAt, type HistoryEvent } from '../model/history';
import { panelModel, tooltipLines } from '../model/panel';
import type { AreaInfo, DemoData, Source } from '../types';
import { DEMO, LIVE, PHONE_QUERY } from './config';
import { countyPlaces, pageTitle, placePath, type Place } from '../model/slugs';
import { readTime, shareUrl, writeUrl } from './url';

export interface Geo {
  counties: GeoJSON.FeatureCollection<GeoJSON.Geometry, AreaInfo>;
  voivodeships: GeoJSON.FeatureCollection<GeoJSON.Geometry, { woj: string }>;
}

/** Categories offered by the sources in the file. */
const availableOf = (d: DemoData) => new Set(d.sources.map((s) => s.category));

export function App({ initial, geo, place }: { initial: DemoData; geo: Geo; place: Place | null }) {
  const { data, now } = useLiveData(initial);
  const phone = useMediaQuery(PHONE_QUERY);
  const mapRef = useRef<MapHandle>(null);
  const [toast, showToast] = useToast();

  const areas = useMemo(() => geo.counties.features.map((f) => f.properties), [geo]);
  const areaByCode = useMemo(() => new Map(areas.map((a) => [a.teryt, a])), [areas]);

  // What the person picked. `pickedTime` null follows the newest check;
  // `pickedCategories` null shows every kind the file offers.
  const [selected, setSelected] = useState<string | null>(() => {
    const hasArea = (c: string) => areaByCode.has(c);
    // A link to a county wins over the remembered one; the demo has its own story.
    return place?.code ?? (LIVE ? readHome(hasArea) : null);
  });
  // The commune the person named; the alerts are those of its county.
  const [commune, setCommune] = useState<{ label: string; slug: string } | null>(place?.within ? place : null);
  const [home, saveHome] = useHomeCounty((c) => areaByCode.has(c));
  const [pickedTime, setPickedTime] = useState<string | null>(() => {
    const t = readTime(initial.clock, initial.default_time);
    return t === initial.default_time ? null : t;
  });
  const [pickedCategories, setPickedCategories] = useState<Set<string> | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);

  // Derived from the current file, so a new file (new sources, a rollback)
  // never leaves a filter or a moment that no longer exists.
  const time = pickedTime && data.clock.includes(pickedTime) ? pickedTime : data.default_time;
  const following = LIVE && time === data.default_time;
  const available = useMemo(() => availableOf(data), [data]);
  const categories = useMemo(() => {
    const kept = pickedCategories ? [...pickedCategories].filter((c) => available.has(c)) : [];
    return kept.length ? new Set(kept) : available;
  }, [pickedCategories, available]);

  // A choice the new file cannot show is dropped for good, not kept in the
  // background: it must not come back by itself with a later file.
  const [checked, setChecked] = useState(data);
  if (checked !== data) {
    setChecked(data);
    if (pickedTime && time !== pickedTime) setPickedTime(null);
    if (pickedCategories && categories.size === available.size) setPickedCategories(null);
  }

  const { places, load: loadPlaces } = useCommunes(areas);
  const sourceOf = useMemo(() => {
    const byId = new Map(data.sources.map((s) => [s.id, s]));
    // The data file lists every source it mentions. Should one be missing, its
    // id is shown instead of a blank page.
    return (id: string): Source =>
      byId.get(id) ?? { id, name: id, publisher: id, category: '', url: '', stale_after_minutes: 90 };
  }, [data]);

  // Only the followed snapshot is aged by the clock; a picked moment shows
  // exactly what was known then.
  const snap = useMemo(() => {
    const raw = data.snapshots.find((s) => s.at === time)!;
    return following ? atNow(raw, data.sources, now) : raw;
  }, [data, time, following, now]);
  const healthNow = following ? now : new Date(time);

  // The history is another way to look at the map: the same filters and county,
  // at the moment of a picked change or at the end of a picked day.
  const [historyOpen, setHistoryOpen] = useState(false);
  const [pickedDay, setPickedDay] = useState<string | null>(null);
  const [pickedEvent, setPickedEvent] = useState<HistoryEvent | null>(null);
  const { file: historyFile, failed: historyFailed } = useHistoryFile(historyOpen, data.default_time);
  const nameOf = (code: string) => areaByCode.get(code)?.label ?? data.areas[code]?.label ?? historyFile?.areas[code]?.label ?? code;
  const day = pickedDay ?? dayKey(now);
  const moment = pickedEvent?.at ?? endOfDay(day, now);
  const past = useMemo(() => (historyOpen && historyFile ? snapshotAt(historyFile, data.sources, moment, pickedEvent?.alert.key) : null), [historyOpen, historyFile, data, moment, pickedEvent]);
  const announced = past && pickedEvent ? announcedStart(past, pickedEvent.alert.key) : null;
  const events = historyOpen && historyFile ? historyEvents(historyFile, data.sources, selected, categories, nameOf, now) : [];
  const shown = past ?? snap;
  const cov = useMemo(() => coverageOf(shown, data.sources, categories), [shown, data, categories]);
  const regionalCov = useMemo(() => regionalCoverage(shown, data.sources, categories), [shown, data, categories]);
  const stations = useMemo(() => stationPins(shown, data.sources, categories), [shown, data, categories]);
  const model = useMemo(() => panelModel(snap, data.sources, selected, categories), [snap, data, selected, categories]);

  const slugs = useMemo(() => new Map(countyPlaces(areas).map((p) => [p.code, p.slug])), [areas]);
  const slug = commune?.slug ?? (selected ? slugs.get(selected)! : null);
  useEffect(() => writeUrl({ code: selected, slug }, time, data.default_time), [selected, slug, time, data.default_time]);
  useEffect(() => {
    const county = selected ? areaByCode.get(selected)!.label : null;
    document.title = DEMO ? 'Radarek · demo mapy ostrzeżeń' : pageTitle(false, commune ? `${commune.label}, ${county}` : county);
  }, [selected, commune, areaByCode]);
  // A phone/desktop switch starts with the sheet closed.
  useEffect(() => setSheetOpen(false), [phone]);

  // Keep the map below the header, whose height changes on phones.
  const header = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const h = header.current!;
    const sync = () => document.documentElement.style.setProperty('--top', `${h.offsetHeight}px`);
    const ro = new ResizeObserver(sync);
    ro.observe(h);
    sync();
    return () => ro.disconnect();
  }, []);

  const select = (code: string | null, fly: boolean, named: { label: string; slug: string } | null = null) => {
    setSelected(code);
    setCommune(named);
    if (code) {
      if (fly) mapRef.current?.focusArea(code);
      if (phone) setSheetOpen(true);
    } else mapRef.current?.fitPoland();
  };

  const onFilter = (next: Set<string>, picked: string) => {
    setPickedCategories(next.size === available.size ? null : next);
    // These colour no county: their list is the way in, so show it.
    if (!historyOpen && (picked === 'hydro' || picked === 'air') && next.has(picked)) reveal(picked);
  };

  const reveal = (category: 'hydro' | 'air' | 'rcb') => {
    if (phone) setSheetOpen(true);
    requestAnimationFrame(() => document.getElementById({ hydro: 'regional', air: 'air', rcb: 'cards' }[category])?.scrollIntoView({ block: 'start', behavior: 'smooth' }));
  };

  const showCountry = (category: 'hydro' | 'air' | 'rcb') => {
    select(null, false);
    reveal(category);
  };

  const setMode = (history: boolean) => {
    setHistoryOpen(history);
    setPickedDay(null);
    setPickedEvent(null);
    if (phone && history) setSheetOpen(true);
  };

  const copyLink = async () => {
    const url = shareUrl({ code: selected, slug }, time);
    try {
      await navigator.clipboard.writeText(url);
      showToast('Skopiowano link do powiatu');
    } catch {
      window.prompt('Skopiuj link:', url);
    }
  };

  const toggleHome = () => {
    const next = home === selected ? null : selected;
    if (!saveHome(next)) showToast('Przeglądarka nie pozwala zapamiętać powiatu');
    else showToast(next ? 'Zapamiętano. Radarek otworzy się na tym powiecie' : 'Radarek otworzy się na całej Polsce');
  };

  const health = <HealthLine snap={snap} sourceOf={sourceOf} following={following} now={now} />;
  const ctx = { snap, sourceOf, nameOf, healthNow, countySelected: !!selected };

  return (
    <>
      <a className="skip" href="#panel">
        Przejdź do listy alertów
      </a>
      <header className="topbar" ref={header}>
        <div className="brand">
          <BrandMark />
          <span className="brand__name">Radarek</span>
          {DEMO && (
            <span className="demo-badge" title="Wszystkie komunikaty w tej wersji są fikcyjne">
              Demo · dane fikcyjne
            </span>
          )}
        </div>
        <Search
          areas={places}
          selectedLabel={commune ? commune.label : selected ? (areaByCode.get(selected)?.label ?? '') : ''}
          counts={(code) => cov.get(code)?.count ?? 0}
          phone={phone}
          onChoose={(a) => select(a.teryt, true, a.slug ? { label: a.label, slug: a.slug } : null)}
          onFocus={() => {
            loadPlaces();
            if (phone) setSheetOpen(false);
          }}
        />
        {LIVE && (
          <a className="topbar__link" href={placePath(true, slug)}>
            {phone ? 'Syreny' : 'Dlaczego wyją syreny?'}
          </a>
        )}
        <div id="health" className="health" aria-live="polite">
          {health}
        </div>
      </header>

      <div className="layout">
        <main className="stage">
          <Filters snap={shown} sourceOf={sourceOf} available={available} categories={categories} onChange={onFilter} />
          {!historyOpen && <Banner snap={snap} sourceOf={sourceOf} healthNow={healthNow} />}
          <div className="map-frame">
            <MapView
              ref={mapRef}
              counties={geo.counties}
              voivodeships={geo.voivodeships}
              coverage={cov}
              regional={regionalCov}
              stations={stations}
              selected={selected}
              phone={phone}
              tooltip={(code) => tooltipLines(shown, data.sources, code, categories)}
              onSelect={(code) => select(code, false)}
            />
            <Legend sources={data.sources} />
            {historyOpen ? (
              <div className="clock clock--past" id="past-moment" role="status">
                <span>
                  Mapa z: <strong>{formatDateTime(moment)}</strong>
                  {announced && <span className="clock__announced">Zapowiedź, od {formatDateTime(announced)}</span>}
                </span>
                <button className="btn" type="button" onClick={() => setMode(false)}>
                  Wróć do teraz
                </button>
              </div>
            ) : (
              <Clock clock={data.clock} time={time} sources={data.sources} health={health} onPick={(t) => setPickedTime(t === data.default_time ? null : t)} />
            )}
          </div>
        </main>
        <Panel
          data={data}
          snap={snap}
          model={model}
          area={selected ? (areaByCode.get(selected) ?? null) : null}
          categories={categories}
          ctx={ctx}
          phone={phone}
          open={sheetOpen}
          setOpen={setSheetOpen}
          home={LIVE && home ? { code: home, label: nameOf(home) } : null}
          onToggleHome={LIVE ? toggleHome : null}
          onClear={() => select(null, false)}
          onCopyLink={copyLink}
          onShowAll={() => setPickedCategories(null)}
          onSelect={(code) => select(code, true)}
          onShowCountry={showCountry}
          onMode={LIVE ? setMode : null}
          history={
            historyOpen ? (
              <HistoryView
                file={historyFile}
                failed={historyFailed}
                events={events}
                day={day}
                picked={pickedEvent?.id ?? null}
                now={now}
                county={!!selected}
                sourceOf={sourceOf}
                nameOf={nameOf}
                onDay={(d) => (setPickedDay(d), setPickedEvent(null))}
                onEvent={(e) => {
                  setPickedEvent(e);
                  // On a phone the list covers the map it just changed.
                  if (phone) setSheetOpen(false);
                }}
              />
            ) : null
          }
        />
      </div>
      {toast}
      <Patterns />
    </>
  );
}
