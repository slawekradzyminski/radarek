//! GIOŚ air quality notices, on fictional responses in the shape of the API.

use chrono::{DateTime, Utc};
use radarek_importer::areas::Boundaries;
use radarek_importer::feed::{FeedState, Fetch};
use radarek_importer::live_view::view;
use radarek_importer::model::IssuerStatus;
use radarek_importer::snapshot::{AlertState, SourceState};
use radarek_importer::{gios, imgw_hydro, DemoData};
use std::path::Path;

fn t(s: &str) -> DateTime<Utc> {
    s.parse().unwrap()
}
fn root() -> &'static Path {
    Path::new(concat!(env!("CARGO_MANIFEST_DIR"), "/.."))
}
fn example(name: &str) -> String {
    std::fs::read_to_string(root().join("examples/gios").join(name)).unwrap()
}
fn body(name: &str) -> Fetch {
    Fetch::Body(example(name))
}
fn boundaries() -> Boundaries {
    Boundaries::from_geojson(&std::fs::read_to_string(root().join("web/public/geo/powiaty.geojson")).unwrap()).unwrap()
}
fn page(state: &FeedState, at: &str) -> DemoData {
    view(state, boundaries(), t(at)).unwrap()
}

const EVENING: &str = "2026-12-21T19:30:00Z";

#[test]
fn a_notice_becomes_a_measurement_at_its_station() {
    let revs = gios::parse_feed(&example("01-dwa-powiadomienia.json"), t(EVENING)).unwrap().shown;
    assert_eq!(revs.iter().map(|r| r.event.as_str()).collect::<Vec<_>>(), ["9002", "9003"], "the old one is left out");
    let r = &revs[0];
    assert_eq!(r.title.as_deref(), Some("PM10: przekroczony poziom informowania"));
    assert_eq!(r.areas, ["0210"], "Lubań lies in powiat lubański");
    assert_eq!(r.time, t("2026-12-21T05:02:17Z"));
    // 27 hours after publication, Radarek's own rule.
    assert_eq!(r.valid_until, Some(t("2026-12-22T08:02:17Z")));
    let m = r.measurement.as_ref().unwrap();
    assert_eq!((m.station.as_deref(), m.value, m.hours), (Some("Lubań, ul. Ludowa"), Some(109.8), Some(24)));
    // Midnight in Poland, 20 December.
    assert_eq!(m.from, t("2026-12-19T23:00:00Z"));
    assert!(revs[1].text.starts_with("Zalecenia: Zalecenie testowe"));
}

#[test]
fn every_station_in_the_index_has_a_county_from_prg() {
    let b = boundaries();
    let list: serde_json::Value = serde_json::from_str(include_str!("../data/gios-stations.json")).unwrap();
    let list = list.as_array().unwrap();
    assert!(list.len() > 250);
    for s in list {
        assert!(b.get(s["teryt"].as_str().unwrap()).is_some(), "{s}");
    }
}

#[test]
fn a_notice_ends_by_the_display_rule_and_is_not_withdrawn() {
    let mut state = FeedState::default();
    gios::apply(&mut state, t(EVENING), body("01-dwa-powiadomienia.json"));
    let later = "2026-12-22T08:30:00Z";
    let out = gios::apply(&mut state, t(later), body("01-dwa-powiadomienia.json"));
    assert_eq!((out.new.len(), out.withdrawn.len(), out.rejected), (0, 0, None));
    let data = page(&state, later);
    assert!(data.snapshots.last().unwrap().alerts.iter().all(|a| a.state == AlertState::Expired));
}

#[test]
fn a_notice_published_late_is_not_shown_as_news() {
    let mut list: serde_json::Value = serde_json::from_str(&example("03-bez-jednego.json")).unwrap();
    // The day measured is five days before the publication.
    list[1]["timestampValue"] = serde_json::json!(1797721200000i64 - 5 * 86_400_000);
    assert_eq!(gios::parse_feed(&list.to_string(), t(EVENING)).unwrap().shown, vec![]);
}

#[test]
fn an_added_description_makes_a_version_and_a_missing_notice_is_withdrawn() {
    let mut state = FeedState::default();
    gios::apply(&mut state, t("2026-12-21T19:00:00Z"), body("01-dwa-powiadomienia.json"));
    let same = gios::apply(&mut state, t("2026-12-21T19:10:00Z"), body("01-dwa-powiadomienia.json"));
    assert_eq!(same.unchanged, 2);
    let updated = gios::apply(&mut state, t("2026-12-21T19:20:00Z"), body("02-uzupelniony-opis.json"));
    assert_eq!((updated.updated, updated.unchanged), (vec!["9002".to_string()], 1));
    let mut switched_off: serde_json::Value = serde_json::from_str(&example("02-uzupelniony-opis.json")).unwrap();
    switched_off[2]["active"] = serde_json::json!(false);
    let gone = gios::apply(&mut state, t("2026-12-21T19:30:00Z"), Fetch::Body(switched_off.to_string()));
    assert_eq!(gone.withdrawn, ["9003"], "active: false counts as no longer listed");
    assert_eq!(state.revisions.last().unwrap().status, IssuerStatus::Withdrawn);
}

#[test]
fn an_unknown_station_stays_unassigned() {
    let mut state = FeedState::default();
    gios::apply(&mut state, t(EVENING), body("nieznana-stacja.json"));
    let data = page(&state, EVENING);
    assert_eq!(data.unassigned[0].area, "stacja GIOŚ 999999");
    let alert = &data.snapshots[0].alerts[0];
    assert!(alert.areas.is_empty() && alert.state == AlertState::Active);
}

