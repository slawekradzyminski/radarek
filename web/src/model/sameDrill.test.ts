import { expect, it } from 'vitest';
import { sameDrill } from './sameDrill';
import type { SirenMessage } from './sirens';
import type { Alert } from '../types';

// The two announcements of 22 December 2026, as published.
const rcb = {
  key: 'd', source: 'rcb-alert', state: 'active', exercise: true, areas: ['1610'],
  text: 'ĆWICZENIA: Dziś (22.12) w godz. 09:00-15:00 na terenie pow. prudnickiego odbędzie się trening systemu alarmowania z wykorzystaniem syren. Zachowaj spokój.',
  valid_from: '2026-12-22T08:00:00Z', valid_until: '2026-12-22T14:00:00Z',
} as Alert;
const TEXT = 'ĆWICZENIA: \nDnia 22.12.2026 r.  w godz. 09:00-15:00 na terenie pow. prudnickiego odbędzie się trening systemu alarmowania z wykorzystaniem syren. Zachowaj spokój';
const rso: SirenMessage = { id: '1', kind: 'drill', title: 'ALERT - TRENING - SYRENY', text: TEXT, from: '2026-12-22T06:15:00Z', to: '2026-12-22T14:00:00Z', published: '2026-12-22T06:18:02Z', voivodeships: ['16'] };
const said = (text: string, a: Partial<Alert> = {}) => sameDrill({ ...rso, text }, { ...rcb, ...a });

it('one exercise announced by both is recognised, also in slightly other words', () => {
  expect(said(TEXT)).toBe(true);
  expect(said(TEXT.replace('09:00-15:00', '9.00 – 15.00').replace('pow.', 'powiatu'))).toBe(true);
  const two = { ...rcb, areas: ['3211', '3262'], text: 'Dziś (22.12) w godz. 09-15 na terenie Szczecina i pow. polickiego odbędzie się trening.' };
  const west = { ...rso, voivodeships: ['32'] };
  expect(sameDrill({ ...west, text: 'Dnia 22.12 w godz. 9-15 na terenie powiatu polickiego oraz m. Szczecina odbędzie się trening.' }, two)).toBe(true);
  expect(sameDrill({ ...west, text: 'Dnia 22.12 w godz. 9-15 na terenie powiatu polickiego odbędzie się trening.' }, two)).toBe(false);
});

it.each([
  ['another day', TEXT.replace('22.12', '23.12')],
  ['another year', TEXT.replace('2026', '2027')],
  ['other hours', TEXT.replace('15:00', '14:00')],
  ['no end', TEXT.replace('-15:00', '')],
  ['another county', TEXT.replace('prudnickiego', 'nyskiego')],
  ['one more county', TEXT.replace('prudnickiego', 'prudnickiego i nyskiego')],
  ['a part of the county', TEXT.replace('prudnickiego', 'prudnickiego (gmina Biała)')],
  ['an exception', `${TEXT}. Z wyłączeniem gminy Biała.`],
  ['a second hour', `${TEXT}. Kolejny trening w godz. 17:00-18:00.`],
  ['a second day', `${TEXT}. Kolejny trening 23.12.`],
  ['no details', 'ĆWICZENIA: trening syren.'],
])('stays apart: %s', (_, text) => expect(said(text)).toBe(false));

it('stays apart when either is not a plain announcement in force to its end', () => {
  expect(said(TEXT, { state: 'cancelled' })).toBe(false);
  expect(said(TEXT, { end_assumed: true })).toBe(false);
  expect(said(TEXT, { exercise: false })).toBe(false);
  expect(sameDrill({ ...rso, kind: 'unclear' }, rcb)).toBe(false);
  expect(sameDrill({ ...rso, kind: 'threat' }, rcb)).toBe(false);
  expect(sameDrill({ ...rso, title: 'ODWOŁANY TRENING SYREN' }, rcb)).toBe(false);
  expect(sameDrill({ ...rso, voivodeships: ['24'] }, rcb)).toBe(false);
  expect(sameDrill({ ...rso, gone_at: '2026-12-22T09:00:00Z' }, rcb)).toBe(false);
  expect(sameDrill({ ...rso, gone_at: '2026-12-22T14:00:00Z' }, rcb)).toBe(true);
});
