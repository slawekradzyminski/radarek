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
 * successful check at <at>, drops later alerts from the 14-day history, then
 * marks the hold as restored. `status` says
 * whether a rollback finished and matches the page file. `resume` removes the
 * hold once the restored state has reached every location; the next cron run
 * continues from it. Add `--local`
 * (and `--persist-to <dir>`) to work on the local `vite preview` storage.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HISTORY_KEY, rollbackHistory } from '../worker/history.ts';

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

/** Newest successful check in a page file, over every source. */
const lastSuccess = (view) =>
  (view?.snapshots?.at(-1)?.sources ?? []).map((x) => x.last_success).filter(Boolean).sort().at(-1);

function status() {
  const hold = get(HOLD_KEY);
  const state = JSON.parse(get(STATE_KEY) ?? 'null');
  const view = JSON.parse(get(VIEW_KEY) ?? 'null');
  const last = state?.checks?.at(-1);
  console.log(`last check: ${last ? `${pl(last.at)} (${last.ok ? 'ok' : `failed: ${last.error}`})` : 'none'}`);
  const success = lastSuccess(view);
  console.log(`page shows: state of ${view ? pl(view.default_time) : '—'}, last successful check ${success ? `${pl(success)} (${minutesAgo(success)} min ago)` : '—'}`);
  if (!hold) return console.log('the cron is updating the data');
  const h = JSON.parse(hold);
  if (h.phase !== 'restored') {
    console.log(`ROLLBACK NOT FINISHED (started ${pl(h.since)}, version ${h.restored}). The cron is on hold.`);
    console.log(`Repeat: node scripts/imgw-data.mjs rollback ${h.restored} --reason "${h.reason}"`);
    return;
  }
  const match = view?.default_time === h.view_time;
  console.log(`ON HOLD: restored the version of ${pl(h.restored)} at ${pl(h.restored_at)}. Reason: ${h.reason}`);
  console.log(match ? 'The page file matches the restored version.' : 'WARNING: the page file differs from the restored version. Repeat the rollback.');
  console.log('Resume: node scripts/imgw-data.mjs resume');
}

function list() {
  const keys = JSON.parse(cf('list', '--prefix', ARCHIVE_PREFIX)).filter((k) => !k.metadata?.rejected);
  if (!keys.length) return console.log('no stored versions');
  console.log('Versions after successful checks in the last 48 h.');
  console.log('UTC time (for rollback)            Polish time          in force    new    updated  withdrawn');
  for (const k of keys) {
    const m = k.metadata ?? {};
    const at = k.name.slice(ARCHIVE_PREFIX.length);
    const flagged = m.new || m.updated || m.withdrawn ? ' ← change' : '';
    console.log(
      `${at.padEnd(34)} ${pl(at).padEnd(20)} ${String(m.active ?? '?').padStart(10)} ${String(m.new ?? '?').padStart(5)} ${String(m.updated ?? '?').padStart(10)} ${String(m.withdrawn ?? '?').padStart(9)}${flagged}`,
    );
  }
}

const sleep = (s) => (local ? Promise.resolve() : new Promise((r) => setTimeout(r, s * 1000)));

async function rollback() {
  if (!at) throw new Error('Give the version time from the list command.');
  if (!reason) throw new Error('Give a reason: --reason "…"');
  const archived = get(`${ARCHIVE_PREFIX}${at}`);
  if (!archived) throw new Error(`No version ${at} (versions are kept for 48 h).`);
  const { state, view } = JSON.parse(archived);
  if (!state || !view) throw new Error('The stored version is incomplete.');
  // Newest successful check of any source; the version must come from a cycle
  // in which at least one source was read.
  const success = lastSuccess(view);
  const newest = Math.max(...(state.checks ?? []).map((c) => Date.parse(c.at)));
  if (!success || !(state.checks ?? []).some((c) => c.ok && Date.parse(c.at) === newest)) {
    throw new Error('This version is not from a successful check. Pick another one from list.');
  }
  const hold = { since: new Date().toISOString(), restored: at, reason, phase: 'restoring' };
  put(HOLD_KEY, JSON.stringify(hold));
  console.log('Cron on hold.');
  console.log(`Waiting ${HOLD_WAIT_S} s: ${KV_PROPAGATION_S} s for the hold to reach every location and ${MAX_CYCLE_S} s for a cycle that may not have seen it…`);
  await sleep(HOLD_WAIT_S);
  put(STATE_KEY, JSON.stringify(state));
  put(VIEW_KEY, JSON.stringify(view));
  const history = get(HISTORY_KEY);
  if (history) put(HISTORY_KEY, JSON.stringify(rollbackHistory(JSON.parse(history), view, at)));
  // The hold doubles as the record of a finished restore; status checks it against the page file.
  put(HOLD_KEY, JSON.stringify({ ...hold, phase: 'restored', restored_at: new Date().toISOString(), view_time: view.default_time }));
  console.log(`Restored the version of ${pl(at)}. The page shows it within about a minute.`);
  const age = minutesAgo(success);
  console.log(
    age > 90
      ? `The last successful check in this version was ${age} min ago, so the page marks the data stale at once.`
      : `The last successful check in this version was ${age} min ago. The page marks the data stale in ${90 - age} min.`,
  );
  console.log(`Resume (in ${RESUME_AFTER_S} s at the earliest): node scripts/imgw-data.mjs resume`);
}

function resume() {
  const raw = get(HOLD_KEY);
  if (!raw) return console.log('The cron was not on hold.');
  const h = JSON.parse(raw);
  if (h.phase !== 'restored' && !force) {
    throw new Error('The rollback did not finish. Repeat rollback, or resume with --force (the cron will overwrite the data with a fresh check).');
  }
  const waited = h.restored_at ? (Date.now() - Date.parse(h.restored_at)) / 1000 : Infinity;
  if (!local && waited < RESUME_AFTER_S && !force) {
    // Otherwise a location could see the hold gone but still the old state.
    throw new Error(`The restored state needs ${Math.ceil(RESUME_AFTER_S - waited)} s more to reach every location. Try again shortly.`);
  }
  cf('delete', HOLD_KEY, '--force');
  console.log('Resumed. The next cron run (every 10 minutes) updates the data.');
}

const commands = { status, list, rollback, resume };
if (!commands[command]) {
  console.error('Usage: node scripts/imgw-data.mjs status | list | rollback <time> --reason "…" | resume [--force] [--local]');
  process.exit(2);
}
try {
  await commands[command]();
} catch (e) {
  console.error(e.stderr ? String(e.stderr).trim() : e.message);
  process.exit(1);
}
