//! Reads the connected sources once (or saved responses), updates the adapter
//! state and writes a data file for the local page: the Worker's cycle from the
//! command line.

use chrono::{DateTime, Utc};
use radarek_importer::areas::Boundaries;
use radarek_importer::feed::{self, FeedState, Fetch};
use radarek_importer::live_view::view_keeping;
use radarek_importer::sources::{adapter, ADAPTERS};
use radarek_importer::{rcb, write_atomic};
use std::collections::BTreeMap;
use std::path::PathBuf;
use std::process::ExitCode;

const USAGE: &str = "read-sources --state FILE --boundaries FILE --out FILE READ... [--at TIME]

  --state FILE       adapter state (created if missing; a broken file stops the run)
  --boundaries FILE  county GeoJSON (web/public/geo/powiaty.geojson)
  --out FILE         data file for the page
  --at TIME          time of the check (RFC 3339); default now

READ, at least one; ID is imgw-meteo, imgw-hydro, gios-air or rcb-alert:
  --fetch ID         read the live feed once (gios-air: at most twice an hour)
  --file ID=FILE     use a saved response instead of the network (the only way
                     for rcb-alert: node web/scripts/rcb-read.mjs FILE)
  --fail ID=TEXT     record a failed check, e.g. \"imgw-meteo=http: HTTP 500\"";

const FETCH_TIMEOUT_S: u64 = 20;

/// Where one source's response comes from.
enum Read {
    Live,
    File(PathBuf),
    Fail(String),
}

fn main() -> ExitCode {
    match run() {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => {
            eprintln!("read-sources: {e}");
            ExitCode::FAILURE
        }
    }
}

fn run() -> Result<(), String> {
    let (mut state_path, mut boundaries, mut out, mut at) = (None, None, None, None);
    let mut reads: BTreeMap<&'static str, Read> = BTreeMap::new();
    let mut args = std::env::args().skip(1);
    while let Some(a) = args.next() {
        if a == "-h" || a == "--help" {
            println!("{USAGE}");
            return Ok(());
        }
        let value = args.next().ok_or(format!("{a} needs a value"))?;
        let pair = || value.split_once('=').ok_or(format!("{a} needs ID=VALUE, got {value:?}"));
        match a.as_str() {
            "--state" => state_path = Some(PathBuf::from(value)),
            "--boundaries" => boundaries = Some(PathBuf::from(value)),
            "--out" => out = Some(PathBuf::from(value)),
            "--at" => at = Some(value.parse::<DateTime<Utc>>().map_err(|e| format!("--at {value}: {e}"))?),
            "--fetch" if value == rcb::SOURCE_ID => {
                return Err("rcb-alert is many pages: save them with web/scripts/rcb-read.mjs, then --file".into());
            }
            "--fetch" => {
                reads.insert(adapter(&value)?.id, Read::Live);
            }
            "--file" => {
                let (id, file) = pair()?;
                reads.insert(adapter(id)?.id, Read::File(file.into()));
            }
            "--fail" => {
                let (id, error) = pair()?;
                reads.insert(adapter(id)?.id, Read::Fail(error.into()));
            }
            other => return Err(format!("unknown argument {other}\n\n{USAGE}")),
        }
    }
    let (Some(state_path), Some(boundaries), Some(out)) = (state_path, boundaries, out) else {
        return Err(USAGE.into());
    };
    if reads.is_empty() {
        return Err(USAGE.into());
    }
    let geo = std::fs::read_to_string(&boundaries).map_err(|e| format!("{}: {e}", boundaries.display()))?;
    let boundaries = Boundaries::from_geojson(&geo)?;

    let mut state: FeedState = match std::fs::read_to_string(&state_path) {
        Ok(text) => serde_json::from_str(&text).map_err(|e| format!("{}: {e}", state_path.display()))?,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => FeedState::default(),
        Err(e) => return Err(format!("{}: {e}", state_path.display())),
    };

    let at = at.unwrap_or_else(Utc::now);
    for a in &ADAPTERS {
        let fetch = match reads.remove(a.id) {
            None => continue,
            Some(Read::Live) => feed::fetch(a.url, FETCH_TIMEOUT_S),
            Some(Read::File(p)) => {
                Fetch::Body(std::fs::read_to_string(&p).map_err(|e| format!("{}: {e}", p.display()))?)
            }
            Some(Read::Fail(e)) => Fetch::Failed(e),
        };
        let r = (a.apply)(&mut state, at, fetch);
        match &r.rejected {
            Some(why) => eprintln!("{}: response rejected, previous data unchanged: {why}", a.id),
            None => eprintln!(
                "{}: new {}, updated {}, unchanged {}, withdrawn {}",
                a.id,
                r.new.len(),
                r.updated.len(),
                r.unchanged,
                r.withdrawn.len()
            ),
        }
    }
    state.prune(at);
    write_atomic(&state_path, &state)?;

    // Earlier moments keep what the previous data file showed for them.
    let previous: Option<serde_json::Value> =
        std::fs::read_to_string(&out).ok().and_then(|t| serde_json::from_str(&t).ok());
    let data = view_keeping(&state, boundaries, at, previous.as_ref())?;
    for u in data["unassigned"].as_array().into_iter().flatten() {
        eprintln!("  unassigned: {} rev {} area {}", u["event"], u["revision"], u["area"]);
    }
    write_atomic(&out, &data)?;
    eprintln!("wrote {} and {}", state_path.display(), out.display());
    Ok(())
}
