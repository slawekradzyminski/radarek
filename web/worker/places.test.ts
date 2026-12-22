import { expect, it } from 'vitest';
import { headOf, placeIndex } from './places';

it('names the place in the head of its page', () => {
  const i = placeIndex([['Zakopane', '1217']]);
  expect(headOf(i.get('zakopane')!, true)).toMatchObject({ title: 'Dlaczego wyją syreny? Zakopane, powiat tatrzański · Radarek', canonical: 'https://radarek.pl/syreny/zakopane' });
  expect(headOf(i.get('powiat-prudnicki')!, false)).toMatchObject({ title: 'powiat prudnicki: ostrzeżenia i alerty · Radarek', canonical: 'https://radarek.pl/powiat-prudnicki' });
  // Two counties have this name, so the short address is nobody's.
  expect(i.get('powiat-brzeski')).toBeUndefined();
});
