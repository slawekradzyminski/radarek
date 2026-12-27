/**
 * Messages of the voivodes about sirens, from the Regional Warning System
 * (RSO, komunikaty.tvp.pl), for the page /syreny. Unlike Alert RCB they name
 * a voivodeship only; the place is in the text. So they are listed with their
 * words and never put on the map or counted as alerts. The exception are copies
 * of Alert RCB about air threats, which worker/rcb.ts hands to the adapter.
 */
import { readFeed, type FetchInput } from './feed.ts';

export const SIRENS_KEY = 'syreny/rso';
const ALL = 'https://komunikaty.tvp.pl/komunikatyxml/wszystkie/wszystkie/0?_format=xml';
const AIR = 'https://komunikaty.tvp.pl/komunikatyxml/wszystkie/atak-z-powietrza/0?_format=xml';
const KEEP_MS = 14 * 86_400_000;

/** `unclear`: speaks of an exercise and of a threat at once. */
export type SirenKind = 'drill' | 'threat' | 'end' | 'siren' | 'unclear';

export interface SirenMessage {
  id: string;
  kind: SirenKind;
  title: string;
  text: string;
  /** How long the message is valid, not when the sirens sound. */
  from: string;
  to: string;
  published: string;
  /** TERYT codes of voivodeships. */
  voivodeships: string[];
  /** Taken off the list before its end. */
  gone_at?: string;
}

export interface SirenFile {
  since: string;
  last_check: string;
  last_success: string | null;
  last_error: string | null;
  messages: SirenMessage[];
}

const TERYT: Record<string, string> = {
  dolnoslaskie: '02', 'kujawsko-pomorskie': '04', lubelskie: '06', lubuskie: '08', lodzkie: '10', malopolskie: '12', mazowieckie: '14', opolskie: '16',
  podkarpackie: '18', podlaskie: '20', pomorskie: '22', slaskie: '24', swietokrzyskie: '26', 'warminsko-mazurskie': '28', wielkopolskie: '30', zachodniopomorskie: '32',
};

const plain = (s: string) => s.toLowerCase().replace(/ł/g, 'l').normalize('NFD').replace(/[\u0300-\u036f]/g, '');

/** The rule of `drill` in importer/src/rcb.rs; the cases are shared. */
export function isDrill(text: string): boolean {
  const t = plain(text).replace(/to nie sa cwiczenia|nie sa to cwiczenia|to nie cwiczenia|to nie jest trening|to nie trening/g, '');
  return t.includes('cwicze') || t.includes('trening');
}

/** What a message is, or null when it is not about sirens or an air threat. */
export function kindOf(text: string, inAirCategory: boolean): SirenKind | null {
  const t = plain(text);
  const air = inAirCategory || /(atak\w*|zagrozeni\w*) z powietrza|atak\w* powietrzn|alarm\w* (powietrzn|lotnicz)/.test(t);
  const siren = /\bsyren/.test(t);
  const drill = isDrill(text);
  if (!air && !siren && !(drill && /alarmowani/.test(t))) return null;
  // The air category may hold a drill too; only the words of a threat contradict it.
  if (drill) return /(atakiem|zagrozenie) z powietrza/.test(t) ? 'unclear' : 'drill';
  if (/odwola|zakonczy|minelo/.test(t.replace(/do odwolania/g, ''))) return 'end';
  return air ? 'threat' : 'siren';
}

const unescape = (s: string) =>
  s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;|&#0?39;/g, "'").replace(/&#xD;|&#13;/g, '').replace(/&amp;/g, '&').trim();
