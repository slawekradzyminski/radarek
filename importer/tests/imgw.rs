//! IMGW meteo adapter on fictional responses shaped like the live feed.

use chrono::{DateTime, NaiveDateTime, Utc};
use radarek_importer::areas::Boundaries;
use radarek_importer::feed::{self, FeedState, Fetch};
use radarek_importer::model::IssuerStatus;
use radarek_importer::snapshot::{AlertState, SourceState};
use radarek_importer::DemoData;
use radarek_importer::{live_view, polish_time};
use std::collections::BTreeMap;
use std::io::{Read, Write};
use std::net::TcpListener;
use std::path::PathBuf;

const FOG: &str = "Fk20261221090500001";
const FROST: &str = "Fk20261221091000002";

fn root() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("..")
}

fn fixture(name: &str) -> Fetch {
    Fetch::Body(std::fs::read_to_string(root().join("examples/imgw").join(name)).unwrap())
}

fn boundaries() -> Boundaries {
    Boundaries::from_geojson(&std::fs::read_to_string(root().join("web/public/geo/powiaty.geojson")).unwrap()).unwrap()
}

fn t(s: &str) -> DateTime<Utc> {
    s.parse().unwrap()
}

fn view(state: &FeedState, at: &str) -> DemoData {
    live_view::view(state, boundaries(), t(at)).unwrap()
}

/// (key, revision, state) of every alert at the last moment of the view.
fn alerts(data: &DemoData) -> Vec<(String, u32, AlertState)> {
    let snap = data.snapshots.last().unwrap();
    snap.alerts.iter().map(|a| (a.event.clone(), a.revision, a.state)).collect()
}

fn local(s: &str) -> NaiveDateTime {
    NaiveDateTime::parse_from_str(s, "%Y-%m-%d %H:%M:%S").unwrap()
}

#[test]
fn feed_times_are_polish_local_time() {
    // Live sample 21.12.2026: id Sk20261221103802859 (10:38 UTC), opublikowano 11:38.
    assert_eq!(polish_time::parse_local("2026-12-21 11:38:00").unwrap(), t("2026-12-21T10:38:00Z"));
    assert_eq!(polish_time::parse_local("2026-07-01 12:00:00").unwrap(), t("2026-07-01T10:00:00Z"));
    assert_eq!(polish_time::parse_local("2026-12-21 11:38").unwrap(), t("2026-12-21T10:38:00Z"));
    // Clocks change on the last Sundays of March and October.
    assert_eq!(polish_time::warsaw_to_utc(local("2026-03-29 01:59:00")).unwrap(), t("2026-03-29T00:59:00Z"));
    assert_eq!(polish_time::warsaw_to_utc(local("2026-03-29 03:00:00")).unwrap(), t("2026-03-29T01:00:00Z"));
    assert!(polish_time::warsaw_to_utc(local("2026-03-29 02:30:00")).is_err(), "skipped hour");
    // The repeated October hour reads as summer time.
    assert_eq!(polish_time::warsaw_to_utc(local("2026-10-25 02:30:00")).unwrap(), t("2026-10-25T00:30:00Z"));
    assert_eq!(polish_time::warsaw_to_utc(local("2026-10-25 03:00:00")).unwrap(), t("2026-10-25T02:00:00Z"));
    assert!(polish_time::parse_local("21.12.2026 11:38").is_err());
}

