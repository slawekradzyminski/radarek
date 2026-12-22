//! IMGW hydro adapter on fictional responses in the shape of the live API.

use chrono::{DateTime, Utc};
use radarek_importer::areas::Boundaries;
use radarek_importer::feed::{self, FeedState, Fetch};
use radarek_importer::imgw_hydro;
use radarek_importer::live_view;
use radarek_importer::snapshot::{AlertState, SourceState};
use radarek_importer::DemoData;
use std::path::PathBuf;

fn root() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("..")
}
fn hydro(name: &str) -> Fetch {
    Fetch::Body(std::fs::read_to_string(root().join("examples/imgw-hydro").join(name)).unwrap())
}
fn meteo(name: &str) -> Fetch {
    Fetch::Body(std::fs::read_to_string(root().join("examples/imgw").join(name)).unwrap())
}
fn t(s: &str) -> DateTime<Utc> {
    s.parse().unwrap()
}
fn view(s: &FeedState, at: &str) -> DemoData {
    let b = Boundaries::from_geojson(&std::fs::read_to_string(root().join("web/public/geo/powiaty.geojson")).unwrap())
        .unwrap();
    live_view::view(s, b, t(at)).unwrap()
}
fn by_title<'a>(d: &'a DemoData, title: &str) -> &'a radarek_importer::snapshot::Alert {
    d.snapshots.last().unwrap().alerts.iter().find(|a| a.title.as_deref() == Some(title)).unwrap()
}
const DROUGHT: &str = "Susza hydrologiczna";
const FLOOD: &str = "Wezbranie z przekroczeniem stanów ostrzegawczych";

#[test]
fn polish_time_and_no_end_for_9999() {
    let mut s = FeedState::default();
    imgw_hydro::apply(&mut s, t("2026-12-21T12:00:00Z"), hydro("01-dwa-ostrzezenia.json"));
    let d = view(&s, "2026-12-21T12:00:00Z");
    let drought = by_title(&d, DROUGHT);
    assert_eq!(drought.issued_at, t("2026-12-21T08:10:00Z"), "09:10 Polish winter time");
    assert_eq!(drought.valid_until, None, "9999-12-31 means no end");
    assert_eq!(by_title(&d, FLOOD).valid_until, Some(t("2026-12-23T11:00:00Z")));
    assert_eq!(drought.comment, None, "„Brak.” is not shown");
}

#[test]
fn voivodeships_with_basin_notes_never_counties() {
    let mut s = FeedState::default();
    imgw_hydro::apply(&mut s, t("2026-12-21T12:00:00Z"), hydro("01-dwa-ostrzezenia.json"));
    let d = view(&s, "2026-12-21T12:00:00Z");
    let drought = by_title(&d, DROUGHT);
    let mut codes = drought.areas.clone();
    codes.sort();
    assert_eq!(codes, ["10", "16"]);
    assert_eq!(drought.area_notes["10"], "łódzkie, zlewnia rzeki A (fikcyjna)");
    assert_eq!(drought.parts, ["Z_TEST_LD_1", "Z_TEST_LD_2", "Z_TEST_OP_1"], "the page draws the areas by these codes");
    assert_eq!(d.areas["10"].label, "województwo łódzkie");
    assert_eq!(d.areas["10"].kind, "voivodeship");
    // Nothing is placed on a county: a basin may cross several.
    assert!(d.snapshots.last().unwrap().by_area.keys().all(|k| k.len() == 2));
}

#[test]
fn unknown_voivodeship_is_left_unassigned() {
    let mut s = FeedState::default();
    imgw_hydro::apply(&mut s, t("2026-12-21T12:00:00Z"), hydro("nieznane-wojewodztwo.json"));
    let d = view(&s, "2026-12-21T12:00:00Z");
    let odd = d.snapshots.last().unwrap().alerts.iter().find(|a| a.event.starts_with("H302-")).unwrap();
    assert!(odd.areas.is_empty());
    assert_eq!(odd.unassigned, ["nieznane"]);
}

#[test]
fn reordered_regions_are_not_a_version_but_new_text_is() {
    let mut s = FeedState::default();
    imgw_hydro::apply(&mut s, t("2026-12-21T12:00:00Z"), hydro("01-dwa-ostrzezenia.json"));
    let a = imgw_hydro::apply(&mut s, t("2026-12-21T12:10:00Z"), hydro("02-aktualizacja.json"));
    assert_eq!((a.unchanged, a.updated.len()), (1, 1));
    let d = view(&s, "2026-12-21T12:10:00Z");
    let flood = by_title(&d, FLOOD);
    let mut codes = flood.areas.clone();
    codes.sort();
    assert_eq!((flood.revision, codes), (2, vec!["06".to_string(), "18".to_string()]));
    assert!(flood.history[1].change.as_ref().unwrap().text_changed);
}

