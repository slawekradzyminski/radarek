import { useRef, useState, type ReactNode } from 'react';

/** A short status message, e.g. "link copied". */
export function useToast(): [ReactNode, (msg: string) => void] {
  const [msg, setMsg] = useState<string | null>(null);
  const timer = useRef(0);
  const show = (m: string) => {
    setMsg(m);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setMsg(null), 2200);
  };
  const node = (
    <div id="toast" className="toast" role="status" aria-live="polite" hidden={!msg}>
      {msg}
    </div>
  );
  return [node, show];
}
