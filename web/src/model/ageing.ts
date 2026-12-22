// Ageing the latest snapshot by the clock of an open page: the only rule
// repeated from importer/src/snapshot.rs.

import type { Alert, AlertState, Snapshot, Source } from '../types';

/** Same rule as `alert_state` in importer/src/snapshot.rs. */
function stateAt(a: Alert, now: number): AlertState {
  if (a.state === 'cancelled' || a.state === 'withdrawn') return a.state;
  if (a.valid_until && Date.parse(a.valid_until) <= now) return 'expired';
  if (a.valid_from && Date.parse(a.valid_from) > now) return 'upcoming';
  return 'active';
}

/**
 * The latest snapshot as it stands at `now`, for a page left open. The data
 * file is computed at the last check; later, a warning past its end is no
 * longer in force, a planned one starts, and a source with no successful
 * check within `stale_after_minutes` is stale even if the page could not
 * fetch anything new. Earlier moments picked on the clock are never aged.
 */
export function atNow(snap: Snapshot, sources: Source[], now: Date): Snapshot {
  const t = now.getTime();
  if (t <= Date.parse(snap.at)) return snap;
  const alerts = snap.alerts.map((a) => {
    const state = stateAt(a, t);
    return state === a.state ? a : { ...a, state };
  });
  const byKey = new Map(alerts.map((a) => [a.key, a]));
  const by_area: Snapshot['by_area'] = {};
  for (const [code, list] of Object.entries(snap.by_area)) {
    by_area[code] = list.map((aa) => {
      const a = byKey.get(aa.key);
      const covers_now = !!a && a.state === 'active' && a.areas.includes(code);
      return covers_now === aa.covers_now ? aa : { ...aa, covers_now };
    });
  }
  const statuses = snap.sources.map((st) => {
    const src = sources.find((x) => x.id === st.id);
    let state = st.state;
    if (st.last_success && src) {
      state = t - Date.parse(st.last_success) > src.stale_after_minutes * 60_000 ? 'stale' : 'current';
    }
    const alert_count = alerts.filter((a) => a.source === st.id && a.state === 'active' && !a.exercise).length;
    return { ...st, state, alert_count };
  });
  return { ...snap, alerts, by_area, sources: statuses };
}
