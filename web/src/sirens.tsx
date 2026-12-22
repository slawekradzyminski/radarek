import '@fontsource-variable/inter';
import '@fontsource/space-grotesk/600.css';
import '@fontsource/space-grotesk/700.css';
import './style.css';
import './sirens.css';

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { DATA_URL, FETCH_TIMEOUT_MS } from './app/config';
import { SirensPage } from './components/SirensPage';
import { readJson } from './hooks/useLiveData';
import type { DemoData } from './types';

const root = createRoot(document.getElementById('root')!);
// The page's files are here, so the retries in syreny.html start anew.
sessionStorage.removeItem('reload');
readJson(DATA_URL, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) })
  .then((data) =>
    root.render(
      <StrictMode>
        <SirensPage initial={data as DemoData} />
      </StrictMode>,
    ),
  )
  .catch((err) => {
    console.error(err);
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
