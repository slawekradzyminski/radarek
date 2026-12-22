import { placePath } from '../model/slugs';
import { DEMO } from './config';

/** The demo's clock moment from the address, checked against the data. */
export function readTime(clock: string[], defaultTime: string): string {
  const czas = new URLSearchParams(location.search).get('czas') ?? '';
  return DEMO && clock.includes(czas) ? czas : defaultTime;
}

interface Shown {
  code: string | null;
  slug: string | null;
}

/** The demo keeps codes in the query: its places are not pages of their own. */
function address({ code, slug }: Shown, time: string | null): string {
  const p = new URLSearchParams();
  if (DEMO) p.set('dane', 'demo');
  if (DEMO && code) p.set('powiat', code);
  if (time) p.set('czas', time);
  const q = p.toString();
  return `${DEMO ? '/' : placePath(false, slug)}${q ? `?${q}` : ''}`;
}

export function writeUrl(shown: Shown, time: string, defaultTime: string) {
  history.replaceState(null, '', address(shown, time === defaultTime ? null : time));
}

/** Demo only: the clock is part of what the person saw. Live check times expire. */
export const shareUrl = (shown: Shown, time: string) => `${location.origin}${address(shown, DEMO ? time : null)}`;