#[test]
fn teryt_codes_point_to_the_right_counties() {
    let mut s = FeedState::default();
    let r = s.apply(t("2026-12-21T09:30:00Z"), fixture("01-dwa-ostrzezenia.json"));
    assert_eq!(r.rejected, None);
    assert_eq!(r.new, vec![FOG, FROST]);

    let data = view(&s, "2026-12-21T09:30:00Z");
    assert!(data.unassigned.is_empty());
    let label = |c: &str| data.areas[c].label.clone();
    assert_eq!(label("1216"), "powiat tarnowski");
    assert_eq!(label("1263"), "Tarnów");
    assert_eq!(label("1201"), "powiat bocheński");
    assert_eq!(label("0201"), "powiat bolesławiecki", "leading zero kept");
    assert_eq!(label("0261"), "Jelenia Góra");
    assert_eq!(label("3064"), "Poznań");

    let snap = data.snapshots.last().unwrap();
    let fog = snap.alerts.iter().find(|a| a.event == FOG).unwrap();
    assert_eq!(fog.areas, vec!["1201", "1216", "1263"]);
    assert_eq!(fog.title.as_deref(), Some("Gęsta mgła"));
    assert_eq!(fog.level.as_deref(), Some("1"));
    assert_eq!(fog.probability.as_deref(), Some("80"));
    assert_eq!(fog.issued_by.as_deref(), Some("Biuro testowe (fikcyjne)"));
    assert_eq!(fog.comment, None, "„Brak.” is not a comment");
    assert_eq!(fog.issued_at, t("2026-12-21T09:05:00Z"));
    assert_eq!(fog.valid_from, Some(t("2026-12-21T15:00:00Z")));
    assert_eq!(fog.valid_until, Some(t("2026-12-22T09:00:00Z")));
    // Published, but starts at 16:00 Polish time.
    assert_eq!(fog.state, AlertState::Upcoming);
    assert!(!snap.by_area["1263"][0].covers_now);

    let frost = snap.alerts.iter().find(|a| a.event == FROST).unwrap();
    assert!(frost.comment.as_deref().unwrap().starts_with("Fikcyjny komentarz"));

    // The same set once the fog is in force: Tarnów and both counties, not Kraków.
    let mut later = s.clone();
    later.apply(t("2026-12-21T15:30:00Z"), fixture("01-dwa-ostrzezenia.json"));
    let data = view(&later, "2026-12-21T15:30:00Z");
    let snap = data.snapshots.last().unwrap();
    for code in ["1216", "1263", "1201"] {
        assert!(snap.by_area[code].iter().any(|a| a.key.ends_with(FOG) && a.covers_now), "{code}");
    }
    assert!(!snap.by_area.contains_key("1261"), "Kraków not covered");
}

#[test]
fn unknown_teryt_code_is_reported_not_guessed() {
    let body = match fixture("01-dwa-ostrzezenia.json") {
        Fetch::Body(b) => b.replace("\"3064\"", "\"9999\""),
        _ => unreachable!(),
    };
    let mut s = FeedState::default();
    assert_eq!(s.apply(t("2026-12-21T09:30:00Z"), Fetch::Body(body)).rejected, None);
    let data = view(&s, "2026-12-21T09:30:00Z");
    assert_eq!(data.unassigned.len(), 1);
    assert_eq!(data.unassigned[0].area, "9999");
    let frost = &data.snapshots[0].alerts.iter().find(|a| a.event == FROST).unwrap();
    assert_eq!(frost.areas, vec!["0201", "0261"]);
    assert_eq!(frost.unassigned, vec!["9999"]);
}

#[test]
fn repeated_response_adds_nothing() {
    let mut s = FeedState::default();
    s.apply(t("2026-12-21T09:30:00Z"), fixture("01-dwa-ostrzezenia.json"));
    let r = s.apply(t("2026-12-21T09:45:00Z"), fixture("01-dwa-ostrzezenia.json"));
    assert_eq!((r.new.len(), r.updated.len(), r.unchanged, r.rejected), (0, 0, 2, None));
    assert_eq!(s.revisions.len(), 2);
    assert!(s.checks.iter().all(|c| c.ok));
    let data = view(&s, "2026-12-21T09:45:00Z");
    let at = |i: usize| -> Vec<(String, u32)> {
        data.snapshots[i].alerts.iter().map(|a| (a.event.clone(), a.revision)).collect()
    };
    assert_eq!(data.snapshots.len(), 2);
    assert_eq!(at(0), at(1));
}

#[test]
fn reordered_teryt_list_is_not_a_new_revision() {
    // Seen in the live feed on 21.12.2026: the same 80 codes in another order.
    let mut s = FeedState::default();
    s.apply(t("2026-12-21T09:30:00Z"), fixture("01-dwa-ostrzezenia.json"));
    let Fetch::Body(b) = fixture("01-dwa-ostrzezenia.json") else { unreachable!() };
    let mut feed: serde_json::Value = serde_json::from_str(&b).unwrap();
    for w in feed.as_array_mut().unwrap() {
        w["teryt"].as_array_mut().unwrap().reverse();
    }
    let body = feed.to_string();
    let r = s.apply(t("2026-12-21T09:45:00Z"), Fetch::Body(body));
    assert_eq!((r.updated.len(), r.unchanged), (0, 2));
}

