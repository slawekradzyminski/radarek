import { readJson } from '../hooks/useLiveData';
import { communePlaces, countyPlaces, readPath, type Place } from '../model/slugs';
import type { AreaInfo } from '../types';
import { FETCH_TIMEOUT_MS } from './config';

/** The place named in the address: /zakopane, or ?powiat=1217 in older links. */
export async function placeFromUrl(areas: AreaInfo[]): Promise<Place | null> {
  const counties = countyPlaces(areas);
  const slug = readPath(location.pathname)?.slug;
  if (!slug) {
    const code = new URLSearchParams(location.search).get('powiat');
    return counties.find((p) => p.code === code) ?? null;
  }
  const county = counties.find((p) => p.slug === slug);
  if (county) return county;
  try {
    const list = (await readJson('/geo/gminy.json', { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) })) as [string, string][];
    return communePlaces(list, areas).find((p) => p.slug === slug) ?? null;
  } catch (err) {
    console.warn('communes failed', err);
    return null;
  }
}
