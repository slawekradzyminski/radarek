import '@fontsource-variable/inter';
import '@fontsource/space-grotesk/600.css';
import '@fontsource/space-grotesk/700.css';
import './style.css';
import './sirens.css';
import './ukraine.css';

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ThemeButton } from './components/ThemeButton';
import { UkrainePage } from './components/UkrainePage';

// The header is in ukraina.html, outside the page's root.
createRoot(document.getElementById('theme')!).render(<ThemeButton />);
// The page's files are here, so the retries in ukraina.html start anew.
sessionStorage.removeItem('reload');
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <UkrainePage />
  </StrictMode>,
);