#[test]
fn changed_content_becomes_a_new_revision() {
    let mut s = FeedState::default();
    s.apply(t("2026-12-21T09:30:00Z"), fixture("01-dwa-ostrzezenia.json"));
    let r = s.apply(t("2026-12-21T10:30:00Z"), fixture("02-aktualizacja.json"));
    assert_eq!((r.updated.clone(), r.unchanged), (vec![FOG.to_string()], 1));

    let data = view(&s, "2026-12-21T10:30:00Z");
    let fog = data.snapshots.last().unwrap().alerts.iter().find(|a| a.event == FOG).unwrap().clone();
    assert_eq!((fog.revision, fog.level.as_deref()), (2, Some("2")));
    assert_eq!(fog.issued_at, t("2026-12-21T10:20:00Z"));
    let change = fog.history[1].change.as_ref().unwrap();
    assert_eq!(change.added, vec!["1206"]);
    assert!(change.removed.is_empty());
    assert_eq!(change.status_from, Some(IssuerStatus::Active));
    assert!(change.text_changed);
    // The earlier moment still shows revision 1.
    let first = data.snapshots[0].alerts.iter().find(|a| a.event == FOG).unwrap();
    assert_eq!(first.revision, 1);
}

fn assert_last_view_kept(fetch: Fetch, why: &str) {
    let mut s = FeedState::default();
    s.apply(t("2026-12-21T15:30:00Z"), fixture("01-dwa-ostrzezenia.json"));
    let before = alerts(&view(&s, "2026-12-21T15:30:00Z"));
    let revisions = s.revisions.clone();

    let r = s.apply(t("2026-12-21T16:00:00Z"), fetch);
    assert!(r.rejected.as_deref().unwrap().contains(why), "{:?}", r.rejected);
    assert_eq!(s.revisions, revisions, "no revision added or withdrawn");
    let data = view(&s, "2026-12-21T16:00:00Z");
    assert_eq!(alerts(&data), before);
    let src = &data.snapshots.last().unwrap().sources[0];
    assert_eq!(src.state, SourceState::Current, "90 minutes have not passed");
    assert_eq!(src.last_success, Some(t("2026-12-21T15:30:00Z")));
    assert!(src.last_error.as_deref().unwrap().contains(why));
    assert_eq!(src.alert_count, 1, "fog in force, frost starts at 20:00");

    // Still failing past the threshold: the same alerts, marked as not current.
    s.apply(t("2026-12-21T17:15:00Z"), Fetch::Failed("http: HTTP 500".into()));
    let data = view(&s, "2026-12-21T17:15:00Z");
    assert_eq!(alerts(&data), before);
    assert_eq!(data.snapshots.last().unwrap().sources[0].state, SourceState::Stale);
}

#[test]
fn http_500_keeps_the_last_valid_view() {
    assert_last_view_kept(Fetch::Failed("http: HTTP 500".into()), "http: HTTP 500");
}

#[test]
fn broken_json_keeps_the_last_valid_view() {
    assert_last_view_kept(fixture("uszkodzony.json"), "invalid_response: invalid JSON");
}

#[test]
fn invalid_teryt_rejects_the_whole_response() {
    assert_last_view_kept(fixture("zly-teryt.json"), "is not a county TERYT code");
}

#[test]
fn timeout_keeps_the_last_valid_view() {
    assert_last_view_kept(Fetch::Failed("timeout: no answer within 20 s".into()), "timeout:");
}

#[test]
fn delayed_older_copy_does_not_undo_a_newer_version() {
    let mut s = FeedState::default();
    s.apply(t("2026-12-21T09:30:00Z"), fixture("01-dwa-ostrzezenia.json"));
    s.apply(t("2026-12-21T10:30:00Z"), fixture("02-aktualizacja.json"));
    let revisions = s.revisions.clone();
    // A cached response from before the update arrives late.
    let r = s.apply(t("2026-12-21T10:45:00Z"), fixture("01-dwa-ostrzezenia.json"));
    assert!(r.rejected.as_deref().unwrap().starts_with("stale_response:"));
    assert_eq!(s.revisions, revisions);
    let data = view(&s, "2026-12-21T10:45:00Z");
    assert!(alerts(&data).contains(&(FOG.into(), 2, AlertState::Upcoming)));
    assert_eq!(data.snapshots.last().unwrap().sources[0].last_success, Some(t("2026-12-21T10:30:00Z")));
}

