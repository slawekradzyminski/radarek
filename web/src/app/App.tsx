import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AlertList, SourcesNote, type Folded } from '../components/AlertList';
import { Attribution } from '../components/Attribution';
import { fireTooltip } from '../components/FireSection';
import { AnswerSection, PlaceRow } from '../components/AnswerSection';
import { Banner } from '../components/Health';
import { Clock } from '../components/Clock';
import { Contact } from '../components/Contact';
import { CountrySwitch, PolandLine, UkraineLine } from '../components/CountryLine';
import { Filters } from '../components/Filters';
import { HistoryView } from '../components/HistoryView';
import { BrandMark } from '../components/Icons';
import { Legend } from '../components/Legend';
import type { Land } from '../components/baseMap';
import { MapView, type FireGeo, type MapHandle, type RegionGeo, type Rivers } from '../components/MapView';
import { NotifySection } from '../components/NotifySection';
import { Patterns } from '../components/Patterns';
import { Search } from '../components/Search';
import { ThemeButton } from '../components/ThemeButton';
import { ALL_LAYERS } from '../components/UaKey';
import { UkraineLayer } from '../components/UkraineLayer';
import { useToast } from '../components/Toast';
import { readHome, useHomeCounty } from '../hooks/useHomeCounty';
import { useLiveData } from '../hooks/useLiveData';
import { usePush } from '../hooks/usePush';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { useCommunes } from '../hooks/useCommunes';
import { useHistoryFile } from '../hooks/useHistoryFile';
import { useJsonFile } from '../hooks/useJsonFile';
import { useSky, useUkraine } from '../hooks/useUkraine';
import { atNow } from '../model/ageing';
import { coverage as coverageOf, isSevere, plannedCoverage, regionalCoverage, stationPins } from '../model/alerts';
import { answerFor } from '../model/answer';
import { unplacedRcb } from '../model/alerts';
import { formatDateTime } from '../model/format';
import { fireNow, type FireFile } from '../model/fire';
import { freshGauges, gaugeState, type GaugeFile } from '../model/gauges';
import { areasOf, countyAt, hydroIndex, hydroShapes, reaches, type HydroGeo } from '../model/hydro';
import { announcedStart, dayKey, endOfDay, historyEvents, snapshotAt, type HistoryEvent } from '../model/history';
import { hazardGroups } from '../model/hazards';
import { countySpots, hydroSpots, warningLabels } from '../model/mapLabels';
import { panelModel, tooltipLines } from '../model/panel';
import { regionStates, standingStates, uaBrief, uaFreshness } from '../model/ukraine';
import type { Alert, AreaInfo, DemoData, Source } from '../types';
import { DEMO, FIRE_URL, FIRE_ZONES_URL, GAUGES_URL, HYDRO_AREAS_URL, LIVE, NEIGHBOURS_URL, PHONE_QUERY, REGIONS_URL, RIVERS_URL, UA_BRIEF_MS, UA_REFETCH_MS } from './config';
import { countyPlaces, pageTitle, placePath, type Place } from '../model/slugs';
import { readTime, shareUrl, writeUrl } from './url';

export interface Geo {
  counties: GeoJSON.FeatureCollection<GeoJSON.Geometry, AreaInfo>;
  voivodeships: GeoJSON.FeatureCollection<GeoJSON.Geometry, { woj: string }>;
}

/** Categories offered by the sources in the file. */
const availableOf = (d: DemoData) => new Set(d.sources.map((s) => s.category));

