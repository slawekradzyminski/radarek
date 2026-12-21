//! Radarek demo importer: reads synthetic events and a scenario, resolves areas
//! to PRG counties and writes one JSON file with the state at each clock time.

pub mod areas;
pub mod feed;
pub mod gios;
pub mod imgw;
pub mod imgw_hydro;
pub mod live_view;
pub mod model;
pub mod polish_time;
pub mod rcb;
pub mod snapshot;
pub mod sources;
pub mod store;

use areas::{Area, Boundaries, Resolver};
use chrono::{DateTime, Utc};
use model::{EventRevision, Scenario, Source};
use serde::Serialize;
use snapshot::Snapshot;
use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use store::{Ingest, Store};

#[derive(Debug, Serialize)]
pub struct Unassigned {
    pub source: String,
    pub event: String,
    pub revision: u32,
    pub area: String,
}

#[derive(Debug, Serialize)]
pub struct ImportReport {
    pub added: usize,
    pub duplicates: usize,
    /// "source/event rev N" republished with different content; first copy kept.
    pub conflicts: Vec<String>,
}

#[derive(Debug, Serialize)]
pub struct DemoData {
    pub generated_by: String,
    pub label: String,
    pub default_time: DateTime<Utc>,
    pub clock: Vec<DateTime<Utc>>,
    pub sources: Vec<Source>,
    /// Counties referenced by any alert, for names in history and changes.
    pub areas: BTreeMap<String, Area>,
    pub unassigned: Vec<Unassigned>,
    pub import: ImportReport,
    pub snapshots: Vec<Snapshot>,
}

pub struct Loaded {
    pub scenario: Scenario,
    pub boundaries: Boundaries,
    pub store: Store,
    pub report: ImportReport,
}

fn read(path: &Path) -> Result<String, String> {
    fs::read_to_string(path).map_err(|e| format!("{}: {e}", path.display()))
}

pub fn parse_events(text: &str, origin: &str) -> Result<Vec<EventRevision>, String> {
    serde_json::from_str(text).map_err(|e| format!("{origin}: {e}"))
}

/// Reads the scenario, its event files and the boundaries. Any parse or
/// validation error fails the whole import, so the previous output stays.
pub fn load(scenario_path: &Path) -> Result<Loaded, String> {
    let base: PathBuf = scenario_path.parent().unwrap_or(Path::new(".")).to_path_buf();
    let scenario: Scenario =
        serde_json::from_str(&read(scenario_path)?).map_err(|e| format!("{}: {e}", scenario_path.display()))?;
    if !scenario.clock.contains(&scenario.default_time) {
        return Err("default_time must be one of the clock times".into());
    }
    let boundaries = Boundaries::from_geojson(&read(&base.join(&scenario.boundaries))?)?;

    let mut all = Vec::new();
    for f in &scenario.event_files {
        let p = base.join(f);
        all.extend(parse_events(&read(&p)?, &p.display().to_string())?);
    }
    all.extend(scenario.events.iter().cloned());
    from_parts(scenario, boundaries, all)
}

/// Builds the store from a scenario and revisions already read, e.g. by a
/// live source adapter that keeps its own state.
pub fn from_parts(scenario: Scenario, boundaries: Boundaries, all: Vec<EventRevision>) -> Result<Loaded, String> {
    let mut store = Store::new(scenario.sources.iter().map(|s| s.id.clone()));
    let mut report = ImportReport { added: 0, duplicates: 0, conflicts: vec![] };
    for rev in all {
        let id = format!("{}/{} rev {}", rev.source, rev.event, rev.revision);
        match store.ingest(rev)? {
            Ingest::Added => report.added += 1,
            Ingest::Duplicate => report.duplicates += 1,
            Ingest::Conflict => report.conflicts.push(id),
        }
    }
    Ok(Loaded { scenario, boundaries, store, report })
}

pub fn build(loaded: Loaded) -> DemoData {
    let Loaded { scenario, boundaries, store, report } = loaded;
    let resolver = Resolver { boundaries: &boundaries, sources: &scenario.sources, mapping: &scenario.areas };

    let mut areas = BTreeMap::new();
    let mut unassigned = Vec::new();
    for revs in store.events().values() {
        for rev in revs {
            for raw in &rev.areas {
                match resolver.resolve(&rev.source, raw) {
                    Some(code) => {
                        areas.insert(code.clone(), boundaries.get(&code).cloned().expect("resolved"));
                    }
                    None => unassigned.push(Unassigned {
                        source: rev.source.clone(),
                        event: rev.event.clone(),
                        revision: rev.revision,
                        area: raw.clone(),
                    }),
                }
            }
        }
    }

    let snapshots = scenario
        .clock
        .iter()
        .map(|&t| snapshot::snapshot(&store, &scenario.sources, &scenario.checks, &resolver, t))
        .collect();

    DemoData {
        generated_by: format!("radarek-importer {}", env!("CARGO_PKG_VERSION")),
        label: scenario.label,
        default_time: scenario.default_time,
        clock: scenario.clock,
        sources: scenario.sources,
        areas,
        unassigned,
        import: report,
        snapshots,
    }
}

/// Writes next to the target and renames, so readers never see a half-written file.
pub fn write_atomic<T: Serialize>(path: &Path, data: &T) -> Result<(), String> {
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir).map_err(|e| format!("{}: {e}", dir.display()))?;
    }
    let tmp = path.with_extension("json.tmp");
    let json = serde_json::to_string_pretty(data).map_err(|e| e.to_string())?;
    fs::write(&tmp, json + "\n").map_err(|e| format!("{}: {e}", tmp.display()))?;
    fs::rename(&tmp, path).map_err(|e| format!("{}: {e}", path.display()))
}