#[test]
fn check_times_cannot_go_backwards_and_publication_cannot_be_ahead() {
    let mut s = FeedState::default();
    // Published 09:05 UTC, read at 08:00 UTC: a clock is wrong somewhere.
    let r = s.apply(t("2026-12-21T08:00:00Z"), fixture("01-dwa-ostrzezenia.json"));
    assert!(r.rejected.unwrap().starts_with("future_publication:"));
    assert!(s.revisions.is_empty());
    let checks = s.checks.len();
    let r = s.apply(t("2026-12-21T07:00:00Z"), fixture("01-dwa-ostrzezenia.json"));
    assert!(r.rejected.unwrap().starts_with("clock_went_back:"));
    assert_eq!(s.checks.len(), checks, "not recorded");
}

#[test]
fn warning_missing_before_its_end_is_withdrawn_not_cancelled() {
    let mut s = FeedState::default();
    s.apply(t("2026-12-21T15:30:00Z"), fixture("01-dwa-ostrzezenia.json"));
    let r = s.apply(t("2026-12-21T16:30:00Z"), fixture("03-bez-mgly.json"));
    assert_eq!((r.withdrawn.clone(), r.unchanged), (vec![FOG.to_string()], 1));

    let data = view(&s, "2026-12-21T16:30:00Z");
    let snap = data.snapshots.last().unwrap();
    let fog = snap.alerts.iter().find(|a| a.event == FOG).unwrap();
    assert_eq!((fog.revision, fog.state), (2, AlertState::Withdrawn));
    assert_eq!(fog.issued_at, t("2026-12-21T16:30:00Z"), "time it was found missing");
    assert_eq!(fog.areas, vec!["1201", "1216", "1263"], "areas kept for the history");
    assert!(snap.by_area["1263"].iter().all(|a| !a.covers_now));
    assert_eq!(snap.sources[0].alert_count, 0, "frost starts at 20:00");

    // Listed again: a new revision, in force again.
    let r = s.apply(t("2026-12-21T17:00:00Z"), fixture("01-dwa-ostrzezenia.json"));
    assert_eq!((r.updated, r.rejected), (vec![FOG.to_string()], None));
    let data = view(&s, "2026-12-21T17:00:00Z");
    assert!(alerts(&data).contains(&(FOG.into(), 3, AlertState::Active)));
}

#[test]
fn warning_missing_after_its_end_simply_expires() {
    let mut s = FeedState::default();
    s.apply(t("2026-12-21T15:30:00Z"), fixture("01-dwa-ostrzezenia.json"));
    // Fog ended 22.12 10:00, frost 23.12 08:00 Polish time.
    let r = s.apply(t("2026-12-23T07:30:00Z"), fixture("pusta-lista.json"));
    assert_eq!((r.withdrawn.len(), r.rejected), (0, None));
    let data = view(&s, "2026-12-23T07:30:00Z");
    assert_eq!(alerts(&data), vec![(FOG.into(), 1, AlertState::Expired), (FROST.into(), 1, AlertState::Expired)]);
}

#[test]
fn empty_list_is_a_valid_answer() {
    let mut s = FeedState::default();
    s.apply(t("2026-12-21T15:30:00Z"), fixture("01-dwa-ostrzezenia.json"));
    let r = s.apply(t("2026-12-21T16:00:00Z"), fixture("pusta-lista.json"));
    assert_eq!(r.withdrawn, vec![FOG, FROST]);
    let data = view(&s, "2026-12-21T16:00:00Z");
    let src = &data.snapshots.last().unwrap().sources[0];
    assert_eq!((src.state, src.alert_count, src.last_error.clone()), (SourceState::Current, 0, None));

    // Never read: no data, which is different from an empty list.
    let data = view(&FeedState::default(), "2026-12-21T16:00:00Z");
    let src = &data.snapshots[0].sources[0];
    assert_eq!((src.state, src.alert_count), (SourceState::Never, 0));
}

