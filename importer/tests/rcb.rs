//! Alert RCB, on fictional articles in the shape gov.pl publishes them.

use chrono::{DateTime, Utc};
use radarek_importer::areas::Boundaries;
use radarek_importer::feed::{FeedState, Fetch};
use radarek_importer::live_view::view;
use radarek_importer::model::{EventRevision, IssuerStatus};
use radarek_importer::rcb::{self, parse_listing};
use radarek_importer::snapshot::AlertState;
use radarek_importer::DemoData;
use serde_json::json;

const WATCH: &str = "„UWAGA! Rosyjski atak powietrzny na Ukrainie. Sytuacja jest monitorowana.&rdquo;";
const THREAT: &str = "„UWAGA! UWAGA! UWAGA! Zagrożenie atakiem z powietrza. Znajdź bezpieczne miejsce.”";
const END: &str = "„UWAGA! Odwołano zagrożenie atakiem z powietrza. Brak zagrożenia na terenie Polski.”";
const EAST: &str = "części województwa lubelskiego - powiaty: Chełm, chełmski, włodawski.";
const BOTH: &str = "części wojew&oacute;dztwa:</p><p>- lubelskiego - powiaty: Chełm, chełmski, włodawski;</p><p>- podkarpackiego - powiaty: Rzesz&oacute;w, rzeszowski.";

fn t(s: &str) -> DateTime<Utc> {
    s.parse().unwrap()
}

fn block(heading: &str, text: &str, to: &str) -> String {
    format!("<p><strong>{heading}</strong></p><p>{text}</p><p>Alert RCB został wysłany do odbiorc&oacute;w na terenie {to}</p><p>-----------</p>")
}

fn article(date: &str, slug: &str, title: &str, blocks: &[String]) -> serde_json::Value {
    let html = format!("<div class=\"editor-content\"><div>{}</div></div>", blocks.concat());
    json!({ "date": date, "path": format!("/web/rcb/{slug}"), "title": title, "html": html })
}

fn listing(articles: &[serde_json::Value]) -> String {
    json!({ "articles": articles }).to_string()
}

/// The air threat article after its first `n` messages; RCB puts new ones on top.
fn air(n: usize) -> serde_json::Value {
    let mut all = [
        block("1. Godz. 16:29", WATCH, BOTH),
        block("2. Godz. 17:28", THREAT, EAST),
        block("3. Godz. 17:41", END, EAST),
        block("4. Aktualizacja - g. 18.05", END, BOTH),
    ][..n]
        .to_vec();
    all.reverse();
    article("19.12.2026", "alert-rcb---zagrozenie-z-powietrza-1912", "Alert RCB - zagrożenie z powietrza (19.12)", &all)
}

fn page(state: &FeedState, at: &str) -> DemoData {
    let geo = concat!(env!("CARGO_MANIFEST_DIR"), "/../web/public/geo/powiaty.geojson");
    view(state, Boundaries::from_geojson(&std::fs::read_to_string(geo).unwrap()).unwrap(), t(at)).unwrap()
}

fn only(body: &str, at: &str) -> EventRevision {
    let mut p = parse_listing(body, t(at)).unwrap();
    assert_eq!(p.alerts.len(), 1, "{:?}", p.notes);
    p.alerts.remove(0)
}

