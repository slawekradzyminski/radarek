//! Acceptance tests for stage 1, run against the files in examples/.

use radarek_importer::areas::{Boundaries, Resolver};
use radarek_importer::model::EventRevision;
use radarek_importer::snapshot::{AlertState, Snapshot, SourceState};
use radarek_importer::store::{Ingest, Store};
use radarek_importer::{build, load, parse_events, write_atomic, DemoData};
use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};

const TARNOWSKI: &str = "1216"; // area A
const KRAKOWSKI: &str = "1206"; // area B
const BOCHENSKI: &str = "1201";

fn root() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).parent().unwrap().to_path_buf()
}

fn scenario_path() -> PathBuf {
    root().join("examples/demo/scenario.json")
}

fn demo() -> DemoData {
    build(load(&scenario_path()).expect("scenario loads"))
}

fn at<'a>(data: &'a DemoData, hhmm: &str) -> &'a Snapshot {
    let t: chrono::DateTime<chrono::Utc> = format!("2026-01-01T{hhmm}:00Z").parse().unwrap();
    data.snapshots.iter().find(|s| s.at == t).expect("time on the demo clock")
}

fn alert<'a>(s: &'a Snapshot, key: &str) -> &'a radarek_importer::snapshot::Alert {
    s.alerts.iter().find(|a| a.key == key).unwrap_or_else(|| panic!("{key} missing at {}", s.at))
}

fn covering(s: &Snapshot, code: &str) -> Vec<String> {
    let mut v: Vec<String> =
        s.by_area.get(code).into_iter().flatten().filter(|a| a.covers_now).map(|a| a.key.clone()).collect();
    v.sort();
    v
}

/// Copies the scenario into a temp dir with absolute paths and a tweak applied.
fn scenario_variant(name: &str, tweak: impl FnOnce(&mut serde_json::Value)) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("radarek-test-{name}-{}", std::process::id()));
    fs::create_dir_all(&dir).unwrap();
    let mut v: serde_json::Value = serde_json::from_str(&fs::read_to_string(scenario_path()).unwrap()).unwrap();
    let demo_dir = root().join("examples/demo");
    v["boundaries"] = demo_dir.join(v["boundaries"].as_str().unwrap()).display().to_string().into();
    let files: Vec<serde_json::Value> = v["event_files"]
        .as_array()
        .unwrap()
        .iter()
        .map(|f| demo_dir.join(f.as_str().unwrap()).display().to_string().into())
        .collect();
    v["event_files"] = files.into();
    tweak(&mut v);
    let p = dir.join("scenario.json");
    fs::write(&p, serde_json::to_string_pretty(&v).unwrap()).unwrap();
    p
}

#[test]
fn original_example_is_unchanged_and_parses() {
    let text = fs::read_to_string(root().join("examples/history.json")).unwrap();
    let revs = parse_events(&text, "history.json").unwrap();
    assert_eq!(revs.len(), 3);
    assert!(revs.iter().all(|r| r.source == "demo" && r.event == "test-1"));
    assert_eq!(revs[0].areas, ["A"]);
    assert_eq!(revs[1].areas, ["A", "B"]);
}

#[test]
fn at_10_00_test_1_covers_only_a() {
    let d = demo();
    let s = at(&d, "10:00");
    let a = alert(s, "demo/test-1");
    assert_eq!((a.revision, a.state), (1, AlertState::Active));
    assert_eq!(a.areas, [TARNOWSKI]);
    assert_eq!(covering(s, TARNOWSKI), ["demo-rcb/test-2", "demo/test-1"]);
    assert!(covering(s, KRAKOWSKI).is_empty());
}

#[test]
fn at_10_30_test_1_covers_a_and_b() {
    let d = demo();
    let s = at(&d, "10:30");
    let a = alert(s, "demo/test-1");
    assert_eq!((a.revision, a.state), (2, AlertState::Active));
    assert_eq!(a.areas, [TARNOWSKI, KRAKOWSKI]);
    let change = a.history[1].change.as_ref().unwrap();
    assert_eq!(change.added, [KRAKOWSKI]);
    assert!(change.removed.is_empty());
    assert_eq!(covering(s, KRAKOWSKI), ["demo/test-1"]);
}

#[test]
fn at_11_00_cancellation_does_not_close_the_other_event() {
    let d = demo();
    let s = at(&d, "11:00");
    assert_eq!(alert(s, "demo/test-1").state, AlertState::Cancelled);
    let other = alert(s, "demo-rcb/test-2");
    assert_eq!(other.state, AlertState::Active);
    // Two cards in powiat tarnowski: one cancelled, one still in force.
    assert_eq!(s.by_area[TARNOWSKI].len(), 2);
    assert_eq!(covering(s, TARNOWSKI), ["demo-rcb/test-2"]);
    assert_eq!(covering(s, BOCHENSKI), ["demo-rcb/test-2"]);
    assert!(covering(s, KRAKOWSKI).is_empty());
}

