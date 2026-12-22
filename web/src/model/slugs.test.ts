import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import index from '../../../wasm/powiaty-index.json';
import { communePlaces, countyPlaces, placePath, readPath } from './slugs';

const list = JSON.parse(readFileSync('public/geo/gminy.json', 'utf8')) as [string, string][];
const counties = countyPlaces(index);
const communes = communePlaces(list, index);
const slug = (label: string, code: string) => [...counties, ...communes].find((p) => p.label === label && p.code === code)?.slug;

it('every place in Poland has an address of its own', () => {
  const all = [...counties, ...communes].map((p) => p.slug);
  expect(new Set(all).size).toBe(all.length);
  expect(all.every((s) => /^[a-z0-9-]+$/.test(s))).toBe(true);
  // Addresses of the site itself.
  for (const own of ['syreny', 'data', 'geo', 'assets']) expect(all).not.toContain(own);
});

it('repeated names say which one it is', () => {
  expect(slug('powiat prudnicki', '1610')).toBe('powiat-prudnicki');
  expect(slug('Łódź', '1061')).toBe('lodz');
  expect(slug('powiat brzeski', '1202')).toBe('powiat-brzeski-malopolskie');
  expect(slug('Zakopane', '1217')).toBe('zakopane');
  expect(slug('Tarnów', '1216')).toBe('tarnow-powiat-tarnowski');
});

it('reads and writes paths', () => {
  expect(readPath('/')).toEqual({ sirens: false, slug: null });
  expect(readPath('/lodz')).toEqual({ sirens: false, slug: 'lodz' });
  expect(readPath('/syreny')).toEqual({ sirens: true, slug: null });
  expect(readPath('/syreny/lodz')).toEqual({ sirens: true, slug: 'lodz' });
  expect(readPath('/data/imgw.json')).toBeNull();
  expect(placePath(true, 'lodz')).toBe('/syreny/lodz');
  expect(placePath(false, null)).toBe('/');
});
