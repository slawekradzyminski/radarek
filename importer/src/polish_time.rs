//! Polish local time, as IMGW writes it ("2026-12-21 16:00", no zone), to UTC
//! by the EU summer-time rule.

use chrono::{DateTime, Datelike, Duration, NaiveDate, NaiveDateTime, TimeZone, Utc, Weekday};

fn last_sunday(year: i32, month: u32) -> NaiveDate {
    let first_next =
        if month == 12 { NaiveDate::from_ymd_opt(year + 1, 1, 1) } else { NaiveDate::from_ymd_opt(year, month + 1, 1) }
            .expect("valid date");
    let mut d = first_next - Duration::days(1);
    while d.weekday() != Weekday::Sun {
        d -= Duration::days(1);
    }
    d
}

/// Summer time in Poland (EU rule): from the last Sunday of March to the last
/// Sunday of October, switching at 01:00 UTC.
fn summer_time(t: DateTime<Utc>) -> bool {
    let y = t.year();
    let at_one = |d: NaiveDate| Utc.from_utc_datetime(&d.and_hms_opt(1, 0, 0).expect("valid time"));
    at_one(last_sunday(y, 3)) <= t && t < at_one(last_sunday(y, 10))
}

/// The clock in Poland.
pub fn utc_to_warsaw(t: DateTime<Utc>) -> NaiveDateTime {
    t.naive_utc() + Duration::hours(if summer_time(t) { 2 } else { 1 })
}

/// Converts a Polish local time to UTC. In the repeated October hour the
/// earlier (summer time) reading is taken; a time skipped in March is an error.
pub fn warsaw_to_utc(local: NaiveDateTime) -> Result<DateTime<Utc>, String> {
    let summer = Utc.from_utc_datetime(&(local - Duration::hours(2)));
    let winter = Utc.from_utc_datetime(&(local - Duration::hours(1)));
    if summer_time(summer) {
        Ok(summer)
    } else if !summer_time(winter) {
        Ok(winter)
    } else {
        Err(format!("{local} does not exist in Polish time (clock change)"))
    }
}

pub fn parse_local(text: &str) -> Result<DateTime<Utc>, String> {
    let local = NaiveDateTime::parse_from_str(text.trim(), "%Y-%m-%d %H:%M:%S")
        .or_else(|_| NaiveDateTime::parse_from_str(text.trim(), "%Y-%m-%d %H:%M"))
        .map_err(|_| format!("unreadable time {text:?}"))?;
    warsaw_to_utc(local)
}
