//! Adapter for GIOŚ notices about exceeded air quality levels
//! (`https://api.gios.gov.pl/pjp-api/v1/rest/levels/getWarnings`).
//!
//! A notice is not a warning about the future. It says that one station
//! measured more than the information or alert level, usually as a mean of the
//! previous day, published the next morning. GIOŚ gives it no end and keeps
//! weeks of old notices in the list, all with `active: true`. Radarek therefore
//! sets its own display time (see [`shown_until`]) and the page says so.
//!
//! The station's county comes from an index built from the GIOŚ station list
//! (`scripts/gios/stations.py`). The page marks the station, never the county.
//!
//! State, versions, disappearance and delayed copies are handled by
//! [`FeedState::apply_source`], exactly as for IMGW.

use crate::feed::{text_or_number, Applied, FeedState, Fetch};
use crate::model::{EventRevision, IssuerStatus, Measurement, Source};
use chrono::{DateTime, Duration, Utc};
use serde::Deserialize;
use std::collections::{BTreeMap, BTreeSet};
use std::sync::OnceLock;

pub const SOURCE_ID: &str = "gios-air";
pub const FEED_URL: &str = "https://api.gios.gov.pl/pjp-api/v1/rest/levels/getWarnings";

/// Daily notices come out about 6:00. This keeps one on the page until the
/// next day's have been read.
const SHOWN_AFTER_PUBLICATION_HOURS: i64 = 25;
/// A notice published long after the measurement is not news.
const SHOWN_AFTER_MEASUREMENT_HOURS: i64 = 48;

pub fn source() -> Source {
    Source {
        id: SOURCE_ID.into(),
        name: "GIOŚ · jakość powietrza".into(),
        publisher: "Główny Inspektorat Ochrony Środowiska".into(),
        category: "air".into(),
        url: "https://powietrze.gios.gov.pl/pjp/warnings".into(),
        // Read twice an hour at most (GIOŚ terms), so this is two missed reads.
        stale_after_minutes: 90,
    }
}

#[derive(Debug, Deserialize)]
struct Station {
    id: i64,
    name: String,
    teryt: String,
    lat: f64,
    lon: f64,
}