#[test]
fn a_broken_response_changes_nothing_and_each_source_keeps_its_status() {
    let mut state = FeedState::default();
    gios::apply(&mut state, t("2026-12-21T19:00:00Z"), body("01-dwa-powiadomienia.json"));
    let before = state.revisions.clone();
    let repeated = {
        let mut l: serde_json::Value = serde_json::from_str(&example("03-bez-jednego.json")).unwrap();
        l[0] = l[1].clone();
        l.to_string()
    };
    for (i, bad) in ["[{\"id\": 1}]", "{}", "<html>", &repeated].into_iter().enumerate() {
        let at = t("2026-12-21T19:10:00Z") + chrono::Duration::minutes(i as i64);
        let out = gios::apply(&mut state, at, Fetch::Body(bad.into()));
        assert!(out.rejected.unwrap().starts_with("invalid_response: "), "{bad}");
    }
    assert_eq!(state.revisions, before);
    imgw_hydro::apply(&mut state, t("2026-12-21T21:00:00Z"), Fetch::Body("[]".into()));
    let data = page(&state, "2026-12-21T21:00:00Z");
    let states: Vec<_> = data.snapshots.last().unwrap().sources.iter().map(|s| (s.id.as_str(), s.state)).collect();
    assert_eq!(
        states,
        [("imgw-meteo", SourceState::Never), ("imgw-hydro", SourceState::Current), ("gios-air", SourceState::Stale)]
    );
}

const DAY_MS: i64 = 86_400_000;

fn json(name: &str) -> serde_json::Value {
    serde_json::from_str(&example(name)).unwrap()
}

#[test]
fn the_next_days_notice_replaces_the_stations_older_one() {
    let mut state = FeedState::default();
    gios::apply(&mut state, t(EVENING), body("01-dwa-powiadomienia.json"));
    let mut next = json("01-dwa-powiadomienia.json");
    let mut newer = next[1].clone();
    newer["id"] = 9010.into();
    for key in ["timestampValue", "timestampCreated"] {
        newer[key] = (newer[key].as_i64().unwrap() + DAY_MS).into();
    }
    next.as_array_mut().unwrap().push(newer);
    // 6:30 in Poland: yesterday's notice is still within its 27 hours.
    let at = "2026-12-22T05:30:00Z";
    gios::apply(&mut state, t(at), Fetch::Body(next.to_string()));
    let data = page(&state, at);
    let snap = data.snapshots.last().unwrap();
    let states: Vec<_> = snap.alerts.iter().map(|a| (a.event.as_str(), a.state)).collect();
    assert_eq!(states, [("9002", AlertState::Expired), ("9003", AlertState::Active), ("9010", AlertState::Active)]);
    assert_eq!(snap.sources.iter().find(|s| s.id == "gios-air").unwrap().alert_count, 2);
    assert_eq!(snap.by_area["0210"].iter().filter(|a| a.covers_now).count(), 1);
    // The page ages alerts by `valid_until`, so it holds the moment of replacement.
    assert_eq!(snap.alerts[0].valid_until, Some(t("2026-12-22T05:02:17Z")));
}

#[test]
fn a_broken_old_entry_does_not_block_new_ones_but_a_broken_new_one_does() {
    let mut list = json("01-dwa-powiadomienia.json");
    list[0]["sensor"] = serde_json::Value::Null;
    assert_eq!(gios::parse_feed(&list.to_string(), t(EVENING)).unwrap().shown.len(), 2);
    list[1]["sensor"] = serde_json::Value::Null;
    assert!(gios::parse_feed(&list.to_string(), t(EVENING)).unwrap_err().starts_with("9002: "));
}

#[test]
fn another_kind_of_notice_is_left_out_and_logged() {
    let mut state = FeedState::default();
    let mut list = json("01-dwa-powiadomienia.json");
    list[1]["alarmExcType"]["sdValue"] = "Ryzyko przekroczenia".into();
    let out = gios::apply(&mut state, t(EVENING), Fetch::Body(list.to_string()));
    assert_eq!(
        (out.new, out.skipped),
        (vec!["9003".to_string()], vec!["9002: kind \"Ryzyko przekroczenia\"".to_string()])
    );
}

#[test]
fn a_changed_value_is_named_and_dated_by_the_check() {
    let mut state = FeedState::default();
    gios::apply(&mut state, t("2026-12-21T19:00:00Z"), body("01-dwa-powiadomienia.json"));
    let mut list = json("01-dwa-powiadomienia.json");
    list[1]["maxConcentration"] = 104.2.into();
    gios::apply(&mut state, t(EVENING), Fetch::Body(list.to_string()));
    let data = page(&state, EVENING);
    let last = data.snapshots.last().unwrap().alerts[0].history.last().unwrap();
    let change = &last.change.as_ref().unwrap().fields[..];
    assert_eq!(change.len(), 1);
    assert_eq!(
        (change[0].field, change[0].from.as_deref(), change[0].to.as_deref()),
        ("value", Some("109.8"), Some("104.2"))
    );
    assert_eq!(last.observed_at, Some(t(EVENING)));
}

#[test]
fn state_from_a_newer_build_is_still_readable() {
    let mut state = FeedState::default();
    gios::apply(&mut state, t(EVENING), body("01-dwa-powiadomienia.json"));
    let mut json = serde_json::to_value(&state).unwrap();
    json["revisions"][0]["added_later"] = true.into();
    json["revisions"][1]["source"] = "added-later".into();
    let state: FeedState = serde_json::from_value(json).unwrap();
    assert_eq!(page(&state, EVENING).snapshots[0].alerts.len(), 1);
}