const tag = (xml: string, name: string) => unescape(xml.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`))?.[1] ?? '');

/** "2026-12-22 07:15:00", Polish time without a zone, as UTC. */
export function polishTime(text: string): string {
  const m = text.match(/^(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d)$/);
  if (!m) throw new Error(`unreadable time "${text}"`);
  const wall = Date.parse(`${m[1]}T${m[2]}Z`);
  const shown = (t: number) => Date.parse(`${new Date(t).toLocaleString('sv-SE', { timeZone: 'Europe/Warsaw' }).replace(' ', 'T')}Z`);
  for (const hours of [2, 1]) if (shown(wall - hours * 3_600_000) === wall) return new Date(wall - hours * 3_600_000).toISOString();
  // The hour skipped in spring.
  return new Date(wall - 3_600_000).toISOString();
}

/** The whole list or an error: a part of it would look like messages taken down. */
export function parseList(xml: string): { id: string; xml: string }[] {
  const total = xml.match(/<pagination_info totalItems="(\d+)"/)?.[1];
  if (total === undefined || !xml.includes('</newses>')) throw new Error('not the RSO list');
  const items = [...xml.matchAll(/<news>([\s\S]*?)<\/news>/g)].map(([, x]) => ({ id: tag(x, 'id'), xml: x }));
  if (items.length !== Number(total)) throw new Error(`${items.length} messages of ${total}`);
  if (items.some((x) => !x.id)) throw new Error('a message without id');
  return items;
}

export function parseMessages(all: string, air: string): SirenMessage[] {
  const inAir = new Set(parseList(air).map((x) => x.id));
  return parseList(all).flatMap(({ id, xml }) => {
    const title = tag(xml, 'title');
    const text = tag(xml, 'content') || tag(xml, 'shortcut');
    const kind = kindOf(`${title}. ${text}`, inAir.has(id));
    if (!kind) return [];
    const voivodeships = [...xml.matchAll(/<province [^>]*slug="([^"]+)"/g)].map(([, slug]) => {
      if (!TERYT[slug]) throw new Error(`${id}: unknown voivodeship "${slug}"`);
      return TERYT[slug];
    });
    return [{ id, kind, title, text, from: polishTime(tag(xml, 'valid_from')), to: polishTime(tag(xml, 'valid_to')), published: polishTime(tag(xml, 'created_at')), voivodeships: voivodeships.sort() }];
  });
}

const endOf = (m: SirenMessage) => Date.parse(m.gone_at && m.gone_at < m.to ? m.gone_at : m.to);

export function mergeSirens(before: SirenFile | null, read: { messages: SirenMessage[] } | { failed: string }, at: string): SirenFile {
  const base = before ?? { since: at, last_check: at, last_success: null, last_error: null, messages: [] };
  if ('failed' in read) return { ...base, last_check: at, last_error: read.failed };
  const now = new Set(read.messages.map((m) => m.id));
  const past = base.messages
    .filter((m) => !now.has(m.id))
    .map((m) => (m.gone_at || m.to <= at ? m : { ...m, gone_at: at }))
    .filter((m) => endOf(m) > Date.parse(at) - KEEP_MS);
  return { ...base, last_check: at, last_success: at, last_error: null, messages: [...read.messages, ...past] };
}

interface Kv {
  get(key: string): Promise<string | null>;
  put(key: string, value: string): Promise<void>;
}

/** `always`: also when only the time of the check is new. */
export async function refreshSirens(
  kv: Kv,
  at: Date,
  read: (url: string) => Promise<FetchInput> = (url) => readFeed(url, fetch, 'application/xml'),
  always = true,
): Promise<SirenFile> {
  const [all, air, before] = await Promise.all([read(ALL), read(AIR), kv.get(SIRENS_KEY)]);
  let result: { messages: SirenMessage[] } | { failed: string };
  if ('failed' in all) result = all;
  else if ('failed' in air) result = air;
  else {
    try {
      result = { messages: parseMessages(all.body, air.body) };
    } catch (e) {
      result = { failed: `invalid_response: ${(e as Error).message}` };
    }
  }
  const old: SirenFile | null = before ? JSON.parse(before) : null;
  const file = mergeSirens(old, result, at.toISOString());
  if (always || JSON.stringify(old?.messages) !== JSON.stringify(file.messages)) await kv.put(SIRENS_KEY, JSON.stringify(file));
  console.log(JSON.stringify({ rso: file.last_error ?? 'ok', messages: file.messages.length }));
  return file;
}
