// Makes the key that signs notifications (VAPID) and sets it as the secret
// VAPID_KEY of the Worker. Run once: another key ends every subscription.
// It also saves the key in web/.env.vapid (not in git), to be moved to a
// password manager and deleted.
//   node web/scripts/push-key.mjs
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const web = fileURLToPath(new URL('..', import.meta.url));
const copy = `${web}.env.vapid`;
const cf = (...args) => {
  try {
    return execFileSync('npx', ['cf', ...args, '--worker', 'radarek-demo', '--quiet'], { cwd: web, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
  } catch {
    // Node's own message would print the whole command, with the key in it.
    console.error(`cf workers secrets ${args[2]} failed`);
    process.exit(1);
  }
};

if (JSON.parse(cf('workers', 'secrets', 'list')).some((s) => s.name === 'VAPID_KEY')) {
  console.error('VAPID_KEY is already set; a new one would end every subscription');
  process.exit(1);
}
// The copy comes first. One left by a run that failed is used again.
if (!existsSync(copy)) {
  const { privateKey } = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const { kty, crv, x, y, d } = await crypto.subtle.exportKey('jwk', privateKey);
  writeFileSync(copy, `VAPID_KEY='${JSON.stringify({ kty, crv, x, y, d })}'\n`, { mode: 0o600, flag: 'wx' });
}
const key = readFileSync(copy, 'utf8').match(/^VAPID_KEY='(.+)'$/m)[1];
cf('workers', 'secrets', 'update', 'VAPID_KEY', '--type', 'secret_text', '--text', key);
console.log(`Klucz ustawiony. Kopia: ${copy}\nPrzenieś ją do menedżera haseł i usuń plik.`);
