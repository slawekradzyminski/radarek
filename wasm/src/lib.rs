//! One call for the Worker's cron: the previous adapter state and the result
//! of one read of each due source in, the new state and the page's data file
//! out. The same Rust code as `read-sources`, without network access or a clock.
//!
//! ABI: the host writes UTF-8 JSON into memory from `alloc`, calls `run`, and
//! reads the result at the returned pointer: a little-endian u32 length, then
//! that many bytes of UTF-8 JSON. No wasm-bindgen glue is needed.

use chrono::{DateTime, Utc};
use radarek_importer::areas::Boundaries;
use radarek_importer::feed::{Applied, FeedState, Fetch};
use radarek_importer::live_view::view_keeping;
use radarek_importer::sources::{adapter, ADAPTERS};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

/// Codes and labels of the PRG counties, generated from the GeoJSON.
const INDEX: &str = include_str!("../powiaty-index.json");

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum FetchInput {
    Body(String),
    Failed(String),
}

#[derive(Deserialize)]
pub struct Input {
    #[serde(default)]
    pub state: Option<FeedState>,
    /// Source id → what this cycle read. A source left out is not checked.
    pub reads: BTreeMap<String, FetchInput>,
    pub at: DateTime<Utc>,
    /// The data file currently served; its earlier moments are kept as they were.
    #[serde(default)]
    pub previous_view: Option<serde_json::Value>,
}

#[derive(Serialize)]
pub struct Output {
    pub state: FeedState,
    pub view: serde_json::Value,
    /// Source id → result of its check.
    pub applied: BTreeMap<&'static str, Applied>,
}

#[derive(Serialize)]
struct Failure {
    error: String,
}

pub fn process(input: &str) -> Result<Output, String> {
    let mut input: Input = serde_json::from_str(input).map_err(|e| format!("input: {e}"))?;
    for id in input.reads.keys() {
        adapter(id)?;
    }
    let mut state = input.state.unwrap_or_default();
    let mut applied = BTreeMap::new();
    for a in &ADAPTERS {
        let fetch = match input.reads.remove(a.id) {
            None => continue,
            Some(FetchInput::Body(b)) => Fetch::Body(b),
            Some(FetchInput::Failed(e)) => Fetch::Failed(e),
        };
        applied.insert(a.id, (a.apply)(&mut state, input.at, fetch));
    }
    state.prune(input.at);
    let view = view_keeping(&state, Boundaries::from_index(INDEX)?, input.at, input.previous_view.as_ref())?;
    Ok(Output { state, view, applied })
}

/// Reserves `len` bytes for the host to write the input into.
#[no_mangle]
pub extern "C" fn alloc(len: usize) -> *mut u8 {
    let mut buf = Vec::<u8>::with_capacity(len);
    let ptr = buf.as_mut_ptr();
    std::mem::forget(buf);
    ptr
}

/// # Safety
/// `ptr` must come from `alloc(len)` (or from `run`, with its full length).
#[no_mangle]
pub unsafe extern "C" fn dealloc(ptr: *mut u8, len: usize) {
    drop(Vec::from_raw_parts(ptr, 0, len));
}

/// # Safety
/// `ptr` and `len` must describe UTF-8 the host wrote into memory from `alloc`.
#[no_mangle]
pub unsafe extern "C" fn run(ptr: *mut u8, len: usize) -> *mut u8 {
    let input = String::from_utf8_lossy(std::slice::from_raw_parts(ptr, len)).into_owned();
    let json = match process(&input) {
        Ok(out) => serde_json::to_string(&out),
        Err(error) => serde_json::to_string(&Failure { error }),
    }
    .unwrap_or_else(|e| format!("{{\"error\":\"serialize: {e}\"}}"));
    let mut bytes = (json.len() as u32).to_le_bytes().to_vec();
    bytes.extend_from_slice(json.as_bytes());
    let out = bytes.as_mut_ptr();
    std::mem::forget(bytes);
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn checks_only_the_sources_read_and_refuses_an_unknown_one() {
        let run = |reads: &str| process(&format!(r#"{{"reads": {reads}, "at": "2026-12-21T15:00:00Z"}}"#));
        let out = run(r#"{"imgw-meteo": {"body": "[]"}, "gios-air": {"failed": "http: HTTP 500"}}"#).unwrap();
        assert_eq!(out.applied.keys().copied().collect::<Vec<_>>(), ["gios-air", "imgw-meteo"]);
        assert_eq!(out.state.checks.len(), 2);
        assert_eq!(out.applied["gios-air"].rejected.as_deref(), Some("http: HTTP 500"));
        assert!(run(r#"{"imgw-metoe": {"body": "[]"}}"#).is_err());
    }
}
