//! The page's data file built from the feed state: the clock of recent
//! checks and the snapshot at each, with earlier snapshots kept as published.

use crate::areas::Boundaries;
use crate::feed::FeedState;
use crate::model::Scenario;
use crate::{build, from_parts, gios, imgw, imgw_hydro, DemoData};
use chrono::{DateTime, Duration, Utc};
use std::collections::BTreeMap;

/// How many recent checks become moments on the page's clock.
const CLOCK_LENGTH: usize = 4;

/// The page's clock: the most recent checks (at most one per minute).
pub fn view_scenario(state: &FeedState, at: DateTime<Utc>) -> Scenario {
    // Newest first by time, not by the order checks were recorded: with two
    // sources a late cycle may record an earlier time after a later one.
    let mut times: Vec<DateTime<Utc>> = state.checks.iter().map(|c| c.at).collect();
    times.sort_unstable_by(|a, b| b.cmp(a));
    let mut clock: Vec<DateTime<Utc>> = Vec::new();
    for t in times {
        if clock.last().is_none_or(|l| *l - t >= Duration::minutes(1)) {
            clock.push(t);
        }
        if clock.len() == CLOCK_LENGTH {
            break;
        }
    }
    clock.reverse();
    if clock.is_empty() {
        clock.push(at);
    }
    let read = |id: &str| state.checks.iter().any(|c| c.source == id);
    let (hydro, air) = (read(imgw_hydro::SOURCE_ID), read(gios::SOURCE_ID));
    let kinds = if hydro { "meteorologiczne i hydrologiczne" } else { "meteorologiczne" };
    Scenario {
        label: format!(
            "IMGW-PIB · ostrzeżenia {kinds}{} (dane przetworzone)",
            if air { ", GIOŚ · jakość powietrza" } else { "" }
        ),
        boundaries: String::new(),
        default_time: *clock.last().expect("non-empty"),
        clock,
        // The others join once their first check is recorded, each with its own status.
        sources: std::iter::once(imgw::source())
            .chain(hydro.then(imgw_hydro::source))
            .chain(air.then(gios::source))
            .collect(),
        areas: Default::default(),
        event_files: vec![],
        events: vec![],
        checks: state.checks.clone(),
    }
}

/// Data file for the page: the state at each of the recent checks.
pub fn view(state: &FeedState, boundaries: Boundaries, at: DateTime<Utc>) -> Result<DemoData, String> {
    Ok(build(from_parts(view_scenario(state, at), boundaries.with_voivodeships(), state.revisions.clone())?))
}

/// Like [`view`], but a moment the previous data file already showed keeps
/// that file's snapshot unchanged. Only the newest check is computed afresh,
/// so pruning old checks, a state from before `observed_at` or a rollback
/// never rewrites what an earlier moment on the clock showed.
pub fn view_keeping(
    state: &FeedState,
    boundaries: Boundaries,
    at: DateTime<Utc>,
    previous: Option<&serde_json::Value>,
) -> Result<serde_json::Value, String> {
    let mut out = serde_json::to_value(view(state, boundaries, at)?).map_err(|e| e.to_string())?;
    if let Some(prev) = previous {
        keep_earlier_snapshots(&mut out, prev);
    }
    Ok(out)
}

fn keep_earlier_snapshots(out: &mut serde_json::Value, prev: &serde_json::Value) {
    let newest = out["default_time"].clone();
    let shown: BTreeMap<String, &serde_json::Value> = prev["snapshots"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|s| Some((s["at"].as_str()?.to_string(), s)))
        .collect();
    if let Some(snaps) = out["snapshots"].as_array_mut() {
        for snap in snaps.iter_mut().filter(|s| s["at"] != newest) {
            if let Some(kept) = snap["at"].as_str().and_then(|at| shown.get(at)) {
                *snap = (*kept).clone();
            }
        }
    }
    // Names for counties that only a kept snapshot still mentions.
    if let (Some(areas), Some(old)) = (out["areas"].as_object_mut(), prev["areas"].as_object()) {
        for (code, area) in old {
            areas.entry(code.clone()).or_insert_with(|| area.clone());
        }
    }
}
