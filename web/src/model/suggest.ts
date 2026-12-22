// Suggestions of addresses from the TERYT names (scripts/teryt.mjs), found in
// the browser: what a person types goes nowhere until they search.

import { plain, shardOf, wordsOf } from './placeWords';

export interface AddressIndex {
  /** The day of the register's files. */
  date: string;
  files: string[];
  regions: string[];
}
/** p: name, region, TERYT code, number of streets, the biggest first; m: places of these letters; s: street, code, its places. */
export interface AddressShard {
  p: [string, number, string, number][];
  m: number[];
  s: [string, string, number[]][];
}

/** A place or a street from the register, as picked from the list. */
export interface Pick {
  city: string;
  region: string;
  /** Empty for the five cities the register splits into districts. */
  simc: string;
  street: string | null;
  ulic: string | null;
}
export interface Suggestion extends Pick {
  number: string | null;
  /** Whether the place has named streets, so a street is the next thing to type. */
  streets: boolean;
}

const NUMBER = /^\d+[a-z]?(?:\/\d+[a-z]?)?$/;

/** The words of a name and the house number: a number that comes after a name. */
export function parse(text: string): { words: string[]; number: string | null } {
  let number: string | null = null;
  const words: string[] = [];
  for (const part of text.replace(/\b\d\d-\d{3}\b/g, ' ').replace(/[\s,]+(?:m|lok|mieszk\w*)\.?\s*\d+\w*(?=\s*(?:,|$))/gi, '').split(',')) {
    let named = false;
    for (const token of plain(part).replace(/\s*\/\s*/g, '/').split(/\s+/)) {
      if (named && NUMBER.test(token)) number = token;
      else for (const w of wordsOf(token)) (words.push(w), (named = true));
    }
  }
  return { words, number };
}

const starts = (words: string[], typed: string) => words.some((w) => w.startsWith(typed));

export async function suggest(text: string, index: AddressIndex, read: (file: string) => Promise<AddressShard>, limit = 7): Promise<Suggestion[]> {
  const { words, number } = parse(text);
  const files = [...new Set(words.map(shardOf))].filter((f): f is string => !!f && index.files.includes(f)).slice(0, 5);
  if (words.join('').length < 3 || !files.length) return [];
  const best = new Map<string, { s: Suggestion; score: number }>();
  const add = (s: Suggestion, score: number) => {
    const key = `${s.simc || s.city} ${s.ulic}`;
    if (!best.has(key) || best.get(key)!.score < score) best.set(key, { s, score });
  };

  for (const shard of await Promise.all(files.map(read))) {
    const known = new Map<number, { name: string[]; region: string[] }>();
    const placeWords = (i: number) => {
      let w = known.get(i);
      if (!w) known.set(i, (w = { name: wordsOf(shard.p[i][0]), region: wordsOf(index.regions[shard.p[i][1]]) }));
      return w;
    };
    const place = (i: number) => {
      const [city, region, simc, size] = shard.p[i];
      return { pick: { city, region: index.regions[region], simc }, size };
    };

    for (const i of shard.m) {
      const w = placeWords(i);
      if (!starts(w.name, words[0]) && !words.some((x) => starts(w.name, x))) continue;
      if (!words.every((x) => starts(w.name, x) || starts(w.region, x))) continue;
      const { pick, size } = place(i);
      const whole = w.name.length <= words.length && w.name.every((x) => words.includes(x));
      add({ ...pick, street: null, ulic: null, number, streets: size > 0 }, Math.log2(size + 1) + 5 + (whole ? 8 : 0) + (w.name[0].startsWith(words[0]) ? 3 : 0));
    }

    for (const [street, ulic, at] of shard.s) {
      const name = wordsOf(street);
      const rest = words.filter((x) => !starts(name, x));
      if (rest.length === words.length) continue;
      // "Sopot 3 Maja": the only number belongs to the name of the street.
      const own = number && name.includes(number) ? null : number;
      // Without "gen.", "ks.", "marsz.": nobody looks for a street by them.
      const lead = wordsOf(street.replace(/\S+\.\s/g, ''));
      const score = (name.every((x) => words.includes(x) || x === number) ? 4 : 0) + (lead.length && words.some((x) => lead[0].startsWith(x) || lead.at(-1)!.startsWith(x)) ? 2 + 1 / lead.length : 0);
      let taken = 0;
      for (const i of at) {
        if (rest.length) {
          const w = placeWords(i);
          if (!rest.every((x) => starts(w.name, x) || starts(w.region, x)) || !rest.some((x) => starts(w.name, x))) continue;
          const { pick, size } = place(i);
          add({ ...pick, street, ulic, number: own, streets: true }, Math.log2(size + 1) + score + (w.name.every((x) => rest.includes(x)) ? 6 : 0));
        } else {
          const { pick, size } = place(i);
          add({ ...pick, street, ulic, number: own, streets: true }, Math.log2(size + 1) + score);
          // The places come in order of size: the rest of them would not fit.
          if (++taken === limit) break;
        }
      }
    }
  }
  return [...best.values()].sort((a, b) => b.score - a.score || a.s.city.localeCompare(b.s.city, 'pl')).slice(0, limit).map((x) => x.s);
}

/** What the field shows for a pick; the caret waits where the next part goes. */
export function fill(s: Suggestion): { text: string; caret: number } {
  if (s.street) {
    const head = `${s.street} ${s.number ?? ''}`;
    return { text: `${head}, ${s.city}`, caret: head.length };
  }
  const text = s.streets && !s.number ? `${s.city}, ` : `${s.city} ${s.number ?? ''}`;
  return { text, caret: text.length };
}

/** The number typed next to a pick; undefined when the text is no longer about it. */
export function numberFor(pick: Pick, text: string): string | null | undefined {
  const { words, number } = parse(text);
  const own = wordsOf(`${pick.street ?? ''} ${pick.city}`);
  const digits = own.filter((w) => /^\d/.test(w));
  const letters = own.filter((w) => !digits.includes(w));
  const typed = words.filter((w) => !/^\d/.test(w));
  if ([...letters].sort().join(' ') !== [...typed].sort().join(' ')) return undefined;
  return number && digits.includes(number) && text.split(number).length === 2 ? null : number;
}
