import { useEffect, useRef, useState } from 'react';
import { FETCH_TIMEOUT_MS } from '../app/config';

type Id = 'alarm' | 'clear';
interface Signal {
  id: Id;
  name: string;
  label: string;
  /** The ministry's own recording, unchanged. */
  file: string;
  height: number;
  d: string;
  /** How much of the recording the drawing shows, in seconds. */
  seconds: number;
}

/** One cycle of the recorded alarm takes 11.5 s: a quick rise, a held tone, a slow fall. */
const cycle = (x: number) => `C${x + 8} 38 ${x + 6} 6 ${x + 20} 6H${x + 48}C${x + 62} 6 ${x + 76} 38 ${x + 101} 38`;

const SIGNALS: Signal[] = [
  { id: 'alarm', name: 'Ton rośnie i opada', label: 'alarm', file: '/audio/alarm.wav', height: 44, d: `M3 38${[3, 104, 205].map(cycle).join('')}`, seconds: 34.5 },
  { id: 'clear', name: 'Ton jest równy', label: 'odwołanie alarmu', file: '/audio/odwolanie.wav', height: 12, d: 'M3 6H307', seconds: 210 },
];

/** Quieter than the file: it should not be taken for a siren outside. */
const VOLUME = 0.35;

/** Loads and plays a recording; returns what stops it. */
function play(file: string, on: { start: () => void; end: () => void; fail: () => void }): () => void {
  // Opened within the tap, or phones keep it silent.
  const audio = new AudioContext();
  const loading = new AbortController();
  let stopped = false;
  void (async () => {
    try {
      const res = await fetch(file, { signal: AbortSignal.any([loading.signal, AbortSignal.timeout(FETCH_TIMEOUT_MS)]) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buffer = await audio.decodeAudioData(await res.arrayBuffer());
      if (stopped) return;
      const source = audio.createBufferSource();
      const volume = audio.createGain();
      source.buffer = buffer;
      volume.gain.value = VOLUME;
      source.connect(volume).connect(audio.destination);
      source.onended = () => !stopped && on.end();
      source.start();
      on.start();
    } catch {
      if (!stopped) on.fail();
    }
  })();
  return () => {
    stopped = true;
    loading.abort();
    void audio.close();
  };
}

/** The two siren signals: drawn, named and playable. */
export function Signals() {
  const [now, setNow] = useState<{ id: Id; state: 'loading' | 'playing' | 'failed' } | null>(null);
  const stop = useRef<(() => void) | null>(null);
  const silence = () => {
    stop.current?.();
    stop.current = null;
    setNow(null);
  };
  useEffect(() => () => stop.current?.(), []);
  const toggle = ({ id, file }: Signal) => {
    const was = now;
    silence();
    if (was?.id === id && was.state !== 'failed') return;
    setNow({ id, state: 'loading' });
    stop.current = play(file, {
      start: () => setNow({ id, state: 'playing' }),
      end: silence,
      fail: () => {
        silence();
        setNow({ id, state: 'failed' });
      },
    });
  };
  return (
    <section className="signals" aria-labelledby="signals">
      <h2 id="signals">Co słyszysz?</h2>
      <ul>
        {SIGNALS.map((s) => {
          const state = now?.id === s.id ? now.state : null;
          const on = state === 'loading' || state === 'playing';
          return (
            <li key={s.id} className={`signal signal--${s.id}${state === 'playing' ? ' is-playing' : ''}`}>
              <svg viewBox={`0 0 310 ${s.height}`} aria-hidden="true">
                <path d={s.d} className="signal__wave" />
                <path d={s.d} className="signal__played" pathLength={1} style={{ animationDuration: `${s.seconds}s` }} />
              </svg>
              <span>
                {s.name}: <strong>{s.label}</strong>
              </span>
              <button type="button" className="btn" aria-label={`${on ? 'Zatrzymaj' : 'Posłuchaj'}: ${s.label}`} onClick={() => toggle(s)}>
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d={on ? 'M7 6h10v12H7z' : 'M8 5v14l11-7z'} />
                </svg>
                {on ? 'Zatrzymaj' : 'Posłuchaj'}
              </button>
              {state === 'failed' && (
                <p className="signal__failed" role="alert">
                  Nie udało się wczytać nagrania. Spróbuj ponownie.
                </p>
              )}
            </li>
          );
        })}
      </ul>
      <p className="note">
        Każdy sygnał trwa 3 minuty. Trening może brzmieć tak samo jak alarm. Nagrania: <a href="https://www.gov.pl/web/mswia/alarmowanie-i-ostrzeganie">MSWiA</a>,{' '}
        <a href="https://creativecommons.org/licenses/by-nc-nd/4.0/deed.pl">CC BY-NC-ND 4.0</a>, bez zmian.
      </p>
    </section>
  );
}