#[test]
fn a_message_that_there_are_no_warnings_is_an_empty_list() {
    let mut s = FeedState::default();
    s.apply(t("2026-12-21T15:30:00Z"), fixture("01-dwa-ostrzezenia.json"));
    // Any other object is not a list: nothing disappears.
    for other in [
        r#"{"message":"Błąd serwera"}"#,
        r#"{"message":"Brak ostrzeżeń meteorologicznych","error":"timeout"}"#,
        r#"{}"#,
    ] {
        let r = s.apply(t("2026-12-21T15:40:00Z"), Fetch::Body(other.into()));
        assert!(r.rejected.is_some(), "{other}");
        assert!(r.withdrawn.is_empty());
    }
    let r = s.apply(t("2026-12-21T16:00:00Z"), fixture("brak-ostrzezen.json"));
    assert_eq!((r.withdrawn, r.rejected), (vec![FOG.to_string(), FROST.to_string()], None));
    let data = view(&s, "2026-12-21T16:00:00Z");
    let src = &data.snapshots.last().unwrap().sources[0];
    assert_eq!((src.state, src.alert_count, src.last_error.clone()), (SourceState::Current, 0, None));
}

#[test]
fn state_survives_a_restart() {
    let mut s = FeedState::default();
    s.apply(t("2026-12-21T09:30:00Z"), fixture("01-dwa-ostrzezenia.json"));
    s.apply(t("2026-12-21T10:00:00Z"), Fetch::Failed("http: HTTP 500".into()));
    s.apply(t("2026-12-21T10:30:00Z"), fixture("02-aktualizacja.json"));
    let text = serde_json::to_string(&s).unwrap();
    let mut back: FeedState = serde_json::from_str(&text).unwrap();
    assert_eq!(back, s);
    // Same response after the restart is still a duplicate.
    assert_eq!(back.apply(t("2026-12-21T10:45:00Z"), fixture("02-aktualizacja.json")).unchanged, 2);
}

/// A local server that answers each connection with `reply` (or never, if None).
fn serve(reply: Option<&'static str>) -> String {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let addr = listener.local_addr().unwrap();
    std::thread::spawn(move || {
        for stream in listener.incoming() {
            let mut stream = stream.unwrap();
            let mut buf = [0u8; 1024];
            let _ = stream.read(&mut buf);
            match reply {
                Some(r) => {
                    let _ = stream.write_all(r.as_bytes());
                }
                None => std::thread::sleep(std::time::Duration::from_secs(5)),
            }
        }
    });
    format!("http://{addr}/api/data/warningsmeteo")
}

#[test]
fn fetch_reports_http_errors_and_timeouts() {
    let url = serve(Some("HTTP/1.1 500 Internal Server Error\r\ncontent-length: 0\r\nconnection: close\r\n\r\n"));
    assert!(matches!(feed::fetch(&url, 5), Fetch::Failed(e) if e == "http: HTTP 500"));

    let url = serve(None);
    let started = std::time::Instant::now();
    assert!(matches!(feed::fetch(&url, 1), Fetch::Failed(e) if e.starts_with("timeout:")));
    assert!(started.elapsed() < std::time::Duration::from_secs(4));

    let url = serve(Some(
        "HTTP/1.1 200 OK\r\ncontent-type: application/json\r\ncontent-length: 2\r\nconnection: close\r\n\r\n[]",
    ));
    assert!(matches!(feed::fetch(&url, 5), Fetch::Body(b) if b == "[]"));

    // Review 2: a partial response is not the full list, even with a valid body.
    let url = serve(Some("HTTP/1.1 206 Partial Content\r\ncontent-type: application/json\r\ncontent-length: 2\r\nconnection: close\r\n\r\n[]"));
    assert!(matches!(feed::fetch(&url, 5), Fetch::Failed(e) if e == "http: HTTP 206"));
}

#[test]
fn prune_keeps_what_the_page_needs() {
    let mut s = FeedState::default();
    s.apply(t("2026-12-21T15:30:00Z"), fixture("01-dwa-ostrzezenia.json"));
    for h in 0..4 {
        s.apply(t(&format!("2026-12-24T1{h}:00:00Z")), Fetch::Failed("http: HTTP 500".into()));
    }
    // Fog ended 22.12 09:00 UTC, frost 23.12 07:00 UTC: both more than 48 h before 25.12 08:00.
    s.prune(t("2026-12-25T08:00:00Z"));
    assert!(s.revisions.is_empty());
    let kept: Vec<_> = s.checks.iter().map(|c| (c.at, c.ok)).collect();
    assert_eq!(kept[0], (t("2026-12-21T15:30:00Z"), true), "last success kept");
    assert_eq!(kept.len(), 5);

    // A warning still in force is never dropped.
    let mut s = FeedState::default();
    s.apply(t("2026-12-21T15:30:00Z"), fixture("01-dwa-ostrzezenia.json"));
    s.prune(t("2026-12-22T08:00:00Z"));
    assert_eq!(s.revisions.len(), 2);
}

