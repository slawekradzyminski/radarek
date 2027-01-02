import { useEffect, useMemo, useRef, useState } from 'react';
import { DRONES_URL, RETRY_MS, UA_REFETCH_MS, UKRAINE_URL, VISIBLE_REFETCH_MS } from '../app/config';
import { keepReading, readAnswered, readJson } from '../app/reading';
import { dronesFreshness, hasLanded, isMissile, outsidePoland, type DroneFile } from '../model/drones';
import type { UaFile } from '../model/ukraine';

export interface LiveFile<T> {
  file: T | null;
  failed: boolean;
  /** The server's time: a visitor's clock a few minutes off would age the data wrongly. */
  now: Date;
}
export type UkraineData = LiveFile<UaFile>;

interface Answer<T> {
  file: T;
  /** How far the server's clock is ahead of the visitor's; null when it did not say. */
  ahead: number | null;
}
type Read<T> = (signal: AbortSignal | undefined, failures: number) => Promise<Answer<T>>;

async function readLive<T>(url: string, signal: AbortSignal | undefined, read: typeof readJson): Promise<Answer<T>> {
  let ahead = NaN;
  const file = (await read(url, { cache: 'no-store', signal }, (r) => (ahead = Date.parse(r.headers.get('date') ?? '') - Date.now()))) as T;
  return { file, ahead: Number.isNaN(ahead) ? null : ahead };
}

/** Our server has the alarms at hand, so silence means a dead connection; the last try waits longer, for a slow one. */
const readAlarms: Read<UaFile> = async (signal, failures) => {
  const early = begun;
  begun = null;
  const first = early && Date.now() - early.at < VISIBLE_REFETCH_MS ? await early.answer : null;
  return first ?? readLive(UKRAINE_URL, signal, failures < RETRY_MS.length ? readAnswered : readJson);
};
/** The source is asked only now and may think for long. */
const readDrones: Read<DroneFile> = (signal) => readLive(DRONES_URL, signal, readJson);

let begun: { at: number; answer: Promise<Answer<UaFile> | null> } | null = null;
/** Asks for the alarms while the page still waits for its other files; the first read takes this answer. */
export function beginUkraine() {
  begun = { at: Date.now(), answer: readLive<UaFile>(UKRAINE_URL, undefined, readAnswered).catch(() => null) };
}

/**
 * A file read at once, and every `every` ms while the tab is visible and it can be shown.
 * A failed read keeps the last file, which then goes out of date, and is
 * repeated a few times within seconds.
 */
function useLiveFile<T>(read: Read<T>, on: boolean, every: number): LiveFile<T> {
  const [state, setState] = useState<LiveFile<T>>(() => ({ file: null, failed: false, now: new Date() }));
  const ahead = useRef(0);
  useEffect(() => {
    if (!on) return;
    const tick = () => setState((s) => ({ ...s, now: new Date(Date.now() + ahead.current) }));
    // Turned on again, it still holds the file of the last time.
    tick();
    const { stop } = keepReading({
      read,
      got: ({ file, ahead: by }) => {
        if (by !== null) ahead.current = by;
        setState({ file, failed: false, now: new Date(Date.now() + ahead.current) });
      },
      lost: (err) => {
        console.warn('Ukraine failed', err);
        setState((s) => ({ ...s, failed: true }));
      },
      tick,
      every,
    });
    return stop;
  }, [read, on, every]);
  return state;
}

/** The alarms in Ukraine. */
export const useUkraine = (on: boolean, every: number) => useLiveFile(readAlarms, on, every);

export type SkyKey = 'drones' | 'missiles';

/**
 * The drones and missiles over Ukraine, read only while some are on the map:
 * the positions are of no use to anyone else. `list` is null when nothing is
 * known of now; `onMap` has only those turned on.
 */
export function useSky(on: boolean, shown: Record<SkyKey, boolean>, poland: GeoJSON.FeatureCollection | null) {
  const reads = on && (shown.drones || shown.missiles);
  const data = useLiveFile(readDrones, reads, UA_REFETCH_MS);
  const { file, now } = data;
  const state = dronesFreshness(file, now);
  const all = useMemo(() => (reads && file && state !== 'gone' ? outsidePoland([...file.drones, ...(file.missiles ?? [])], poland) : null), [reads, file, state, poland]);
  const list = useMemo(() => all?.filter((d) => !hasLanded(d, now)) ?? null, [all, now]);
  const onMap = useMemo(() => list && { list: list.filter((d) => shown[isMissile(d.kind) ? 'missiles' : 'drones']), now, stale: state !== 'fresh' }, [list, now, state, shown]);
  return { data, list, onMap, state };
}
export type Sky = ReturnType<typeof useSky>;
