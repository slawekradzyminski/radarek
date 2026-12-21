import 'leaflet/dist/leaflet.css';
import '@fontsource-variable/inter';
import '@fontsource/space-grotesk/500.css';
import '@fontsource/space-grotesk/600.css';
import '@fontsource/space-grotesk/700.css';
import './style.css';

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App, type Geo } from './app/App';
import { DATA_URL, LIVE } from './app/config';
import { readJson } from './hooks/useLiveData';
import type { DemoData } from './types';

const root = createRoot(document.getElementById('root')!);

async function boot() {
  const [data, counties, voivodeships] = await Promise.all([
    readJson(DATA_URL),
    readJson('/geo/powiaty.geojson'),
    readJson('/geo/wojewodztwa.geojson'),
  ]);
  const geo = { counties, voivodeships } as Geo;
  root.render(
    <StrictMode>
      <App initial={data as DemoData} geo={geo} />
    </StrictMode>,
  );
}

boot().catch((err: unknown) => {
  console.error(err);
  root.render(
    <div className="banner" id="load-error" style={{ position: 'fixed', zIndex: 4000 }}>
      {LIVE ? (
        'Nie udało się wczytać ostrzeżeń IMGW. Jeśli strona działa od niedawna, pierwsze sprawdzenie źródła mogło się jeszcze nie odbyć. Spróbuj za kilka minut.'
      ) : (
        <>
          Nie udało się wczytać danych demo ({String((err as Error).message ?? err)}). Uruchom <code>npm run data</code> w katalogu web.
        </>
      )}
    </div>,
  );
});
