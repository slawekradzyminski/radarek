import { expect, it } from 'vitest';
import { aliasOf } from '../src/model/aliases.ts';
import communes from '../public/geo/gminy.json';
import { headOf, placeIndex } from './places';

it('names the place in the head of its page', () => {
  const i = placeIndex([['Zakopane', '1217']]);
  expect(headOf(i.get('zakopane')!, true)).toMatchObject({ title: 'Dlaczego wyją syreny? Zakopane, powiat tatrzański · Radarek', canonical: 'https://radarek.pl/syreny/zakopane' });
  expect(headOf(i.get('powiat-prudnicki')!, false)).toMatchObject({ title: 'powiat prudnicki: ostrzeżenia i alerty · Radarek', canonical: 'https://radarek.pl/powiat-prudnicki' });
  // Two counties have this name, so the short address is nobody's.
  expect(i.get('powiat-brzeski')).toBeUndefined();
});

it('the other addresses of the shelters take the page of no place', () => {
  const slugs = [...placeIndex(communes as [string, string][]).keys()];
  expect(slugs.length).toBeGreaterThan(2000);
  expect(slugs.filter((s) => aliasOf(`/${s}`))).toEqual([]);
});