#[test]
fn an_air_threat_followed_from_the_first_message_to_the_end() {
    let mut state = FeedState::default();
    let read = |state: &mut FeedState, n: usize, at: &str| rcb::apply(state, t(at), Fetch::Body(listing(&[air(n)])));
    let covered = |state: &FeedState, at: &str, code: &str| -> Vec<String> {
        let data = page(state, at);
        let snap = data.snapshots.last().unwrap();
        let list = snap.by_area.get(code).into_iter().flatten().filter(|a| a.covers_now);
        list.map(|a| snap.alerts.iter().find(|x| x.key == a.key).unwrap().title.clone().unwrap()).collect()
    };

    let at = "2026-12-19T15:40:00Z";
    assert_eq!(read(&mut state, 1, at).new.len(), 1);
    assert_eq!(covered(&state, at, "0662"), ["Atak powietrzny na Ukrainę"]);
    assert_eq!(covered(&state, at, "1863"), ["Atak powietrzny na Ukrainę"]);

    // The threat replaces the watched attack, but only where it was sent.
    let at = "2026-12-19T16:30:00Z";
    read(&mut state, 2, at);
    assert_eq!(covered(&state, at, "0662"), ["Zagrożenie atakiem z powietrza"]);
    assert_eq!(covered(&state, at, "1863"), ["Atak powietrzny na Ukrainę"]);

    let at = "2026-12-19T16:50:00Z";
    read(&mut state, 3, at);
    assert!(covered(&state, at, "0662").is_empty());
    assert_eq!(covered(&state, at, "1863"), ["Atak powietrzny na Ukrainę"], "the end was sent only to the east");

    let at = "2026-12-19T17:10:00Z";
    read(&mut state, 4, at);
    let data = page(&state, at);
    let alerts = &data.snapshots.last().unwrap().alerts;
    assert!(alerts.iter().all(|a| a.state == AlertState::Cancelled), "{alerts:?}");
    assert!(alerts.iter().all(|a| a.text.starts_with("UWAGA! Odwołano")));
    // The same article again changes nothing.
    assert_eq!(read(&mut state, 4, "2026-12-19T17:20:00Z").unchanged, 2);
}

#[test]
fn an_article_first_read_after_the_end_is_not_in_force() {
    let p = parse_listing(&listing(&[air(4)]), t("2026-12-19T17:10:00Z")).unwrap();
    assert!(!p.alerts.is_empty());
    assert!(p.alerts.iter().all(|a| a.status == IssuerStatus::Cancelled));
    // The next day it is no longer news.
    assert!(parse_listing(&listing(&[air(4)]), t("2026-12-20T17:10:00Z")).unwrap().alerts.is_empty());
}

#[test]
fn an_end_in_a_later_article_closes_the_threat() {
    let end = article(
        "20.12.2026",
        "alert-rcb---zagrozenie-z-powietrza-2012",
        "Alert RCB - zagrożenie z powietrza (20.12)",
        &[block("Godz. 0:40", END, EAST)],
    );
    let p = parse_listing(&listing(&[end, air(2)]), t("2026-12-20T00:00:00Z")).unwrap();
    let threat = p.alerts.iter().find(|a| a.title.as_deref() == Some("Zagrożenie atakiem z powietrza")).unwrap();
    assert_eq!((threat.status, threat.time), (IssuerStatus::Cancelled, t("2026-12-19T23:40:00Z")));
}

#[test]
fn messages_past_midnight_belong_to_the_next_day() {
    let a = article(
        "19.12.2026",
        "a",
        "Alert RCB - zagrożenie z powietrza",
        &[block("Godz. 0:20", THREAT, EAST), block("Godz. 23:10", WATCH, EAST)],
    );
    let p = parse_listing(&listing(&[a]), t("2026-12-20T00:00:00Z")).unwrap();
    let threat = p.alerts.iter().find(|a| a.valid_until > Some(t("2026-12-20T00:00:00Z"))).unwrap();
    assert_eq!(threat.valid_from, Some(t("2026-12-19T23:20:00Z")));
    // No end was announced: the day it is shown for is our rule and says so.
    assert_eq!((threat.valid_until, threat.end_assumed), (Some(t("2026-12-20T23:20:00Z")), true));
}