/// Review 2: the sequence 01 → 02 → 03 → (01 or 02) at 15:00–15:30 UTC.
fn review_sequence(last: &str) -> (FeedState, Vec<feed::Applied>) {
    let mut s = FeedState::default();
    let mut applied = Vec::new();
    for (at, file) in [
        ("2026-12-21T15:00:00Z", "01-dwa-ostrzezenia.json"),
        ("2026-12-21T15:10:00Z", "02-aktualizacja.json"),
        ("2026-12-21T15:20:00Z", "03-bez-mgly.json"),
        ("2026-12-21T15:30:00Z", last),
    ] {
        applied.push(s.apply(t(at), fixture(file)));
    }
    (s, applied)
}

/// Fog at every moment of a view: (moment, revision, state, areas).
fn fog_by_moment(data: &DemoData) -> Vec<(DateTime<Utc>, u32, AlertState, Vec<String>)> {
    data.snapshots
        .iter()
        .map(|snap| {
            let fog = snap.alerts.iter().find(|a| a.event == FOG).unwrap();
            (snap.at, fog.revision, fog.state, fog.areas.clone())
        })
        .collect()
}

#[test]
fn older_copy_cannot_return_after_the_warning_disappeared() {
    let (s, applied) = review_sequence("01-dwa-ostrzezenia.json");
    assert!(applied[3].rejected.as_deref().unwrap().starts_with("stale_response:"), "{:?}", applied[3]);
    let data = view(&s, "2026-12-21T15:30:00Z");
    let last = fog_by_moment(&data).pop().unwrap();
    assert_eq!((last.1, last.2), (3, AlertState::Withdrawn), "still gone, not version 1 again");
    assert_eq!(data.snapshots.last().unwrap().sources[0].last_success, Some(t("2026-12-21T15:20:00Z")));
}

#[test]
fn the_last_published_version_may_return_after_it_disappeared() {
    let (s, applied) = review_sequence("02-aktualizacja.json");
    assert_eq!((applied[3].updated.clone(), applied[3].rejected.clone()), (vec![FOG.to_string()], None));
    let data = view(&s, "2026-12-21T15:30:00Z");
    let last = fog_by_moment(&data).pop().unwrap();
    assert_eq!((last.1, last.2, last.3.len()), (4, AlertState::Active, 4));
}

#[test]
fn later_checks_do_not_rewrite_earlier_moments() {
    let mut s = FeedState::default();
    let mut seen: BTreeMap<DateTime<Utc>, (u32, AlertState, Vec<String>)> = BTreeMap::new();
    for (at, file) in [
        ("2026-12-21T15:00:00Z", "01-dwa-ostrzezenia.json"),
        ("2026-12-21T15:10:00Z", "02-aktualizacja.json"),
        ("2026-12-21T15:20:00Z", "03-bez-mgly.json"),
        ("2026-12-21T15:30:00Z", "02-aktualizacja.json"),
    ] {
        s.apply(t(at), fixture(file));
        for (moment, rev, state, areas) in fog_by_moment(&view(&s, at)) {
            let now = (rev, state, areas);
            let first = seen.entry(moment).or_insert_with(|| now.clone());
            assert_eq!(*first, now, "moment {moment} changed after the check at {at}");
        }
    }
    let expected: Vec<(u32, AlertState, usize)> = seen.values().map(|(r, st, a)| (*r, *st, a.len())).collect();
    assert_eq!(
        expected,
        vec![
            (1, AlertState::Active, 3),
            (2, AlertState::Active, 4),
            (3, AlertState::Withdrawn, 4),
            (4, AlertState::Active, 4),
        ]
    );
}

/// One cron cycle as the Worker runs it: apply, prune, then the page file
/// built on top of the previous one.
fn cycle(s: &mut FeedState, previous: &mut Option<serde_json::Value>, at: &str, fetch: Fetch) {
    s.apply(t(at), fetch);
    s.prune(t(at));
    *previous = Some(live_view::view_keeping(s, boundaries(), t(at), previous.as_ref()).unwrap());
}

