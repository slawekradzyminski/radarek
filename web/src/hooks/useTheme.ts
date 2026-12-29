import { useSyncExternalStore } from 'react';

type Theme = 'light' | 'dark';

/** Also read by the script in the head of both pages, before the first paint. */
const KEY = 'radarek/motyw';
const system = window.matchMedia('(prefers-color-scheme: dark)');
/**
 * Kept from the event: `system.matches` read between a change and its event
 * takes the event away in Chromium, and the page would stay half dark.
 */
let systemDark = system.matches;
const listeners = new Set<() => void>();

function saved(): Theme | null {
  try {
    const value = localStorage.getItem(KEY);
    return value === 'light' || value === 'dark' ? value : null;
  } catch {
    return null;
  }
}

/** The reader's own choice; null follows the system. */
let choice = saved();
const current = (): Theme => choice ?? (systemDark ? 'dark' : 'light');

function apply() {
  document.documentElement.dataset.theme = current();
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', getComputedStyle(document.documentElement).getPropertyValue('--page').trim());
  for (const notify of listeners) notify();
}

system.addEventListener('change', (e) => {
  systemDark = e.matches;
  apply();
});
// Another open tab changed it.
window.addEventListener('storage', (e) => {
  if (e.key !== KEY && e.key !== null) return;
  choice = saved();
  apply();
});

/** Going back to what the system has also goes back to following it. */
function toggle() {
  const next: Theme = current() === 'dark' ? 'light' : 'dark';
  choice = next === (systemDark ? 'dark' : 'light') ? null : next;
  try {
    if (choice) localStorage.setItem(KEY, choice);
    else localStorage.removeItem(KEY);
  } catch {
    // Storage may be off: the choice holds until the page is closed.
  }
  apply();
}

const subscribe = (notify: () => void) => {
  listeners.add(notify);
  return () => void listeners.delete(notify);
};

export function useTheme() {
  return [useSyncExternalStore(subscribe, current), toggle] as const;
}
