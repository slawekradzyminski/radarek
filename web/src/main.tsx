import 'leaflet/dist/leaflet.css';
import '@fontsource-variable/inter';
import '@fontsource/space-grotesk/500.css';
import '@fontsource/space-grotesk/600.css';
import '@fontsource/space-grotesk/700.css';
import './style.css';

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App, type Geo } from './app/App';
import { DATA_URL, FETCH_TIMEOUT_MS, LIVE } from './app/config';
import { placeFromUrl } from './app/place';
import { HttpError, readJson } from './hooks/useLiveData';
import { loadErrorText } from './model/errors';
import type { DemoData } from './types';

const root = createRoot(document.getElementById('root')!);

/** Which file failed: the reader needs to know if it is the warnings or the map. */
let failed: 'data' | 'map' = 'data';

async function boot() {
  // The page's files are here, so the retries in index.html start anew.
  sessionStorage.removeItem('reload');
  // Started together; the data is awaited first, so its error is the one shown.
  const geoFiles = Promise.all([readJson('/geo/powiaty.geojson'), readJson('/geo/wojewodztwa.geojson')]);
  geoFiles.catch(() => {});
  const data = await readJson(DATA_URL, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  failed = 'map';
  const [counties, voivodeships] = await geoFiles;
  const geo = { counties, voivodeships } as Geo;
  const place = await placeFromUrl(geo.counties.features.map((f) => f.properties));
  root.render(
    <StrictMode>
      <App initial={data as DemoData} geo={geo} place={place} />
    </StrictMode>,
  );
}

boot().catch((err: unknown) => {
  console.error(err);
  root.render(
    <div className="banner" id="load-error" style={{ position: 'fixed', zIndex: 4000 }}>
      {LIVE ? (
        loadErrorText(failed, err instanceof HttpError ? err.coded : null)
      ) : (
        <>
          Nie udało się wczytać danych demo ({String((err as Error).message ?? err)}). Uruchom <code>npm run data</code> w katalogu web.
        </>
      )}
    </div>,
  );
});
