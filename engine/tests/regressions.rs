//! Collection isolation and missing-evidence regressions from the dashboard audit.
#![allow(non_snake_case)]

mod common;

use chrono::Duration;
use common::*;
use osw::collect::{Source, now};
use osw::schema::Event;
use osw::{analyze, cycle, process, produce, regions, store};
use serde_json::Value;

fn health(h: &[(&str, &'static str)]) -> analyze::Health {
    h.iter().map(|x| (x.0.to_string(), x.1)).collect()
}

/// Due is scoped to region.
#[test]
fn due_scope() {
    let _g = fresh("regress_due");
    let t = now();
    store::append(&[run("rss:BBC", "iran-israel", t, "ok")]);
    let src = Source {
        id: "rss:BBC".into(),
        region: "south-asia".into(),
        cadence: 300.0,
        ..Default::default()
    };
    let D = cycle::due(vec![src], t);
    assert_eq!(D.len(), 1);
    assert_eq!(D[0].region, "south-asia");
}

// Missing collection is not absent evidence.
#[test]
fn missing_collection() {
    let _g = fresh("regress_missing");
    let r = regions::get("red-sea").unwrap();
    let board = analyze::board(r, &health(&[]), now());
    let i = &board[0]["indicators"][0];
    assert_eq!(
        (i["count"].as_i64(), i["status"].as_str()),
        (Some(0), Some("no data"))
    );
    for h in board[1]["hypotheses"].as_array().unwrap() {
        assert!(
            h["unassessed"]
                .as_array()
                .unwrap()
                .contains(&"RS-1a".into()),
            "{h}"
        );
    }
}

/// A collapse in the stored tracks is not evidence while AIS collection is unhealthy.
#[test]
fn stale_transits() {
    let _g = fresh("regress_stale");
    let t = at(2026, 10, 21, 12, 0, 0);
    let mut rows = vec![];
    for k in 1..=15i64 {
        let n = if k == 1 { 2 } else { 10 + k % 3 };
        for v in 0..n {
            rows.extend(vessel(
                (1000 * k + v) as u32,
                (t - Duration::days(k)).date_naive(),
                1,
            ));
        }
    }
    store::append(&rows);
    let r = regions::get("red-sea").unwrap();
    let ok = analyze::board(r, &health(&[("ais:aisstream", "ok")]), t);
    assert_eq!(ok[1]["indicators"][0]["status"], "triggered");
    let stale = analyze::board(r, &health(&[("ais:aisstream", "failed")]), t);
    assert_eq!(stale[1]["status"], "gap");
    assert_eq!(stale[1]["indicators"][0]["status"], "no data");
}

/// Source health includes daily baseline.
#[test]
fn source_baseline() {
    let _g = fresh("regress_baseline");
    let t = now();
    store::append(&[run(
        "firms:VIIRS#7d",
        "global",
        t - Duration::hours(25),
        "ok",
    )]);
    let S = cycle::source_table(regions::get("red-sea").unwrap(), t);
    let s = S.iter().find(|s| s.id == "firms:VIIRS#7d").unwrap();
    assert_eq!(s.health, "ok");
}

// Api rejects invalid filters.
#[test]
fn invalid_filters() {
    let _g = fresh("regress_filters");
    for path in [
        "/events?region=typo",
        "/events?limit=-1",
        "/observations?limit=oops",
        "/tracks?since=garbage",
        "/events?limit=10001",
    ] {
        assert_eq!(api(path).0, 400, "{path}");
    }
}

/// A constant baseline has no z-score; the response is still JSON.
#[test]
fn constant_baseline() {
    let _g = fresh("regress_constant");
    let t = now();
    let mut rows = vec![];
    for k in 1..=15i64 {
        let n = if k == 1 { 1 } else { 10 };
        for v in 0..n {
            rows.extend(vessel(
                (1000 * k + v) as u32,
                (t - Duration::days(k)).date_naive(),
                1,
            ));
        }
    }
    store::append(&rows);
    store::append(&[run("ais:aisstream", "global", t, "ok")]);
    let B = api_json("/api/indicators?region=red-sea");
    let i = &B[1]["indicators"][0];
    assert_eq!(i["status"], "triggered");
    assert!(i["z"].is_null());
    assert_eq!(i["baseline_sd"].as_f64(), Some(0.0));
}

/// Product confidence uses the indicator window.
#[test]
fn product_confidence() {
    let _g = fresh("regress_confidence");
    let t = now();
    let E: Vec<Event> = (0..3)
        .map(|k| Event {
            id: format!("ship-{k}"),
            region: "red-sea".into(),
            t_start: t - Duration::hours(48),
            t_end: t - Duration::hours(48),
            lat: 14.0,
            lon: 43.0,
            kind: "maritime_incident".into(),
            observation_ids: vec![format!("o-{k}")],
            n_independent: 2,
            credibility: 2,
            admin1: None,
            admin2: None,
            site: None,
            ..Default::default()
        })
        .collect();
    store::append(&E);
    let r = regions::get("red-sea").unwrap();
    let board = analyze::board(r, &health(&[("rss:BBC", "ok")]), t);
    let text = produce::report(r, &board, &[], "sitrep", t, None);
    assert!(text.contains("(RS-1a); high confidence"), "{text}");
}

/// Alert counts need the alert sensor: healthy news alone does not make "no alert".
// An alert indicator without its sensor is no data.
#[test]
fn missing_sensor() {
    let _g = fresh("regress_sensor");
    let r = regions::get("russia-ukraine").unwrap();
    let status = |h: &[(&str, &'static str)]| {
        let board = analyze::board(r, &health(h), now());
        let i = board
            .iter()
            .flat_map(|p| p["indicators"].as_array().unwrap().clone())
            .find(|i| i["id"] == "RU-1a")
            .unwrap();
        i["status"].as_str().unwrap().to_string()
    };
    assert_eq!(status(&[("rss:BBC", "ok")]), "no data");
    assert_eq!(
        status(&[("rss:BBC", "ok"), ("alerts:alertsua", "ok")]),
        "inactive"
    );
}

/// South asia gazetteer includes places beyond curated capitals.
#[test]
fn gazetteer_places() {
    let r = regions::get("south-asia").unwrap();
    for (title, name) in [
        ("Flooding reported in Khulna", "Khulna"),
        ("Protests in Lahore", "Lahore"),
        ("Fighting near Mandalay", "Mandalay"),
    ] {
        let g = process::geocode(r, title);
        assert_eq!(g.precision, "city", "{title}");
        assert!(g.names.iter().any(|n| n == name), "{:?}", g.names);
        assert!(g.lat.is_some() && g.lon.is_some());
    }
}

/// South asia reporting counts cannot trigger an uncalibrated alert.
#[test]
fn reporting_alert() {
    let _g = fresh("regress_south_asia");
    let t = now();
    let E: Vec<Event> = (0..20)
        .map(|k| Event {
            id: format!("sa-{k}"),
            region: "south-asia".into(),
            t_start: t - Duration::hours(1),
            t_end: t - Duration::hours(1),
            lat: 22.3,
            lon: 91.8,
            kind: "maritime_incident".into(),
            observation_ids: vec![format!("o-{k}")],
            n_independent: 1,
            credibility: 3,
            admin1: None,
            admin2: None,
            site: None,
            ..Default::default()
        })
        .collect();
    store::append(&E);
    let r = regions::get("south-asia").unwrap();
    let board = analyze::board(r, &health(&[("rss:BBC Asia", "ok")]), t);
    assert_eq!(board[0]["status"], "open");
    let i = &board[0]["indicators"][0];
    assert_eq!(
        (i["count"].as_i64(), i["status"].as_str()),
        (Some(20), Some("observed"))
    );
    assert!(
        i.get("watch").is_none_or(Value::is_null) && i.get("trigger").is_none_or(Value::is_null)
    );
    assert!(
        produce::report(r, &board, &[], "sitrep", t, None)
            .contains("no calibrated alert threshold")
    );
}
