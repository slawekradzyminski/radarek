import { afterEach, expect, it, vi } from 'vitest';
import { findAddress, findPick, readings } from './address';

afterEach(() => vi.unstubAllGlobals());

it('puts an address in the order the geocoder needs', () => {
  const krakow = { city: 'Kraków', street: 'Długa', number: '5' };
  for (const text of ['Długa 5, Kraków', 'Kraków, Długa 5', 'Długa 5, 31-147 Kraków', 'Długa 5 m. 12, Kraków', 'Długa 5 Kraków', ' Kraków,Długa  5 ']) expect(readings(text)[0]).toEqual(krakow);
  expect(readings('ul. 3 Maja 5a, Sopot')[0]).toEqual({ city: 'Sopot', street: 'ul. 3 Maja', number: '5a' });
  expect(readings('Marszałkowska 84/92, Warszawa')[0].number).toBe('84/92');
  expect(readings('Piotrowice Nyskie 53')[0]).toEqual({ city: 'Piotrowice Nyskie', street: null, number: '53' });
  expect(readings('53, Piotrowice Nyskie')[0]).toEqual({ city: 'Piotrowice Nyskie', street: null, number: '53' });
  expect(readings('Warszawa Marszałkowska 84/92')).toContainEqual({ city: 'Warszawa', street: 'Marszałkowska', number: '84/92' });
  expect(readings('Zakopane')).toEqual([{ city: 'Zakopane', street: null, number: null }]);
  expect(readings(' , ')).toEqual([]);
});

const row = (city: string, street: string | null, number: string | null) => ({ city, street, number, x: '17.08', y: '51.07', jednostka: '{Polska,dolnośląskie,Wrocław,Wrocław}' });
/** Answers by the asked address; anything else is what the service says when it cannot read it. */
function service(answers: Record<string, object[] | null>) {
  const asked: string[] = [];
  vi.stubGlobal('fetch', async (url: string) => {
    const address = new URL(url).searchParams.get('address')!;
    asked.push(address);
    if (!(address in answers)) return new Response('Blad zapytania.');
    const rows = answers[address];
    return Response.json({ results: rows && Object.fromEntries(rows.map((r, i) => [i + 1, r])) });
  });
  return asked;
}

it('takes the street that was asked for, not one with a similar name', async () => {
  service({ 'Wrocław, Opolska 49': [row('Wrocław', 'ul. Opolska', '49'), row('Wrocław', 'ul. Małopolska', '49')] });
  const { found, sure } = await findAddress('Opolska 49, Wrocław');
  expect(sure).toBe(true);
  expect(found).toMatchObject([{ label: 'ul. Opolska 49, Wrocław', exact: 'address', region: '', lat: 51.07, lon: 17.08 }]);
});

it('falls back to the street when the number is unknown', async () => {
  const asked = service({ 'Wrocław, Opolska 999': null, 'Wrocław, Opolska': [row('Wrocław', 'ul. Opolska', null)] });
  expect((await findAddress('Opolska 999, Wrocław')).found[0].exact).toBe('street');
  expect(asked).toEqual(['Wrocław, Opolska 999', 'Wrocław, Opolska']);
});

it('only offers similar names, never takes one by itself', async () => {
  service({ 'Wrocław, Opolsk 49': [row('Wrocław', 'ul. Opolska', '49')] });
  expect(await findAddress('Opolsk 49, Wrocław')).toMatchObject({ sure: false, found: [{ label: 'ul. Opolska 49, Wrocław' }] });
});

it('tells a missing address from a broken service', async () => {
  service({});
  expect(await findAddress('xyz 1')).toEqual({ found: [], sure: false });
  vi.stubGlobal('fetch', async () => new Response('', { status: 503 }));
  await expect(findAddress('xyz 1')).rejects.toThrow('HTTP 503');
});

it('puts the town before hamlets of the same name', async () => {
  const at = (county: string, commune: string) => ({ ...row('Zakopane', null, null), jednostka: `{Polska,małopolskie,${county},${commune}}` });
  service({ Zakopane: [at('limanowski', 'Limanowa'), at('tatrzański', 'Zakopane')] });
  expect((await findAddress('Zakopane')).found.map((p) => p.region)).toEqual(['gmina Zakopane, powiat tatrzański', 'gmina Limanowa, powiat limanowski']);
});

it('a picked street is found by its codes, not by its name alone', async () => {
  const at = (simc: string, ulic: string, y: string) => ({ ...row('Nowa Wieś', 'ul. Długa', '5'), simc, ulic, y });
  const pick = { city: 'Nowa Wieś', street: 'Długa', simc: '2', ulic: '7', region: 'powiat testowy' } as Parameters<typeof findPick>[0];
  service({ 'Nowa Wieś, Długa 5': [at('1', '7', '50'), at('2', '8', '51'), at('2', '7', '52')] });
  expect(await findPick(pick, '5')).toMatchObject({ lat: 52, region: 'powiat testowy' });
  service({ 'Nowa Wieś, Długa 5': [at('1', '7', '50')] });
  expect(await findPick(pick, '5')).toBeNull();
});
