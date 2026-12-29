import type { LiveFile } from '../hooks/useUkraine';
import { droneLines, dronesByRegion, dronesFreshness, dronesWord, type DroneFile, type ShownDrone } from '../model/drones';
import { agoText } from '../model/format';
import type { Region } from '../model/raions';

export interface Sky {
  data: LiveFile<DroneFile>;
  /** Those to show; null when nothing is known of now. */
  list: ShownDrone[] | null;
  on: boolean;
  onToggle: (on: boolean) => void;
}

/** The drones in words: also the way to them by keyboard. `region`: the oblast picked. */
export function DronesPanel({ sky, region }: { sky: Sky; region: Region | null }) {
  const { file, failed, now } = sky.data;
  const { list } = sky;
  const fresh = dronesFreshness(file, now) === 'fresh';
  const here = region ? list?.filter((d) => d.region === region.uid) : list;
  return (
    <section className="ua__drones" id="ua-drones" aria-label="Drony">
      <label>
        <input type="checkbox" checked={sky.on} onChange={(e) => sky.onToggle(e.target.checked)} />
        Pokaż drony
      </label>
      {sky.on && (
        <>
          {!here ? (
            <p>{!file && !failed ? 'Wczytuję pozycje dronów…' : 'Nie wiemy, gdzie są drony, bo nie mamy aktualnych danych.'}</p>
          ) : (
            <p className={fresh ? undefined : 'ua__check ua__check--old'}>
              {here.length ? `${dronesWord(here.length)}${region ? ' w tym obwodzie' : ''}` : `Brak zgłoszeń${region ? ' w tym obwodzie' : ''}. Nie znaczy to, że dronów nie ma`}
              {fresh ? `. Dane: ${agoText(file!.source_time, now)}.` : `. Dane nieaktualne: ${agoText(file!.source_time, now)}.`}
            </p>
          )}
          {!!here && file!.missed > 0 && <p>Nie umieliśmy odczytać części zgłoszeń: {file!.missed}.</p>}
          {!!here?.length && (
            <details className="ua__more">
              <summary>{region ? 'Zgłoszenia w tym obwodzie' : 'Drony według obwodów'}</summary>
              <ul>
                {region
                  ? here.map((d) => <li key={d.id}>{droneLines(d, now).join('. ')}.</li>)
                  : dronesByRegion(here).map((r) => (
                      <li key={r.name}>
                        {r.name}: {r.count}
                      </li>
                    ))}
              </ul>
            </details>
          )}
          <p className="ua__fine">
            Dziób znacznika pokazuje kurs, gdy jest znany. Pozycje szacuje{' '}
            <a href="https://neptun.in.ua/" target="_blank" rel="noopener">
              NEPTUN
            </a>{' '}
            na podstawie komunikatów. To nie jest radar ani oficjalne ostrzeżenie. Nie pokazujemy rakiet ani pozycji nad Polską. Model drona piszemy, gdy podaje go źródło.
          </p>
        </>
      )}
    </section>
  );
}
