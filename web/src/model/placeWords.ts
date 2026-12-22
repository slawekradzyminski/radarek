// Words of names as a person types them. Shared by scripts/teryt.mjs, which
// files the names under them, and by the suggestions; so it imports nothing.

const GENERIC = new Set(['ul', 'ulica', 'al', 'aleja', 'aleje', 'pl', 'plac', 'os', 'osiedle', 'gmina', 'gm', 'powiat', 'pow']);

export const plain = (s: string) => s.toLowerCase().replace(/ł/g, 'l').normalize('NFD').replace(/[\u0300-\u036f]/g, '');

/** "ul. Świętej Jadwigi" → swietej, jadwigi. */
export const wordsOf = (s: string) => plain(s).split(/[^a-z0-9]+/).filter((w) => w && !GENERIC.has(w));

/** The file a word is in: its first two letters. Null for "3" and single letters. */
export const shardOf = (word: string) => (/^[a-z]{2}/.test(word) ? word.slice(0, 2) : null);
