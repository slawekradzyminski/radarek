import { useEffect, useRef, useState } from 'react';

type Signal = 'alarm' | 'clear';

/** The drawing shows three waves, and the sample plays the same three. */
const SECONDS = 9;
const WAVES = 3;
const LOW = 200;
const HIGH = 430;
/** Quiet: it should not be taken for a siren in the next room. */
const VOLUME = 0.12;

const SIGNALS: { id: Signal; name: string; label: string; height: number; d: string }[] = [
  { id: 'alarm', name: 'Ton rośnie i opada', label: 'alarm', height: 44, d: 'M3 38C28 38 28 6 54 6S80 38 106 38 132 6 158 6 184 38 210 38 236 6 262 6 288 38 307 38' },
  { id: 'clear', name: 'Ton jest równy', label: 'odwołanie alarmu', height: 12, d: 'M3 6H307' },
];

/** Plays a made-up sample; returns what stops it. */
function play(signal: Signal, onEnd: () => void): () => void {
  const audio = new AudioContext();
  const tone = audio.createOscillator();
  const soften = audio.createBiquadFilter();
  const volume = audio.createGain();
  const t = audio.currentTime;
  tone.type = 'sawtooth';
  if (signal === 'alarm') {
    const curve = Float32Array.from({ length: 300 }, (_, i) => LOW + ((HIGH - LOW) * (1 - Math.cos((2 * Math.PI * WAVES * i) / 299))) / 2);
    tone.frequency.setValueCurveAtTime(curve, t, SECONDS);
  } else tone.frequency.value = HIGH;
  soften.type = 'lowpass';
  soften.frequency.value = 1400;
  volume.gain.setValueAtTime(0, t);
  volume.gain.linearRampToValueAtTime(VOLUME, t + 0.3);
  volume.gain.setValueAtTime(VOLUME, t + SECONDS - 0.4);
  volume.gain.linearRampToValueAtTime(0, t + SECONDS);
  tone.connect(soften).connect(volume).connect(audio.destination);
  tone.onended = onEnd;
  tone.start();
  tone.stop(t + SECONDS);
  return () => {
    tone.onended = null;
    void audio.close();
  };
}

/** The two siren signals: drawn, named and playable. */
export function Signals() {
  const [playing, setPlaying] = useState<Signal | null>(null);
  const stop = useRef<(() => void) | null>(null);
  const silence = () => {
    stop.current?.();
    stop.current = null;
    setPlaying(null);
  };
  useEffect(() => () => stop.current?.(), []);
  const toggle = (signal: Signal) => {
    const was = playing;
    silence();
    if (was === signal) return;
    stop.current = play(signal, silence);
    setPlaying(signal);
  };
  return (
    <section className="signals" aria-labelledby="signals">
      <h2 id="signals">Co słyszysz?</h2>
      <ul>
        {SIGNALS.map((s) => (
          <li key={s.id} className={`signal signal--${s.id}${playing === s.id ? ' is-playing' : ''}`}>
            <svg viewBox={`0 0 310 ${s.height}`} aria-hidden="true">
              <path d={s.d} className="signal__wave" />
              <path d={s.d} className="signal__played" pathLength={1} style={{ animationDuration: `${SECONDS}s` }} />
            </svg>
            <span>
              {s.name}: <strong>{s.label}</strong>
            </span>
            <button type="button" className="btn" aria-label={`${playing === s.id ? 'Zatrzymaj' : 'Posłuchaj'}: ${s.label}`} onClick={() => toggle(s.id)}>
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d={playing === s.id ? 'M7 6h10v12H7z' : 'M8 5v14l11-7z'} />
              </svg>
              {playing === s.id ? 'Zatrzymaj' : 'Posłuchaj'}
            </button>
          </li>
        ))}
      </ul>
      <p className="note">
        Przykłady są ciche i skrócone. Prawdziwy sygnał trwa 3 minuty i może mieć inną barwę. Trening brzmi tak samo jak alarm.{' '}
        <a href="https://www.gov.pl/web/mswia/sygnaly-alarmowe-i-komunikaty-ostrzegawcze-obowiazujace-na-terytorium-polski">Opis sygnałów, MSWiA</a>
      </p>
    </section>
  );
}
