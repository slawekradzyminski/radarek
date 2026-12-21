//! Input formats: synthetic events, the demo scenario and source checks.

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

/// Status as published by the issuer. Kept separate from source health.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum IssuerStatus {
    Active,
    Updated,
    Cancelled,
    /// The source stopped listing the alert before its end. The issuer did
    /// not say why, so this is neither a cancellation nor an expiry.
    Withdrawn,
}

/// One published revision of an alert, in the format of `examples/history.json`.
/// Optional fields may be missing; the interface says so instead of guessing.
/// Unknown fields are ignored here and in the other stored types: the state in
/// KV may come from a newer build, after its code was rolled back.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct EventRevision {
    pub source: String,
    pub event: String,
    pub revision: u32,
    /// Publication time of this revision (not the time we fetched it).
    pub time: DateTime<Utc>,
    pub status: IssuerStatus,
    /// Area identifiers as the source writes them (labels or TERYT codes).
    pub areas: Vec<String>,
    pub text: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    /// Issuer's own level, e.g. "1" in a meteo scale. Never mapped across sources.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub level: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub valid_from: Option<DateTime<Utc>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub valid_until: Option<DateTime<Utc>>,
    /// Issuer's probability in percent, as written by the issuer.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub probability: Option<String>,
    /// Office that issued the alert, when more specific than the publisher.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub issued_by: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub comment: Option<String>,
    /// The successful check that first read this revision. Set by live
    /// adapters, so a moment in the past keeps showing what was known then.
    /// Without it (synthetic files) a revision counts as known from the first
    /// successful check at or after its publication time.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub observed_at: Option<DateTime<Utc>>,
    /// The issuer's own description of an area, keyed like `areas`: for
    /// IMGW hydro the river basin within a voivodeship.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub area_notes: BTreeMap<String, String>,
    /// Issuer's own sub-area codes per area (IMGW hydro: `kod_zlewni`),
    /// sorted. Part of the content, so a changed basin makes a new version.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub area_parts: BTreeMap<String, Vec<String>>,
    /// Set when the notice reports a measurement at one station (GIOŚ). Such a
    /// notice says nothing about the rest of the county the station is in.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub measurement: Option<Measurement>,
    /// The issuer's page about this alert, when it has its own (RCB).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub url: Option<String>,
    /// An announced exercise (sirens), not a threat. Never colours the map.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub exercise: bool,
    /// `valid_until` is Radarek's rule: the issuer gave no end.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub end_assumed: bool,
    /// The issuer gave only the day of publication; `time` is its midnight.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub date_only: bool,
}

/// What one station measured, as the issuer reports it.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Measurement {
    pub station_id: i64,
    /// Name and place from the station index; None for a station not in it.
    pub station: Option<String>,
    pub lat: Option<f64>,
    pub lon: Option<f64>,
    /// Issuer's code, e.g. "PM10".
    pub pollutant: String,
    /// Highest concentration in µg/m³.
    pub value: Option<f64>,
    /// Exceeded level, e.g. "Poziom informowania".
    pub threshold: String,
    /// Issuer's definition of that level.
    pub definition: Option<String>,
    /// Start and length of the measured period.
    pub from: DateTime<Utc>,
    pub hours: Option<u32>,
}

/// What a source's notices are about. The page lists and maps them by this,
/// not by the source's name.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Scope {
    #[default]
    County,
    /// Whole voivodeships (IMGW hydro). Never resolved to a county, even one
    /// with the same name or code: a county would be coloured.
    Voivodeship,
    /// Measurements at stations (GIOŚ); nothing is said about the county.
    Station,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Source {
    pub id: String,
    pub name: String,
    pub publisher: String,
    /// meteo, hydro, rcb… used for filters and map colours.
    pub category: String,
    pub url: String,
    /// After this many minutes without a successful check, data is not current.
    pub stale_after_minutes: i64,
    #[serde(default)]
    pub scope: Scope,
    /// Counties where the source measures at all (GIOŚ stations). Empty: not
    /// limited to places, so no notice in a county means what it says.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub counties: Vec<String>,
}

/// One attempt to read a source, successful or not.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Check {
    pub source: String,
    pub at: DateTime<Utc>,
    pub ok: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Scenario {
    pub label: String,
    /// Path to the county GeoJSON, relative to the scenario file.
    pub boundaries: String,
    /// Controlled clock: the moments the demo can be replayed at.
    pub clock: Vec<DateTime<Utc>>,
    pub default_time: DateTime<Utc>,
    pub sources: Vec<Source>,
    /// Per source: area label used by the source → TERYT code.
    #[serde(default)]
    pub areas: BTreeMap<String, BTreeMap<String, String>>,
    /// Event files relative to the scenario file; read unchanged.
    #[serde(default)]
    pub event_files: Vec<String>,
    #[serde(default)]
    pub events: Vec<EventRevision>,
    #[serde(default)]
    pub checks: Vec<Check>,
}
