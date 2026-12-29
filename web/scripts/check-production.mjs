// Fails when radarek.pl does not serve fresh data: the cron stopped, the file
// is missing, a source answered in a shape the adapter rejects, or it has had no
// successful check for longer than its own limit. Read only; run hourly by .github/workflows/production.yml.
//   node web/scripts/check-production.mjs [url]
const url = process.argv[2] ?? 'https://radarek.pl/data/imgw.json';
const minutes = (iso) => (iso ? Math.round((Date.now() - Date.parse(iso)) / 60_000) : Infinity);

const res = await fetch(url, { signal: AbortSignal.timeout(20_000) });
if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
const view = await res.json();
const problems = [];
const age = minutes(view.default_time);
if (age > 40) problems.push(`the newest check is ${age} min old, the cron runs every 10`);
const latest = view.snapshots.at(-1);
for (const source of view.sources) {
  const status = latest.sources.find((s) => s.id === source.id);
  const silent = minutes(status?.last_success);
  console.log(`${source.id}: last success ${silent} min ago${status?.last_error ? `, last error ${status.last_error}` : ''}`);
  // Not an outage but an answer the adapter does not understand, or finds older than what it knows: it needs a person, so do not wait.
  if (/^(invalid|stale)_response/.test(status?.last_error ?? '')) problems.push(`${source.id}: ${status.last_error}`);
  // Alert RCB is read every minute, and the page file is written every 10.
  if (silent > (source.id === 'rcb-alert' ? 30 : source.stale_after_minutes)) problems.push(`${source.id}: no successful check for ${silent} min`);
}
// An article of RCB in a shape the adapter does not know is shown in no county. Those of voivodes ("rso-") often are.
for (const a of latest.alerts) {
  if (a.source === 'rcb-alert' && a.state === 'active' && !a.event.startsWith('rso-') && !a.areas.length) problems.push(`rcb-alert: article not understood: ${a.event}`);
}
const rso = await fetch(new URL('/data/syreny.json', url), { signal: AbortSignal.timeout(20_000) });
if (!rso.ok) problems.push(`rso: HTTP ${rso.status}`);
else {
  const { last_success, last_error } = await rso.json();
  const silent = minutes(last_success);
  console.log(`rso: last success ${silent} min ago${last_error ? `, last error ${last_error}` : ''}`);
  if (silent > 60 || last_error?.startsWith('invalid_response')) problems.push(`rso: last success ${silent} min ago, ${last_error ?? 'no error'}`);
}
const levels = await fetch(new URL('/data/wodowskazy.json', url), { signal: AbortSignal.timeout(20_000) });
if (!levels.ok) problems.push(`gauges: HTTP ${levels.status}`);
else {
  const { last_success, last_error, stations } = await levels.json();
  const silent = minutes(last_success);
  console.log(`gauges: ${stations.length} stations, last success ${silent} min ago${last_error ? `, last error ${last_error}` : ''}`);
  if (silent > 90 || last_error?.startsWith('invalid_response')) problems.push(`gauges: last success ${silent} min ago, ${last_error ?? 'no error'}`);
}
const forests = await fetch(new URL('/data/pozary.json', url), { signal: AbortSignal.timeout(20_000) });
if (!forests.ok) problems.push(`fire: HTTP ${forests.status}`);
else {
  const { last_success, last_error, zones } = await forests.json();
  const silent = minutes(last_success);
  const newest = zones.map((z) => z.at).sort().at(-1);
  console.log(`fire: ${zones.length} zones of ${newest}, last success ${silent} min ago${last_error ? `, last error ${last_error}` : ''}`);
  if (silent > 180 || last_error?.startsWith('invalid_response')) problems.push(`fire: last success ${silent} min ago, ${last_error ?? 'no error'}`);
  // From the second day of the season to its end the page needs a degree younger than 26 hours.
  const day = new Date().toISOString().slice(5, 10);
  if (day >= '03-02' && day <= '09-30' && minutes(newest) > 26 * 60) problems.push(`fire: the newest degree is of ${newest}`);
}
const alarms = await fetch(new URL('/data/alarmy-ua.json', url), { signal: AbortSignal.timeout(20_000) });
if (!alarms.ok) problems.push(`ukraine: HTTP ${alarms.status}`);
else {
  const { last_success, last_error, alarms: list } = await alarms.json();
  const silent = minutes(last_success);
  console.log(`ukraine: ${list.length} alarms, last success ${silent} min ago${last_error ? `, last error ${last_error}` : ''}`);
  // The page calls it out of date after 3 minutes; a short break of the source needs no person.
  if (silent > 30 || last_error?.startsWith('invalid_response')) problems.push(`ukraine: last success ${silent} min ago, ${last_error ?? 'no error'}`);
}
const drones = await fetch(new URL('/data/drony-ua.json', url), { signal: AbortSignal.timeout(20_000) });
const sky = await drones.json().catch(() => null);
if (drones.ok) console.log(`drones: ${sky.drones.length}, missiles: ${sky.missiles.length}, at ${sky.source_time}, ${sky.missed} not read`);
else console.log(`drones: HTTP ${drones.status}, ${sky?.error}`);
// A break of the source needs no person, and the page says it does not know; a new shape does.
if ((!drones.ok && drones.status !== 502) || sky?.error?.startsWith('invalid_response') || sky?.missed > 0) problems.push(`drones: HTTP ${drones.status}, ${sky?.error ?? `${sky?.missed} not read`}`);
const dry = await fetch(new URL('/data/powiadomienia.json', url), { signal: AbortSignal.timeout(20_000) });
if (!dry.ok) problems.push(`notices: HTTP ${dry.status}`);
else {
  const { since, last_run, recorded, push } = await dry.json();
  console.log(`notices: ${recorded} recorded since ${since}, last run ${minutes(last_run)} min ago, sending: ${push}`);
  // "off": no VAPID_KEY has been set yet. The rest: pushHealth in worker/delivery.ts.
  if (push !== 'ok' && push !== 'off') problems.push(`notices: sending is ${push}`);
  if (minutes(last_run) > 40) problems.push(`notices: last run ${minutes(last_run)} min ago`);
}
for (const p of problems) console.error(`::error::${p}`);
process.exitCode = problems.length ? 1 : 0;
