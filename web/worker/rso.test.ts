import { expect, it } from 'vitest';
import cases from '../../examples/zasady/cwiczenia.json';
import { isDrill, kindOf, mergeSirens, parseList, parseMessages, polishTime, refreshSirens, SIRENS_KEY, type SirenFile } from './rso';

// Fictional messages in the shape of the RSO export of 22 December 2026.
const news = (id: string, title: string, content: string, slugs = ['opolskie'], to = '2026-12-22 15:00:00') =>
  `<news><id>${id}</id><title>${title}</title><shortcut>x</shortcut><content>${content}</content><valid_from>2026-12-22 07:15:00</valid_from><valid_to>${to}</valid_to><created_at>2026-12-22 07:18:02</created_at><provinces>${slugs.map((s) => `<province id="8" slug="${s}" city="">X</province>`).join('')}</provinces></news>`;
const list = (...items: string[]) => `<?xml version="1.0"?>\n<newses>\n<pagination_info totalItems="${items.length}" itemsPerPage="20"></pagination_info>${items.join('')}</newses>`;
const drill = news('1', 'ALERT - TRENING - SYRENY', 'ĆWICZENIA: \nw godz. 09:00-15:00 trening &quot;syren&quot;.');

it('keeps only messages about sirens and air threats, with Polish time read as such', () => {
  const m = parseMessages(list(drill, news('2', 'Susza', 'Niski stan wody.'), news('3', 'Alarm', 'Schroń się.', ['slaskie', 'lodzkie'])), list(news('3', '', '')));
  expect(m).toMatchObject([
    { id: '1', kind: 'drill', text: 'ĆWICZENIA: \nw godz. 09:00-15:00 trening "syren".', from: '2026-12-22T06:15:00.000Z', to: '2026-12-22T14:00:00.000Z', voivodeships: ['16'] },
    { id: '3', kind: 'threat', voivodeships: ['10', '24'] },
  ]);
  expect(polishTime('2026-07-01 12:00:00')).toBe('2026-07-01T10:00:00.000Z');
});

it('tells an exercise, a threat and its end apart', () => {
  for (const c of cases) expect(isDrill(c.text), c.text).toBe(c.exercise);
  expect(kindOf('Zagrożenie atakiem z powietrza', false)).toBe('threat');
  expect(kindOf('Odwołano zagrożenie atakiem z powietrza', false)).toBe('end');
  expect(kindOf('ĆWICZENIA. Zagrożenie atakiem z powietrza', false)).toBe('unclear');
  expect(kindOf('To nie są ćwiczenia! Atak z powietrza', false)).toBe('threat');
  expect(kindOf('Syreny w rocznicę Powstania', false)).toBe('siren');
  expect(kindOf('Trening strażaków', false)).toBeNull();
  expect(kindOf('Jakość powietrza - ryzyko przekroczenia', false)).toBeNull();
});

it('an empty list is an answer, a part of one or another page is not', () => {
  expect(parseList(list())).toEqual([]);
  expect(() => parseList(list(drill).replace('totalItems="1"', 'totalItems="30"'))).toThrow('1 messages of 30');
  expect(() => parseList('<html>Przerwa</html>')).toThrow();
  expect(() => parseMessages(list(news('1', 'Syreny', 'x', ['narnia'])), list())).toThrow('unknown voivodeship');
});

it('remembers messages for 14 days after their end and marks those taken down early', () => {
  const messages = parseMessages(list(drill), list());
  const a = mergeSirens(null, { messages }, '2026-12-22T08:00:00Z');
  expect(a).toMatchObject({ since: '2026-12-22T08:00:00Z', last_success: '2026-12-22T08:00:00Z' });
  const failed = mergeSirens(a, { failed: 'http: HTTP 500' }, '2026-12-22T08:10:00Z');
  expect(failed).toMatchObject({ last_success: '2026-12-22T08:00:00Z', last_error: 'http: HTTP 500', messages });
  expect(mergeSirens(failed, { messages: [] }, '2026-12-22T08:20:00Z').messages[0].gone_at).toBe('2026-12-22T08:20:00Z');
  expect(mergeSirens(a, { messages: [] }, '2026-12-23T08:20:00Z').messages[0].gone_at).toBeUndefined();
  expect(mergeSirens(a, { messages: [] }, '2027-01-06T08:20:00Z').messages).toEqual([]);
});

it('writes one file per cycle, also when the read failed', async () => {
  const kv = new Map<string, string>();
  const store = { get: async (k: string) => kv.get(k) ?? null, put: async (k: string, v: string) => void kv.set(k, v) };
  await refreshSirens(store, new Date('2026-12-22T08:00:00Z'), async (url) => ({ body: url.includes('atak') ? list() : list(drill) }));
  await refreshSirens(store, new Date('2026-12-22T08:10:00Z'), async (url) => (url.includes('atak') ? { body: '<html>' } : { body: list(drill) }));
  const file: SirenFile = JSON.parse(kv.get(SIRENS_KEY)!);
  expect(file.last_error).toMatch(/^invalid_response/);
  expect(file.messages).toHaveLength(1);
});

it('a run between the regular ones writes only changed messages', async () => {
  const kv = new Map<string, string>();
  let writes = 0;
  const store = { get: async (k: string) => kv.get(k) ?? null, put: async (k: string, v: string) => void (writes++, kv.set(k, v)) };
  const read = (...items: string[]) => async (url: string) => ({ body: url.includes('atak') ? list() : list(...items) });
  await refreshSirens(store, new Date('2026-12-22T08:00:00Z'), read(drill));
  await refreshSirens(store, new Date('2026-12-22T08:01:00Z'), read(drill), false);
  expect(writes).toBe(1);
  expect((await refreshSirens(store, new Date('2026-12-22T08:02:00Z'), read(), false)).messages[0].gone_at).toBe('2026-12-22T08:02:00.000Z');
  expect(writes).toBe(2);
});
