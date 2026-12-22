// Whether a voivode's message announces the exercise RCB has announced too.
// Fixed rules, no guessing: anything not read in full leaves two entries,
// because a repeated exercise does less harm than a hidden one.

import { formatTime } from './format';
import { dayKey } from './history';
import type { Alert } from '../types';
import type { SirenMessage } from './sirens';

const plain = (s: string) => s.toLowerCase().replace(/ł/g, 'l').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[–—]/g, '-').replace(/\s+/g, ' ');
const HOURS = /godz\. ?(\d{1,2})(?:[:.](\d\d))? ?(?:-|do) ?(\d{1,2})(?:[:.](\d\d))?(?!\d)/g;
const DATE = /(?<!\d)(\d{1,2})\. ?(\d\d)(?:\. ?(\d{4}))?(?!\d)/g;
const AREA = /na terenie (.+?) (?:odbed|zostan|bedzie|beda)/g;
/** Words that narrow or change what the rest says. */
const MORE = /gmin|miejscowo|solec|wylacz|wyjat|oprocz|procz|\bpoza\b|odwola|przeloz|\bpow\.|powia|godz|\d/;

const only = (text: string, re: RegExp) => {
  const found = [...text.matchAll(re)];
  return found.length === 1 ? found[0] : null;
};

/** "szczecina i pow. polickiego" → "policki|szczecina"; compared, never looked up. */
const names = (area: string) =>
  area
    .replace(/\bpow\.|\bpowiat(u|y|ow)?\b|\bm\.|\bmiast(a|o)?\b/g, ' ')
    .split(/,| i | oraz /)
    .map((x) => x.trim().replace(/ego\b/g, ''))
    .filter(Boolean)
    .sort()
    .join('|');

const areaOf = (text: string) => {
  const m = only(text, AREA);
  return m && names(m[1]);
};

export function sameDrill(m: SirenMessage, a: Alert): boolean {
  if (m.kind !== 'drill' || !a.exercise || a.state === 'cancelled' || a.state === 'withdrawn') return false;
  if (!a.valid_from || !a.valid_until || a.end_assumed) return false;
  // Taken down before the end: it may have been called off.
  if (m.gone_at && Date.parse(m.gone_at) < Date.parse(a.valid_until)) return false;
  if ([...new Set(a.areas.map((c) => c.slice(0, 2)))].sort().join() !== [...m.voivodeships].sort().join()) return false;

  // A title may call off what the text still announces.
  if (/odwola|przeloz/.test(plain(m.title))) return false;
  const text = plain(m.text);
  const hours = only(text, HOURS);
  if (!hours) return false;
  const [, h1, m1 = '00', h2, m2 = '00'] = hours;
  if (`${h1.padStart(2, '0')}:${m1}` !== formatTime(a.valid_from) || `${h2.padStart(2, '0')}:${m2}` !== formatTime(a.valid_until)) return false;

  const undated = text.replace(HOURS, ' ');
  const date = only(undated, DATE);
  if (!date) return false;
  const [year, month, day] = dayKey(a.valid_from).split('-');
  if (date[1].padStart(2, '0') !== day || date[2] !== month || (date[3] && date[3] !== year)) return false;

  const area = areaOf(undated);
  if (!area || area !== areaOf(plain(a.text))) return false;
  return !MORE.test(undated.replace(DATE, ' ').replace(AREA, ' '));
}
