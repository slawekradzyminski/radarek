// Local search over counties and cities.

import type { AreaInfo } from '../types';
import { communePlaces } from './slugs';

export function normalize(s: string): string {
  return s
    .toLowerCase()
    .replace(/ł/g, 'l')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const RANK = { city: 0, county: 1, commune: 2 };

/** Communes as entries that lead to their county. */
export function communesOf(list: [string, string][], areas: AreaInfo[]): AreaInfo[] {
  const byCode = new Map(areas.map((a) => [a.teryt, a]));
  return communePlaces(list, areas).map((p) => ({ ...byCode.get(p.code)!, name: p.label, label: p.label, kind: 'commune' as const, within: p.within, slug: p.slug }));
}

/**
 * Local search over county and city names. Ranks: name starts with the query,
 * then a word in the name starts with it, then substring; cities first on ties
 * ("Tarnów" before "powiat tarnowski").
 */
export function searchAreas(areas: AreaInfo[], query: string, limit = 8): AreaInfo[] {
  const q = normalize(query).replace(/^powiat\s*/, '');
  if (q.length < 2) return [];
  const scored: { a: AreaInfo; score: number }[] = [];
  for (const a of areas) {
    const n = normalize(a.label).replace(/^powiat /, '');
    let score = -1;
    if (n === q) score = 0;
    else if (n.startsWith(q)) score = 1;
    else if (n.split(/[\s-]/).some((w) => w.startsWith(q))) score = 2;
    else if (n.includes(q)) score = 3;
    if (/^\d{4}$/.test(q) && a.teryt === q) score = 0;
    if (score >= 0) scored.push({ a, score: score * 3 + RANK[a.kind] });
  }
  scored.sort((x, y) => x.score - y.score || x.a.label.localeCompare(y.a.label, 'pl'));
  return scored.slice(0, limit).map((s) => s.a);
}
