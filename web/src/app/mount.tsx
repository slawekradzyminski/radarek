// A page may stay open all day. It comes back by itself after an error, and
// takes the new version while nobody uses it.
import { Component, StrictMode, type ReactNode } from 'react';
import type { Root } from 'react-dom/client';
import { CRASH_MS, IDLE_MS, STEADY_MS, VERSION_MS } from './config';
import { reloadOnceServed, servedPage } from './reading';

const KEY = 'crash';

/** How long to wait before loading the page again; longer each time, so that data it cannot show does not make it blink. */
function crashWait(): number {
  try {
    const n = Number(sessionStorage.getItem(KEY)) || 0;
    sessionStorage.setItem(KEY, String(n + 1));
    return CRASH_MS[Math.min(n, CRASH_MS.length - 1)];
  } catch {
    return CRASH_MS.at(-1)!;
  }
}

/** Without it React takes the whole page away after an error in drawing, and leaves it white. */
class Guard extends Component<{ children: ReactNode }, { broken: boolean }> {
  state = { broken: false };
  static getDerivedStateFromError() {
    return { broken: true };
  }
  componentDidCatch() {
    reloadOnceServed(crashWait());
  }
  render() {
    if (!this.state.broken) return this.props.children;
    return (
      <div className="banner" id="load-error" role="alert">
        <span>
          Coś się zepsuło. Radarek za chwilę wczyta się ponownie. Komunikaty RCB: <a href="https://www.gov.pl/web/rcb/komunikaty">gov.pl/web/rcb</a>
          <button className="btn" type="button" onClick={() => location.reload()}>
            Wczytaj teraz
          </button>
        </span>
      </div>
    );
  }
}

export function mount(root: Root, page: ReactNode) {
  setTimeout(() => {
    try {
      sessionStorage.removeItem(KEY);
    } catch {
      // Storage may be off: nothing was counted.
    }
  }, STEADY_MS);
  root.render(
    <StrictMode>
      <Guard>{page}</Guard>
    </StrictMode>,
  );
}

const scriptOf = (html: string) => /<script type="module"[^>]* src="([^"]+)"/.exec(html)?.[1];

/** Loads the new version of the page once nobody has touched or returned to it for a while. The county is in the address. */
export function keepCurrent() {
  const mine = document.querySelector<HTMLScriptElement>('script[type="module"][src]')?.getAttribute('src');
  let used = Date.now();
  const use = () => (used = Date.now());
  for (const way of ['pointerdown', 'keydown', 'wheel', 'touchstart']) addEventListener(way, use, { passive: true, capture: true });
  document.addEventListener('visibilitychange', use);
  const idle = () => Date.now() - used >= IDLE_MS;
  setInterval(async () => {
    if (!mine || !idle()) return;
    const theirs = scriptOf((await servedPage()) ?? '');
    if (!theirs || theirs === mine) return;
    // Just after a deployment the file may not be on every server.
    const file = await fetch(theirs, { cache: 'no-store', signal: AbortSignal.timeout(20_000) }).catch(() => null);
    if (file?.ok && idle()) location.reload();
  }, VERSION_MS);
}
