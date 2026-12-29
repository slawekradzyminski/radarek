import { useEffect, useRef, type ReactNode } from 'react';
import { LIVE } from '../app/config';
import { isSevere, scopeOf, withoutPlace, type AreaCard } from '../model/alerts';
import { plural } from '../model/format';
import type { PanelModel } from '../model/panel';
import { hasProblem, sourceHealthText } from '../model/wording';
import type { AreaInfo, DemoData, Snapshot } from '../types';
import { countryFireText, countyFire, countyFireText, type FireAreas, type FireNow } from '../model/fire';
import type { Gauge } from '../model/gauges';
import { cancelledTogether } from '../model/answer';
import { AlertCard, type CardContext } from './AlertCard';
import { CancelledCard } from './CancelledCard';
import { FireSection } from './FireSection';
import { GaugeSection } from './GaugeSection';
import { RegionalSection } from './RegionalSection';
import { StationSection } from './StationSection';

/** Kinds that wait folded; an open one is also drawn on the map. */
export type Folded = 'hydro' | 'air' | 'fire';

interface Props {
  data: DemoData;
  snap: Snapshot;
  model: PanelModel;
  /** Alerts the answer above already shows. */
  shown: AreaCard[];
  area: AreaInfo | null;
  ctx: CardContext;
  open: ReadonlySet<Folded>;
  onOpen: (kind: Folded, open: boolean) => void;
  onSelect: (code: string) => void;
  sirensUrl: string | null;
  /** Shapes of hydro areas and water levels, read when the rivers are opened. */
  rivers: {
    reach: (card: AreaCard) => boolean | null;
    loading: boolean;
    gauges: Gauge[] | null;
    gaugesFailed: boolean;
  };
  /** The danger of forest fires; null in the demo. `geo` is read when the list is opened or a county picked. */
  fire: { now: FireNow; loading: boolean; geo: FireAreas | null; noShapes: boolean } | null;
}

const warnings = (n: number) => `${n} ${plural(n, 'ostrzeżenie', 'ostrzeżenia', 'ostrzeżeń')}`;
const notices = (n: number) => `${n} ${plural(n, 'powiadomienie', 'powiadomienia', 'powiadomień')}`;

function Fold({ kind, title, note, severe, open, onOpen, children }: { kind: Folded; title: string; note: string; severe: boolean; open: boolean; onOpen: Props['onOpen']; children: ReactNode }) {
  const details = useRef<HTMLDetailsElement>(null);
  // `open` stays React's: the map follows it.
  useEffect(() => {
    details.current!.open = open;
  }, [open]);
  return (
    <details className={`fold fold--${kind}${severe ? ' fold--severe' : ''}`} id={`fold-${kind}`} ref={details} onToggle={(e) => onOpen(kind, e.currentTarget.open)}>
      <summary>
        <span className="fold__title">{title}</span>
        <span className="fold__note">{note}</span>
      </summary>
      <div className="fold__body">{children}</div>
    </details>
  );
}

