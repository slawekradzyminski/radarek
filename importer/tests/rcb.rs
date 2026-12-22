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

// ---------- review 7.1 ----------

const CHELM: &str = "części województwa lubelskiego - powiaty: Chełm.";
const WLODAWA: &str = "części województwa lubelskiego - powiaty: włodawski.";
const DRILL: &str =
    "ĆWICZENIA: Dziś (22.12) w godz. 12-15 odbędzie się trening systemu alarmowania z wykorzystaniem syren.";

fn air_article(date: &str, slug: &str, blocks: &[String]) -> serde_json::Value {
    article(date, slug, "Alert RCB - zagrożenie z powietrza", blocks)
}

/// Counties under an air threat at `at`: code, last part of the link, end.
fn threats(articles: &[serde_json::Value], at: &str) -> Vec<(String, String, String)> {
    let mut state = FeedState::default();
    assert_eq!(rcb::apply(&mut state, t(at), Fetch::Body(listing(articles))).rejected, None);
    let data = page(&state, at);
    let snap = data.snapshots.last().unwrap();
    let mut out = Vec::new();
    for a in snap.alerts.iter().filter(|a| a.state == AlertState::Active) {
        for code in &a.areas {
            let link = a.url.as_deref().unwrap().rsplit('/').next().unwrap().to_owned();
            out.push((code.clone(), link, a.valid_until.unwrap().format("%d %H:%M").to_string()));
        }
    }
    out.sort();
    out
}
fn row(code: &str, link: &str, end: &str) -> (String, String, String) {
    (code.into(), link.into(), end.into())
}

#[test]
fn review71_messages_of_all_articles_are_read_in_order_of_time() {
    let a = air_article("22.12.2026", "a", &[block("Godz. 11:00", END, WLODAWA), block("Godz. 9:00", THREAT, CHELM)]);
    let b = air_article("22.12.2026", "b", &[block("Godz. 10:00", THREAT, WLODAWA)]);
    for list in [[b.clone(), a.clone()], [a, b]] {
        assert_eq!(threats(&list, "2026-12-22T12:00:00Z"), [row("0662", "a", "23 08:00")]);
    }
}

#[test]
fn review71_each_county_keeps_its_own_link_and_end() {
    let a = air_article("21.12.2026", "a", &[block("Godz. 15:00", THREAT, CHELM)]);
    let b = air_article("22.12.2026", "b", &[block("Godz. 10:00", THREAT, WLODAWA)]);
    let list = [b, a];
    let both = [row("0619", "b", "23 09:00"), row("0662", "a", "22 14:00")];
    assert_eq!(threats(&list, "2026-12-22T10:00:00Z"), both);
    assert_eq!(threats(&list, "2026-12-22T16:00:00Z"), [row("0619", "b", "23 09:00")]);
    // Sent again to one of the counties: only that one is shown for longer.
    let a = air_article("21.12.2026", "a", &[block("Godz. 15:00", THREAT, EAST)]);
    let b = air_article("22.12.2026", "b", &[block("Godz. 10:00", THREAT, WLODAWA)]);
    assert_eq!(threats(&[b, a], "2026-12-22T16:00:00Z"), [row("0619", "b", "23 09:00")]);
}

#[test]
fn review71_ties_and_missing_hours_keep_a_threat_that_may_be_newer() {
    let at = "2026-12-22T12:00:00Z";
    let codes = |list: &[serde_json::Value]| threats(list, at).into_iter().map(|r| r.0).collect::<Vec<_>>();
    let one = |slug: &str, heading: &str, text: &str| air_article("22.12.2026", slug, &[block(heading, text, CHELM)]);
    // The same minute in two articles, listed either way.
    assert_eq!(codes(&[one("b", "Godz. 10:00", END), one("a", "Godz. 10:00", THREAT)]), ["0662"]);
    assert_eq!(codes(&[one("a", "Godz. 10:00", THREAT), one("b", "Godz. 10:00", END)]), ["0662"]);
    // The same minute in one article: its own order counts.
    let same = [block("Godz. 10:00", END, CHELM), block("Godz. 10:00", THREAT, CHELM)];
    assert!(codes(&[air_article("22.12.2026", "a", &same)]).is_empty());
    // A newer article without an hour ends what an older one announced.
    assert!(codes(&[one("b", "", END), one("a", "Godz. 9:00", THREAT)]).is_empty());
    // A threat without an hour may be later than the end from another article.
    assert_eq!(codes(&[one("b", "", THREAT), one("a", "Godz. 11:00", END)]), ["0662"]);
    // Its own article still ends it.
    let own = air_article("22.12.2026", "b", &[block("Godz. 12:00", END, CHELM), block("", THREAT, CHELM)]);
    assert!(codes(&[own]).is_empty());
}

