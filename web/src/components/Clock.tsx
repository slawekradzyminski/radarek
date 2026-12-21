import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { LIVE } from '../app/config';
import { isExercise, isStationAlert } from '../model/alerts';
import { airWord, alertsWord, appliesWord, formatDay, formatShortDay, formatTime, plural, spansDays } from '../model/format';
import type { Snapshot, Source } from '../types';

interface Props {
  clock: string[];
  time: string;
  snap: Snapshot;
  sources: Source[];
  health: ReactNode;
  onPick: (time: string) => void;
}

export function Clock({ clock, time, snap, sources, health, onPick }: Props) {
  const root = useRef<HTMLDivElement>(null);
  // On phones the banner sits above the clock, whose height depends on its texts.
  useLayoutEffect(() => {
    const el = root.current!;
    const sync = () => document.documentElement.style.setProperty('--clock', `${el.offsetHeight}px`);
    const ro = new ResizeObserver(sync);
    ro.observe(el);
    sync();
    return () => ro.disconnect();
  }, []);
  const steps = useRef<(HTMLButtonElement | null)[]>([]);
  // Around midnight the moments fall on two days: each button then names its day.
  const days = spansDays(clock);
  // Measurements are not alerts in force, so they are counted on their own.
  const alerts = snap.alerts.filter((a) => !isStationAlert(a) && !isExercise(a));
  const air = snap.alerts.filter((a) => isStationAlert(a) && a.state === 'active').length;
  const active = alerts.filter((a) => a.state === 'active').length;
  const upcoming = alerts.filter((a) => a.state === 'upcoming').length;
  const ended = alerts.length - active - upcoming;
  const note = [`${active} ${alertsWord(active)} ${appliesWord(active)}`];
  if (ended) note.push(`${ended} ${plural(ended, 'odwołany lub zakończony', 'odwołane lub zakończone', 'odwołanych lub zakończonych')}`);
  if (upcoming) note.push(`${upcoming} ${plural(upcoming, 'zaplanowany', 'zaplanowane', 'zaplanowanych')}`);
  if (air) note.push(`${air} ${airWord(air)}`);

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const next = clock.indexOf(time) + (e.key === 'ArrowRight' ? 1 : -1);
    if (next < 0 || next >= clock.length) return;
    e.preventDefault();
    onPick(clock[next]);
    steps.current[next]?.focus();
  };

  return (
    <div className="clock" id="clock" ref={root} role="group" aria-label={LIVE ? 'Sprawdzenia źródeł' : 'Zegar demonstracyjny'}>
      <div className="clock__label">
        <strong>{LIVE ? new Set(sources.map((s) => s.publisher)).size > 1 ? 'Sprawdzenia źródeł' : 'Sprawdzenia IMGW' : 'Zegar demo'}</strong>{' '}
        {/* The day of the moment shown, not of the newest check. */}
        <span className="long" id="clock-day-long">{`${formatDay(time)}, czas polski`}</span>
        {/* Phones: day and month only, so the check time and delay fit beside it. */}
        <span className="short" id="clock-day-short">{`${formatShortDay(time)}, czas polski`}</span>
        <span className="clock__health" id="clock-health">
          {health}
        </span>
      </div>
      <div className="clock__steps">
        {clock.map((t, i) => (
          <button
            key={t}
            ref={(el) => {
              steps.current[i] = el;
            }}
            type="button"
            className="clock__step"
            data-time={t}
            aria-pressed={t === time}
            aria-label={`Pokaż stan o ${formatTime(t)} czasu polskiego${days ? `, ${formatDay(t)}` : ''}`}
            onClick={() => onPick(t)}
            onKeyDown={onKey}
          >
            {days ? `${formatShortDay(t)} ${formatTime(t)}` : formatTime(t)}
          </button>
        ))}
      </div>
      <div className="clock__note" id="clock-note">
        {note.join(' · ')}
      </div>
    </div>
  );
}