fn moment<'a>(view: &'a serde_json::Value, at: &str) -> &'a serde_json::Value {
    let at = t(at).to_rfc3339_opts(chrono::SecondsFormat::AutoSi, true);
    view["snapshots"]
        .as_array()
        .unwrap()
        .iter()
        .find(|s| s["at"] == at.as_str())
        .unwrap_or_else(|| panic!("no moment {at}"))
}

#[test]
fn review_3_pruning_does_not_rewrite_an_earlier_moment() {
    let (mut s, mut v) = (FeedState::default(), None);
    cycle(&mut s, &mut v, "2026-12-21T15:00:00Z", fixture("01-dwa-ostrzezenia.json"));
    cycle(&mut s, &mut v, "2026-12-23T14:50:00Z", Fetch::Failed("http: HTTP 500".into()));
    let before = moment(v.as_ref().unwrap(), "2026-12-23T14:50:00Z").clone();
    assert_eq!(before["sources"][0]["state"], "stale");
    assert_eq!(before["alerts"].as_array().unwrap().len(), 2);

    // The source recovers; pruning drops the 21.12 check the 14:50 moment relied on.
    cycle(&mut s, &mut v, "2026-12-23T15:10:00Z", fixture("02-aktualizacja.json"));
    assert!(s.checks.iter().all(|c| c.at > t("2026-12-21T15:00:00Z")), "the old check is pruned");
    assert_eq!(*moment(v.as_ref().unwrap(), "2026-12-23T14:50:00Z"), before);
}

#[test]
fn review_3_state_from_before_observed_at_does_not_rewrite_an_earlier_moment() {
    let (mut s, mut v) = (FeedState::default(), None);
    cycle(&mut s, &mut v, "2026-12-21T15:00:00Z", fixture("01-dwa-ostrzezenia.json"));
    cycle(&mut s, &mut v, "2026-12-21T15:10:00Z", fixture("02-aktualizacja.json"));
    let fog_at_15 = |v: &serde_json::Value| {
        moment(v, "2026-12-21T15:00:00Z")["alerts"].as_array().unwrap().iter().find(|a| a["event"] == FOG).unwrap()
            ["areas"]
            .as_array()
            .unwrap()
            .len()
    };
    assert_eq!(fog_at_15(v.as_ref().unwrap()), 3);
    // A state saved by the version before observed_at existed.
    for r in &mut s.revisions {
        r.observed_at = None;
    }
    cycle(&mut s, &mut v, "2026-12-21T15:20:00Z", fixture("03-bez-mgly.json"));
    assert_eq!(fog_at_15(v.as_ref().unwrap()), 3, "still the three counties seen at 15:00");
}

#[test]
fn review_3_publication_up_to_15_minutes_ahead_is_tolerated_not_more() {
    // 02 with the fog published at 16:15 or 16:15:01 Polish time, read at 16:00.
    let ahead = |published: &str| {
        let body = std::fs::read_to_string(root().join("examples/imgw/02-aktualizacja.json"))
            .unwrap()
            .replace("2026-12-21 11:20:00", published);
        let mut s = FeedState::default();
        s.apply(t("2026-12-21T15:00:00Z"), Fetch::Body(body))
    };
    assert_eq!(ahead("2026-12-21 16:15:00").rejected, None);
    assert!(ahead("2026-12-21 16:15:01").rejected.unwrap().starts_with("future_publication:"));
}

#[test]
fn a_raised_level_is_named_in_the_history() {
    let text =
        std::fs::read_to_string(concat!(env!("CARGO_MANIFEST_DIR"), "/../examples/imgw/01-dwa-ostrzezenia.json"))
            .unwrap();
    let mut list: serde_json::Value = serde_json::from_str(&text).unwrap();
    let mut s = FeedState::default();
    s.apply(t("2026-12-21T15:00:00Z"), Fetch::Body(list.to_string()));
    list[0]["stopien"] = "3".into();
    s.apply(t("2026-12-21T15:10:00Z"), Fetch::Body(list.to_string()));
    let data = view(&s, "2026-12-21T15:10:00Z");
    let id = list[0]["id"].as_str().unwrap();
    let alert = data.snapshots.last().unwrap().alerts.iter().find(|a| a.event == id).unwrap();
    let change = &alert.history[1].change.as_ref().unwrap().fields;
    assert_eq!((change[0].field, change[0].to.as_deref(), change.len()), ("level", Some("3"), 1));
}
