//! The connected sources, in the order the page lists them. Adding a source
//! means one adapter module, one entry here and one in `web/worker/feed.ts`.

use crate::feed::{Applied, FeedState, Fetch};
use crate::model::Source;
use crate::{gios, imgw, imgw_hydro, rcb};
use chrono::{DateTime, Utc};

pub struct Adapter {
    pub id: &'static str,
    pub url: &'static str,
    /// What the page shows about the source.
    pub source: fn() -> Source,
    /// Records one check: parses the response and updates only this source.
    pub apply: fn(&mut FeedState, DateTime<Utc>, Fetch) -> Applied,
}

pub static ADAPTERS: [Adapter; 4] = [
    Adapter { id: imgw::SOURCE_ID, url: imgw::FEED_URL, source: imgw::source, apply: FeedState::apply },
    Adapter {
        id: imgw_hydro::SOURCE_ID,
        url: imgw_hydro::FEED_URL,
        source: imgw_hydro::source,
        apply: imgw_hydro::apply,
    },
    Adapter { id: gios::SOURCE_ID, url: gios::FEED_URL, source: gios::source, apply: gios::apply },
    Adapter { id: rcb::SOURCE_ID, url: rcb::FEED_URL, source: rcb::source, apply: rcb::apply },
];

pub fn adapter(id: &str) -> Result<&'static Adapter, String> {
    ADAPTERS.iter().find(|a| a.id == id).ok_or_else(|| format!("unknown source {id:?}"))
}