/** Everything under the answer, by urgency: warnings, exercises, then rivers and air. */
export function AlertList({ data, snap, model, shown, area, ctx, open, onOpen, onSelect, sirensUrl, rivers: layer, fire }: Props) {
  const source = (scope: string) => data.sources.find((s) => scopeOf(s) === scope);
  const isCurrent = (id: string) => snap.sources.find((s) => s.id === id)?.state === 'current';
  const voivodeship = area ? (data.areas[area.teryt.slice(0, 2)]?.label ?? null) : null;

  const rivers = source('voivodeship');
  const air = source('station');
  const riversSevere = model.regional.filter((c) => isSevere(c.alert) && (c.coversNow || c.alert.state === 'upcoming')).length;
  const airSevere = model.stations.filter((c) => isSevere(c.alert) && c.coversNow).length;
  // No station in the county: no notice then says nothing about its air.
  const measured = air?.counties;
  const unmeasured = !!area && !!measured && !measured.includes(area.teryt);
  const ahead = model.regional.filter((c) => c.alert.state === 'upcoming').length;

  const riversFold = rivers && (
    <Fold
      key="hydro"
      kind="hydro"
      title={voivodeship ? `Rzeki, ${voivodeship}` : 'Rzeki'}
      severe={riversSevere > 0}
      note={
        riversSevere
          ? `${warnings(riversSevere)} najwyższego stopnia`
          : model.regionalActive
            ? warnings(model.regionalActive)
            : ahead
              ? 'zapowiedź'
              : isCurrent(rivers.id)
                ? 'brak ostrzeżeń'
                : 'brak aktualnych danych'
      }
      open={open.has('hydro')}
      onOpen={onOpen}
    >
      <RegionalSection cards={model.regional} county={!!area} current={isCurrent(rivers.id)} ctx={ctx} reach={layer.reach} loading={layer.loading} />
      {LIVE && <GaugeSection gauges={layer.gauges} failed={layer.gaugesFailed} county={!!area} />}
    </Fold>
  );
  const airFold = air && (
    <Fold
      key="air"
      kind="air"
      title="Jakość powietrza"
      severe={airSevere > 0}
      note={
        airSevere
          ? `${notices(airSevere)} o poziomie alarmowym`
          : model.stationsActive
            ? notices(model.stationsActive)
            : unmeasured
              ? 'brak stacji w powiecie'
              : isCurrent(air.id)
                ? 'brak ostrzeżeń'
                : 'brak aktualnych danych'
      }
      open={open.has('air')}
      onOpen={onOpen}
    >
      {unmeasured && !model.stations.length ? (
        <p className="fold__empty">W tym powiecie nie ma stacji GIOŚ z naszego spisu, więc nie wiemy, jakie jest tu powietrze.</p>
      ) : (
        <StationSection cards={model.stations} county={!!area} current={isCurrent(air.id)} ctx={ctx} onSelect={onSelect} />
      )}
    </Fold>
  );
  const fireFold = fire && (
    <Fold
      key="fire"
      kind="fire"
      title="Zagrożenie pożarowe"
      severe={false}
      note={
        fire.loading
          ? ''
          : fire.now.state === 'off'
            ? 'sezon zakończony'
            : fire.now.state === 'unknown'
              ? 'brak aktualnych danych'
              : !area
                ? countryFireText(fire.now).replace(/^zagrożenie /, '')
                : fire.geo
                  ? countyFireText(countyFire(fire.now, fire.geo, area.teryt)).replace(/^zagrożenie /, '')
                  : ''
      }
      open={open.has('fire')}
      onOpen={onOpen}
    >
      {fire.loading ? <p className="fold__empty">Wczytuję dane…</p> : <FireSection now={fire.now} geo={fire.geo} noShapes={fire.noShapes} county={area?.teryt ?? null} />}
    </Fold>
  );
  const later = [!riversSevere && riversFold, !airSevere && airFold, fireFold].filter(Boolean);
  const unassigned = withoutPlace(snap);

  return (
    <>
      <div id="cards" className="cards">
        {cancelledTogether(model.own.filter((c) => !shown.includes(c)), (c) => !area && ctx.sourceOf(c.alert.source).category === 'rcb').map((of) =>
          of.length > 1 ? <CancelledCard key={of[0].alert.key} cards={of} ctx={ctx} /> : <AlertCard key={of[0].alert.key} card={of[0]} ctx={ctx} />,
        )}
        {model.exercises.length > 0 && (
          <section id="exercises" aria-label="Treningi syren">
            {model.exercises.map((c) => (
              <AlertCard key={c.alert.key} card={c} ctx={ctx} />
            ))}
          </section>
        )}
        {riversSevere > 0 && riversFold}
        {airSevere > 0 && airFold}
        {unassigned.length > 0 && !area && (
          <div className="empty">
            <strong>Bez przypisanego obszaru</strong>
            {unassigned.map((a) => (
              <div key={a.key}>{`${a.title ?? a.key}: „${a.unassigned.join(', ')}”`}</div>
            ))}
          </div>
        )}
      </div>
      {sirensUrl && (
        <div className="actions">
          <a className="siren-link" href={sirensUrl}>
            <strong>Słyszysz syrenę?</strong>
          </a>
          <a className="shelter-link" href="/schronienie">
            <strong>Gdzie się schronić?</strong>
          </a>
        </div>
      )}
      {later.length > 0 && (
        <section className="later" aria-labelledby="later">
          <h2 id="later" className="visually-hidden">Mniej pilne</h2>
          {later}
        </section>
      )}
    </>
  );
}

/** What the page is not, and whether its sources can be read. */
export function SourcesNote({ snap, ctx }: { snap: Snapshot; ctx: CardContext }) {
  const failing = snap.sources.filter(hasProblem).length;
  return (
    <>
      <p className="disclaimer">Radarek pokazuje opublikowane ostrzeżenia i nie zastępuje komunikatów służb. Brak danych nie oznacza braku zagrożeń.</p>
      <details className="sources" id="sources">
        <summary>
          <span className={`dot${failing ? ' dot--warn' : ''}`} />
          {failing ? `Kłopot z odczytem: ${failing} z ${snap.sources.length} źródeł` : 'Wszystkie źródła działają'}
        </summary>
        {snap.sources.map((x) => (
          <div key={x.id}>
            <span className={`dot${hasProblem(x) ? ' dot--warn' : ''}`} />
            {sourceHealthText(x, ctx.sourceOf(x.id), ctx.healthNow)}
          </div>
        ))}
      </details>
    </>
  );
}