#[test]
fn a_warning_gone_from_the_list_is_marked_so() {
    let mut s = FeedState::default();
    imgw_hydro::apply(&mut s, t("2026-12-21T12:00:00Z"), hydro("01-dwa-ostrzezenia.json"));
    let a = imgw_hydro::apply(&mut s, t("2026-12-21T12:10:00Z"), hydro("03-bez-suszy.json"));
    assert_eq!(a.withdrawn.len(), 1);
    assert_eq!(by_title(&view(&s, "2026-12-21T12:10:00Z"), DROUGHT).state, AlertState::Withdrawn);
}

#[test]
fn a_warning_without_number_rejects_the_whole_response() {
    let mut s = FeedState::default();
    imgw_hydro::apply(&mut s, t("2026-12-21T12:00:00Z"), hydro("01-dwa-ostrzezenia.json"));
    let a = imgw_hydro::apply(&mut s, t("2026-12-21T12:10:00Z"), hydro("bez-numeru.json"));
    let r = a.rejected.unwrap();
    assert!(r.starts_with("invalid_response:") && r.contains("without number"), "{r}");
    assert_eq!(by_title(&view(&s, "2026-12-21T12:10:00Z"), FLOOD).revision, 1);
}

#[test]
fn each_source_keeps_its_own_warnings_and_status() {
    let mut s = FeedState::default();
    let at = t("2026-12-21T15:30:00Z");
    s.apply(at, meteo("01-dwa-ostrzezenia.json"));
    imgw_hydro::apply(&mut s, at, hydro("01-dwa-ostrzezenia.json"));
    // Ten minutes later meteo answers, hydro fails.
    let later = t("2026-12-21T15:40:00Z");
    let m = s.apply(later, meteo("01-dwa-ostrzezenia.json"));
    assert!(m.withdrawn.is_empty(), "a meteo check never withdraws hydro warnings");
    imgw_hydro::apply(&mut s, later, Fetch::Failed("http: HTTP 500".into()));
    let d = view(&s, "2026-12-21T15:40:00Z");
    let snap = d.snapshots.last().unwrap();
    let status = |id: &str| snap.sources.iter().find(|x| x.id == id).unwrap().clone();
    assert_eq!(status("imgw-meteo").last_error, None);
    assert_eq!(status("imgw-hydro").last_error.as_deref(), Some("http: HTTP 500"));
    assert_eq!(status("imgw-hydro").state, SourceState::Current, "still within 90 minutes");
    assert_eq!(status("imgw-hydro").alert_count, 2);
    assert_eq!(snap.alerts.len(), 4);
    assert_eq!(d.clock.len(), 2, "one moment per cycle, not one per source");
}

// ---------- review 4 ----------

fn json(name: &str) -> serde_json::Value {
    serde_json::from_str(&std::fs::read_to_string(root().join("examples/imgw-hydro").join(name)).unwrap()).unwrap()
}
fn body(v: &serde_json::Value) -> Fetch {
    Fetch::Body(v.to_string())
}

#[test]
fn review4_p1_a_county_name_or_code_in_the_voivodeship_field_stays_unassigned() {
    for odd in ["Tarnów", "1263", "powiat tarnowski"] {
        let mut v = json("01-dwa-ostrzezenia.json");
        v[0]["obszary"] = serde_json::json!([{ "wojewodztwo": odd, "opis": "x", "kod_zlewni": ["Z"] }]);
        let mut s = FeedState::default();
        imgw_hydro::apply(&mut s, t("2026-12-21T12:00:00Z"), body(&v));
        let d = view(&s, "2026-12-21T12:00:00Z");
        let drought = by_title(&d, DROUGHT);
        assert!(drought.areas.is_empty(), "{odd} must not resolve");
        assert_eq!(drought.unassigned, [odd.to_lowercase()]);
        assert!(d.snapshots.last().unwrap().by_area.keys().all(|k| k.len() == 2), "{odd} coloured a county");
        assert_eq!(drought.area_notes[&odd.to_lowercase()], "x", "the note of an unassigned area is kept");
    }
}