#[test]
fn recipient_in_b_sees_only_update_and_cancellation() {
    let d = demo();
    let s = at(&d, "11:00");
    let rev_for = |code: &str| s.by_area[code].iter().find(|a| a.key == "demo/test-1").unwrap().revisions.clone();
    assert_eq!(rev_for(TARNOWSKI), [1, 2, 3]);
    assert_eq!(rev_for(KRAKOWSKI), [2, 3]);
}

#[test]
fn missing_end_time_is_kept_as_missing() {
    let d = demo();
    let s = at(&d, "10:30");
    assert_eq!(alert(s, "demo/test-1").valid_until, None);
    assert!(alert(s, "demo-rcb/test-2").valid_until.is_some());
}

#[test]
fn reimport_does_not_duplicate_events() {
    let once = demo();
    let twice_path = scenario_variant("reimport", |v| {
        let f = v["event_files"][0].clone();
        v["event_files"].as_array_mut().unwrap().push(f);
        let e = v["events"][0].clone();
        v["events"].as_array_mut().unwrap().push(e);
    });
    let twice = build(load(&twice_path).unwrap());
    assert_eq!(twice.import.added, once.import.added);
    assert_eq!(twice.import.duplicates, 4);
    assert!(twice.import.conflicts.is_empty());
    let strip = |d: &DemoData| serde_json::to_value(&d.snapshots).unwrap();
    assert_eq!(strip(&once), strip(&twice));
}

#[test]
fn republished_revision_with_other_content_keeps_first_copy() {
    let text = fs::read_to_string(root().join("examples/history.json")).unwrap();
    let revs = parse_events(&text, "history.json").unwrap();
    let mut store = Store::new(["demo".to_string()]);
    assert_eq!(store.ingest(revs[0].clone()).unwrap(), Ingest::Added);
    assert_eq!(store.ingest(revs[0].clone()).unwrap(), Ingest::Duplicate);
    let mut changed: EventRevision = revs[0].clone();
    changed.text = "Inna treść tej samej rewizji.".into();
    assert_eq!(store.ingest(changed).unwrap(), Ingest::Conflict);
    assert_eq!(store.len(), 1);
    let events = store.events();
    assert_eq!(events.values().next().unwrap()[0].text, revs[0].text);
}

#[test]
fn stale_source_keeps_last_valid_set_and_says_so() {
    let d = demo();
    let s = at(&d, "11:30");
    let rcb = s.sources.iter().find(|x| x.id == "demo-rcb").unwrap();
    assert_eq!(rcb.state, SourceState::Stale);
    assert_eq!(rcb.last_error.as_deref(), Some("http: HTTP 500"));
    assert_eq!(rcb.last_success.unwrap().to_rfc3339(), "2026-01-01T10:55:00+00:00");
    // Stale data is not a cancellation.
    assert_eq!(alert(s, "demo-rcb/test-2").state, AlertState::Active);
    let meteo = s.sources.iter().find(|x| x.id == "demo").unwrap();
    assert_eq!(meteo.state, SourceState::Current);
}

#[test]
fn source_never_read_has_no_alerts_and_is_not_current() {
    let p = scenario_variant("never", |v| {
        let checks: Vec<serde_json::Value> =
            v["checks"].as_array().unwrap().iter().filter(|c| c["source"] != "demo-rcb").cloned().collect();
        v["checks"] = checks.into();
    });
    let d = build(load(&p).unwrap());
    let s = at(&d, "10:30");
    assert_eq!(s.sources.iter().find(|x| x.id == "demo-rcb").unwrap().state, SourceState::Never);
    assert!(s.alerts.iter().all(|a| a.source != "demo-rcb"));
}

#[test]
fn alert_past_valid_until_is_expired() {
    let p = scenario_variant("expired", |v| {
        v["events"][0]["valid_until"] = "2026-01-01T11:00:00Z".into();
    });
    let d = build(load(&p).unwrap());
    assert_eq!(alert(at(&d, "10:30"), "demo-rcb/test-2").state, AlertState::Active);
    assert_eq!(alert(at(&d, "11:00"), "demo-rcb/test-2").state, AlertState::Expired);
}

#[test]
fn broken_json_fails_import_and_keeps_previous_output() {
    let out = std::env::temp_dir().join(format!("radarek-test-out-{}.json", std::process::id()));
    write_atomic(&out, &demo()).unwrap();
    let before = fs::read_to_string(&out).unwrap();

    let bad = std::env::temp_dir().join(format!("radarek-test-bad-{}.json", std::process::id()));
    fs::write(&bad, "[{\"source\":\"demo\",").unwrap();
    let p = scenario_variant("broken", |v| {
        v["event_files"].as_array_mut().unwrap().push(bad.display().to_string().into());
    });
    assert!(load(&p).is_err());
    assert_eq!(fs::read_to_string(&out).unwrap(), before);
}

