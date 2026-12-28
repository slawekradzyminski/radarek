//! What every live feed shares: the stored state (checks and versions of
//! each warning, per source), applying one check to it, retention, the
//! error codes of a failed check and the HTTP read.
//!
//! A source adapter only parses its response into revisions; versions,
//! disappearance, delayed copies and retention are decided here, the same way
//! for every source.

use crate::model::{Check, EventRevision, IssuerStatus, Measurement};
use chrono::{DateTime, Duration, Utc};
use serde::{Deserialize, Deserializer, Serialize};
use std::collections::{BTreeMap, BTreeSet};

/// A publication time this far after the moment of the check means a broken
/// clock on one side; such a response is rejected.
const MAX_CLOCK_SKEW_MINUTES: i64 = 15;

/// How long checks and finished warnings stay in the state.
pub const RETENTION_HOURS: i64 = 48;

/// Strings, numbers or null; blank text counts as missing. Any other type
/// (an array, an object, a boolean) is an error, never a silent "missing".
pub(crate) fn text_or_number<'de, D: Deserializer<'de>>(d: D) -> Result<Option<String>, D::Error> {
    use serde::de::Error;
    let v = Option::<serde_json::Value>::deserialize(d)?;
    match v {
        None | Some(serde_json::Value::Null) => Ok(None),
        Some(serde_json::Value::String(s)) => Ok(Some(s.trim().to_string()).filter(|s| !s.is_empty())),
        Some(serde_json::Value::Number(n)) => Ok(Some(n.to_string())),
        Some(other) => Err(D::Error::custom(format!("expected text or a number, got {other}"))),
    }
}

/// Everything the adapters know, kept between runs.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct FeedState {
    pub checks: Vec<Check>,
    pub revisions: Vec<EventRevision>,
}

// Error codes. A failed check records "<code>: <English detail>". The code is
// stable and the page turns it into its own Polish text; the detail is for
// logs and the operator. Hosts (the Worker) use the same codes.
/// Non-200 answer: "http: HTTP 500".
pub const HTTP: &str = "http";
/// No answer in time.
pub const TIMEOUT: &str = "timeout";
/// Connection or body read failed.
pub const NETWORK: &str = "network";
/// The body is not a valid list of warnings.
pub const INVALID_RESPONSE: &str = "invalid_response";
/// The response is older than a version already recorded.
pub const STALE_RESPONSE: &str = "stale_response";
/// A publication time later than the check, beyond the allowed skew.
pub const FUTURE_PUBLICATION: &str = "future_publication";
/// The check is older than one already recorded.
pub const CLOCK_WENT_BACK: &str = "clock_went_back";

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
    /// Entries the adapter left out on purpose, for the logs.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub skipped: Vec<String>,
    /// Why the response was not used, if it was not.
    pub rejected: Option<String>,
}

/// The next version of a known warning. An adapter lists it as active, or as
/// cancelled when the issuer says so (RCB).
fn next_version(prev: &EventRevision, rev: EventRevision) -> EventRevision {
    let status = if rev.status == IssuerStatus::Cancelled { rev.status } else { IssuerStatus::Updated };
    EventRevision { revision: prev.revision + 1, status, ..rev }
}

/// Same content apart from the adapter's revision number and status.
pub(crate) fn same_content(a: &EventRevision, b: &EventRevision) -> bool {
    let strip = |r: &EventRevision| EventRevision {
        revision: 0,
        // Only a cancellation is part of the content.
        status: if r.status == IssuerStatus::Cancelled { r.status } else { IssuerStatus::Active },
        observed_at: None,
        // The end of a measurement is our display rule, not the issuer's text.
        valid_until: r.valid_until.filter(|_| r.measurement.is_none()),
        // Name, place and county of a station come from our index: a refreshed
        // index is not a new version. The station's number is compared.
        areas: if r.measurement.is_some() { vec![] } else { r.areas.clone() },
        measurement: r.measurement.clone().map(|m| Measurement { station: None, lat: None, lon: None, ..m }),
        ..r.clone()
    };
    strip(a) == strip(b)
}

/// One warning in the state.
#[derive(Clone, Copy)]
struct Known<'a> {
    /// Its newest revision, a withdrawal included.
    last: &'a EventRevision,
    /// Its newest revision published by the issuer (not a withdrawal). The
    /// first revision is always the issuer's, so there is always one.
    published: &'a EventRevision,
}

