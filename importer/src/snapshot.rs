//! State of every alert and source at one moment of the controlled clock.

use crate::areas::Resolver;
use crate::model::{Check, EventRevision, IssuerStatus, Measurement, Source};
use crate::store::Store;
use chrono::{DateTime, Duration, Utc};
use serde::Serialize;
use std::collections::{BTreeMap, BTreeSet};

/// Whether an alert applies, judged from the issuer's data only.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum AlertState {
    Active,
    /// The issuer cancelled it.
    Cancelled,
    /// valid_until has passed.
    Expired,
    /// Published, but valid_from is still ahead: not counted as in force.
    Upcoming,
    /// The source stopped listing it before its end, without a cancellation.
    Withdrawn,
}

/// Health of a source, independent of the alerts it published.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum SourceState {
    /// Never read successfully: no data, which does not mean no alerts.
    Never,
    /// Last successful read within the source's threshold.
    Current,
    /// Last successful read too old; the last valid set is still shown.
    Stale,
}

#[derive(Debug, Clone, Serialize)]
pub struct SourceStatus {
    pub id: String,
    pub state: SourceState,
    pub last_check: Option<DateTime<Utc>>,
    pub last_success: Option<DateTime<Utc>>,
    /// Error of the most recent check, if it failed.
    pub last_error: Option<String>,
    /// Successful read that returned an empty list (not the same as no data).
    pub alert_count: usize,
}

/// One changed field: `level` 1 → 3. Times are RFC 3339, None is "not given".
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct FieldChange {
    pub field: &'static str,
    pub from: Option<String>,
    pub to: Option<String>,
}

