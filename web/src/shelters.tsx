import '@fontsource-variable/inter';
import '@fontsource/space-grotesk/600.css';
import '@fontsource/space-grotesk/700.css';
import 'leaflet/dist/leaflet.css';
import './style.css';
import './sirens.css';
import './shelters.css';

import { createRoot } from 'react-dom/client';
import { mount } from './app/mount';
import { pageLoaded } from './app/reading';
import { SheltersPage } from './components/SheltersPage';
import { ThemeButton } from './components/ThemeButton';

// The header is in schronienie.html, outside the page's root.
createRoot(document.getElementById('theme')!).render(<ThemeButton />);

pageLoaded();
mount(createRoot(document.getElementById('root')!), <SheltersPage />);
// No keepCurrent(): a new load would lose the address typed in, and the register changes rarely.
