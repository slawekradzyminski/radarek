import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { fill, numberFor, parse, suggest, type AddressIndex, type AddressShard } from './suggest';

// The real files: they are part of the page.
const file = (name: string) => JSON.parse(readFileSync(new URL(`../../public/adresy/${name}.json`, import.meta.url), 'utf8'));
const index = file('index') as AddressIndex;
const find = async (text: string) => (await suggest(text, index, async (f) => file(f) as AddressShard)).map((s) => `${s.street ? `${s.street}${s.number ? ` ${s.number}` : ''}, ` : ''}${s.city}${!s.street && s.number ? ` ${s.number}` : ''}`);

it('tells the house number from the numbers in names', () => {
  expect(parse('Długa 5, 31-147 Kraków')).toEqual({ words: ['dluga', 'krakow'], number: '5' });
  expect(parse('ul. 3 Maja 12a m. 4, Sopot')).toEqual({ words: ['3', 'maja', 'sopot'], number: '12a' });
  expect(parse('marszałkowska 84 / 92')).toEqual({ words: ['marszalkowska'], number: '84/92' });
});

it('finds a street and a city in any order, from their beginnings, without Polish letters', async () => {
  for (const text of ['Marszałkowska, Warszawa', 'warsz marsz', 'marszalkowska war', 'ul. Marszałkowska Warszawa']) expect((await find(text))[0], text).toBe('Marszałkowska, Warszawa');
  expect((await find('Długa 5 Krak'))[0]).toBe('Długa 5, Kraków');
  expect(await find('krupówki')).toContain('Krupówki, Zakopane');
  expect((await find('krupówki zak'))[0]).toBe('Krupówki, Zakopane');
  expect((await find('jerozolimskie warszawa'))[0]).toBe('Aleje Jerozolimskie, Warszawa');
  expect((await find('Sopot 3 Maja'))[0]).toBe('3 Maja, Sopot');
});

it('puts big places before hamlets of the same name', async () => {
  expect((await find('Warsz'))[0]).toBe('Warszawa');
  expect((await find('kraków'))[0]).toBe('Kraków');
  const [first] = await suggest('zakopane', index, async (f) => file(f) as AddressShard);
  expect(first).toMatchObject({ city: 'Zakopane', region: 'powiat tatrzański', simc: '0963773' });
  expect((await find('Piotrowice Nyskie 53'))[0]).toBe('Piotrowice Nyskie 53');
});

it('waits for three letters and has nothing for nonsense', async () => {
  expect(await find('wa')).toEqual([]);
  expect(await find('qwxz')).toEqual([]);
});

it('leaves the caret where the number or the street goes', async () => {
  const [street] = await suggest('marszałkowska warszawa', index, async (f) => file(f) as AddressShard);
  const { text, caret } = fill(street);
  expect([text.slice(0, caret), text.slice(caret)]).toEqual(['Marszałkowska ', ', Warszawa']);
  expect(numberFor(street, 'Marszałkowska 84/92, Warszawa')).toBe('84/92');
  expect(numberFor(street, text)).toBeNull();
  expect(numberFor(street, 'Marszałkowska 84/92, Wrocław')).toBeUndefined();
  const [maja] = await suggest('3 Maja Sopot', index, async (f) => file(f) as AddressShard);
  expect(numberFor(maja, '3 Maja , Sopot')).toBeNull();
  expect(numberFor(maja, '3 Maja 3, Sopot')).toBe('3');
});
