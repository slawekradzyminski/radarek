/**
 * Pages of places: /zakopane and /syreny/zakopane are the two built pages with
 * the place in the title, so a link and a search result say where they lead.
 */
import counties from '../../wasm/powiaty-index.json';
import { communePlaces, countyPlaces, pageTitle, placePath, readPath, type Place } from '../src/model/slugs.ts';

type Named = { teryt: string; label: string }[];

export function placeIndex(communes: [string, string][]): Map<string, Place> {
  return new Map([...countyPlaces(counties as Named), ...communePlaces(communes, counties as Named)].map((p) => [p.slug, p]));
}

export function headOf(place: Place, sirens: boolean): { title: string; description: string; canonical: string } {
  const where = place.within ? `${place.label}, ${place.within}` : place.label;
  return {
    title: pageTitle(sirens, where),
    description: sirens
      ? `${where}: zapowiedziane treningi syren i alerty o zagrożeniu z powietrza. Komunikaty RCB i wojewodów z linkami do źródeł.`
      : `${where}: ostrzeżenia IMGW, alerty RCB i jakość powietrza GIOŚ, z linkami do źródeł.`,
    canonical: `https://radarek.pl${placePath(sirens, place.slug)}`,
  };
}

let index: Promise<Map<string, Place>> | undefined;

/** Null: the address is not a place's page. */
export async function placePage(url: URL, assets: Fetcher): Promise<Response | null> {
  const path = readPath(url.pathname);
  if (!path?.slug) return null;
  index ??= assets.fetch(new URL('/geo/gminy.json', url)).then(async (r) => placeIndex(await r.json()));
  // A failed read must not stay for the life of the isolate.
  index.catch(() => (index = undefined));
  const place = (await index).get(path.slug);
  if (!place) return null;
  const page = await assets.fetch(new URL(placePath(path.sirens, null), url));
  if (!page.ok) return page;
  const head = headOf(place, path.sirens);
  const out = new HTMLRewriter()
    .on('title', { element: (e) => void e.setInnerContent(head.title) })
    .on('meta[name="description"]', { element: (e) => void e.setAttribute('content', head.description) })
    .on('meta[property="og:title"]', { element: (e) => void e.setAttribute('content', head.title) })
    .on('meta[property="og:description"]', { element: (e) => void e.setAttribute('content', head.description) })
    .on('meta[property="og:url"]', { element: (e) => void e.setAttribute('content', head.canonical) })
    .on('link[rel="canonical"]', { element: (e) => void e.setAttribute('href', head.canonical) })
    .transform(page);
  const headers = new Headers(out.headers);
  // The tag is that of the page without the place.
  headers.delete('etag');
  return new Response(out.body, { status: 200, headers });
}
