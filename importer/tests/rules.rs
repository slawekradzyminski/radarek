//! Rules the page repeats to age an open page: the same cases run in
//! web/src/model/ageing.test.ts.

use radarek_importer::model::{Check, EventRevision, Source};
use radarek_importer::snapshot::{alert_state, source_status};
use serde_json::{json, Value};

fn cases(kind: &str) -> Vec<Value> {
    let all: Value = serde_json::from_str(include_str!("../../examples/zasady/stan.json")).unwrap();
    all[kind].as_array().unwrap().clone()
}

#[test]
fn alert_states() {
    for c in cases("alerts") {
        let rev: EventRevision = serde_json::from_value(json!({
            "source": "s", "event": "e", "revision": 1, "time": "2026-12-21T08:00:00Z", "status": c["status"],
            "areas": ["1263"], "text": "t", "valid_from": c["valid_from"], "valid_until": c["valid_until"],
        }))
        .unwrap();
        let state = alert_state(&rev, c["at"].as_str().unwrap().parse().unwrap());
        assert_eq!(json!(state), c["state"], "{}", c["case"]);
    }
}

#[test]
fn source_states() {
    for c in cases("sources") {
        let src: Source = serde_json::from_value(json!({
            "id": "s", "name": "S", "publisher": "P", "category": "meteo", "url": "",
            "stale_after_minutes": c["stale_after_minutes"],
        }))
        .unwrap();
        let checks: Vec<Check> = c["last_success"]
            .as_str()
            .map(|at| Check { source: "s".into(), at: at.parse().unwrap(), ok: true, error: None })
            .into_iter()
            .collect();
        let status = source_status(&src, &checks, c["at"].as_str().unwrap().parse().unwrap());
        assert_eq!(json!(status.state), c["state"], "{}", c["case"]);
    }
}

#[test]
fn exercises() {
    let cases: Value = serde_json::from_str(include_str!("../../examples/zasady/cwiczenia.json")).unwrap();
    for c in cases.as_array().unwrap() {
        assert_eq!(json!(radarek_importer::rcb::drill(c["text"].as_str().unwrap())), c["exercise"], "{}", c["text"]);
    }
}