#[test]
fn review71_a_partial_end_and_reading_again() {
    let mut state = FeedState::default();
    let start = air_article("22.12.2026", "a", &[block("Godz. 9:00", THREAT, EAST)]);
    let end = air_article("22.12.2026", "b", &[block("Godz. 10:00", END, WLODAWA)]);
    rcb::apply(&mut state, t("2026-12-22T08:10:00Z"), Fetch::Body(listing(std::slice::from_ref(&start))));
    let both = listing(&[end, start]);
    let out = rcb::apply(&mut state, t("2026-12-22T09:10:00Z"), Fetch::Body(both.clone()));
    assert_eq!((out.updated.len(), out.new.len(), out.withdrawn.len()), (1, 0, 0));
    let out = rcb::apply(&mut state, t("2026-12-22T09:20:00Z"), Fetch::Body(both));
    assert_eq!((out.unchanged, out.updated.len()), (1, 0));
    let data = page(&state, "2026-12-22T09:20:00Z");
    let alert = &data.snapshots.last().unwrap().alerts[0];
    assert_eq!((alert.state, alert.areas.as_slice()), (AlertState::Active, &["0603".to_string(), "0662".into()][..]));
    let change = alert.history.last().unwrap().change.as_ref().unwrap();
    assert_eq!(change.removed, ["0619"]);
    // Ended an hour after the first message, so its own end did not move.
    assert_eq!(alert.valid_until, Some(t("2026-12-23T08:00:00Z")));
}

#[test]
fn review71_an_end_read_late_is_taken_and_an_old_copy_is_not() {
    let a = |blocks: &[String]| air_article("22.12.2026", "a", blocks);
    let first = block("Godz. 9:00", THREAT, CHELM);
    let again = block("Godz. 11:00", THREAT, CHELM);
    let mut state = FeedState::default();
    let read = |state: &mut FeedState, at: &str, list: &[serde_json::Value]| {
        rcb::apply(state, t(at), Fetch::Body(listing(list))).rejected
    };
    assert_eq!(read(&mut state, "2026-12-22T10:10:00Z", &[a(&[again.clone(), first.clone()])]), None);
    // Another article, first seen now, had ended the first threat at 10:00.
    let late = air_article("22.12.2026", "b", &[block("Godz. 10:00", END, CHELM)]);
    assert_eq!(read(&mut state, "2026-12-22T10:20:00Z", &[late, a(&[again.clone(), first.clone()])]), None);
    // The end at 12:00, then a cached copy without it.
    let end = block("Godz. 12:00", END, CHELM);
    let mut state = FeedState::default();
    assert_eq!(read(&mut state, "2026-12-22T11:10:00Z", &[a(&[end, first.clone()])]), None);
    assert!(read(&mut state, "2026-12-22T11:20:00Z", &[a(&[first])]).unwrap().starts_with("stale_response"));
}

#[test]
fn review71_an_exercise_is_recognised_wherever_the_word_stands() {
    let title = "Alert RCB - trening systemu alarmowania (22.12)";
    let folded = "UWAGA! CWICZENIA: Dzis (22.12) w godz. 12-15 odbedzie sie trening syren.";
    for text in [DRILL.to_owned(), format!("UWAGA! {DRILL}"), format!("UWAGA! UWAGA! {DRILL}"), folded.to_owned()] {
        for title in [title, "Alert RCB - syreny (22.12)"] {
            let r = only(
                &listing(&[article("22.12.2026", "a", title, &[block("", &text, CHELM)])]),
                "2026-12-22T12:00:00Z",
            );
            assert!(r.exercise, "{text}");
            assert_eq!((r.areas.len(), r.valid_until), (1, Some(t("2026-12-22T14:00:00Z"))), "{text}");
            assert_eq!(r.title.as_deref(), Some("Trening syren alarmowych"));
        }
    }
}

#[test]
fn review71_contradicting_signs_are_shown_without_a_county() {
    let training = "Alert RCB - trening systemu alarmowania (22.12)";
    for (title, text) in [
        (training, THREAT.to_owned()),
        (training, "Dziś w godz. 12-15 zostaną uruchomione syreny.".to_owned()),
        ("Alert RCB - zagrożenie", format!("ĆWICZENIA. {THREAT}")),
    ] {
        let r =
            only(&listing(&[article("22.12.2026", "a", title, &[block("", &text, CHELM)])]), "2026-12-22T12:00:00Z");
        assert!(!r.exercise && r.areas == [rcb::AREA_IN_TEXT], "{title}: {text}");
    }
    // A denial is a real alarm; a text without Polish letters too.
    for text in ["To nie są ćwiczenia! Zagrożenie atakiem z powietrza.", "UWAGA! Zagrozenie atakiem z powietrza."] {
        let list = [air_article("22.12.2026", "a", &[block("Godz. 10:00", text, CHELM)])];
        assert_eq!(threats(&list, "2026-12-22T12:00:00Z"), [row("0662", "a", "23 09:00")], "{text}");
    }
}

#[test]
fn review71_an_exercise_is_not_in_the_count_of_the_source() {
    let mut state = FeedState::default();
    let at = "2026-12-22T12:00:00Z";
    let a = article("22.12.2026", "a", "Alert RCB - trening", &[block("", DRILL, CHELM)]);
    rcb::apply(&mut state, t(at), Fetch::Body(listing(&[a])));
    let data = page(&state, at);
    let snap = data.snapshots.last().unwrap();
    assert_eq!(snap.alerts[0].state, AlertState::Active);
    assert_eq!(snap.sources.iter().find(|s| s.id == rcb::SOURCE_ID).unwrap().alert_count, 0);
}
