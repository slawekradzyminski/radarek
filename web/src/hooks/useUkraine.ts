import { useEffect, useMemo, useRef, useState } from 'react';
import { DRONES_URL, UA_REFETCH_MS, UKRAINE_URL } from '../app/config';
import { keepReading } from '../app/reading';
import { dronesFreshness, hasLanded, isMissile, outsidePoland, type DroneFile } from '../model/drones';
import type { UaFile } from '../model/ukraine';

export interface LiveFile<T> {
  file: T | null;
  failed: boolean;
  /** The server's time: a visitor's clock a few minutes off would age the data wrongly. */
  now: Date;
}
export type UkraineData = LiveFile<UaFile>;

/**
 * A file read every `every` ms while the tab is visible and it can be shown.
 * A failed read keeps the last file, which then goes out of date, and is
 * repeated a few times within seconds.
 */
function useLiveFile<T>(url: string, on: boolean, every: number): LiveFile<T> {
  const [state, setState] = useState<LiveFile<T>>(() => ({ file: null, failed: false, now: new Date() }));
  const ahead = useRef(0);
  useEffect(() => {
    if (!on) return;
    const tick = () => setState((s) => ({ ...s, now: new Date(Date.now() + ahead.current) }));
    // Turned on again, it still holds the file of the last time.
    tick();
    const { stop } = keepReading({
      read: async (signal) => {
        const r = await fetch(url, { cache: 'no-store', signal });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return { file: (await r.json()) as T, date: Date.parse(r.headers.get('date') ?? '') };
      },
      got: ({ file, date }) => {
        if (!Number.isNaN(date)) ahead.current = date - Date.now();
        setState({ file, failed: false, now: new Date(Date.now() + ahead.current) });
      },
      lost: (err) => {
        console.warn(`${url} failed`, err);
        setState((s) => ({ ...s, failed: true }));
      },
      tick,
      every,
    });
    return stop;
  }, [url, on, every]);
  return state;
}

/** The alarms in Ukraine. */
export const useUkraine = (on: boolean, every: number) => useLiveFile<UaFile>(UKRAINE_URL, on, every);

export type SkyKey = 'drones' | 'missiles';

/**
 * The drones and missiles over Ukraine, read only while some are on the map:
 * the positions are of no use to anyone else. `list` is null when nothing is
 * known of now; `onMap` has only those turned on.
 */
export function useSky(on: boolean, shown: Record<SkyKey, boolean>, poland: GeoJSON.FeatureCollection | null) {
  const reads = on && (shown.drones || shown.missiles);
  const data = useLiveFile<DroneFile>(DRONES_URL, reads, UA_REFETCH_MS);
  const { file, now } = data;
  const state = dronesFreshness(file, now);
  const all = useMemo(() => (reads && file && state !== 'gone' ? outsidePoland([...file.drones, ...(file.missiles ?? [])], poland) : null), [reads, file, state, poland]);
  const list = useMemo(() => all?.filter((d) => !hasLanded(d, now)) ?? null, [all, now]);
  const onMap = useMemo(() => list && { list: list.filter((d) => shown[isMissile(d.kind) ? 'missiles' : 'drones']), now, stale: state !== 'fresh' }, [list, now, state, shown]);
  return { data, list, onMap, state };
}
export type Sky = ReturnType<typeof useSky>;
