import { expect, it } from 'vitest';
import { aliasOf } from './aliases';

it('leads the words for a shelter, also misspelt, to its page', () => {
  for (const p of ['schron', 'schrony', 'Schron', 'SCHRON', 'schronienia', 'schronić', 'schroń-się', 'schronisko', 'schranianie', 'shron', 'szron', 'chronienie', 'schron/', 'schronienie/', 'ukrycie', 'ukryć', 'kryjówka', 'bunkier', 'bunkry', 'piwnica', 'gdzie-sie-schronic', 'gdzie-się-ukryć', 'gdziesieukryc', 'gdzie jest schron'])
    expect(aliasOf(`/${encodeURIComponent(p).replace('%2F', '/')}`), p).toBe('/schronienie');
});

it('leaves everything else alone', () => {
  for (const p of ['/', '/schronienie', '/schronienie/1465.json', '/syreny', '/syreny/schron', '/krakow', '/favicon.svg', '/%E0%A4%A']) expect(aliasOf(p), p).toBeNull();
});
