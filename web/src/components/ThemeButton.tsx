import { useTheme } from '../hooks/useTheme';
import { MoonIcon, SunIcon } from './Icons';

export function ThemeButton() {
  const [theme, toggle] = useTheme();
  const label = theme === 'dark' ? 'Włącz tryb jasny' : 'Włącz tryb ciemny';
  return (
    <button className="btn btn--icon theme-btn" type="button" aria-label={label} title={label} onClick={toggle}>
      {theme === 'dark' ? <SunIcon /> : <MoonIcon />}
    </button>
  );
}
