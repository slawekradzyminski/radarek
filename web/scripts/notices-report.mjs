// Which notices were recorded, sent or not (docs/plan-powiadomienia.md): how many a county
// would get in a week, every alert behind them, and pairs that may be the same storm told twice. Read only.
//   npm run powiadomienia [-- <a local SQLite copy>]
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const DB = readFileSync(new URL('../cloudflare.config.ts', import.meta.url), 'utf8').match(/bindings\.d1\(\{ id: '([^']+)'/)?.[1];
if (!DB) throw new Error('no D1 database in cloudflare.config.ts');
const file = process.argv[2];
const local = file && new (await import('node:sqlite')).DatabaseSync(file, { readOnly: true });
const query = (sql) => {
  if (local) return local.prepare(sql).all();
  const out = JSON.parse(execFileSync('npx', ['cf', 'd1', 'query', DB, '--sql', sql, '--quiet'], { encoding: 'utf8', maxBuffer: 1 << 28 }));
  return (Array.isArray(out) ? out[0] : out).results;
};
const names = JSON.parse(readFileSync(new URL('../../wasm/powiaty-index.json', import.meta.url), 'utf8'));
const name = new Map(names.map((c) => [c.teryt, c.label ?? c.name]));

const [run] = query('SELECT since, last_run FROM notices_run');
if (!run) throw new Error('nothing recorded yet');
const rows = query('SELECT * FROM notices ORDER BY recorded_at');
const sent = rows.filter((r) => !r.baseline);
const days = (Date.parse(run.last_run) - Date.parse(run.since)) / 86_400_000;
console.log(`Od ${run.since} do ${run.last_run} (${days.toFixed(1)} dnia). Na starcie obowiązywało: ${rows.length - sent.length} wpisów, nie liczymy ich.`);

const countsOf = (list) => {
  const per = new Map([...name.keys()].map((c) => [c, 0]));
  for (const r of list) per.set(r.county, (per.get(r.county) ?? 0) + 1);
  return per;
};
const perCounty = countsOf(sent);
const counts = [...perCounty.values()].sort((a, b) => a - b);
const at = (q) => counts[Math.floor(q * (counts.length - 1))];
console.log(`Powiadomień: ${sent.length}. Na powiat: mediana ${at(0.5)}, 90% powiatów najwyżej ${at(0.9)}, najwięcej ${counts.at(-1)}.`);
// A few days times seven says nothing about a week.
if (days >= 7) console.log(`Na tydzień: mediana ${((at(0.5) / days) * 7).toFixed(1)}, najwięcej ${((counts.at(-1) / days) * 7).toFixed(1)}. Próg z planu: 3 w typowym powiecie.`);
for (const [c, n] of [...perCounty].filter(([, n]) => n).sort((a, b) => b[1] - a[1]).slice(0, 5)) console.log(`  ${name.get(c) ?? c}: ${n}`);

// Most RCB messages near the border only say that an attack on Ukraine is watched.
const fewer = sent.filter((r) => r.title !== 'Atak powietrzny na Ukrainę');
console.log(`Bez informacji „Atak powietrzny na Ukrainę”: ${fewer.length}, najwięcej na powiat ${Math.max(...countsOf(fewer).values())}.`);

const groups = new Map();
for (const r of sent) {
  const key = [r.recorded_at, r.alert, r.rank, r.reason].join('|');
  (groups.get(key) ?? groups.set(key, []).get(key)).push(r);
}
console.log('\nZdarzenia do porównania z komunikatami wydawców (opóźnienie: od wydania do odczytu):');
for (const g of groups.values()) {
  const r = g[0];
  const late = r.date_only ? 'znany tylko dzień' : `${Math.round((Date.parse(r.recorded_at) - Date.parse(r.issued_at)) / 60_000)} min`;
  console.log(`  ${r.recorded_at.slice(0, 16)} ${r.reason.padEnd(6)} ${r.source} ${r.title}${r.rank === 2 || r.rank === 3 ? ` ${r.rank}°` : ''}, powiatów ${g.length}, opóźnienie ${late}  [${r.alert}]`);
}

// IMGW may replace a warning by one with a new number, and then a county would hear the same twice.
const twice = new Map();
const byCounty = Map.groupBy(rows.filter((r) => r.rank !== 9), (r) => `${r.county}|${r.source}|${r.title}`);
for (const list of byCounty.values()) {
  for (let i = 1; i < list.length; i++) {
    const [a, b] = [list[i - 1], list[i]];
    if (b.baseline || a.alert === b.alert || (a.valid_until && a.valid_until < (b.valid_from ?? b.recorded_at))) continue;
    const key = `${a.alert} → ${b.alert} (${b.title})`;
    twice.set(key, (twice.get(key) ?? 0) + 1);
  }
}
console.log(`\nMożliwe powtórzenia (ten sam tytuł, nakładające się terminy): ${twice.size || 'brak'}`);
for (const [k, n] of twice) console.log(`  ${k}: powiatów ${n}`);
