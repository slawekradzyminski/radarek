//! Adapter for IMGW-PIB hydrological warnings
//! (`https://danepubliczne.imgw.pl/api/data/warningshydro`).
//!
//! Unlike the meteo feed, a hydro warning has no `id` and no county codes. It
//! names voivodeships and river basins (`kod_zlewni`), and a basin can cross
//! several counties. Without basin geometry Radarek does not guess counties:
//! a warning is assigned to the voivodeships it names, with the issuer's
//! basin description, and the page lists it apart from the county map.
//!
//! State, versions, disappearance and delayed copies are handled by
//! [`FeedState::apply_source`], exactly as for meteo.

use crate::imgw::{parse_local, real_comment, text_or_number, Fetch, FeedState, Applied};
use crate::model::{EventRevision, IssuerStatus, Source};
use chrono::{DateTime, Datelike, Utc};
use serde::Deserialize;
use std::collections::{BTreeMap, BTreeSet};

pub const SOURCE_ID: &str = "imgw-hydro";
pub const FEED_URL: &str = "https://danepubliczne.imgw.pl/api/data/warningshydro";

pub fn source() -> Source {
    Source {
        id: SOURCE_ID.into(),
        name: "IMGW-PIB · ostrzeżenia hydrologiczne".into(),
        publisher: "Instytut Meteorologii i Gospodarki Wodnej – PIB".into(),
        category: "hydro".into(),
        url: "https://hydro.imgw.pl/".into(),
        stale_after_minutes: 90,
    }
}

#[derive(Debug, Clone, Deserialize)]
pub struct Region {
    pub wojewodztwo: String,
    #[serde(default, deserialize_with = "text_or_number")]
    pub opis: Option<String>,
    #[serde(default)]
    pub kod_zlewni: Vec<String>,
}

/// One warning as the feed writes it. Unknown fields are ignored.
#[derive(Debug, Clone, Deserialize)]
pub struct HydroWarning {
    #[serde(default, deserialize_with = "text_or_number")]
    pub numer: Option<String>,
    #[serde(default, deserialize_with = "text_or_number")]
    pub biuro: Option<String>,
    #[serde(default, deserialize_with = "text_or_number")]
    pub zdarzenie: Option<String>,
    #[serde(default, rename = "stopień", alias = "stopien", deserialize_with = "text_or_number")]
    pub stopien: Option<String>,
    #[serde(default, deserialize_with = "text_or_number")]
    pub prawdopodobienstwo: Option<String>,
    #[serde(default, deserialize_with = "text_or_number")]
    pub data_od: Option<String>,
    #[serde(default, deserialize_with = "text_or_number")]
    pub data_do: Option<String>,
    pub opublikowano: String,
    pub przebieg: String,
    #[serde(default, deserialize_with = "text_or_number")]
    pub komentarz: Option<String>,
    pub obszary: Vec<Region>,
}

/// 64-bit FNV-1a, so the office name gives a short, stable part of the id.
fn fnv(text: &str) -> u64 {
    text.bytes().fold(0xcbf2_9ce4_8422_2325, |h, b| (h ^ b as u64).wrapping_mul(0x0100_0000_01b3))
}

/// The feed has no id. A warning's number is given by its forecasting
/// office, so the pair (office, number) identifies it.
pub fn event_id(w: &HydroWarning) -> Result<String, String> {
    let numer = w.numer.as_deref().map(str::trim).filter(|n| !n.is_empty()).ok_or("ostrzeżenie bez numeru")?;
    let biuro = w.biuro.as_deref().map(str::trim).unwrap_or_default();
    Ok(format!("H{numer}-{:08x}", fnv(biuro) as u32))
}

/// IMGW writes 9999-12-31 for "until further notice".
fn end_time(text: Option<&str>) -> Result<Option<DateTime<Utc>>, String> {
    match text.map(parse_local).transpose()? {
        Some(t) if t.year() >= 9999 => Ok(None),
        other => Ok(other),
    }
}

pub fn to_revision(w: &HydroWarning) -> Result<EventRevision, String> {
    let event = event_id(w)?;
    let time = parse_local(&w.opublikowano)?;
    let valid_from = w.data_od.as_deref().map(parse_local).transpose()?;
    let valid_until = end_time(w.data_do.as_deref())?;
    if let (Some(f), Some(u)) = (valid_from, valid_until) {
        if u <= f {
            return Err("koniec obowiązywania przed początkiem".into());
        }
    }
    let mut areas = Vec::new();
    let mut area_notes = BTreeMap::new();
    for r in &w.obszary {
        let name = r.wojewodztwo.trim().to_lowercase();
        if name.is_empty() {
            return Err("obszar bez województwa".into());
        }
        let mut basins = r.kod_zlewni.clone();
        basins.sort();
        let note = match (r.opis.as_deref().map(str::trim).filter(|o| !o.is_empty()), basins.is_empty()) {
            (Some(o), _) => o.to_string(),
            (None, false) => format!("zlewnie: {}", basins.join(", ")),
            (None, true) => String::new(),
        };
        if !note.is_empty() {
            area_notes.insert(name.clone(), note);
        }
        areas.push(name);
    }
    // Order carries no meaning (see the meteo adapter); it must not make a version.
    areas.sort();
    areas.dedup();
    Ok(EventRevision {
        source: SOURCE_ID.into(),
        event,
        revision: 1,
        time,
        status: IssuerStatus::Active,
        areas,
        text: w.przebieg.trim().into(),
        title: w.zdarzenie.clone(),
        level: w.stopien.clone(),
        valid_from,
        valid_until,
        probability: w.prawdopodobienstwo.clone(),
        issued_by: w.biuro.clone(),
        comment: real_comment(&w.komentarz),
        observed_at: None,
        area_notes,
    })
}

/// Parses and checks a whole response. Any problem rejects the response.
pub fn parse_feed(body: &str) -> Result<Vec<EventRevision>, String> {
    let warnings: Vec<HydroWarning> = serde_json::from_str(body).map_err(|e| format!("uszkodzony JSON: {e}"))?;
    let mut ids = BTreeSet::new();
    let mut out = Vec::new();
    for w in &warnings {
        let rev = to_revision(w).map_err(|e| format!("{}: {e}", w.numer.as_deref().unwrap_or("?")))?;
        if rev.text.is_empty() {
            return Err(format!("{}: pusty opis przebiegu", rev.event));
        }
        if rev.areas.is_empty() {
            return Err(format!("{}: brak obszarów", rev.event));
        }
        if !ids.insert(rev.event.clone()) {
            return Err(format!("{}: ostrzeżenie powtórzone w jednej odpowiedzi", rev.event));
        }
        out.push(rev);
    }
    Ok(out)
}

/// Records one check of the hydro feed made at `at`.
pub fn apply(state: &mut FeedState, at: DateTime<Utc>, fetch: Fetch) -> Applied {
    state.apply_source(SOURCE_ID, at, fetch, parse_feed)
}