fn station(id: i64) -> Option<&'static Station> {
    static INDEX: OnceLock<BTreeMap<i64, Station>> = OnceLock::new();
    INDEX
        .get_or_init(|| {
            let list: Vec<Station> =
                serde_json::from_str(include_str!("../data/gios-stations.json")).expect("valid station index");
            list.into_iter().map(|s| (s.id, s)).collect()
        })
        .get(&id)
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Param {
    param_code: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Kind {
    sd_value: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Standard {
    standard_type: String,
    #[serde(default, deserialize_with = "text_or_number")]
    comments: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Sensor {
    station_id: i64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Reason {
    alarm_exc_reason_type: String,
}

/// One notice as the API writes it. Unknown fields are ignored.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Notice {
    id: i64,
    param: Param,
    alarm_exc_type: Kind,
    standard: Standard,
    sensor: Sensor,
    /// Start of the measured period, ms since the epoch.
    timestamp_value: i64,
    /// Length of the measured period in hours.
    duration: Option<u32>,
    /// µg/m³
    max_concentration: Option<f64>,
    /// Publication, ms since the epoch.
    timestamp_created: i64,
    active: bool,
    #[serde(default, deserialize_with = "text_or_number")]
    area_info: Option<String>,
    #[serde(default, deserialize_with = "text_or_number")]
    expected_changes: Option<String>,
    #[serde(default, deserialize_with = "text_or_number")]
    recommended_precaution: Option<String>,
    #[serde(default, deserialize_with = "text_or_number")]
    population_groups: Option<String>,
    #[serde(default, deserialize_with = "text_or_number")]
    restrictions_info: Option<String>,
    #[serde(default, deserialize_with = "text_or_number")]
    additional_info: Option<String>,
    #[serde(default)]
    reasons: Option<Vec<Reason>>,
}

fn time(ms: i64) -> Result<DateTime<Utc>, String> {
    DateTime::from_timestamp_millis(ms).ok_or(format!("time out of range: {ms}"))
}

/// Radarek's rule, not the issuer's: a notice is shown for 25 hours after its
/// publication, but no longer than 48 hours after the measured period.
fn shown_until(published: DateTime<Utc>, measured_to: DateTime<Utc>) -> DateTime<Utc> {
    (published + Duration::hours(SHOWN_AFTER_PUBLICATION_HOURS))
        .min(measured_to + Duration::hours(SHOWN_AFTER_MEASUREMENT_HOURS))
}

/// The issuer's texts, each under a short label, in a fixed order.
fn text(n: &Notice) -> String {
    let reasons = n
        .reasons
        .iter()
        .flatten()
        .map(|r| r.alarm_exc_reason_type.trim())
        .filter(|r| !r.is_empty())
        .collect::<BTreeSet<_>>()
        .into_iter()
        .collect::<Vec<_>>()
        .join("; ");
    let parts = [
        ("Obszar", n.area_info.as_deref()),
        ("Prognoza", n.expected_changes.as_deref()),
        ("Zalecenia", n.recommended_precaution.as_deref()),
        ("Grupy wrażliwe", n.population_groups.as_deref()),
        ("Ograniczenia", n.restrictions_info.as_deref()),
        ("Informacje dodatkowe", n.additional_info.as_deref()),
        ("Przyczyny", Some(reasons.as_str())),
    ];
    let out: Vec<String> = parts
        .into_iter()
        .filter_map(|(label, t)| Some((label, t?.replace('\t', " "))))
        .filter(|(_, t)| !t.trim().is_empty())
        .map(|(label, t)| format!("{label}: {}", t.trim()))
        .collect();
    if out.is_empty() {
        "GIOŚ nie podał opisu.".into()
    } else {
        out.join("\n\n")
    }
}

/// `Ok(None)`: switched off by the issuer, or past its display time.
fn to_revision(n: &Notice, at: DateTime<Utc>) -> Result<Option<EventRevision>, String> {
    let published = time(n.timestamp_created)?;
    let from = time(n.timestamp_value)?;
    let measured_to = from + Duration::hours(n.duration.unwrap_or(0).into());
    let until = shown_until(published, measured_to);
    if !n.active || until <= at {
        return Ok(None);
    }
    let pollutant = n.param.param_code.trim();
    let threshold = n.standard.standard_type.trim();
    let kind = n.alarm_exc_type.sd_value.trim();
    if pollutant.is_empty() || threshold.is_empty() || kind.is_empty() {
        return Err("no pollutant, level or kind".into());
    }
    let title = if kind == "Przekroczenie" {
        format!("{pollutant}: przekroczony {}", threshold.to_lowercase())
    } else {
        // Another kind of notice (e.g. a risk): the issuer's own words.
        format!("{pollutant}: {kind} ({threshold})")
    };
    let known = station(n.sensor.station_id);
    Ok(Some(EventRevision {
        source: SOURCE_ID.into(),
        event: n.id.to_string(),
        revision: 1,
        time: published,
        status: IssuerStatus::Active,
        // A station missing from the index stays unassigned, never guessed.
        areas: vec![known.map_or_else(|| format!("stacja GIOŚ {}", n.sensor.station_id), |s| s.teryt.clone())],
        text: text(n),
        title: Some(title),
        level: None,
        valid_from: Some(from),
        valid_until: Some(until),
        probability: None,
        issued_by: None,
        comment: None,
        observed_at: None,
        area_notes: BTreeMap::new(),
        area_parts: BTreeMap::new(),
        measurement: Some(Measurement {
            station_id: n.sensor.station_id,
            station: known.map(|s| s.name.clone()),
            lat: known.map(|s| s.lat),
            lon: known.map(|s| s.lon),
            pollutant: pollutant.into(),
            value: n.max_concentration,
            threshold: threshold.into(),
            definition: n.standard.comments.clone(),
            from,
            hours: n.duration,
        }),
    }))
}

/// Parses a whole response and keeps the notices still shown at `at`. Any
/// problem rejects the response.
pub fn parse_feed(body: &str, at: DateTime<Utc>) -> Result<Vec<EventRevision>, String> {
    let notices: Vec<Notice> = serde_json::from_str(body).map_err(|e| format!("invalid JSON: {e}"))?;
    let mut ids = BTreeSet::new();
    let mut out = Vec::new();
    for n in &notices {
        if !ids.insert(n.id) {
            return Err(format!("{}: notice repeated in one response", n.id));
        }
        out.extend(to_revision(n, at).map_err(|e| format!("{}: {e}", n.id))?);
    }
    Ok(out)
}

/// Records one check of the GIOŚ list made at `at`.
pub fn apply(state: &mut FeedState, at: DateTime<Utc>, fetch: Fetch) -> Applied {
    state.apply_source(SOURCE_ID, at, fetch, |body| parse_feed(body, at))
}