export function App({ initial, geo, place }: { initial: DemoData; geo: Geo; place: Place | null }) {
  const { data, now, link, retry } = useLiveData(initial);
  const phone = useMediaQuery(PHONE_QUERY);
  const mapRef = useRef<MapHandle>(null);
  const [toast, showToast] = useToast();

  const areas = useMemo(() => geo.counties.features.map((f) => f.properties), [geo]);
  const areaByCode = useMemo(() => new Map(areas.map((a) => [a.teryt, a])), [areas]);

  // What the person picked. `pickedTime` is the demo's; the live page follows
  // the newest check. `pickedCategories` filters the history, null: every kind.
  const [selected, setSelected] = useState<string | null>(() => {
    const hasArea = (c: string) => areaByCode.has(c);
    // A link to a county wins over the remembered one; the demo has its own story.
    return place?.code ?? (LIVE ? readHome(hasArea) : null);
  });
  // The commune the person named; the alerts are those of its county.
  const [commune, setCommune] = useState<{ label: string; slug: string } | null>(place?.within ? place : null);
  const [home, saveHome] = useHomeCounty((c) => areaByCode.has(c));
  const push = usePush((c) => areaByCode.has(c));
  const [pickedTime, setPickedTime] = useState<string | null>(() => {
    const t = readTime(initial.clock, initial.default_time);
    return t === initial.default_time ? null : t;
  });
  const [pickedCategories, setPickedCategories] = useState<Set<string> | null>(null);
  // Rivers and air wait folded; an open list is also drawn on the map.
  const [unfolded, setUnfolded] = useState<ReadonlySet<Folded>>(new Set());

  // Derived from the current file, so a new file (new sources, a rollback)
  // never leaves a filter or a moment that no longer exists.
  const time = pickedTime && data.clock.includes(pickedTime) ? pickedTime : data.default_time;
  const following = LIVE;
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
  const healthNow = useMemo(() => (following ? now : new Date(time)), [following, now, time]);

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
  // Filters belong to the history; the present shows every kind.
  const kinds = historyOpen ? categories : available;
  const cov = useMemo(() => coverageOf(shown, data.sources, kinds), [shown, data, kinds]);
  const planned = useMemo(() => (historyOpen ? new Map() : plannedCoverage(shown, data.sources)), [historyOpen, shown, data]);
  // The highest level is on the map at once, the rest when its list is open.
  const only = (kind: Folded) => (historyOpen || unfolded.has(kind) ? undefined : isSevere);
  const riversOpen = !historyOpen && unfolded.has('hydro');
  // Extra files: the map and the list work without them.
  const wantsAreas = shown.alerts.some((a) => a.parts?.length && a.state === 'active' && (historyOpen || riversOpen || isSevere(a)));
  const hydroFile = useJsonFile<HydroGeo>(HYDRO_AREAS_URL, wantsAreas);
  const riverFile = useJsonFile<Rivers>(RIVERS_URL, riversOpen);
  const landFile = useJsonFile<Land>(NEIGHBOURS_URL, true);
  const gaugeFile = useJsonFile<GaugeFile>(GAUGES_URL, LIVE && riversOpen, data.default_time);
  const areaIndex = useMemo(() => (hydroFile.data ? hydroIndex(hydroFile.data) : null), [hydroFile.data]);
  const areasLoading = wantsAreas && !hydroFile.data && !hydroFile.failed;
  const shapes = useMemo(() => hydroShapes(shown, data.sources, kinds, areaIndex, only('hydro')), [shown, data, kinds, areaIndex, unfolded, historyOpen]);
  // The whole voivodeship is marked only for a warning whose areas are not known.
  const regionalCov = useMemo(() => {
    const vague = (a: Alert) => (only('hydro')?.(a) ?? true) && !areasOf(a, areaIndex) && !(areasLoading && a.parts?.length);
    return regionalCoverage(shown, data.sources, kinds, vague);
  }, [shown, data, kinds, areaIndex, areasLoading, unfolded, historyOpen]);
  const gauges = useMemo(() => (gaugeFile.data?.last_success ? freshGauges(gaugeFile.data.stations, now) : null), [gaugeFile.data, now]);
  const highGauges = useMemo(() => (riversOpen && gauges ? gauges.filter((g) => gaugeState(g) !== 'normal') : []), [riversOpen, gauges]);
  const gaugeCounty = useMemo(() => new Map((selected && gauges ? gauges : []).map((g) => [g.id, countyAt(geo.counties, g.lat, g.lon)])), [gauges, !selected, geo]);
  const placeGauges = useMemo(() => (selected && gauges ? gauges.filter((g) => gaugeCounty.get(g.id) === selected) : gauges), [gauges, selected, gaugeCounty]);
  // The danger of forest fires: not an alert, so its list and the map have it, and the answer does not.
  const fireFile = useJsonFile<FireFile>(FIRE_URL, LIVE, data.default_time);
  const fire = useMemo(() => fireNow(fireFile.data, now), [fireFile.data, now]);
  const fireOpen = !historyOpen && unfolded.has('fire');
  const fireZones = useJsonFile<FireGeo>(FIRE_ZONES_URL, LIVE && fire.state === 'fresh' && (fireOpen || !!selected));
  const fireOnMap = useMemo(() => (fireOpen && fire.state === 'fresh' && fireZones.data ? { geo: fireZones.data, degrees: fire.degrees } : null), [fireOpen, fire, fireZones.data]);
  const warnings = useMemo(
    () => warningLabels([...countySpots(shown, data.sources, kinds, areas), ...hydroSpots(shapes, hydroFile.data, phone)]),
    [shown, data, kinds, areas, shapes, hydroFile.data, phone],
  );
  const stations = useMemo(() => stationPins(shown, data.sources, kinds, only('air')), [shown, data, kinds, unfolded, historyOpen]);
  const model = useMemo(() => panelModel(snap, data.sources, selected), [snap, data, selected]);
  const answer = useMemo(() => answerFor(model, snap, data.sources, selected, healthNow, link), [model, snap, data, selected, healthNow, link]);

  const groups = useMemo(() => hazardGroups(answer.cards, model.own, (c) => sourceOf(c.alert.source).category === 'rcb', !!selected), [answer, model, sourceOf, selected]);

  // Alarms in Ukraine: a layer of the present, apart from everything counted above.
  const [uaPicked, setUaPicked] = useState(false);
  const [region, setRegion] = useState<string | null>(null);
  const uaOn = LIVE && uaPicked && !historyOpen;
  // Read also while the layer is off: its button says whether there is an alarm.
  const ua = useUkraine(LIVE && !historyOpen, uaOn ? UA_REFETCH_MS : UA_BRIEF_MS);
  const uaShapes = useJsonFile<RegionGeo>(REGIONS_URL, uaOn);
  const [layers, setLayers] = useState(ALL_LAYERS);
  const uaState = uaFreshness(ua.file, ua.now);
  const uaStates = useMemo(() => (uaState === 'gone' ? [] : regionStates(ua.file, ua.now)), [ua.file, uaState]);
  const uaStanding = useMemo(() => (uaState === 'gone' ? [] : standingStates(ua.file, ua.now)), [ua.file, uaState]);
  const ukraine = useMemo(() => (uaOn ? { geo: uaShapes.data, states: layers.alarms ? uaStates : [], standing: layers.alarms ? uaStanding : [], stale: uaState !== 'fresh', picked: region } : null), [uaOn, uaShapes.data, layers.alarms, uaStates, uaStanding, uaState, region]);

  const sky = useSky(uaOn, layers, geo.voivodeships);

  const slugs = useMemo(() => new Map(countyPlaces(areas).map((p) => [p.code, p.slug])), [areas]);
  const slug = commune?.slug ?? (selected ? slugs.get(selected)! : null);
  useEffect(() => writeUrl({ code: selected, slug }, time, data.default_time), [selected, slug, time, data.default_time]);
  useEffect(() => {
    const county = selected ? areaByCode.get(selected)!.label : null;
    document.title = DEMO ? 'Radarek · demo mapy ostrzeżeń' : pageTitle(false, commune ? `${commune.label}, ${county}` : county);
  }, [selected, commune, areaByCode]);

  // Another place is another answer: start at its top. The button that changed
  // the place is often gone, so the keyboard goes on from the new heading.
  const page = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLElement>(null);
  const column = useRef<HTMLDivElement>(null);
  // The same goes for the history and back, only the page stays where it is.
  const before = useRef({ selected, historyOpen });
  useLayoutEffect(() => {
    const was = before.current;
    if (was.selected === selected && was.historyOpen === historyOpen) return;
    before.current = { selected, historyOpen };
    if (was.selected !== selected) window.scrollTo(0, 0);
    if (document.activeElement === document.body) page.current!.querySelector('h1')!.focus({ preventScroll: true });
  }, [selected, historyOpen]);

  const select = (code: string | null, fly: boolean, named: { label: string; slug: string } | null = null) => {
    setSelected(code);
    setCommune(named);
    // Poland unfolds to tell about it.
    if (code) setUaPicked(false);
    // A county picked on a map already close stays where it is.
    if (code) mapRef.current?.focusArea(code, true, !fly && !phone);
    if (!code) mapRef.current?.fitPoland();
  };

  /** The button that opened Ukraine: the one in the column or the one on the map. */
  const uaOpener = useRef('ua-toggle');
  const showUkraine = (on: boolean, opener = uaOpener.current) => {
    if (on === uaOn) return;
    uaOpener.current = opener;
    setUaPicked(on);
    setRegion(null);
    window.scrollTo(0, 0);
    // The close button is gone; the keyboard goes back to the one that opens it. The switch of a phone stays.
    if (!on && !phone) requestAnimationFrame(() => document.getElementById(uaOpener.current)?.focus({ preventScroll: true }));
  };

  const setMode = (history: boolean) => {
    setHistoryOpen(history);
    setUaPicked(false);
    setPickedCategories(null);
    setPickedDay(null);
    setPickedEvent(null);
  };

  const onFold = (kind: Folded, open: boolean) =>
    setUnfolded((was) => {
      if (was.has(kind) === open) return was;
      const next = new Set(was);
      if (open) next.add(kind);
      else next.delete(kind);
      return next;
    });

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

  const ctx = { snap, sourceOf, nameOf, healthNow, countySelected: !!selected };
  const area = selected ? (areaByCode.get(selected) ?? null) : null;
  const placeProps = {
    area,
    home: LIVE && home ? { code: home, label: nameOf(home) } : null,
    onToggleHome: LIVE ? toggleHome : null,
    onHome: (code: string) => select(code, true),
    onClear: () => select(null, false),
    onCopyLink: copyLink,
  };

  // One of the two countries is open. Beside the map the other waits in one line; a phone has a switch above
  // everything, and Ukraine right after the map.
  const uaNear = uaBrief(ua.file, ua.failed, ua.now);
  const poland = { answer, area, stale: snap.sources.some((s) => s.state !== 'current') };
  const ukraineBox = LIVE && !historyOpen && (
    <div className="ukraine" id="ukraina" tabIndex={-1}>
      {uaOn ? (
        <UkraineLayer
              onClose={phone ? null : () => showUkraine(false)}
              data={ua}
              noShapes={uaShapes.failed && !uaShapes.data}
              states={uaStates}
              picked={region}
              onPick={setRegion}
              standing={uaStanding}
              sky={sky}
              on={layers}
              onToggle={setLayers}
            />
      ) : (
        <UkraineLine data={ua} states={uaStates} brief={uaNear} onOpen={() => showUkraine(true, 'ua-toggle')} />
      )}
    </div>
  );

  return (
    <>
      <a className="skip" href={uaOn ? '#ukraina' : '#list'}>
        {historyOpen ? 'Przejdź do historii' : uaOn ? 'Przejdź do alarmów na Ukrainie' : 'Przejdź do listy alertów'}
      </a>
      <div className="layout" ref={page}>
        <div className="head" ref={column}>
          <div className="box box--top">
            <header className="topbar">
              <a className="brand" href="/">
                <BrandMark />
                <span className="brand__name">Radarek</span>
              </a>
              {DEMO && (
                <span className="demo-badge" title="Wszystkie komunikaty w tej wersji są fikcyjne">
                  Demo · dane fikcyjne
                </span>
              )}
              {LIVE && (
                <button className="topbar__link" type="button" onClick={() => setMode(!historyOpen)}>
                  {historyOpen ? 'Teraz' : 'Historia'}
                </button>
              )}
              <ThemeButton />
            </header>
            <Search
              areas={places}
              selectedLabel={commune ? commune.label : (area?.label ?? '')}
              counts={(code) => cov.get(code)?.count ?? 0}
              onChoose={(a) => select(a.teryt, true, a.slug ? { label: a.label, slug: a.slug } : null)}
              onFocus={loadPlaces}
            />
          </div>
          {phone && LIVE && !historyOpen && <CountrySwitch {...poland} data={ua} states={uaStates} brief={uaNear} ukraine={uaOn} onPick={(on) => showUkraine(on, 'ua-toggle')} />}
          {!phone && uaOn && <PolandLine {...poland} onOpen={() => showUkraine(false)} />}
          <div className="box box--answer" hidden={uaOn}>
            {historyOpen ? (
              <section className="answer answer--history">
                <PlaceRow {...placeProps} title="Historia w Polsce" />
                <Filters available={available} categories={categories} onChange={(next) => setPickedCategories(next.size === available.size ? null : next)} />
              </section>
            ) : (
              <>
                <AnswerSection {...placeProps} answer={answer} groups={groups.top} summary={model.summary} ctx={ctx} following={following} link={link} unplaced={unplacedRcb(snap, data.sources, selected).length} onShowUnplaced={() => select(null, false)} />
                {push && <NotifySection push={push} area={area} nameOf={nameOf} onDone={showToast} />}
                <Banner snap={snap} sourceOf={sourceOf} healthNow={healthNow} link={link} onRetry={retry} />
              </>
            )}
          </div>
        </div>

        <main className="stage" ref={stage}>
          {historyOpen && (
            <div className="clock" id="past-moment" role="status">
              <span>
                Mapa pokazuje: <strong>{formatDateTime(moment)}</strong>
                {announced && <span className="clock__announced">Zapowiedź, od {formatDateTime(announced)}</span>}
              </span>
              <button className="btn" type="button" onClick={() => setMode(false)}>
                Wróć do teraz
              </button>
            </div>
          )}
          {DEMO && <Clock clock={data.clock} time={time} onPick={(t) => setPickedTime(t === data.default_time ? null : t)} />}
          <MapView
            ref={mapRef}
            column={column}
            counties={geo.counties}
            voivodeships={geo.voivodeships}
            coverage={cov}
            planned={planned}
            regional={regionalCov}
            stations={stations}
            shapes={shapes}
            hydroGeo={hydroFile.data}
            land={landFile.data}
            warnings={warnings}
            rivers={riversOpen ? riverFile.data : null}
            gauges={highGauges}
            fire={fireOnMap}
            ukraine={ukraine}
            drones={sky.onMap}
            onRegion={setRegion}
            uaBrief={uaNear}
            onUkraine={LIVE && !phone && !historyOpen && !uaOn ? () => showUkraine(true, 'ua-map-toggle') : null}
            selected={selected}
            phone={phone}
            tooltip={(code) => [...tooltipLines(shown, data.sources, code, kinds, areaIndex, historyOpen ? new Date(moment) : healthNow), ...(fireOnMap ? [fireTooltip(fire, fireOnMap.geo, code)] : [])]}
            onSelect={(code) => select(code, false)}
          />
          <Legend snap={shown} sourceOf={sourceOf} coverage={cov} planned={planned} regional={regionalCov} stations={stations} shapes={shapes} gauges={highGauges} fire={fireOnMap?.degrees ?? null} />
        </main>

        {phone && uaOn && ukraineBox}
        <div className="list" id="list" tabIndex={-1}>
          <div className="box box--rest" hidden={uaOn}>
            {historyOpen ? (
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
                  // On a phone the map it just changed is above the list.
                  if (phone) stage.current!.scrollIntoView({ block: 'start' });
                }}
              />
            ) : (
              <AlertList data={data} snap={snap} model={model} groups={groups.rest} area={area} ctx={ctx} open={unfolded} onOpen={onFold} onSelect={(code) => select(code, true)} sirensUrl={LIVE ? placePath(true, slug) : null} rivers={{ reach: (c) => (selected ? reaches(c.alert, selected, areaIndex) : areasOf(c.alert, areaIndex) ? true : null), loading: areasLoading, gauges: placeGauges, gaugesFailed: gaugeFile.failed || (!!gaugeFile.data && !gaugeFile.data.last_success) }} fire={LIVE ? { now: fire, loading: !fireFile.data && !fireFile.failed, geo: fireZones.data, noShapes: fireZones.failed && !fireZones.data } : null} />
            )}
          </div>
          {!phone && ukraineBox}
          <div className="box box--foot">
            {!historyOpen && <SourcesNote snap={snap} ctx={ctx} />}
            <Attribution sources={data.sources} />
            <Contact />
          </div>
        </div>
      </div>
      {toast}
      <Patterns />
    </>
  );
}
