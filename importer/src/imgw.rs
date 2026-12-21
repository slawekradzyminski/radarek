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

use crate::areas::Boundaries;
use crate::model::{Check, EventRevision, IssuerStatus, Scenario, Source};
use crate::{build, from_parts, DemoData};
use chrono::{DateTime, Datelike, Duration, NaiveDate, NaiveDateTime, TimeZone, Utc, Weekday};
use serde::{Deserialize, Deserializer, Serialize};
use std::collections::{BTreeMap, BTreeSet};

pub const SOURCE_ID: &str = "imgw-meteo";
pub const FEED_URL: &str = "https://danepubliczne.imgw.pl/api/data/warningsmeteo";

/// A publication time this far after the moment of the check means a broken
/// clock on one side; such a response is rejected.
const MAX_CLOCK_SKEW_MINUTES: i64 = 15;

/// How long checks and finished warnings stay in the state.
pub const RETENTION_HOURS: i64 = 48;

pub fn source() -> Source {
    Source {
        id: SOURCE_ID.into(),
        name: "IMGW-PIB · ostrzeżenia meteorologiczne".into(),
        publisher: "Instytut Meteorologii i Gospodarki Wodnej – PIB".into(),
        category: "meteo".into(),
        url: "https://meteo.imgw.pl/".into(),
        stale_after_minutes: 90,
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

/// Strings, numbers or null; blank text counts as missing.
pub(crate) fn text_or_number<'de, D: Deserializer<'de>>(d: D) -> Result<Option<String>, D::Error> {
    let v = Option::<serde_json::Value>::deserialize(d)?;
    Ok(match v {
        Some(serde_json::Value::String(s)) if !s.trim().is_empty() => Some(s.trim().to_string()),
        Some(serde_json::Value::Number(n)) => Some(n.to_string()),
        _ => None,
    })
}

fn last_sunday(year: i32, month: u32) -> NaiveDate {
    let first_next = if month == 12 {
        NaiveDate::from_ymd_opt(year + 1, 1, 1)
    } else {
        NaiveDate::from_ymd_opt(year, month + 1, 1)
    }
    .expect("valid date");
    let mut d = first_next - Duration::days(1);
    while d.weekday() != Weekday::Sun {
        d -= Duration::days(1);
    }
    d
}

/// Summer time in Poland (EU rule): from the last Sunday of March to the last
/// Sunday of October, switching at 01:00 UTC.
fn summer_time(t: DateTime<Utc>) -> bool {
    let y = t.year();
    let at_one = |d: NaiveDate| Utc.from_utc_datetime(&d.and_hms_opt(1, 0, 0).expect("valid time"));
    at_one(last_sunday(y, 3)) <= t && t < at_one(last_sunday(y, 10))
}

/// Converts a Polish local time to UTC. In the repeated October hour the
/// earlier (summer time) reading is taken; a time skipped in March is an error.
pub fn warsaw_to_utc(local: NaiveDateTime) -> Result<DateTime<Utc>, String> {
    let summer = Utc.from_utc_datetime(&(local - Duration::hours(2)));
    let winter = Utc.from_utc_datetime(&(local - Duration::hours(1)));
    if summer_time(summer) {
        Ok(summer)
    } else if !summer_time(winter) {
        Ok(winter)
    } else {
        Err(format!("{local} nie istnieje w czasie polskim (zmiana czasu)"))
    }
}

pub fn parse_local(text: &str) -> Result<DateTime<Utc>, String> {
    let local = NaiveDateTime::parse_from_str(text.trim(), "%Y-%m-%d %H:%M:%S")
        .or_else(|_| NaiveDateTime::parse_from_str(text.trim(), "%Y-%m-%d %H:%M"))
        .map_err(|_| format!("nieczytelny czas „{text}”"))?;
    warsaw_to_utc(local)
}

fn is_county_code(code: &str) -> bool {
    code.len() == 4 && code.bytes().all(|b| b.is_ascii_digit())
}

/// Parses and checks a whole response. Any problem rejects the response.
pub fn parse_feed(body: &str) -> Result<Vec<Warning>, String> {
    let warnings: Vec<Warning> =
        serde_json::from_str(body).map_err(|e| format!("uszkodzony JSON: {e}"))?;
    let mut ids = BTreeSet::new();
    for w in &warnings {
        let id = w.id.trim();
        if id.is_empty() {
            return Err("ostrzeżenie bez id".into());
        }
        if !ids.insert(id.to_string()) {
            return Err(format!("{id}: id powtórzone w jednej odpowiedzi"));
        }
        if w.tresc.trim().is_empty() {
            return Err(format!("{id}: pusta treść"));
        }
        if w.teryt.is_empty() {
            return Err(format!("{id}: brak kodów TERYT"));
        }
        if let Some(bad) = w.teryt.iter().find(|c| !is_county_code(c)) {
            return Err(format!("{id}: „{bad}” nie jest kodem TERYT powiatu"));
        }
        to_revision(w, 1, IssuerStatus::Active).map_err(|e| format!("{id}: {e}"))?;
    }
    Ok(warnings)
}

/// IMGW writes "Brak." when there is no comment.
pub(crate) fn real_comment(c: &Option<String>) -> Option<String> {
    c.as_ref()
        .filter(|c| !matches!(c.trim_end_matches('.').to_lowercase().as_str(), "brak" | "-"))
        .cloned()
}

pub fn to_revision(w: &Warning, revision: u32, status: IssuerStatus) -> Result<EventRevision, String> {
    let time = parse_local(&w.opublikowano)?;
    let valid_from = w.obowiazuje_od.as_deref().map(parse_local).transpose()?;
    let valid_until = w.obowiazuje_do.as_deref().map(parse_local).transpose()?;
    if let (Some(f), Some(u)) = (valid_from, valid_until) {
        if u <= f {
            return Err("koniec obowiązywania przed początkiem".into());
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
    })
}

/// Everything the adapter knows, kept between runs.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct FeedState {
    pub checks: Vec<Check>,
    pub revisions: Vec<EventRevision>,
}

/// Result of one attempt to read the feed.
#[derive(Debug, Clone)]
pub enum Fetch {
    Body(String),
    /// HTTP error, timeout or network failure, as a short description.
    Failed(String),
}

#[derive(Debug, Default, PartialEq, Serialize)]
pub struct Applied {
    pub new: Vec<String>,
    pub updated: Vec<String>,
    pub unchanged: usize,
    pub withdrawn: Vec<String>,
    /// Why the response was not used, if it was not.
    pub rejected: Option<String>,
}

/// Same content apart from the adapter's revision number and status.
fn same_content(a: &EventRevision, b: &EventRevision) -> bool {
    let strip = |r: &EventRevision| EventRevision {
        revision: 0,
        status: IssuerStatus::Active,
        observed_at: None,
        ..r.clone()
    };
    strip(a) == strip(b)
}

impl FeedState {
    /// Last revision per warning of one source.
    fn latest(&self, source: &str) -> BTreeMap<&str, &EventRevision> {
        let mut out: BTreeMap<&str, &EventRevision> = BTreeMap::new();
        for r in self.revisions.iter().filter(|r| r.source == source) {
            if out.get(r.event.as_str()).is_none_or(|p| p.revision < r.revision) {
                out.insert(&r.event, r);
            }
        }
        out
    }

    /// Last revision per warning that came from the issuer (not a withdrawal).
    fn latest_published(&self, source: &str) -> BTreeMap<&str, &EventRevision> {
        let mut out: BTreeMap<&str, &EventRevision> = BTreeMap::new();
        for r in self.revisions.iter().filter(|r| r.source == source && r.status != IssuerStatus::Withdrawn) {
            if out.get(r.event.as_str()).is_none_or(|p| p.revision < r.revision) {
                out.insert(&r.event, r);
            }
        }
        out
    }

    fn fail(&mut self, source: &str, at: DateTime<Utc>, error: String) -> Applied {
        self.checks.push(Check { source: source.into(), at, ok: false, error: Some(error.clone()) });
        Applied { rejected: Some(error), ..Default::default() }
    }

    /// Drops checks older than the retention window (keeping the last
    /// successful one, which the page needs) and warnings that ended before it.
    pub fn prune(&mut self, at: DateTime<Utc>) {
        let cutoff = at - Duration::hours(RETENTION_HOURS);
        // The last successful check of each source, which the page needs.
        let sources: BTreeSet<String> = self.checks.iter().map(|c| c.source.clone()).collect();
        let last_ok: BTreeSet<usize> =
            sources.iter().filter_map(|src| self.checks.iter().rposition(|c| c.ok && &c.source == src)).collect();
        let mut i = 0;
        self.checks.retain(|c| {
            let keep = c.at >= cutoff || last_ok.contains(&i);
            i += 1;
            keep
        });
        let all: Vec<&str> = sources.iter().map(String::as_str).collect();
        let ended: BTreeSet<String> = all
            .iter()
            .flat_map(|src| self.latest(src))
            .filter(|(_, r)| {
                let closed = matches!(r.status, IssuerStatus::Withdrawn | IssuerStatus::Cancelled) && r.time < cutoff;
                closed || r.valid_until.is_some_and(|u| u < cutoff)
            })
            .map(|(id, _)| id.to_string())
            .collect();
        self.revisions.retain(|r| !ended.contains(&r.event));
    }

    /// Records one check made at `at`. Nothing but the check changes unless
    /// the whole response is valid and not older than what is already known.
    /// Records one check of the meteo feed made at `at`.
    pub fn apply(&mut self, at: DateTime<Utc>, fetch: Fetch) -> Applied {
        self.apply_source(SOURCE_ID, at, fetch, |body| {
            parse_feed(body)?
                .iter()
                .map(|w| to_revision(w, 1, IssuerStatus::Active))
                .collect()
        })
    }

    /// Records one check of `source`. `parse` turns a response into the
    /// warnings it lists (revision 1, active), or rejects the whole response.
    /// Versions, disappearance and delayed copies are handled the same way
    /// for every source, and only that source's warnings are touched.
    pub fn apply_source(
        &mut self,
        source: &str,
        at: DateTime<Utc>,
        fetch: Fetch,
        parse: impl FnOnce(&str) -> Result<Vec<EventRevision>, String>,
    ) -> Applied {
        if let Some(last) = self.checks.iter().rev().find(|c| c.source == source) {
            if at < last.at {
                return Applied {
                    rejected: Some(format!("czas sprawdzenia {at} wcześniejszy niż poprzedni {}", last.at)),
                    ..Default::default()
                };
            }
        }
        let body = match fetch {
            Fetch::Failed(e) => return self.fail(source, at, e),
            Fetch::Body(b) => b,
        };
        let listed_now = match parse(&body) {
            Ok(w) => w,
            Err(e) => return self.fail(source, at, e),
        };

        let latest = self.latest(source);
        let published = self.latest_published(source);
        let mut out = Applied::default();
        let mut add = Vec::new();
        let mut listed = BTreeSet::new();
        for parsed in listed_now {
            let rev = EventRevision { observed_at: Some(at), ..parsed };
            if rev.time > at + Duration::minutes(MAX_CLOCK_SKEW_MINUTES) {
                return self.fail(source, at, format!("{}: czas publikacji {} jest po czasie sprawdzenia", rev.event, rev.time));
            }
            listed.insert(rev.event.clone());
            match latest.get(rev.event.as_str()) {
                None => {
                    out.new.push(rev.event.clone());
                    add.push(rev);
                }
                Some(prev) if prev.status == IssuerStatus::Withdrawn => {
                    // Listed again after it disappeared. Compare with the last
                    // version the issuer published, not with the moment the
                    // disappearance was noticed: an older copy must not return.
                    let last = published[rev.event.as_str()];
                    if rev.time < last.time {
                        return self.fail(
                            source,
                            at,
                            format!(
                                "odpowiedź nieaktualna: {} opublikowane {}, a znana wersja {}",
                                rev.event, rev.time, last.time
                            ),
                        );
                    }
                    out.updated.push(rev.event.clone());
                    add.push(EventRevision { revision: prev.revision + 1, status: IssuerStatus::Updated, ..rev });
                }
                Some(prev) if same_content(prev, &rev) => out.unchanged += 1,
                Some(prev) if rev.time < prev.time => {
                    // A cached or delayed copy: using it would undo a newer version.
                    return self.fail(
                        source,
                        at,
                        format!(
                            "odpowiedź nieaktualna: {} opublikowane {}, a znana wersja {}",
                            rev.event, rev.time, prev.time
                        ),
                    );
                }
                Some(prev) => {
                    out.updated.push(rev.event.clone());
                    add.push(EventRevision { revision: prev.revision + 1, status: IssuerStatus::Updated, ..rev });
                }
            }
        }
        for (id, prev) in &latest {
            let open = !matches!(prev.status, IssuerStatus::Withdrawn | IssuerStatus::Cancelled);
            let before_end = prev.valid_until.is_none_or(|u| u > at);
            if open && before_end && !listed.contains(*id) {
                out.withdrawn.push(id.to_string());
                add.push(EventRevision {
                    revision: prev.revision + 1,
                    status: IssuerStatus::Withdrawn,
                    // When the disappearance was noticed; the issuer published nothing.
                    time: at,
                    observed_at: Some(at),
                    ..(*prev).clone()
                });
            }
        }
        self.revisions.extend(add);
        self.checks.push(Check { source: source.into(), at, ok: true, error: None });
        out
    }
}

/// How many recent checks become moments on the page's clock.
const CLOCK_LENGTH: usize = 4;

/// The page's clock: the most recent checks (at most one per minute).
pub fn view_scenario(state: &FeedState, at: DateTime<Utc>) -> Scenario {
    let mut clock: Vec<DateTime<Utc>> = Vec::new();
    for c in state.checks.iter().rev() {
        if clock.last().is_none_or(|l| *l - c.at >= Duration::minutes(1)) {
            clock.push(c.at);
        }
        if clock.len() == CLOCK_LENGTH {
            break;
        }
    }
    clock.reverse();
    if clock.is_empty() {
        clock.push(at);
    }
    Scenario {
        label: "IMGW-PIB · ostrzeżenia meteorologiczne (dane przetworzone)".into(),
        boundaries: String::new(),
        default_time: *clock.last().expect("non-empty"),
        clock,
        // Hydro joins once its first check is recorded, with its own status.
        sources: std::iter::once(source())
            .chain(state.checks.iter().any(|c| c.source == crate::imgw_hydro::SOURCE_ID).then(crate::imgw_hydro::source))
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

/// One GET with a time limit. Any status other than 200 is a failure.
#[cfg(feature = "net")]
pub fn fetch(url: &str, timeout_secs: u64) -> Fetch {
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .timeout_global(Some(std::time::Duration::from_secs(timeout_secs)))
        .user_agent(concat!("radarek-importer/", env!("CARGO_PKG_VERSION")))
        .build()
        .into();
    match agent.get(url).call() {
        // Only a full 200 answer is the list; 204, 206 and the like are not.
        Ok(resp) if resp.status() != 200 => Fetch::Failed(format!("HTTP {}", resp.status().as_u16())),
        Ok(mut resp) => match resp.body_mut().read_to_string() {
            Ok(body) => Fetch::Body(body),
            Err(e) => Fetch::Failed(format!("odczyt odpowiedzi: {e}")),
        },
        Err(ureq::Error::StatusCode(code)) => Fetch::Failed(format!("HTTP {code}")),
        Err(ureq::Error::Timeout(_)) => Fetch::Failed(format!("brak odpowiedzi w {timeout_secs} s")),
        Err(e) => Fetch::Failed(format!("błąd połączenia: {e}")),
    }
}
