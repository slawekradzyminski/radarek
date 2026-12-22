// "Schronienie" is hard to spell, and it is said aloud and typed in a hurry.
// Whatever begins like it leads to /schronienie. Shared by the Worker and the dev server.

import { slugify } from './slugs';

/** schron, schrony, schronić, schronisko… and the misspelt szron, shron, schran, hron, chron, skron. */
const LIKE_SHELTER = /^(?:sch|sh|sz|sk|ch|h|s)r[oa]n/;
const WORDS = /^(?:ukryj|ukryc|kryjowk|bunk(?:ie)?r|piwnic(?:a|e|y)$|gdzie-?(?:jest-?|sa-?|sie-?|najblizszy-?)*(?:sch?r|ukry))/;

/** The page meant by a mistyped or a shorter address; null when there is none. */
export function aliasOf(pathname: string): string | null {
  let path: string;
  try {
    path = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  // One word only: files and /schronienie/1465.json are not guesses.
  const m = path.match(/^\/([^/.]+)\/?$/);
  if (!m || path === '/schronienie') return null;
  const word = slugify(m[1]);
  return LIKE_SHELTER.test(word) || WORDS.test(word) ? '/schronienie' : null;
}
