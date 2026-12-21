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
 * `rollback` stops the cron (imgw/hold), waits until no cycle that missed the
 * hold can still write, puts back the state and page file saved after the
 * successful check at <at>, then marks the hold as restored. `status` says
 * whether a rollback finished and matches the page file. `resume` removes the
 * hold once the restored state has reached every location; the next cron run
 * continues from it. Add `--local`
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
/** KV may take up to 60 s to show a write in every location. */
const KV_PROPAGATION_S = 60;
/** A cron cycle writes nothing later than 30 s after it checked the hold (worker/refresh.ts). */
const MAX_CYCLE_S = 30;
/** After the hold: every cycle that could have missed it has finished. */
const HOLD_WAIT_S = KV_PROPAGATION_S + MAX_CYCLE_S + 10;
/** After the restore: every location sees the restored state before the hold goes. */
const RESUME_AFTER_S = KV_PROPAGATION_S + 10;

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
const force = args.includes('--force');
if (force) args.splice(args.indexOf('--force'), 1);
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
const minutesAgo = (iso) => Math.round((Date.now() - Date.parse(iso)) / 60_000);
const pl = (iso) =>
  new Intl.DateTimeFormat('pl-PL', { timeZone: 'Europe/Warsaw', dateStyle: 'short', timeStyle: 'medium' }).format(
    new Date(iso),
  );

function status() {
  const hold = get(HOLD_KEY);
  const state = JSON.parse(get(STATE_KEY) ?? 'null');
  const view = JSON.parse(get(VIEW_KEY) ?? 'null');
  const last = state?.checks?.at(-1);
  console.log(`ostatnie sprawdzenie: ${last ? `${pl(last.at)} (${last.ok ? 'udane' : `nieudane: ${last.error}`})` : 'brak'}`);
  const success = view?.snapshots?.at(-1)?.sources?.[0]?.last_success;
  console.log(`strona pokazuje: stan z ${view ? pl(view.default_time) : '—'}, ostatni udany odczyt ${success ? `${pl(success)} (${minutesAgo(success)} min temu)` : '—'}`);
  if (!hold) return console.log('cron aktualizuje dane');
  const h = JSON.parse(hold);
  if (h.phase !== 'restored') {
    console.log(`WYCOFANIE NIEDOKOŃCZONE (rozpoczęte ${pl(h.since)}, wersja ${h.restored}). Cron jest wstrzymany.`);
    console.log(`Powtórz: node scripts/imgw-data.mjs rollback ${h.restored} --reason "${h.reason}"`);
    return;
  }
  const match = view?.default_time === h.view_time;
  console.log(`WSTRZYMANE: przywrócono wersję z ${pl(h.restored)} o ${pl(h.restored_at)}. Powód: ${h.reason}`);
  console.log(match ? 'Plik strony zgadza się z przywróconą wersją.' : 'UWAGA: plik strony różni się od przywróconej wersji. Powtórz rollback.');
  console.log('Wznowienie: node scripts/imgw-data.mjs resume');
}

function list() {
  const keys = JSON.parse(cf('list', '--prefix', ARCHIVE_PREFIX)).filter((k) => !k.metadata?.rejected);
  if (!keys.length) return console.log('brak zapisanych wersji');
  console.log('Wersje po udanych odczytach z ostatnich 48 h.');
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

const sleep = (s) => (local ? Promise.resolve() : new Promise((r) => setTimeout(r, s * 1000)));

async function rollback() {
  if (!at) throw new Error('Podaj czas wersji z polecenia list.');
  if (!reason) throw new Error('Podaj powód: --reason "…"');
  const archived = get(`${ARCHIVE_PREFIX}${at}`);
  if (!archived) throw new Error(`Nie ma wersji ${at} (wersje są przechowywane 48 h).`);
  const { state, view } = JSON.parse(archived);
  if (!state || !view) throw new Error('Zapisana wersja jest niekompletna.');
  const success = view.snapshots?.at(-1)?.sources?.[0]?.last_success;
  if (!success || state.checks?.at(-1)?.ok !== true) {
    throw new Error('Ta wersja nie pochodzi z udanego odczytu. Wybierz inną z polecenia list.');
  }
  const hold = { since: new Date().toISOString(), restored: at, reason, phase: 'restoring' };
  put(HOLD_KEY, JSON.stringify(hold));
  console.log('Cron wstrzymany.');
  console.log(`Czekam ${HOLD_WAIT_S} s: ${KV_PROPAGATION_S} s, aż wstrzymanie dotrze do wszystkich lokalizacji, i ${MAX_CYCLE_S} s na zakończenie cyklu, który mógł go nie widzieć…`);
  await sleep(HOLD_WAIT_S);
  put(STATE_KEY, JSON.stringify(state));
  put(VIEW_KEY, JSON.stringify(view));
  // The hold doubles as the record of a finished restore; status checks it against the page file.
  put(HOLD_KEY, JSON.stringify({ ...hold, phase: 'restored', restored_at: new Date().toISOString(), view_time: view.default_time }));
  console.log(`Przywrócono wersję z ${pl(at)}. Strona pokaże ją w ciągu ok. minuty.`);
  const age = minutesAgo(success);
  console.log(
    age > 90
      ? `Ostatni udany odczyt w tej wersji był ${age} min temu, więc strona od razu oznaczy dane jako nieaktualne.`
      : `Ostatni udany odczyt w tej wersji był ${age} min temu. Po ${90 - age} min strona oznaczy dane jako nieaktualne.`,
  );
  console.log(`Wznowienie (najwcześniej za ${RESUME_AFTER_S} s): node scripts/imgw-data.mjs resume`);
}

function resume() {
  const raw = get(HOLD_KEY);
  if (!raw) return console.log('Cron nie był wstrzymany.');
  const h = JSON.parse(raw);
  if (h.phase !== 'restored' && !force) {
    throw new Error('Wycofanie nie zostało dokończone. Powtórz rollback albo wznów z --force (cron nadpisze dane bieżącym odczytem).');
  }
  const waited = h.restored_at ? (Date.now() - Date.parse(h.restored_at)) / 1000 : Infinity;
  if (!local && waited < RESUME_AFTER_S && !force) {
    // Otherwise a location could see the hold gone but still the old state.
    throw new Error(`Przywrócony stan potrzebuje jeszcze ${Math.ceil(RESUME_AFTER_S - waited)} s, by dotrzeć do wszystkich lokalizacji. Spróbuj za chwilę.`);
  }
  cf('delete', HOLD_KEY, '--force');
  console.log('Wznowiono. Następne uruchomienie crona (co 10 minut) zaktualizuje dane.');
}

const commands = { status, list, rollback, resume };
if (!commands[command]) {
  console.error('Użycie: node scripts/imgw-data.mjs status | list | rollback <czas> --reason "…" | resume [--force] [--local]');
  process.exit(2);
}
try {
  await commands[command]();
} catch (e) {
  console.error(e.stderr ? String(e.stderr).trim() : e.message);
  process.exit(1);
}
