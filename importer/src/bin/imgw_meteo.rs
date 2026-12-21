//! Reads the IMGW meteo feed once (or a saved response), optionally the hydro
//! feed too, updates the adapter state and writes a data file for the local page.

use chrono::{DateTime, Utc};
use radarek_importer::areas::Boundaries;
use radarek_importer::imgw::{self, FeedState, Fetch};
use radarek_importer::write_atomic;
use radarek_importer::{gios, imgw_hydro};
use std::path::PathBuf;
use std::process::ExitCode;

const USAGE: &str =
    "imgw-meteo --state FILE --boundaries FILE --out FILE (--fetch | --file FILE | --fail TEXT) [--at TIME]

  --state FILE       adapter state (created if missing; a broken file stops the run)
  --boundaries FILE  county GeoJSON (web/public/geo/powiaty.geojson)
  --out FILE         data file for the page
  --fetch            read the live feed once (local check only, do not publish)
  --file FILE        use a saved response instead of the network
  --fail TEXT        record a failed check, e.g. \"HTTP 500\"
  --hydro-fetch      also read the live hydro feed once
  --hydro-file FILE  also apply a saved hydro response
  --hydro-fail TEXT  also record a failed hydro check
  --air-fetch, --air-file FILE, --air-fail TEXT
                     the same for the GIOŚ air quality notices
  --at TIME          time of the check (RFC 3339); default now";

fn main() -> ExitCode {
    match run() {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => {
            eprintln!("imgw-meteo: {e}");
            ExitCode::FAILURE
        }
    }
}

fn run() -> Result<(), String> {
    let (mut state_path, mut boundaries, mut out, mut at) = (None, None, None, None);
    let mut fetch: Option<Box<dyn FnOnce() -> Result<Fetch, String>>> = None;
    let mut hydro: Option<Box<dyn FnOnce() -> Result<Fetch, String>>> = None;
    let mut air: Option<Box<dyn FnOnce() -> Result<Fetch, String>>> = None;
    let mut args = std::env::args().skip(1);
    while let Some(a) = args.next() {
        let mut value = || args.next().ok_or(format!("{a} needs a value"));
        match a.as_str() {
            "--state" => state_path = Some(PathBuf::from(value()?)),
            "--boundaries" => boundaries = Some(PathBuf::from(value()?)),
            "--out" => out = Some(PathBuf::from(value()?)),
            "--at" => {
                let v = value()?;
                at = Some(v.parse::<DateTime<Utc>>().map_err(|e| format!("--at {v}: {e}"))?)
            }
            "--fetch" => fetch = Some(Box::new(|| Ok(imgw::fetch(imgw::FEED_URL, 20)))),
            "--file" => {
                let p = PathBuf::from(value()?);
                fetch = Some(Box::new(move || {
                    std::fs::read_to_string(&p).map(Fetch::Body).map_err(|e| format!("{}: {e}", p.display()))
                }))
            }
            "--fail" => {
                let e = value()?;
                fetch = Some(Box::new(move || Ok(Fetch::Failed(e))))
            }
            "--hydro-fetch" => hydro = Some(Box::new(|| Ok(imgw::fetch(imgw_hydro::FEED_URL, 20)))),
            "--hydro-file" => {
                let p = PathBuf::from(value()?);
                hydro = Some(Box::new(move || {
                    std::fs::read_to_string(&p).map(Fetch::Body).map_err(|e| format!("{}: {e}", p.display()))
                }))
            }
            "--hydro-fail" => {
                let e = value()?;
                hydro = Some(Box::new(move || Ok(Fetch::Failed(e))))
            }
            "--air-fetch" => air = Some(Box::new(|| Ok(imgw::fetch(gios::FEED_URL, 20)))),
            "--air-file" => {
                let p = PathBuf::from(value()?);
                air = Some(Box::new(move || {
                    std::fs::read_to_string(&p).map(Fetch::Body).map_err(|e| format!("{}: {e}", p.display()))
                }))
            }
            "--air-fail" => {
                let e = value()?;
                air = Some(Box::new(move || Ok(Fetch::Failed(e))))
            }
            "-h" | "--help" => {
                println!("{USAGE}");
                return Ok(());
            }
            other => return Err(format!("unknown argument {other}\n\n{USAGE}")),
        }
    }
    let (Some(state_path), Some(boundaries), Some(out), Some(fetch)) = (state_path, boundaries, out, fetch) else {
        return Err(USAGE.into());
    };
    let geo = std::fs::read_to_string(&boundaries).map_err(|e| format!("{}: {e}", boundaries.display()))?;
    let boundaries = Boundaries::from_geojson(&geo)?;

    let mut state: FeedState = match std::fs::read_to_string(&state_path) {
        Ok(text) => serde_json::from_str(&text).map_err(|e| format!("{}: {e}", state_path.display()))?,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => FeedState::default(),
        Err(e) => return Err(format!("{}: {e}", state_path.display())),
    };

    let at = at.unwrap_or_else(Utc::now);
    let applied = state.apply(at, fetch()?);
    match &applied.rejected {
        Some(why) => eprintln!("meteo: response rejected, previous view unchanged: {why}"),
        None => eprintln!(
            "meteo: new {}, updated {}, unchanged {}, withdrawn {}",
            applied.new.len(),
            applied.updated.len(),
            applied.unchanged,
            applied.withdrawn.len()
        ),
    }
    let hydro = hydro.map(|f| f().map(|f| ("hydro", imgw_hydro::apply(&mut state, at, f)))).transpose()?;
    let air = air.map(|f| f().map(|f| ("air", gios::apply(&mut state, at, f)))).transpose()?;
    for (name, a) in hydro.into_iter().chain(air) {
        match &a.rejected {
            Some(why) => eprintln!("{name}: response rejected: {why}"),
            None => eprintln!(
                "{name}: new {}, updated {}, unchanged {}, withdrawn {}",
                a.new.len(),
                a.updated.len(),
                a.unchanged,
                a.withdrawn.len()
            ),
        }
    }
    state.prune(at);
    write_atomic(&state_path, &state)?;

    // Earlier moments keep what the previous data file showed for them.
    let previous: Option<serde_json::Value> =
        std::fs::read_to_string(&out).ok().and_then(|t| serde_json::from_str(&t).ok());
    let data = imgw::view_keeping(&state, boundaries, at, previous.as_ref())?;
    for u in data["unassigned"].as_array().into_iter().flatten() {
        eprintln!("  unassigned: {} rev {} area {}", u["event"], u["revision"], u["area"]);
    }
    write_atomic(&out, &data)?;
    eprintln!("wrote {} and {}", state_path.display(), out.display());
    Ok(())
}
