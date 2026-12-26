import '@fontsource-variable/inter';
import '@fontsource/space-grotesk/600.css';
import '@fontsource/space-grotesk/700.css';
import './style.css';
import './sirens.css';

import { createRoot } from 'react-dom/client';
import { ThemeButton } from './components/ThemeButton';

// The text is all in prywatnosc.html; only the button in the header needs a script.
createRoot(document.getElementById('theme')!).render(<ThemeButton />);
