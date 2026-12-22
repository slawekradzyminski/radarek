import '@fontsource-variable/inter';
import '@fontsource/space-grotesk/600.css';
import '@fontsource/space-grotesk/700.css';
import 'leaflet/dist/leaflet.css';
import './style.css';
import './sirens.css';
import './shelters.css';

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { SheltersPage } from './components/SheltersPage';
import { ThemeButton } from './components/ThemeButton';

// The header is in schronienie.html, outside the page's root.
createRoot(document.getElementById('theme')!).render(<ThemeButton />);

// The page's files are here, so the retries in schronienie.html start anew.
sessionStorage.removeItem('reload');
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <SheltersPage />
  </StrictMode>,
);
