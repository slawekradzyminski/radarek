//! One call for the Worker's cron: the previous adapter state and the result
//! of one read of the IMGW feed in, the new state and the page's data file out.
//! The same Rust code as `imgw-meteo`, without network access or a clock.
//!
//! ABI: the host writes UTF-8 JSON into memory from `alloc`, calls `run`, and
//! reads the result at the returned pointer: a little-endian u32 length, then
//! that many bytes of UTF-8 JSON. No wasm-bindgen glue is needed.

use chrono::{DateTime, Utc};
use radarek_importer::areas::Boundaries;
use radarek_importer::imgw::{self, Applied, FeedState, Fetch};
use serde::{Deserialize, Serialize};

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
    pub fetch: FetchInput,
    /// The hydro feed read in the same cycle, when the host reads it.
    #[serde(default)]
    pub hydro: Option<FetchInput>,
    /// The GIOŚ list, in the cycles that read it (twice an hour).
    #[serde(default)]
    pub air: Option<FetchInput>,
    pub at: DateTime<Utc>,
    /// The data file currently served; its earlier moments are kept as they were.
    #[serde(default)]
    pub previous_view: Option<serde_json::Value>,
}

#[derive(Serialize)]
pub struct Output {
    pub state: FeedState,
    pub view: serde_json::Value,
    pub applied: Applied,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub applied_hydro: Option<Applied>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub applied_air: Option<Applied>,
}

#[derive(Serialize)]
struct Failure {
    error: String,
}

pub fn process(input: &str) -> Result<Output, String> {
    let input: Input = serde_json::from_str(input).map_err(|e| format!("input: {e}"))?;
    let mut state = input.state.unwrap_or_default();
    let to_fetch = |f: FetchInput| match f {
        FetchInput::Body(b) => Fetch::Body(b),
        FetchInput::Failed(e) => Fetch::Failed(e),
    };
    let applied = state.apply(input.at, to_fetch(input.fetch));
    let applied_hydro = input.hydro.map(|h| radarek_importer::imgw_hydro::apply(&mut state, input.at, to_fetch(h)));
    let applied_air = input.air.map(|a| radarek_importer::gios::apply(&mut state, input.at, to_fetch(a)));
    state.prune(input.at);
    let view = imgw::view_keeping(&state, Boundaries::from_index(INDEX)?, input.at, input.previous_view.as_ref())?;
    Ok(Output { state, view, applied, applied_hydro, applied_air })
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