#[test]
fn an_exercise_has_its_hours_and_is_marked() {
    let a = article(
        "21.12.2026",
        "alert-rcb---trening-2112",
        "Alert RCB - trening z wykorzystaniem syren (21.12)",
        &[block("", "''ĆWICZENIA: Dziś (21.12) w godz. 17-18 na terenie Szczecina odbędzie się trening systemu alarmowania z wykorzystaniem syren.''", "Szczecina i powiatu polickiego (woj. zachodniopomorskie).")],
    );
    let r = only(&listing(&[a]), "2026-12-21T10:00:00Z");
    assert!(r.exercise && !r.end_assumed && r.date_only);
    assert_eq!(r.areas, ["3211", "3262"]);
    assert_eq!((r.valid_from, r.valid_until), (Some(t("2026-12-21T16:00:00Z")), Some(t("2026-12-21T17:00:00Z"))));
    assert!(r.text.starts_with("ĆWICZENIA: Dziś") && r.text.ends_with("syren."), "{}", r.text);
    assert_eq!(r.url.as_deref(), Some("https://www.gov.pl/web/rcb/alert-rcb---trening-2112"));
}

#[test]
fn a_weather_alert_sent_again_to_more_counties_is_one_alert() {
    let text = "\"POGODA: Dziś i jutro (19/20.12) prognozowany jest silny wiatr.\"";
    let a = article(
        "19.12.2026",
        "wiatr",
        "Alert RCB - silny wiatr (19/20.12)",
        &[
            block("Aktualizacja:", text, "powiatów: suskiego i m. Nowy Sącz (woj. małopolskie)."),
            block("", text, "województwa: śląskiego - powiaty: żywiecki oraz małopolskiego - powiat tatrzański."),
        ],
    );
    let r = only(&listing(&[a]), "2026-12-19T12:00:00Z");
    assert_eq!(r.title.as_deref(), Some("Silny wiatr"));
    assert_eq!(r.areas, ["1215", "1217", "1262", "2417"]);
    // Until the end of the last day the text names, midnight in Poland.
    assert_eq!((r.valid_until, r.end_assumed), (Some(t("2026-12-20T23:00:00Z")), true));
}

#[test]
fn what_is_not_understood_is_shown_without_a_county() {
    let odd = [
        (
            "a message without recipients",
            vec![
                "<p>Godz. 17:00</p><p>„Zagrożenie atakiem z powietrza.”</p>".to_owned(),
                block("Godz. 16:00", WATCH, EAST),
            ],
        ),
        ("an unknown place", vec![block("Godz. 16:00", THREAT, "gminy Dorohusk.")]),
        (
            "a threat mixed with weather",
            vec![block("Godz. 16:00", THREAT, EAST), block("Godz. 15:00", "„Silny wiatr.”", EAST)],
        ),
        ("a cancellation of something else", vec![block("", "„Odwołano ostrzeżenie o skażeniu wody.”", EAST)]),
        ("another layout", vec!["<p>Szczegóły wkrótce.</p>".to_owned()]),
        ("no text at all", vec![]),
    ];
    for (why, blocks) in odd {
        let a = article("19.12.2026", "a", "Alert RCB - coś nowego (19.12)", &blocks);
        let body = listing(&[a]);
        let r = only(&body, "2026-12-19T18:00:00Z");
        assert_eq!(r.areas, [rcb::AREA_IN_TEXT], "{why}");
        let mut state = FeedState::default();
        let at = "2026-12-19T18:00:00Z";
        assert_eq!(rcb::apply(&mut state, t(at), Fetch::Body(body)).skipped.len(), 1, "{why}");
        let data = page(&state, at);
        assert!(data.snapshots[0].by_area.is_empty(), "{why}");
        assert_eq!(data.snapshots[0].alerts[0].state, AlertState::Active, "{why}");
    }
}

#[test]
fn other_communications_are_left_out_and_bad_input_is_an_error() {
    let a = article("19.12.2026", "a", "Przedłużenie obowiązywania stopni alarmowych", &[]);
    let p = parse_listing(&listing(&[a]), t("2026-12-19T18:00:00Z")).unwrap();
    assert!(p.alerts.is_empty() && p.notes.len() == 1);
    assert!(parse_listing("<html>", t("2026-12-19T18:00:00Z")).is_err());
}

#[test]
fn three_days_without_articles_are_a_valid_answer() {
    let mut state = FeedState::default();
    let out = rcb::apply(&mut state, t("2026-12-21T19:30:00Z"), Fetch::Body(listing(&[])));
    assert_eq!((out.rejected, out.new.len()), (None, 0));
}
