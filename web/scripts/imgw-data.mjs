#!/usr/bin/env node
/**
 * Versions of the IMGW data on radarek.pl, through `cf kv` and your own
 * Cloudflare login (the site has no admin endpoint).
 *
 *   node scripts/imgw-data.mjs status
 *   node scripts/imgw-data.mjs list
 *   node scripts/imgw-data.mjs rollback <at> --reason "…"
 *   node scripts/imgw-data.mjs resume
 *
 * `rollback` puts back the state and page file saved after the check at <at>
 * and stops the cron from changing them (imgw/hold). `resume` removes the
 * hold; the next cron run continues from the restored state. Add `--local`
 * (and `--persist-to <dir>`) to work on the local `vite preview` storage.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const STATE_KEY = 'imgw/state';
const VIEW_KEY = 'imgw/view';
const ARCHIVE_PREFIX = 'imgw/archive/';
const HOLD_KEY = 'imgw/hold';
/** KV may take up to 60 s to show a write everywhere; the hold must land first. */
const PROPAGATION_S = 65;

const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(name);
  if (i < 0) return undefined;
  const v = args[i + 1];
  args.splice(i, 2);
  return v;
};
const local = args.includes('--local');
if (local) args.splice(args.indexOf('--local'), 1);
const persistTo = flag('--persist-to');
const reason = flag('--reason');
const [command, at] = args;

const config = readFileSync(new URL('../cloudflare.config.ts', import.meta.url), 'utf8');
const namespace = config.match(/RADAREK: bindings\.kv\(\{ id: '([0-9a-f]+)' \}\)/)?.[1];
if (!namespace) throw new Error('No RADAREK namespace id in cloudflare.config.ts');

function cf(...a) {
  const extra = [];
  if (local) extra.push('--local');
  if (persistTo) extra.push('--persist-to', persistTo);
  return execFileSync('cf', ['kv', 'keys', ...a, '--namespace-id', namespace, ...extra], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 64 * 1024 * 1024,
  });
}
const get = (key) => {
  try {
    return cf('get', key);
  } catch (e) {
    if (/not found|10009/i.test(String(e.stderr))) return null;
    throw e;
  }
};
const put = (key, value) => {
  const file = join(mkdtempSync(join(tmpdir(), 'radarek-')), 'value.json');
  writeFileSync(file, value);
  cf('put', key, '--file', file);
};
const pl = (iso) =>
  new Intl.DateTimeFormat('pl-PL', { timeZone: 'Europe/Warsaw', dateStyle: 'short', timeStyle: 'medium' }).format(
    new Date(iso),
  );

function status() {
  const hold = get(HOLD_KEY);
  const state = JSON.parse(get(STATE_KEY) ?? 'null');
  const last = state?.checks?.at(-1);
  console.log(`ostatnie sprawdzenie: ${last ? `${pl(last.at)} (${last.ok ? 'udane' : `nieudane: ${last.error}`})` : 'brak'}`);
  if (hold) {
    const h = JSON.parse(hold);
    console.log(`WSTRZYMANE od ${pl(h.since)}: przywrócono wersję z ${pl(h.restored)}. Powód: ${h.reason}`);
    console.log('Wznowienie: node scripts/imgw-data.mjs resume');
  } else console.log('cron aktualizuje dane');
}

function list() {
  const keys = JSON.parse(cf('list', '--prefix', ARCHIVE_PREFIX));
  if (!keys.length) return console.log('brak zapisanych wersji');
  console.log('czas UTC (do polecenia rollback)   czas polski          obowiązuje  nowe  zmienione  zniknęły');
  for (const k of keys) {
    const m = k.metadata ?? {};
    const at = k.name.slice(ARCHIVE_PREFIX.length);
    const flagged = m.new || m.updated || m.withdrawn ? ' ← zmiana' : '';
    console.log(
      `${at.padEnd(34)} ${pl(at).padEnd(20)} ${String(m.active ?? '?').padStart(10)} ${String(m.new ?? '?').padStart(5)} ${String(m.updated ?? '?').padStart(10)} ${String(m.withdrawn ?? '?').padStart(9)}${flagged}`,
    );
  }
}

async function rollback() {
  if (!at) throw new Error('Podaj czas wersji z polecenia list.');
  if (!reason) throw new Error('Podaj powód: --reason "…"');
  const archived = get(`${ARCHIVE_PREFIX}${at}`);
  if (!archived) throw new Error(`Nie ma wersji ${at} (wersje są przechowywane 48 h).`);
  const { state, view } = JSON.parse(archived);
  if (!state || !view) throw new Error('Zapisana wersja jest niekompletna.');
  put(HOLD_KEY, JSON.stringify({ since: new Date().toISOString(), restored: at, reason }));
  console.log('Cron wstrzymany.');
  if (!local) {
    // A cron run that has not seen the hold yet could still overwrite the restore.
    console.log(`Czekam ${PROPAGATION_S} s, aż wstrzymanie dotrze do wszystkich lokalizacji Cloudflare…`);
    await new Promise((r) => setTimeout(r, PROPAGATION_S * 1000));
  }
  put(STATE_KEY, JSON.stringify(state));
  put(VIEW_KEY, JSON.stringify(view));
  console.log(`Przywrócono wersję z ${pl(at)}. Strona pokaże ją w ciągu ok. minuty.`);
  console.log('Po 90 minutach strona oznaczy te dane jako nieaktualne. Wznowienie: node scripts/imgw-data.mjs resume');
}

function resume() {
  if (!get(HOLD_KEY)) return console.log('Cron nie był wstrzymany.');
  cf('delete', HOLD_KEY, '--force');
  console.log('Wznowiono. Następne uruchomienie crona (co 10 minut) zaktualizuje dane.');
}

const commands = { status, list, rollback, resume };
if (!commands[command]) {
  console.error('Użycie: node scripts/imgw-data.mjs status | list | rollback <czas> --reason "…" | resume [--local]');
  process.exit(2);
}
try {
  await commands[command]();
} catch (e) {
  console.error(e.stderr ? String(e.stderr).trim() : e.message);
  process.exit(1);
}