impl FeedState {
    /// What is known of each warning of one source, by event id.
    fn known(&self, source: &str) -> BTreeMap<&str, Known<'_>> {
        let mut out: BTreeMap<&str, Known<'_>> = BTreeMap::new();
        for r in self.revisions.iter().filter(|r| r.source == source) {
            let k = out.entry(&r.event).or_insert(Known { last: r, published: r });
            if k.last.revision < r.revision {
                k.last = r;
            }
            if r.status != IssuerStatus::Withdrawn
                && (k.published.status == IssuerStatus::Withdrawn || k.published.revision < r.revision)
            {
                k.published = r;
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
        // Keyed like the store, by (source, event): two sources may use the same id.
        let ended: BTreeSet<(String, String)> = all
            .iter()
            .flat_map(|src| self.known(src).into_iter().map(|(id, k)| (id, k.last)))
            .filter(|(_, r)| {
                let closed = matches!(r.status, IssuerStatus::Withdrawn | IssuerStatus::Cancelled) && r.time < cutoff;
                closed || r.valid_until.is_some_and(|u| u < cutoff)
            })
            .map(|(_, r)| (r.source.clone(), r.event.clone()))
            .collect();
        self.revisions.retain(|r| !ended.contains(&(r.source.clone(), r.event.clone())));
    }

    /// State written before `area_parts` existed (phase 4.0) has none. When
    /// the issuer lists a warning whose content is otherwise the same, that is
    /// the same version, not a change of basins. Returns the ids of such
    /// warnings; their parts are stored only once the whole response is accepted.
    fn missing_parts(known: &BTreeMap<&str, Known<'_>>, listed: &[EventRevision]) -> BTreeSet<String> {
        listed
            .iter()
            .filter(|rev| {
                known.get(rev.event.as_str()).is_some_and(|k| {
                    !rev.area_parts.is_empty()
                        && k.last.area_parts.is_empty()
                        && k.last.status != IssuerStatus::Withdrawn
                        && same_content(k.last, &EventRevision { area_parts: BTreeMap::new(), ..(*rev).clone() })
                })
            })
            .map(|rev| rev.event.clone())
            .collect()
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
        // Older than any recorded check, of any source: a late cycle must not
        // record a moment before one the page has already shown.
        if let Some(last) = self.checks.iter().max_by_key(|c| c.at) {
            if at < last.at {
                return Applied {
                    rejected: Some(format!(
                        "{CLOCK_WENT_BACK}: check at {at} is before the previous one at {}",
                        last.at
                    )),
                    ..Default::default()
                };
            }
        }
        let body = match fetch {
            Fetch::Failed(e) => return self.fail(source, at, e),
            Fetch::Body(b) => b,
        };
        let checked = parse(&body).and_then(|list| {
            list.iter().try_for_each(crate::store::validate_revision)?;
            Ok(list)
        });
        let listed_now = match checked {
            Ok(w) => w,
            Err(e) => return self.fail(source, at, format!("{INVALID_RESPONSE}: {e}")),
        };

        let known = self.known(source);
        let missing_parts = Self::missing_parts(&known, &listed_now);
        // (event, revision) → parts to fill in, applied with the accepted response.
        let mut fill = BTreeMap::new();
        let latest: BTreeMap<&str, &EventRevision> = known.iter().map(|(id, k)| (*id, k.last)).collect();
        let mut out = Applied::default();
        let mut add = Vec::new();
        let mut listed = BTreeSet::new();
        for parsed in listed_now {
            let rev = EventRevision { observed_at: Some(at), ..parsed };
            if rev.time > at + Duration::minutes(MAX_CLOCK_SKEW_MINUTES) {
                return self.fail(
                    source,
                    at,
                    format!("{FUTURE_PUBLICATION}: {} published at {}, after the check", rev.event, rev.time),
                );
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
                    let last = known[rev.event.as_str()].published;
                    if rev.time < last.time {
                        return self.fail(
                            source,
                            at,
                            format!(
                                "{STALE_RESPONSE}: {} published at {}, but a version from {} is known",
                                rev.event, rev.time, last.time
                            ),
                        );
                    }
                    out.updated.push(rev.event.clone());
                    add.push(next_version(prev, rev));
                }
                Some(prev) if missing_parts.contains(&rev.event) => {
                    out.unchanged += 1;
                    fill.insert((rev.event, prev.revision), rev.area_parts);
                }
                Some(prev) if same_content(prev, &rev) => out.unchanged += 1,
                Some(prev) if rev.time < prev.time => {
                    // A cached or delayed copy: using it would undo a newer version.
                    return self.fail(
                        source,
                        at,
                        format!(
                            "{STALE_RESPONSE}: {} published at {}, but a version from {} is known",
                            rev.event, rev.time, prev.time
                        ),
                    );
                }
                Some(prev) => {
                    out.updated.push(rev.event.clone());
                    add.push(next_version(prev, rev));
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
        for r in self.revisions.iter_mut().filter(|r| r.source == source) {
            if let Some(parts) = fill.remove(&(r.event.clone(), r.revision)) {
                r.area_parts = parts;
            }
        }
        self.revisions.extend(add);
        self.checks.push(Check { source: source.into(), at, ok: true, error: None });
        out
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
        Ok(resp) if resp.status() != 200 => Fetch::Failed(format!("{HTTP}: HTTP {}", resp.status().as_u16())),
        Ok(mut resp) => match resp.body_mut().read_to_string() {
            Ok(body) => Fetch::Body(body),
            Err(e) => Fetch::Failed(format!("{NETWORK}: reading the body: {e}")),
        },
        Err(ureq::Error::StatusCode(code)) => Fetch::Failed(format!("{HTTP}: HTTP {code}")),
        Err(ureq::Error::Timeout(_)) => Fetch::Failed(format!("{TIMEOUT}: no answer within {timeout_secs} s")),
        Err(e) => Fetch::Failed(format!("{NETWORK}: {e}")),
    }
}
