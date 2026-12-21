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

use crate::feed::{text_or_number, Applied, FeedState, Fetch};
use crate::imgw::real_comment;
use crate::model::{EventRevision, IssuerStatus, Scope, Source};
use crate::polish_time::parse_local;
use chrono::{DateTime, Utc};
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
        scope: Scope::Voivodeship,
        counties: vec![],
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

/// Runs of whitespace as one space, so spacing alone never changes an id.
fn squash(text: &str) -> String {
    text.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// The feed has no id. A warning's number is given by its forecasting
/// office, so the pair (office, number) identifies it. Both are required: a
/// warning without its office would otherwise get a second identity.
///
/// Whether an office restarts its numbering (e.g. each year) is not
/// documented; a drought in force across such a restart would then share an
/// id with a new warning. Not guessed here: see docs/przetwarzanie-danych.md.
pub fn event_id(w: &HydroWarning) -> Result<String, String> {
    let numer = w.numer.as_deref().map(squash).filter(|n| !n.is_empty()).ok_or("warning without number")?;
    let biuro = w.biuro.as_deref().map(squash).filter(|b| !b.is_empty()).ok_or("warning without forecasting office")?;
    Ok(format!("H{numer}-{:08x}", fnv(&biuro) as u32))
}

/// IMGW writes 9999-12-31 for "until further notice"; that is the only way
/// to say so. A missing end is an incomplete response, never "until withdrawn".
fn end_time(text: Option<&str>) -> Result<Option<DateTime<Utc>>, String> {
    let text = text.ok_or("no data_do (end of validity)")?;
    let end = parse_local(text)?;
    // The day as IMGW writes it, in Polish time: in UTC it may be the 30th.
    Ok((!text.trim().starts_with("9999-12-31")).then_some(end))
}

pub fn to_revision(w: &HydroWarning) -> Result<EventRevision, String> {
    let event = event_id(w)?;
    let time = parse_local(&w.opublikowano)?;
    let valid_from = w.data_od.as_deref().map(parse_local).transpose()?;
    let valid_until = end_time(w.data_do.as_deref())?;
    if let (Some(f), Some(u)) = (valid_from, valid_until) {
        if u <= f {
            return Err("validity ends before it starts".into());
        }
    }
    // A voivodeship may be listed more than once (several basins): every
    // description and basin code is kept, sorted, so order makes no version.
    let mut notes: BTreeMap<String, BTreeSet<String>> = BTreeMap::new();
    let mut parts: BTreeMap<String, BTreeSet<String>> = BTreeMap::new();
    let mut areas = Vec::new();
    for r in &w.obszary {
        let name = squash(&r.wojewodztwo).to_lowercase();
        if name.is_empty() {
            return Err("area without voivodeship".into());
        }
        let entry = notes.entry(name.clone()).or_default();
        if let Some(o) = r.opis.as_deref().map(squash).filter(|o| !o.is_empty()) {
            entry.insert(o);
        }
        parts.entry(name.clone()).or_default().extend(r.kod_zlewni.iter().map(|c| squash(c)).filter(|c| !c.is_empty()));
        areas.push(name);
    }
    let area_parts: BTreeMap<String, Vec<String>> =
        parts.into_iter().filter(|(_, p)| !p.is_empty()).map(|(k, p)| (k, p.into_iter().collect())).collect();
    let area_notes: BTreeMap<String, String> = notes
        .into_iter()
        .filter_map(|(k, n)| {
            let text = if n.is_empty() {
                format!("zlewnie: {}", area_parts.get(&k)?.join(", "))
            } else {
                n.into_iter().collect::<Vec<_>>().join("; ")
            };
            Some((k, text))
        })
        .collect();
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
        issued_by: w.biuro.as_deref().map(squash),
        comment: real_comment(&w.komentarz),
        observed_at: None,
        area_notes,
        area_parts,
        measurement: None,
        url: None,
        exercise: false,
        end_assumed: false,
        date_only: false,
    })
}

/// Parses and checks a whole response. Any problem rejects the response.
pub fn parse_feed(body: &str) -> Result<Vec<EventRevision>, String> {
    let warnings: Vec<HydroWarning> = serde_json::from_str(body).map_err(|e| format!("invalid JSON: {e}"))?;
    let mut ids = BTreeSet::new();
    let mut out = Vec::new();
    for w in &warnings {
        let rev = to_revision(w).map_err(|e| format!("{}: {e}", w.numer.as_deref().unwrap_or("?")))?;
        if rev.text.is_empty() {
            return Err(format!("{}: empty text", rev.event));
        }
        if rev.areas.is_empty() {
            return Err(format!("{}: no areas", rev.event));
        }
        if !ids.insert(rev.event.clone()) {
            return Err(format!("{}: warning repeated in one response", rev.event));
        }
        out.push(rev);
    }
    Ok(out)
}

/// Records one check of the hydro feed made at `at`.
pub fn apply(state: &mut FeedState, at: DateTime<Utc>, fetch: Fetch) -> Applied {
    state.apply_source(SOURCE_ID, at, fetch, parse_feed)
}
