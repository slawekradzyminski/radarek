use chrono::{DateTime, Utc};
use radarek_importer::{build, load, snapshot::AlertState, write_atomic};
use std::path::PathBuf;
use std::process::ExitCode;

const USAGE: &str = "radarek-importer --scenario FILE [--out FILE] [--at TIME]

  --scenario FILE  demo scenario (examples/demo/scenario.json)
  --out FILE       write the data file for the web page
  --at TIME        print the state at TIME (RFC 3339, one of the clock times)";

fn main() -> ExitCode {
    match run() {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => {
            eprintln!("radarek-importer: {e}");
            ExitCode::FAILURE
        }
    }
}

fn run() -> Result<(), String> {
    let (mut scenario, mut out, mut at) = (None, None, None);
    let mut args = std::env::args().skip(1);
    while let Some(a) = args.next() {
        let mut value = || args.next().ok_or(format!("{a} needs a value"));
        match a.as_str() {
            "--scenario" => scenario = Some(PathBuf::from(value()?)),
            "--out" => out = Some(PathBuf::from(value()?)),
            "--at" => {
                let v = value()?;
                at = Some(v.parse::<DateTime<Utc>>().map_err(|e| format!("--at {v}: {e}"))?)
            }
            "-h" | "--help" => {
                println!("{USAGE}");
                return Ok(());
            }
            other => return Err(format!("unknown argument {other}\n\n{USAGE}")),
        }
    }
    let scenario = scenario.ok_or(USAGE)?;
    let data = build(load(&scenario)?);
    let r = &data.import;
    eprintln!(
        "{} revisions added, {} duplicates ignored, {} conflicts, {} unassigned areas",
        r.added,
        r.duplicates,
        r.conflicts.len(),
        data.unassigned.len()
    );
    for c in &r.conflicts {
        eprintln!("  conflict kept first copy: {c}");
    }

    if let Some(t) = at {
        let snap = data
            .snapshots
            .iter()
            .find(|s| s.at == t)
            .ok_or(format!("{t} is not on the demo clock"))?;
        println!("Stan o {}", t.format("%Y-%m-%d %H:%M UTC"));
        for s in &snap.sources {
            println!("  źródło {}: {:?}, ostatnio poprawnie {:?}", s.id, s.state, s.last_success);
        }
        for a in &snap.alerts {
            let names: Vec<String> = a
                .areas
                .iter()
                .map(|c| format!("{c} {}", data.areas[c].label))
                .collect();
            let state = match a.state {
                AlertState::Active => "obowiązuje",
                AlertState::Cancelled => "odwołane",
                AlertState::Expired => "wygasło",
                AlertState::Upcoming => "zaplanowane",
                AlertState::Withdrawn => "zniknęło z listy źródła",
            };
            println!("  {} rev {} — {state} — {}", a.key, a.revision, names.join(", "));
        }
    }
    if let Some(path) = out {
        write_atomic(&path, &data)?;
        eprintln!("wrote {}", path.display());
    }
    Ok(())
}