#[test]
fn review4_p2_retention_is_per_source() {
    // A meteo warning and a hydro warning with the same id; meteo's ends.
    let mut s = FeedState::default();
    let at = t("2026-12-21T15:00:00Z");
    let meteo = r#"[{"id":"H301-0e978002","nazwa_zdarzenia":"Mgła","stopien":"1","obowiazuje_od":"2026-12-21 16:00","obowiazuje_do":"2026-12-21 18:00","opublikowano":"2026-12-21 15:50","tresc":"t","teryt":["1263"]}]"#.to_string();
    s.apply(at, Fetch::Body(meteo));
    imgw_hydro::apply(&mut s, at, hydro("01-dwa-ostrzezenia.json"));
    let later = t("2026-12-25T15:00:00Z");
    s.apply(later, Fetch::Body("[]".into()));
    imgw_hydro::apply(&mut s, later, hydro("01-dwa-ostrzezenia.json"));
    s.prune(later);
    let d = view(&s, "2026-12-25T15:00:00Z");
    assert_eq!(by_title(&d, DROUGHT).state, AlertState::Active, "hydro kept when meteo's twin ended");
    assert!(d.snapshots.last().unwrap().alerts.iter().all(|a| a.source != "imgw-meteo"));
}

#[test]
fn review4_p2_a_late_cycle_never_moves_the_clock_back() {
    let mut s = FeedState::default();
    s.apply(t("2026-12-21T15:00:00Z"), meteo("01-dwa-ostrzezenia.json"));
    // A cycle that started earlier but is recorded later.
    let late = t("2026-12-21T14:00:00Z");
    assert!(s.apply(late, meteo("01-dwa-ostrzezenia.json")).rejected.is_some());
    assert!(imgw_hydro::apply(&mut s, late, hydro("01-dwa-ostrzezenia.json")).rejected.is_some());
    let d = view(&s, "2026-12-21T15:00:00Z");
    assert_eq!(d.default_time, t("2026-12-21T15:00:00Z"));
}

#[test]
fn review4_p2_clock_is_ordered_by_time_not_by_recording() {
    let mut s = FeedState::default();
    s.apply(t("2026-12-21T15:00:00Z"), meteo("01-dwa-ostrzezenia.json"));
    // Recorded out of order (as an old state could hold it).
    s.checks.push(radarek_importer::model::Check {
        source: "imgw-hydro".into(),
        at: t("2026-12-21T14:00:00Z"),
        ok: true,
        error: None,
    });
    let d = view(&s, "2026-12-21T15:00:00Z");
    assert_eq!(d.default_time, t("2026-12-21T15:00:00Z"));
    assert_eq!(d.clock, [t("2026-12-21T14:00:00Z"), t("2026-12-21T15:00:00Z")]);
}

#[test]
fn review4_p2_office_is_required_and_spacing_does_not_change_the_id() {
    let mut v = json("01-dwa-ostrzezenia.json");
    let mut s = FeedState::default();
    imgw_hydro::apply(&mut s, t("2026-12-21T12:00:00Z"), body(&v));
    v[0]["biuro"] = serde_json::json!("  Biuro   testowe A  (fikcyjne) ");
    let a = imgw_hydro::apply(&mut s, t("2026-12-21T12:10:00Z"), body(&v));
    assert_eq!((a.unchanged, a.new.len(), a.withdrawn.len()), (2, 0, 0));
    v[0]["biuro"] = serde_json::Value::Null;
    let a = imgw_hydro::apply(&mut s, t("2026-12-21T12:20:00Z"), body(&v));
    let r = a.rejected.unwrap();
    assert!(r.starts_with("invalid_response:") && r.contains("without forecasting office"), "{r}");
}

#[test]
fn review4_p2_every_basin_of_a_voivodeship_is_kept_and_compared() {
    let mut v = json("01-dwa-ostrzezenia.json");
    v[0]["obszary"] = serde_json::json!([
        { "wojewodztwo": "łódzkie", "opis": "A", "kod_zlewni": ["Z1"] },
        { "wojewodztwo": "łódzkie", "opis": "B", "kod_zlewni": ["Z2"] }
    ]);
    let mut s = FeedState::default();
    imgw_hydro::apply(&mut s, t("2026-12-21T12:00:00Z"), body(&v));
    assert_eq!(by_title(&view(&s, "2026-12-21T12:00:00Z"), DROUGHT).area_notes["10"], "A; B");
    // Same entries in another order: no version.
    v[0]["obszary"] = serde_json::json!([
        { "wojewodztwo": "łódzkie", "opis": "B", "kod_zlewni": ["Z2"] },
        { "wojewodztwo": "łódzkie", "opis": "A", "kod_zlewni": ["Z1"] }
    ]);
    assert_eq!(imgw_hydro::apply(&mut s, t("2026-12-21T12:10:00Z"), body(&v)).unchanged, 2);
    // Only a basin code changes: a version, and the history says the basins changed.
    v[0]["obszary"][0]["kod_zlewni"] = serde_json::json!(["Z3"]);
    assert_eq!(imgw_hydro::apply(&mut s, t("2026-12-21T12:20:00Z"), body(&v)).updated.len(), 1);
    let d = view(&s, "2026-12-21T12:20:00Z");
    let change = by_title(&d, DROUGHT).history[1].change.clone().unwrap();
    assert!(change.notes_changed && !change.text_changed && change.added.is_empty());
}

