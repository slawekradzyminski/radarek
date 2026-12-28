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
fn a_heading_without_a_space_after_its_number_keeps_its_hour() {
    let body = listing(&[air(4)]);
    let tight = body.replace(". Godz.", ".Godz.").replace(". Aktualizacja", ".Aktualizacja");
    assert_ne!(tight, body);
    let read = |body: &str| format!("{:?}", parse_listing(body, t("2026-12-19T17:10:00Z")).unwrap().alerts);
    assert_eq!(read(&tight), read(&body));
}

#[test]
fn a_heading_in_an_unknown_shape_leaves_the_article_without_a_county() {
    let body = listing(&[air(2)]).replace("2. Godz. 17:28", "2. Wysłano o godz. 17:28");
    let r = only(&body, "2026-12-19T17:00:00Z");
    assert_eq!(r.areas, [rcb::AREA_IN_TEXT]);
}

/// 28.12.2026: one alert that seemed older than its known end stopped all of RCB for hours.
#[test]
fn a_delayed_copy_of_one_alert_does_not_hide_a_new_one() {
    let mut state = FeedState::default();
    let old = |blocks: &[String]| air_article("22.12.2026", "a", blocks);
    let first = block("Godz. 9:00", THREAT, CHELM);
    let end = block("Godz. 12:00", END, CHELM);
    let other = air_article("22.12.2026", "b", &[block("Godz. 12:05", THREAT, WLODAWA)]);
    let full = listing(&[other, old(&[end, first.clone()])]);
    assert_eq!(rcb::apply(&mut state, t("2026-12-22T11:10:00Z"), Fetch::Body(full.clone())).rejected, None);

    let new = article("22.12.2026", "c", "Alert RCB - silny wiatr (22.12)", &[block("", "„Silny wiatr.”", EAST)]);
    let copy = listing(&[new, old(&[first])]);
    let r = rcb::apply(&mut state, t("2026-12-22T11:20:00Z"), Fetch::Body(copy));
    // The new one is taken, the end stays, and what the copy lacks is not taken down.
    assert_eq!((r.new, r.updated.len(), r.withdrawn.len()), (vec!["c/1".to_string()], 0, 0));
    assert!(r.rejected.unwrap().starts_with("stale_response"));
    assert!(!state.checks.last().unwrap().ok);
    let list = shown(&state, "2026-12-22T11:20:00Z");
    assert!(list.contains(&("a/1".into(), AlertState::Cancelled, 1)), "{list:?}");
    assert!(list.contains(&("b/1".into(), AlertState::Active, 1)), "{list:?}");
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

// ---------- the same alerts in RSO ----------

const IN_LUBELSKIE: &str = "województwo lubelskie, obszar podany w treści komunikatu";
const EAST_RSO: &str = "Chełm, chełmski, włodawski";

fn rso(id: &str, text: &str, from: &str) -> serde_json::Value {
    let published = t(from) + chrono::Duration::minutes(2);
    json!({ "id": id, "text": text, "from": from, "to": "2026-12-19T22:59:00Z", "published": published, "gone_at": null, "voivodeships": ["06"] })
}

fn both(articles: &[serde_json::Value], rso: &[serde_json::Value]) -> String {
    json!({ "articles": articles, "rso": rso }).to_string()
}

fn threat_in_rso() -> serde_json::Value {
    rso(
        "7",
        &format!(
            "UWAGA! UWAGA! UWAGA! Zagrożenie atakiem z powietrza.\nZnajdź bezpieczne miejsce. DOTYCZY: {EAST_RSO}."
        ),
        "2026-12-19T16:31:00Z",
    )
}

fn end_in_rso() -> serde_json::Value {
    rso(
        "8",
        &format!("UWAGA! Odwołano zagrożenie atakiem z powietrza. Brak zagrożenia na terenie Polski.\n{EAST_RSO}"),
        "2026-12-19T16:40:00Z",
    )
}

/// (event, state, revisions) of each alert the page would show.
fn shown(state: &FeedState, at: &str) -> Vec<(String, AlertState, usize)> {
    let data = page(state, at);
    data.snapshots.last().unwrap().alerts.iter().map(|a| (a.event.clone(), a.state, a.history.len())).collect()
}

#[test]
fn a_threat_is_taken_from_rso_and_stays_one_alert_when_its_article_comes() {
    let mut state = FeedState::default();
    let mut read = |articles: &[serde_json::Value], rso: &[serde_json::Value], at: &str| {
        let r = rcb::apply(&mut state, t(at), Fetch::Body(both(articles, rso)));
        assert_eq!((&r.rejected, r.skipped.len(), r.withdrawn.len()), (&None, 0, 0), "{r:?}");
        (r, state.clone())
    };
    let (_, state) = read(&[air(1)], &[threat_in_rso()], "2026-12-19T16:34:00Z");
    let data = page(&state, "2026-12-19T16:34:00Z");
    let alert = data.snapshots.last().unwrap().alerts.iter().find(|a| a.event == "rso-7/1").unwrap();
    assert_eq!(alert.areas.len(), 3);
    assert_eq!(alert.text, "UWAGA! UWAGA! UWAGA! Zagrożenie atakiem z powietrza. Znajdź bezpieczne miejsce.");
    assert_eq!(alert.url.as_deref(), Some("https://komunikaty.tvp.pl/komunikaty/lubelskie/atak-z-powietrza/0"));

    // The article: its hour and its link, the same alert.
    let (r, state) = read(&[air(2)], &[threat_in_rso()], "2026-12-19T16:36:00Z");
    assert!(r.new.is_empty(), "{r:?}");
    let list = shown(&state, "2026-12-19T16:36:00Z");
    assert!(list.contains(&("rso-7/1".into(), AlertState::Active, 2)), "{list:?}");
    let rev = state.revisions.iter().rfind(|r| r.event == "rso-7/1").unwrap();
    assert_eq!(rev.valid_from, Some(t("2026-12-19T16:28:00Z")));
    assert!(rev.url.as_deref().unwrap().starts_with("https://www.gov.pl/"));
    assert_eq!(read(&[air(2)], &[threat_in_rso()], "2026-12-19T16:37:00Z").0.unchanged, 2);

    // The end from RSO, then from the article: cancelled once.
    let (_, state) = read(&[air(2)], &[threat_in_rso(), end_in_rso()], "2026-12-19T16:43:00Z");
    let list = shown(&state, "2026-12-19T16:43:00Z");
    assert!(list.contains(&("rso-7/1".into(), AlertState::Cancelled, 3)), "{list:?}");
    let (r, state) = read(&[air(3)], &[threat_in_rso(), end_in_rso()], "2026-12-19T16:50:00Z");
    assert!(r.new.is_empty(), "{r:?}");
    let ends = state.revisions.iter().filter(|r| r.event == "rso-7/1" && r.status == IssuerStatus::Cancelled);
    assert!(ends.clone().all(|r| r.time == t("2026-12-19T16:40:00Z")), "{:?}", ends.collect::<Vec<_>>());
    // In the counties the end was not sent to, the watched attack goes on.
    let list = shown(&state, "2026-12-19T16:50:00Z");
    assert_eq!(list.iter().filter(|(_, s, _)| *s == AlertState::Active).count(), 1);
}

#[test]
fn an_article_read_first_is_not_doubled_by_rso() {
    let mut state = FeedState::default();
    rcb::apply(&mut state, t("2026-12-19T16:30:00Z"), Fetch::Body(both(&[air(2)], &[])));
    for (list, at) in [
        (vec![threat_in_rso()], "2026-12-19T16:34:00Z"),
        // Typed two minutes too early: not a delayed copy of the article.
        (
            vec![rso("9", &format!("Zagrożenie atakiem z powietrza. Dotyczy: {EAST_RSO}"), "2026-12-19T16:26:00Z")],
            "2026-12-19T16:35:00Z",
        ),
    ] {
        let r = rcb::apply(&mut state, t(at), Fetch::Body(both(&[air(2)], &list)));
        assert_eq!((r.unchanged, r.rejected), (2, None));
    }
}

#[test]
fn a_new_threat_soon_after_an_end_is_not_taken_for_the_old_one() {
    let again =
        rso("10", &format!("UWAGA! Zagrożenie atakiem z powietrza. Dotyczy: {EAST_RSO}"), "2026-12-19T16:50:00Z");
    let p =
        parse_listing(&both(&[air(3)], &[threat_in_rso(), end_in_rso(), again]), t("2026-12-19T16:53:00Z")).unwrap();
    let new = p.alerts.iter().find(|a| a.event == "rso-10/1").expect("shown");
    assert_eq!((new.status, new.areas.len()), (IssuerStatus::Active, 3));
}

#[test]
fn a_message_taken_down_is_shown_until_its_own_end() {
    let mut gone = threat_in_rso();
    gone["gone_at"] = json!("2026-12-19T17:00:00Z");
    let p = parse_listing(&both(&[], &[gone]), t("2026-12-19T17:05:00Z")).unwrap();
    assert_eq!(p.alerts[0].valid_until, Some(t("2026-12-19T22:59:00Z")));
}

#[test]
fn one_alert_in_two_voivodeships_is_one_and_an_unread_list_is_in_no_county() {
    let mut other = rso("11", "Zagrożenie atakiem z powietrza. Dotyczy: Rzeszów, rzeszowski", "2026-12-19T16:33:00Z");
    other["voivodeships"] = json!(["18"]);
    let p = parse_listing(&both(&[], &[threat_in_rso(), other]), t("2026-12-19T16:40:00Z")).unwrap();
    assert_eq!(p.alerts.iter().map(|a| a.areas.len()).collect::<Vec<_>>(), [5]);
    for text in [
        "Zagrożenie atakiem z powietrza. Dotyczy: Chełm, narnijski",
        "Zagrożenie atakiem z powietrza. Dotyczy: całe województwo",
        "Zagrożenie atakiem z powietrza.",
    ] {
        let p =
            parse_listing(&both(&[], &[rso("12", text, "2026-12-19T16:33:00Z")]), t("2026-12-19T16:40:00Z")).unwrap();
        assert_eq!((p.alerts.len(), p.notes.len()), (1, 1), "{text}");
        assert_eq!(p.alerts[0].areas, [IN_LUBELSKIE], "{text}");
    }
    let drill = format!("ĆWICZENIA. Zagrożenie atakiem z powietrza. Dotyczy: {EAST_RSO}");
    let p = parse_listing(&both(&[], &[rso("13", &drill, "2026-12-19T16:33:00Z")]), t("2026-12-19T16:40:00Z")).unwrap();
    assert!(p.alerts.is_empty());
}

#[test]
fn rso_is_taken_also_when_gov_pl_does_not_answer_and_the_check_still_fails() {
    let mut state = FeedState::default();
    rcb::apply(&mut state, t("2026-12-19T16:20:00Z"), Fetch::Body(both(&[air(1)], &[])));
    let body = json!({ "articles": [air(1)], "rso": [threat_in_rso()], "failed": "http: HTTP 503" }).to_string();
    let r = rcb::apply(&mut state, t("2026-12-19T16:34:00Z"), Fetch::Body(body));
    assert_eq!((r.new, r.rejected.as_deref()), (vec!["rso-7/1".to_string()], Some("http: HTTP 503")));
    let last = state.checks.last().unwrap();
    assert_eq!((last.ok, last.error.as_deref()), (false, Some("http: HTTP 503")));
    assert!(shown(&state, "2026-12-19T16:34:00Z").iter().any(|(id, s, _)| id == "rso-7/1" && *s == AlertState::Active));
}

#[test]
fn a_letter_of_a_voivode_names_counties_by_voivodeship() {
    let text = "Szanowni Państwo,\nzgodnie z decyzją dyrektora RCB, do użytkowników sieci telefonii komórkowych w powiatach na terenie województw(a):\nPODKARPACKIEGO: dębicki, Rzeszów, rzeszowski\nwysłano Alert RCB o treści:\nUWAGA! Zagrożenie atakiem z powietrza.\nZnajdź bezpieczne miejsce.\nWiadomość wysłano również w języku angielskim.";
    let mut m = rso("14", text, "2026-12-19T16:33:00Z");
    m["voivodeships"] = json!(["18"]);
    let p = parse_listing(&both(&[], &[m.clone()]), t("2026-12-19T16:40:00Z")).unwrap();
    assert_eq!(p.alerts.len(), 1, "{:?}", p.notes);
    assert_eq!(p.alerts[0].text, "UWAGA! Zagrożenie atakiem z powietrza. Znajdź bezpieczne miejsce.");
    assert_eq!(p.alerts[0].areas, ["1803", "1816", "1863"]);
    // The beginning of the letter pasted again under it is not a part of the SMS.
    let mut again = m.clone();
    again["text"] =
        json!(format!("{text}\nSzanowni Państwo,\nzgodnie z decyzją dyrektora RCB, na terenie województw(a):"));
    let q = parse_listing(&both(&[], &[again.clone()]), t("2026-12-19T16:40:00Z")).unwrap();
    assert_eq!((&q.alerts[0].text, &q.alerts[0].areas), (&p.alerts[0].text, &p.alerts[0].areas));
    // Two whole letters in one message: which is for whom is not guessed.
    again["text"] = json!(format!("{text}\n{text}"));
    let twice = parse_listing(&both(&[], &[again]), t("2026-12-19T16:40:00Z")).unwrap();
    assert_eq!(twice.alerts.len(), 1);
    assert!(twice.alerts[0].areas[0].starts_with("województwo podkarpackie, "));
    // Counties of another voivodeship than the message is for: not placed.
    m["voivodeships"] = json!(["06"]);
    let p = parse_listing(&both(&[], &[m]), t("2026-12-19T16:40:00Z")).unwrap();
    assert_eq!((p.alerts.len(), p.notes.len()), (1, 1));
    assert_eq!(p.alerts[0].areas, [IN_LUBELSKIE]);
}

#[test]
fn two_alerts_repeated_at_once_stay_two_and_keep_their_links() {
    let watch = |id: &str, v: &str, to: &str, from: &str| {
        let mut m = rso(id, &format!("UWAGA! Rosyjski atak powietrzny na Ukrainie. Dotyczy: {to}"), from);
        m["voivodeships"] = json!([v]);
        m
    };
    let first =
        [watch("20", "06", EAST_RSO, "2026-12-19T16:37:00Z"), watch("21", "18", "Rzeszów", "2026-12-19T16:53:00Z")];
    let again =
        [watch("22", "06", EAST_RSO, "2026-12-19T17:21:00Z"), watch("23", "18", "Rzeszów", "2026-12-19T17:23:00Z")];
    let mut state = FeedState::default();
    rcb::apply(&mut state, t("2026-12-19T17:00:00Z"), Fetch::Body(both(&[], &first)));
    let all = [&first[..], &again[..]].concat();
    // The voivodes write one after the other; the second changes nothing in the first one's alert.
    rcb::apply(&mut state, t("2026-12-19T17:22:00Z"), Fetch::Body(both(&[], &all[..3])));
    let east = |s: &FeedState| s.revisions.iter().filter(|r| r.event == "rso-20/1").count();
    let versions = east(&state);
    let r = rcb::apply(&mut state, t("2026-12-19T17:26:00Z"), Fetch::Body(both(&[], &all)));
    assert_eq!((r.new.len(), r.withdrawn.len(), &r.rejected), (0, 0, &None), "{r:?}");
    assert_eq!(east(&state), versions, "{r:?}");
    for (id, name) in [("rso-20/1", "lubelskie"), ("rso-21/1", "podkarpackie")] {
        let last = state.revisions.iter().rfind(|r| r.event == id).unwrap();
        assert!(last.url.as_deref().unwrap().contains(&format!("/{name}/")), "{:?}", last.url);
        assert!(last.valid_until > Some(t("2026-12-20T16:50:00Z")));
    }
}

#[test]
fn an_end_without_counties_ends_what_its_voivode_has_taken_down() {
    let end = "UWAGA! Zakończył się atak powietrzny na Ukrainę. Brak zagrożenia na terenie Polski.";
    let watch = |id: &str, to: &str, from: &str, gone: bool| {
        let mut m = rso(id, &format!("UWAGA! Rosyjski atak powietrzny na Ukrainie. Dotyczy: {to}"), from);
        if gone {
            m["gone_at"] = json!("2026-12-19T16:59:00Z");
        }
        m
    };
    let state_of = |list: &[serde_json::Value]| -> Vec<(String, IssuerStatus)> {
        let p = parse_listing(&both(&[], list), t("2026-12-19T17:05:00Z")).unwrap();
        p.alerts.into_iter().map(|a| (a.event, a.status)).collect()
    };
    let over = |text: &str| rso("32", text, "2026-12-19T16:58:00Z");
    let mut other = watch("33", "Rzeszów", "2026-12-19T16:20:00Z", true);
    other["voivodeships"] = json!(["18"]);
    // Only of that voivode, and only what is off the list.
    let got = state_of(&[watch("30", EAST_RSO, "2026-12-19T16:00:00Z", true), other, over(end)]);
    assert!(got.contains(&("rso-30/1".into(), IssuerStatus::Cancelled)), "{got:?}");
    assert!(got.contains(&("rso-33/1".into(), IssuerStatus::Active)), "{got:?}");
    let still = watch("30", EAST_RSO, "2026-12-19T16:00:00Z", false);
    assert_eq!(state_of(&[still, over(end)]), [("rso-30/1".to_string(), IssuerStatus::Active)]);
    // Words after it may be a list we could not read.
    let gone = watch("30", EAST_RSO, "2026-12-19T16:00:00Z", true);
    let got = state_of(&[gone, over(&format!("{end}\nChełm, narnijski"))]);
    assert_eq!(got, [("rso-30/1".to_string(), IssuerStatus::Active)]);
}

fn in_podkarpackie(id: &str, text: &str, from: &str) -> serde_json::Value {
    let mut m = rso(id, text, from);
    m["voivodeships"] = json!(["18"]);
    m
}

const LETTER: &str = "Szanowni Państwo,\nzgodnie z decyzją dyrektora RCB, do użytkowników sieci telefonii komórkowych w powiatach na terenie województw(a):\n";

#[test]
fn letters_of_other_shapes_name_all_their_counties() {
    let read = |text: &str| {
        let p = parse_listing(
            &both(&[], &[in_podkarpackie("40", text, "2026-12-19T16:33:00Z")]),
            t("2026-12-19T16:40:00Z"),
        )
        .unwrap();
        assert_eq!((p.alerts.len(), p.notes.len()), (1, 0), "{:?}", p.notes);
        p.alerts.into_iter().next().unwrap()
    };
    // The SMS on the line of the introduction; told to take shelter, it is a threat.
    let a = read(&format!("{LETTER}  PODKARPACKIEGO: dębicki, Rzeszów\nwysłano Alert RCB o treści:  UWAGA! Rosyjski atak powietrzny na Ukrainie. Znajdz bezpieczne schronienie"));
    assert_eq!(a.areas, ["1803", "1863"]);
    assert_eq!(a.title.as_deref(), Some("Zagrożenie atakiem z powietrza"));
    assert_eq!(a.text, "UWAGA! Rosyjski atak powietrzny na Ukrainie. Znajdz bezpieczne schronienie");
    // The list goes over two lines: none of it is lost.
    let b = read(&format!("{LETTER} ALARM POWIETRZNY -  DLA  POWIATÓW: - MIASTO KROSNO; - MIASTO PRZEMYŚL; - POWIAT BIESZCZADZKI;\n- POWIAT KROŚNIEŃSKI; - POWIAT LESKI"));
    assert_eq!(b.areas, ["1801", "1807", "1821", "1861", "1862"]);
    assert_eq!((b.title.as_deref(), b.text.as_str()), (Some("Zagrożenie atakiem z powietrza"), "ALARM POWIETRZNY"));
}

#[test]
fn a_threat_without_counties_is_shown_until_it_is_taken_down_and_called_off() {
    let whole = "na terenie województwa wysłano Alert RCB o treści:\nUWAGA! Zagrożenie atakiem z powietrza.";
    let threat = in_podkarpackie("41", whole, "2026-12-19T16:00:00Z");
    let mut gone = threat.clone();
    gone["gone_at"] = json!("2026-12-19T16:31:00Z");
    let end = in_podkarpackie("42", "Odwołano alarm powietrzny.", "2026-12-19T16:30:00Z");
    let read = |articles: &[serde_json::Value], list: &[serde_json::Value]| {
        let p = parse_listing(&both(articles, list), t("2026-12-19T16:40:00Z")).unwrap();
        p.alerts.into_iter().filter(|a| a.event == "rso-41/1").map(|a| a.status).collect::<Vec<_>>()
    };
    assert_eq!(read(&[], std::slice::from_ref(&threat)), [IssuerStatus::Active]);
    assert_eq!(read(&[], std::slice::from_ref(&gone)), [IssuerStatus::Active]);
    assert_eq!(read(&[], &[threat, end.clone()]), [IssuerStatus::Active]);
    assert_eq!(read(&[], &[gone, end.clone()]), [IssuerStatus::Cancelled]);
    // An end alone, or an alarm that lasts "until called off".
    assert!(parse_listing(&both(&[], &[end]), t("2026-12-19T16:40:00Z")).unwrap().alerts.is_empty());
    let lasting = in_podkarpackie("41", "Alarm powietrzny obowiązuje do odwołania.", "2026-12-19T16:00:00Z");
    assert_eq!(read(&[], &[lasting]), [IssuerStatus::Active]);
}

#[test]
fn a_threat_taken_down_as_another_voivode_calls_off_all_of_poland_is_over() {
    let east = threat_in_rso();
    let placed = in_podkarpackie("50", "Alarm powietrzny. Dotyczy: Rzeszów", "2026-12-19T16:32:00Z");
    let unread = in_podkarpackie("51", "Alarm powietrzny.", "2026-12-19T16:33:00Z");
    let gone = |m: &serde_json::Value, at: &str| {
        let mut m = m.clone();
        m["gone_at"] = json!(at);
        m
    };
    let mut state = FeedState::default();
    let first = [east.clone(), placed.clone(), unread.clone()];
    rcb::apply(&mut state, t("2026-12-19T16:36:00Z"), Fetch::Body(both(&[], &first)));
    let down = "2026-12-19T16:41:00Z";
    let list = [gone(&east, down), gone(&placed, down), gone(&unread, down), end_in_rso()];
    let r = rcb::apply(&mut state, t("2026-12-19T16:43:00Z"), Fetch::Body(both(&[], &list)));
    assert_eq!(r.rejected, None);
    let list_now = shown(&state, "2026-12-19T16:43:00Z");
    assert!(list_now.iter().all(|(_, s, _)| *s != AlertState::Active), "{list_now:?}");

    let active = |list: &[serde_json::Value]| {
        let p = parse_listing(&both(&[], list), t("2026-12-19T18:00:00Z")).unwrap();
        p.alerts
            .iter()
            .filter(|a| a.status != IssuerStatus::Cancelled && a.valid_until > Some(t("2026-12-19T18:00:00Z")))
            .count()
    };
    // Still listed, taken down long after, or with an end for some places only: not over.
    assert_eq!(active(&[placed.clone(), end_in_rso()]), 1);
    assert_eq!(active(&[gone(&placed, "2026-12-19T17:30:00Z"), end_in_rso()]), 1);
    let partial =
        rso("8", &format!("Odwołano zagrożenie atakiem z powietrza. Dotyczy: {EAST_RSO}"), "2026-12-19T16:40:00Z");
    assert_eq!(active(&[gone(&placed, down), partial]), 1);
}