#[test]
fn unknown_status_is_rejected() {
    let r = parse_events(
        r#"[{"source":"demo","event":"x","revision":1,"time":"2026-01-01T10:00:00Z","status":"maybe","areas":["A"],"text":"t"}]"#,
        "inline",
    );
    assert!(r.is_err());
}

#[test]
fn boundaries_keep_leading_zeros_and_cover_all_units() {
    let text = fs::read_to_string(root().join("web/public/geo/powiaty.geojson")).unwrap();
    let b = Boundaries::from_geojson(&text).unwrap();
    assert_eq!(b.len(), 380);
    assert_eq!(b.get("0201").unwrap().label, "powiat bolesławiecki");
    assert_eq!(b.get("1263").unwrap().kind, "city");
}

#[test]
fn area_name_fixtures_resolve_only_when_unambiguous() {
    let text = fs::read_to_string(root().join("web/public/geo/powiaty.geojson")).unwrap();
    let b = Boundaries::from_geojson(&text).unwrap();
    let mapping = BTreeMap::new();
    let r = Resolver { boundaries: &b, sources: &[], mapping: &mapping };
    let fx: serde_json::Value =
        serde_json::from_str(&fs::read_to_string(root().join("examples/demo/area-names.json")).unwrap()).unwrap();
    for case in fx["cases"].as_array().unwrap() {
        let input = case["input"].as_str().unwrap();
        let expected = case["expected"].as_str().map(str::to_owned);
        assert_eq!(r.resolve("any", input), expected, "{input}: {}", case["why"]);
    }
}

// ---------- review 1, bug 2: valid_from must be respected ----------

#[test]
fn alert_before_valid_from_is_upcoming_not_active() {
    // The reviewer's case: published 09:50, in force only from 12:00.
    let p = scenario_variant("upcoming", |v| {
        v["events"][0]["valid_from"] = "2026-01-01T12:00:00Z".into();
    });
    let d = build(load(&p).unwrap());
    for hhmm in ["10:00", "10:30", "11:00", "11:30"] {
        let s = at(&d, hhmm);
        assert_eq!(alert(s, "demo-rcb/test-2").state, AlertState::Upcoming, "{hhmm}");
        assert!(covering(s, BOCHENSKI).is_empty(), "{hhmm}: bocheński must not be covered");
        let rcb = s.sources.iter().find(|x| x.id == "demo-rcb").unwrap();
        assert_eq!(rcb.alert_count, 0, "{hhmm}: upcoming alerts are not counted");
        // Still listed for the county, so people can see what is coming.
        assert!(s.by_area[BOCHENSKI].iter().any(|a| a.key == "demo-rcb/test-2" && !a.covers_now));
    }
    // test-1 is untouched by test-2's window.
    assert_eq!(covering(at(&d, "10:30"), TARNOWSKI), ["demo/test-1"]);
}

#[test]
fn validity_window_starts_inclusive_and_ends_exclusive() {
    let p = scenario_variant("window", |v| {
        v["events"][0]["valid_from"] = "2026-01-01T10:30:00Z".into();
        v["events"][0]["valid_until"] = "2026-01-01T11:30:00Z".into();
    });
    let d = build(load(&p).unwrap());
    let state = |hhmm| alert(at(&d, hhmm), "demo-rcb/test-2").state;
    assert_eq!(state("10:00"), AlertState::Upcoming);
    assert_eq!(state("10:30"), AlertState::Active);
    assert_eq!(state("11:00"), AlertState::Active);
    assert_eq!(state("11:30"), AlertState::Expired);
}

#[test]
fn cancellation_before_start_wins_over_upcoming() {
    let p = scenario_variant("cancel-early", |v| {
        v["events"][0]["valid_from"] = "2026-01-01T12:00:00Z".into();
        let mut cancel = v["events"][0].clone();
        cancel["revision"] = 2.into();
        cancel["time"] = "2026-01-01T10:20:00Z".into();
        cancel["status"] = "cancelled".into();
        cancel["text"] = "Ćwiczenie. Odwołano przed rozpoczęciem.".into();
        v["events"].as_array_mut().unwrap().push(cancel);
    });
    let d = build(load(&p).unwrap());
    assert_eq!(alert(at(&d, "10:00"), "demo-rcb/test-2").state, AlertState::Upcoming);
    assert_eq!(alert(at(&d, "10:30"), "demo-rcb/test-2").state, AlertState::Cancelled);
    assert!(covering(at(&d, "10:30"), BOCHENSKI).is_empty());
}