#[test]
fn review4_p2_a_missing_or_wrong_end_rejects_the_response() {
    for bad in [serde_json::Value::Null, serde_json::json!(["2026-12-23 12:00:00"])] {
        let mut v = json("01-dwa-ostrzezenia.json");
        v[1]["data_do"] = bad.clone();
        let mut s = FeedState::default();
        let a = imgw_hydro::apply(&mut s, t("2026-12-21T12:00:00Z"), body(&v));
        assert!(a.rejected.is_some(), "data_do = {bad} accepted");
    }
    let mut v = json("01-dwa-ostrzezenia.json");
    v[1].as_object_mut().unwrap().remove("data_do");
    assert!(imgw_hydro::apply(&mut FeedState::default(), t("2026-12-21T12:00:00Z"), body(&v)).rejected.is_some());
}

#[test]
fn review4_state_from_phase_4_0_gets_its_basins_without_a_new_version() {
    let mut s = FeedState::default();
    imgw_hydro::apply(&mut s, t("2026-12-21T12:00:00Z"), hydro("01-dwa-ostrzezenia.json"));
    for r in &mut s.revisions {
        r.area_parts.clear();
    }
    let a = imgw_hydro::apply(&mut s, t("2026-12-21T12:10:00Z"), hydro("01-dwa-ostrzezenia.json"));
    assert_eq!((a.unchanged, a.updated.len()), (2, 0));
    assert!(s.revisions.iter().all(|r| !r.area_parts.is_empty()));
}

#[test]
fn review41_a_rejected_response_changes_no_revision() {
    let mut s = FeedState::default();
    imgw_hydro::apply(&mut s, t("2026-12-21T12:00:00Z"), hydro("01-dwa-ostrzezenia.json"));
    for r in &mut s.revisions {
        r.area_parts.clear();
    }
    let before = s.revisions.clone();
    // The other warning is fine and only lacks its parts; the bad one rejects the whole list.
    for (published, code) in
        [("2026-12-22 12:00:00", feed::FUTURE_PUBLICATION), ("2026-12-01 12:00:00", feed::STALE_RESPONSE)]
    {
        let mut v = json("01-dwa-ostrzezenia.json");
        v[1]["opublikowano"] = published.into();
        let a = imgw_hydro::apply(&mut s, t("2026-12-21T12:10:00Z"), body(&v));
        assert!(a.rejected.as_deref().unwrap().starts_with(code), "{:?}", a.rejected);
        assert_eq!(s.revisions, before, "{code}");
    }
}

#[test]
fn review41_only_the_last_day_of_9999_means_no_end() {
    for (end, open) in [
        ("9999-12-31 23:59:59", true),
        ("9999-12-31 00:00:00", true),
        ("9999-06-01 12:00:00", false),
        ("9999-12-30 23:30:00", false),
    ] {
        let mut v = json("01-dwa-ostrzezenia.json");
        v[1]["data_do"] = end.into();
        let mut s = FeedState::default();
        let a = imgw_hydro::apply(&mut s, t("2026-12-21T12:00:00Z"), body(&v));
        assert_eq!(a.rejected, None);
        assert_eq!(s.revisions[1].valid_until.is_none(), open, "{end}");
    }
}

#[test]
fn a_message_that_there_are_no_warnings_is_an_empty_list() {
    let mut s = FeedState::default();
    imgw_hydro::apply(&mut s, t("2026-12-21T12:00:00Z"), body(&json("01-dwa-ostrzezenia.json")));
    let nothing = Fetch::Body(r#"{"message":"Brak ostrzeżeń hydrologicznych"}"#.into());
    let a = imgw_hydro::apply(&mut s, t("2026-12-21T12:10:00Z"), nothing);
    assert_eq!((a.withdrawn.len(), a.rejected), (2, None));
}