fn field_changes(a: &EventRevision, b: &EventRevision) -> Vec<FieldChange> {
    let fields = |r: &EventRevision| {
        let time = |t: Option<DateTime<Utc>>| t.map(|t| t.to_rfc3339());
        let measured = r.measurement.as_ref();
        [
            ("title", r.title.clone()),
            ("level", r.level.clone()),
            ("probability", r.probability.clone()),
            ("valid_from", time(r.valid_from)),
            // For a measurement this is our display rule, not the issuer's.
            ("valid_until", time(r.valid_until.filter(|_| measured.is_none() && !r.end_assumed))),
            ("hours", measured.and_then(|m| m.hours).map(|h| h.to_string())),
            ("value", measured.and_then(|m| m.value).map(|v| v.to_string())),
            ("comment", r.comment.clone()),
            ("issued_by", r.issued_by.clone()),
        ]
    };
    let changed =
        |((field, from), (_, to)): ((&'static str, _), (_, _))| (from != to).then_some(FieldChange { field, from, to });
    fields(a).into_iter().zip(fields(b)).filter_map(changed).collect()
}

/// Which of two notices of one station and pollutant is the newest: the later
/// measured period, then the higher level, then the later publication.
fn newness(a: &Alert, m: &Measurement) -> (DateTime<Utc>, bool, DateTime<Utc>, String) {
    (m.from, m.threshold.to_lowercase().contains("alarmow"), a.issued_at, a.event.clone())
}

/// Only the newest notice of a station and pollutant stays the newest, so one
/// station is never listed or counted twice. The others end when it came.
fn end_superseded(alerts: &mut [Alert], at: DateTime<Utc>) {
    let listed: Vec<_> = alerts
        .iter()
        .filter(|a| a.state != AlertState::Withdrawn)
        .filter_map(|a| a.measurement.as_ref().map(|m| (m.station_id, m.pollutant.clone(), newness(a, m))))
        .collect();
    for a in alerts.iter_mut().filter(|a| a.state == AlertState::Active) {
        let Some(m) = &a.measurement else { continue };
        let own = newness(a, m);
        let replaced = listed
            .iter()
            .filter(|(id, pollutant, other)| *id == m.station_id && *pollutant == m.pollutant && *other > own)
            .map(|(.., (_, _, published, _))| *published)
            .min();
        if let Some(t) = replaced {
            // The page ages alerts by this end too, so it must agree. A publication
            // stamped slightly ahead of our clock counts from this check.
            let t = t.min(at);
            a.valid_until = Some(a.valid_until.map_or(t, |u| u.min(t)));
            a.state = AlertState::Expired;
        }
    }
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Change {
    pub added: Vec<String>,
    pub removed: Vec<String>,
    pub status_from: Option<IssuerStatus>,
    pub text_changed: bool,
    /// Other fields that differ, with both values as published.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub fields: Vec<FieldChange>,
    /// The issuer's description or sub-areas of an area changed (hydro basins).
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub notes_changed: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct HistoryEntry {
    pub revision: u32,
    pub time: DateTime<Utc>,
    /// The check that first read this revision (live sources).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub observed_at: Option<DateTime<Utc>>,
    pub status: IssuerStatus,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub date_only: bool,
    pub areas: Vec<String>,
    pub text: String,
    /// Issuer's description per area in this revision, as in [`Alert::area_notes`].
    #[serde(skip_serializing_if = "BTreeMap::is_empty")]
    pub area_notes: BTreeMap<String, String>,
    /// None for the first revision.
    pub change: Option<Change>,
}

#[derive(Debug, Clone, Serialize)]
pub struct Alert {
    /// "source/event"
    pub key: String,
    pub source: String,
    pub event: String,
    pub state: AlertState,
    pub revision: u32,
    pub issued_at: DateTime<Utc>,
    pub title: Option<String>,
    pub level: Option<String>,
    pub text: String,
    pub valid_from: Option<DateTime<Utc>>,
    pub valid_until: Option<DateTime<Utc>>,
    pub probability: Option<String>,
    pub issued_by: Option<String>,
    pub comment: Option<String>,
    /// Issuer's description per area of the current revision, by TERYT code.
    #[serde(skip_serializing_if = "BTreeMap::is_empty")]
    pub area_notes: BTreeMap<String, String>,
    /// Issuer's codes of the parts of its areas (IMGW hydro: river basins) in
    /// the current revision; the page has their shapes.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub parts: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub measurement: Option<Measurement>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub url: Option<String>,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub exercise: bool,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub end_assumed: bool,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub date_only: bool,
    /// TERYT codes of the current revision.
    pub areas: Vec<String>,
    /// Source identifiers that could not be matched to a county.
    pub unassigned: Vec<String>,
    pub history: Vec<HistoryEntry>,
}

/// What a person who selected one county sees of one alert.
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct AreaAlert {
    pub key: String,
    /// The alert is active and its current revision covers this county.
    pub covers_now: bool,
    /// Revisions that included this county or removed it.
    pub revisions: Vec<u32>,
}

#[derive(Debug, Clone, Serialize)]
pub struct Snapshot {
    pub at: DateTime<Utc>,
    pub sources: Vec<SourceStatus>,
    pub alerts: Vec<Alert>,
    pub by_area: BTreeMap<String, Vec<AreaAlert>>,
}

fn last_success(checks: &[Check], source: &str, at: DateTime<Utc>) -> Option<DateTime<Utc>> {
    checks.iter().filter(|c| c.source == source && c.ok && c.at <= at).map(|c| c.at).max()
}

pub fn source_status(src: &Source, checks: &[Check], at: DateTime<Utc>) -> SourceStatus {
    let last = checks.iter().filter(|c| c.source == src.id && c.at <= at).max_by_key(|c| c.at);
    let last_success = last_success(checks, &src.id, at);
    let state = match last_success {
        None => SourceState::Never,
        Some(t) if at - t > Duration::minutes(src.stale_after_minutes) => SourceState::Stale,
        Some(_) => SourceState::Current,
    };
    SourceStatus {
        id: src.id.clone(),
        state,
        last_check: last.map(|c| c.at),
        last_success,
        last_error: last.filter(|c| !c.ok).map(|c| c.error.clone().unwrap_or_else(|| "błąd".into())),
        alert_count: 0,
    }
}

/// Area notes keyed by TERYT code, or by the source's own name when it could
/// not be resolved, so the note of an unassigned area is not lost.
fn notes_by_code(resolver: &Resolver, rev: &EventRevision) -> BTreeMap<String, String> {
    rev.area_notes
        .iter()
        .map(|(raw, note)| (resolver.resolve(&rev.source, raw).unwrap_or_else(|| raw.clone()), note.clone()))
        .collect()
}

fn resolve_all(resolver: &Resolver, rev: &EventRevision) -> (Vec<String>, Vec<String>) {
    let (mut ok, mut missing) = (Vec::new(), Vec::new());
    for raw in &rev.areas {
        match resolver.resolve(&rev.source, raw) {
            Some(code) if !ok.contains(&code) => ok.push(code),
            Some(_) => {}
            None => missing.push(raw.clone()),
        }
    }
    (ok, missing)
}

/// Issuer status first (a cancellation before the start wins), then the
/// validity window: in force from `valid_from` inclusive to `valid_until` exclusive.
pub fn alert_state(rev: &EventRevision, at: DateTime<Utc>) -> AlertState {
    match rev.status {
        IssuerStatus::Cancelled => AlertState::Cancelled,
        IssuerStatus::Withdrawn => AlertState::Withdrawn,
        _ if rev.valid_until.is_some_and(|u| u <= at) => AlertState::Expired,
        _ if rev.valid_from.is_some_and(|f| f > at) => AlertState::Upcoming,
        _ => AlertState::Active,
    }
}

/// State at `at`. A revision is known only once a successful check at or
/// after its publication time (and not after `at`) has read it, so a failed
/// source keeps showing its last valid set.
pub fn snapshot(
    store: &Store,
    sources: &[Source],
    checks: &[Check],
    resolver: &Resolver,
    at: DateTime<Utc>,
) -> Snapshot {
    let mut statuses: Vec<SourceStatus> = sources.iter().map(|s| source_status(s, checks, at)).collect();
    let mut alerts = Vec::new();
    let mut by_area: BTreeMap<String, Vec<AreaAlert>> = BTreeMap::new();

    for ((source, event), revs) in store.events() {
        let Some(seen) = last_success(checks, &source, at) else { continue };
        let known: Vec<&EventRevision> = revs
            .into_iter()
            .filter(|r| match r.observed_at {
                Some(observed) => observed <= at,
                None => r.time <= seen,
            })
            .collect();
        let Some(current) = known.last().copied() else { continue };

        let mut history = Vec::new();
        let mut prev: Option<(&EventRevision, Vec<String>)> = None;
        for rev in &known {
            let (areas, _) = resolve_all(resolver, rev);
            let change = prev.as_ref().map(|(p, pa)| Change {
                added: areas.iter().filter(|a| !pa.contains(a)).cloned().collect(),
                removed: pa.iter().filter(|a| !areas.contains(a)).cloned().collect(),
                status_from: (p.status != rev.status).then_some(p.status),
                text_changed: p.text != rev.text,
                fields: field_changes(p, rev),
                notes_changed: p.area_notes != rev.area_notes || p.area_parts != rev.area_parts,
            });
            history.push(HistoryEntry {
                revision: rev.revision,
                time: rev.time,
                observed_at: rev.observed_at,
                status: rev.status,
                date_only: rev.date_only,
                areas: areas.clone(),
                text: rev.text.clone(),
                area_notes: notes_by_code(resolver, rev),
                change,
            });
            prev = Some((rev, areas));
        }

        let state = alert_state(current, at);
        let (areas, unassigned) = resolve_all(resolver, current);
        let key = format!("{source}/{event}");

        // Per county: every revision that named it, plus a revision that dropped it.
        let mut touched: BTreeMap<String, Vec<u32>> = BTreeMap::new();
        let mut before: Vec<String> = Vec::new();
        for h in &history {
            for code in h.areas.iter().chain(before.iter()) {
                let list = touched.entry(code.clone()).or_default();
                if !list.contains(&h.revision) {
                    list.push(h.revision);
                }
            }
            before = h.areas.clone();
        }
        for (code, revisions) in touched {
            by_area.entry(code.clone()).or_default().push(AreaAlert {
                key: key.clone(),
                covers_now: state == AlertState::Active && areas.contains(&code),
                revisions,
            });
        }
        alerts.push(Alert {
            key,
            source,
            event,
            state,
            revision: current.revision,
            issued_at: current.time,
            title: current.title.clone(),
            level: current.level.clone(),
            text: current.text.clone(),
            valid_from: current.valid_from,
            valid_until: current.valid_until,
            probability: current.probability.clone(),
            issued_by: current.issued_by.clone(),
            comment: current.comment.clone(),
            area_notes: notes_by_code(resolver, current),
            parts: current.area_parts.values().flatten().cloned().collect::<BTreeSet<_>>().into_iter().collect(),
            measurement: current.measurement.clone(),
            url: current.url.clone(),
            exercise: current.exercise,
            end_assumed: current.end_assumed,
            date_only: current.date_only,
            areas,
            unassigned,
            history,
        });
    }

    end_superseded(&mut alerts, at);
    let active: BTreeSet<&str> =
        alerts.iter().filter(|a| a.state == AlertState::Active).map(|a| a.key.as_str()).collect();
    for aa in by_area.values_mut().flatten() {
        aa.covers_now &= active.contains(aa.key.as_str());
    }
    for s in &mut statuses {
        // An exercise is not an alert.
        s.alert_count =
            alerts.iter().filter(|a| a.source == s.id && a.state == AlertState::Active && !a.exercise).count();
    }

    Snapshot { at, sources: statuses, alerts, by_area }
}
