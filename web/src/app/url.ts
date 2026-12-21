import { DEMO } from './config';

export interface ViewState {
  time: string;
  selected: string | null;
  categories: Set<string>;
}

/** Selection and clock moment from the address, checked against the data. */
export function readUrl(clock: string[], defaultTime: string, hasArea: (code: string) => boolean) {
  const p = new URLSearchParams(location.search);
  const czas = p.get('czas') ?? '';
  const sel = p.get('powiat');
  return {
    time: clock.includes(czas) ? czas : defaultTime,
    selected: sel && hasArea(sel) ? sel : null,
  };
}

export function writeUrl(selected: string | null, time: string, defaultTime: string) {
  const p = new URLSearchParams();
  if (DEMO) p.set('dane', 'demo');
  if (selected) p.set('powiat', selected);
  if (time !== defaultTime) p.set('czas', time);
  const q = p.toString();
  history.replaceState(null, '', q ? `?${q}` : location.pathname);
}

export function shareUrl(selected: string | null, time: string): string {
  const p = new URLSearchParams();
  if (DEMO) p.set('dane', 'demo');
  if (selected) p.set('powiat', selected);
  // Demo only: the clock is part of what the person saw. Live check times expire.
  if (DEMO) p.set('czas', time);
  return `${location.origin}${location.pathname}?${p}`;
}
