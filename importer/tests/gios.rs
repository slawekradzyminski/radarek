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
    let revs = gios::parse_feed(&example("01-dwa-powiadomienia.json"), t(EVENING)).unwrap();
    assert_eq!(revs.iter().map(|r| r.event.as_str()).collect::<Vec<_>>(), ["9002", "9003"], "the old one is left out");
    let r = &revs[0];
    assert_eq!(r.title.as_deref(), Some("PM10: przekroczony poziom informowania"));
    assert_eq!(r.areas, ["0210"], "Lubań lies in powiat lubański");
    assert_eq!(r.time, t("2026-12-21T05:02:17Z"));
    // 25 hours after publication, Radarek's own rule.
    assert_eq!(r.valid_until, Some(t("2026-12-22T06:02:17Z")));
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
    let later = "2026-12-22T06:30:00Z";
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
    assert_eq!(gios::parse_feed(&list.to_string(), t(EVENING)).unwrap(), vec![]);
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
