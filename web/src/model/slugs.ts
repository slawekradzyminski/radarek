// Names of places in addresses: /powiat-prudnicki, /krakow, /syreny/zakopane.
// The page and the Worker share this, so both know the same addresses.

import type { AreaInfo } from '../types';

/** Voivodeships as written in an address (and by the RSO site). */
export const VOIVODESHIP_SLUGS: Record<string, string> = {
  '02': 'dolnoslaskie', '04': 'kujawsko-pomorskie', '06': 'lubelskie', '08': 'lubuskie', '10': 'lodzkie', '12': 'malopolskie', '14': 'mazowieckie', '16': 'opolskie',
  '18': 'podkarpackie', '20': 'podlaskie', '22': 'pomorskie', '24': 'slaskie', '26': 'swietokrzyskie', '28': 'warminsko-mazurskie', '30': 'wielkopolskie', '32': 'zachodniopomorskie',
};

/** A place with an address; a commune stands for its county. */
export interface Place {
  code: string;
  label: string;
  slug: string;
  /** The county, for a commune. */
  within?: string;
}

type Named = Pick<AreaInfo, 'teryt' | 'label'>;

export const slugify = (s: string) =>
  s.toLowerCase().replace(/ł/g, 'l').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const countNames = (names: string[]) => names.reduce((m, n) => m.set(n, (m.get(n) ?? 0) + 1), new Map<string, number>());

/** Two counties of one name are told apart by the voivodeship. */
export function countyPlaces(areas: Named[]): Place[] {
  const count = countNames(areas.map((a) => slugify(a.label)));
  return areas.map((a) => {
    const s = slugify(a.label);
    return { code: a.teryt, label: a.label, slug: count.get(s)! > 1 ? `${s}-${VOIVODESHIP_SLUGS[a.teryt.slice(0, 2)]}` : s };
  });
}

/** Communes of one name, or named like a city, are told apart by the county. */
export function communePlaces(list: [string, string][], areas: Named[]): Place[] {
  const counties = countyPlaces(areas);
  const byCode = new Map(counties.map((p) => [p.code, p]));
  const taken = new Set(counties.map((p) => p.slug));
  const count = countNames(list.map(([name]) => slugify(name)));
  return list.flatMap(([label, code]) => {
    const county = byCode.get(code);
    if (!county) return [];
    const s = slugify(label);
    return [{ code, label, within: county.label, slug: count.get(s)! > 1 || taken.has(s) ? `${s}-${county.slug}` : s }];
  });
}

/** "/krakow" or "/syreny/krakow"; null when the path names no place. */
export function readPath(pathname: string): { sirens: boolean; slug: string | null } | null {
  const m = pathname.match(/^\/(syreny(?:\/|$))?([a-z0-9-]*)\/?$/);
  return m ? { sirens: !!m[1], slug: m[2] || null } : null;
}

/** The title of a page; without a place, that of index.html and syreny.html. */
export function pageTitle(sirens: boolean, where: string | null): string {
  if (sirens) return where ? `Dlaczego wyją syreny? ${where} · Radarek` : 'Dlaczego wyją syreny? Treningi i alerty na dziś · Radarek';
  return where ? `${where}: ostrzeżenia i alerty · Radarek` : 'Radarek · ostrzeżenia na mapie Polski';
}

export const placePath = (sirens: boolean, slug: string | null) => (sirens ? `/syreny${slug ? `/${slug}` : ''}` : `/${slug ?? ''}`);
