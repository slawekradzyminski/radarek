import { useEffect, useState } from 'react';
import { UKRAINE_URL } from '../app/config';
import { keepReading } from '../app/reading';
import type { UaFile } from '../model/ukraine';

export interface UkraineData {
  file: UaFile | null;
  failed: boolean;
  /** The server's time: a visitor's clock a few minutes off would age the data wrongly. */
  now: Date;
}

/**
 * The alarms in Ukraine, read every `every` ms while the tab is visible and
 * they can be shown. A failed read keeps the last file, which then goes out of date,
 * and is repeated a few times within seconds.
 */
export function useUkraine(on: boolean, every: number): UkraineData {
  const [state, setState] = useState<UkraineData>(() => ({ file: null, failed: false, now: new Date() }));
  useEffect(() => {
    if (!on) return;
    let ahead = 0;
    const { stop } = keepReading({
      read: async (signal) => {
        const r = await fetch(UKRAINE_URL, { cache: 'no-store', signal });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return { file: (await r.json()) as UaFile, date: Date.parse(r.headers.get('date') ?? '') };
      },
      got: ({ file, date }) => {
        if (!Number.isNaN(date)) ahead = date - Date.now();
        setState({ file, failed: false, now: new Date(Date.now() + ahead) });
      },
      lost: (err) => {
        console.warn('alarms in Ukraine failed', err);
        setState((s) => ({ ...s, failed: true }));
      },
      tick: () => setState((s) => ({ ...s, now: new Date(Date.now() + ahead) })),
      every,
    });
    return stop;
  }, [on, every]);
  return state;
}
