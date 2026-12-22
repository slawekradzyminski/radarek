import { useRef } from 'react';
import { formatDay, formatTime } from '../model/format';

interface Props {
  clock: string[];
  time: string;
  onPick: (time: string) => void;
}

/** Moves the demo between its moments. The live page follows the newest check. */
export function Clock({ clock, time, onPick }: Props) {
  const steps = useRef<(HTMLButtonElement | null)[]>([]);
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const next = clock.indexOf(time) + (e.key === 'ArrowRight' ? 1 : -1);
    if (next < 0 || next >= clock.length) return;
    e.preventDefault();
    onPick(clock[next]);
    steps.current[next]?.focus();
  };
  return (
    <div className="clock" id="clock" role="group" aria-label="Zegar demonstracyjny">
      <span>
        <strong>Zegar demo</strong> {formatDay(time)}, czas polski
      </span>
      <div className="clock__steps">
        {clock.map((t, i) => (
          <button
            key={t}
            ref={(el) => {
              steps.current[i] = el;
            }}
            type="button"
            className="clock__step"
            aria-pressed={t === time}
            aria-label={`Pokaż stan o ${formatTime(t)} czasu polskiego`}
            onClick={() => onPick(t)}
            onKeyDown={onKey}
          >
            {formatTime(t)}
          </button>
        ))}
      </div>
    </div>
  );
}
