import '@fontsource-variable/inter';
import '@fontsource/space-grotesk/600.css';
import '@fontsource/space-grotesk/700.css';
import './style.css';
import './sirens.css';

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import counties from '../../wasm/powiaty-index.json';
import { DATA_URL } from './app/config';
import { placeFromUrl } from './app/place';
import { SirensPage } from './components/SirensPage';
import { ThemeButton } from './components/ThemeButton';
import { pageLoaded, readPatiently, reloadOnReturn } from './app/reading';
import type { AreaInfo, DemoData } from './types';

// The header is in syreny.html, outside the page's root.
createRoot(document.getElementById('theme')!).render(<ThemeButton />);

const root = createRoot(document.getElementById('root')!);
pageLoaded();
Promise.all([readPatiently(DATA_URL), placeFromUrl(counties as AreaInfo[])])
  .then(([data, place]) =>
    root.render(
      <StrictMode>
        <SirensPage initial={data as DemoData} first={place} />
      </StrictMode>,
    ),
  )
  .catch((err) => {
    console.error(err);
    reloadOnReturn();
    root.render(
      <section className="verdict verdict--plain" id="load-error">
        <h2>Nie udało się wczytać komunikatów</h2>
        <p>Nie wiemy, czy w Twojej okolicy jest alarm. Odśwież stronę za chwilę albo sprawdź bezpośrednio w RCB.</p>
        <p>
          <a href="https://www.gov.pl/web/rcb/komunikaty">Komunikaty RCB ↗</a>
        </p>
      </section>,
    );
  });
