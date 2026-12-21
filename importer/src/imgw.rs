//! Adapter for IMGW-PIB meteorological warnings
//! (`https://danepubliczne.imgw.pl/api/data/warningsmeteo`), and the state,
//! versioning and page file shared with the hydrological adapter
//! ([`crate::imgw_hydro`]).
//!
//! The feed lists the warnings in force with an `id`, TERYT county codes and
//! Polish local times, but no revision number. The adapter keeps its own state:
//! every check and every distinct version of each warning. A new revision is
//! recorded only when the content changes. A response that fails, does not
//! parse, or goes back in time is recorded as a failed check and changes
//! nothing else, so the last valid view stays.

use crate::feed::text_or_number;
use crate::model::{EventRevision, IssuerStatus, Source};
use chrono::{DateTime, Utc};
use serde::Deserialize;
use std::collections::{BTreeMap, BTreeSet};

// The shared pieces keep their old paths (`imgw::FeedState`, `imgw::view`, …).
#[cfg(feature = "net")]
pub use crate::feed::fetch;
pub use crate::feed::{
    Applied, FeedState, Fetch, CLOCK_WENT_BACK, FUTURE_PUBLICATION, HTTP, INVALID_RESPONSE, NETWORK, RETENTION_HOURS,
    STALE_RESPONSE, TIMEOUT,
};
pub use crate::live_view::{view, view_keeping, view_scenario};
pub use crate::polish_time::{parse_local, warsaw_to_utc};

pub const SOURCE_ID: &str = "imgw-meteo";
pub const FEED_URL: &str = "https://danepubliczne.imgw.pl/api/data/warningsmeteo";

pub fn source() -> Source {
    Source {
        id: SOURCE_ID.into(),
        name: "IMGW-PIB · ostrzeżenia meteorologiczne".into(),
        publisher: "Instytut Meteorologii i Gospodarki Wodnej – PIB".into(),
        category: "meteo".into(),
        url: "https://meteo.imgw.pl/".into(),
        stale_after_minutes: 90,
        counties: vec![],
    }
}

/// One warning as the feed writes it. Unknown fields are ignored, so an
/// added field does not stop the import; missing required fields do.
#[derive(Debug, Clone, Deserialize)]
pub struct Warning {
    pub id: String,
    #[serde(default, deserialize_with = "text_or_number")]
    pub nazwa_zdarzenia: Option<String>,
    #[serde(default, deserialize_with = "text_or_number")]
    pub stopien: Option<String>,
    #[serde(default, deserialize_with = "text_or_number")]
    pub prawdopodobienstwo: Option<String>,
    #[serde(default, deserialize_with = "text_or_number")]
    pub obowiazuje_od: Option<String>,
    #[serde(default, deserialize_with = "text_or_number")]
    pub obowiazuje_do: Option<String>,
    pub opublikowano: String,
    pub tresc: String,
    #[serde(default, deserialize_with = "text_or_number")]
    pub komentarz: Option<String>,
    #[serde(default, deserialize_with = "text_or_number")]
    pub biuro: Option<String>,
    pub teryt: Vec<String>,
}

fn is_county_code(code: &str) -> bool {
    code.len() == 4 && code.bytes().all(|b| b.is_ascii_digit())
}

/// Parses and checks a whole response. Any problem rejects the response.
pub fn parse_feed(body: &str) -> Result<Vec<Warning>, String> {
    let warnings: Vec<Warning> = serde_json::from_str(body).map_err(|e| format!("invalid JSON: {e}"))?;
    let mut ids = BTreeSet::new();
    for w in &warnings {
        let id = w.id.trim();
        if id.is_empty() {
            return Err("warning without id".into());
        }
        if !ids.insert(id.to_string()) {
            return Err(format!("{id}: id repeated in one response"));
        }
        if w.tresc.trim().is_empty() {
            return Err(format!("{id}: empty text"));
        }
        if w.teryt.is_empty() {
            return Err(format!("{id}: no TERYT codes"));
        }
        if let Some(bad) = w.teryt.iter().find(|c| !is_county_code(c)) {
            return Err(format!("{id}: {bad:?} is not a county TERYT code"));
        }
        to_revision(w, 1, IssuerStatus::Active).map_err(|e| format!("{id}: {e}"))?;
    }
    Ok(warnings)
}

/// IMGW writes "Brak." when there is no comment.
pub(crate) fn real_comment(c: &Option<String>) -> Option<String> {
    c.as_ref().filter(|c| !matches!(c.trim_end_matches('.').to_lowercase().as_str(), "brak" | "-")).cloned()
}

pub fn to_revision(w: &Warning, revision: u32, status: IssuerStatus) -> Result<EventRevision, String> {
    let time = parse_local(&w.opublikowano)?;
    let valid_from = w.obowiazuje_od.as_deref().map(parse_local).transpose()?;
    let valid_until = w.obowiazuje_do.as_deref().map(parse_local).transpose()?;
    if let (Some(f), Some(u)) = (valid_from, valid_until) {
        if u <= f {
            return Err("validity ends before it starts".into());
        }
    }
    // IMGW lists the same codes in a different order from one response to the
    // next; the order carries no meaning, so it must not create a revision.
    let mut areas: Vec<String> = w.teryt.clone();
    areas.sort();
    areas.dedup();
    Ok(EventRevision {
        source: SOURCE_ID.into(),
        event: w.id.trim().into(),
        revision,
        time,
        status,
        areas,
        text: w.tresc.trim().into(),
        title: w.nazwa_zdarzenia.clone(),
        level: w.stopien.clone(),
        valid_from,
        valid_until,
        probability: w.prawdopodobienstwo.clone(),
        issued_by: w.biuro.clone(),
        comment: real_comment(&w.komentarz),
        observed_at: None,
        area_notes: BTreeMap::new(),
        area_parts: BTreeMap::new(),
        measurement: None,
    })
}

impl FeedState {
    /// Records one check of the meteo feed made at `at`. Nothing but the check
    /// changes unless the whole response is valid and not older than what is
    /// already known.
    pub fn apply(&mut self, at: DateTime<Utc>, fetch: Fetch) -> Applied {
        self.apply_source(SOURCE_ID, at, fetch, |body| {
            parse_feed(body)?.iter().map(|w| to_revision(w, 1, IssuerStatus::Active)).collect()
        })
    }
}
