//! Event store: validates revisions, ignores repeated imports, keeps the first
//! copy when a source republishes the same revision with different content.

use crate::model::EventRevision;
use std::collections::{BTreeMap, BTreeSet};

/// (source, event, revision)
pub type RevisionKey = (String, String, u32);

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Ingest {
    Added,
    /// Same key and identical content: a repeated import, nothing changes.
    Duplicate,
    /// Same key, different content: rejected, the stored revision stays.
    Conflict,
}

#[derive(Debug, Default)]
pub struct Store {
    revisions: BTreeMap<RevisionKey, EventRevision>,
    known_sources: BTreeSet<String>,
    pub conflicts: Vec<RevisionKey>,
}

impl Store {
    pub fn new<I: IntoIterator<Item = String>>(sources: I) -> Self {
        Store { known_sources: sources.into_iter().collect(), ..Default::default() }
    }

    pub fn ingest(&mut self, rev: EventRevision) -> Result<Ingest, String> {
        validate(&rev, &self.known_sources)?;
        let key = (rev.source.clone(), rev.event.clone(), rev.revision);
        match self.revisions.get(&key) {
            None => {
                self.revisions.insert(key, rev);
                Ok(Ingest::Added)
            }
            Some(existing) if *existing == rev => Ok(Ingest::Duplicate),
            Some(_) => {
                self.conflicts.push(key);
                Ok(Ingest::Conflict)
            }
        }
    }

    pub fn len(&self) -> usize {
        self.revisions.len()
    }

    pub fn is_empty(&self) -> bool {
        self.revisions.is_empty()
    }

    /// Revisions grouped by (source, event), each group ordered by revision number.
    pub fn events(&self) -> BTreeMap<(String, String), Vec<&EventRevision>> {
        let mut out: BTreeMap<(String, String), Vec<&EventRevision>> = BTreeMap::new();
        for ((s, e, _), rev) in &self.revisions {
            out.entry((s.clone(), e.clone())).or_default().push(rev);
        }
        out
    }
}

fn validate(rev: &EventRevision, sources: &BTreeSet<String>) -> Result<(), String> {
    if !sources.contains(&rev.source) {
        return Err(format!("{}/{} rev {}: unknown source", rev.source, rev.event, rev.revision));
    }
    validate_revision(rev)
}

/// What every revision must satisfy. Live sources are checked before anything
/// is recorded, so a bad entry fails its own source and never the whole page.
pub(crate) fn validate_revision(rev: &EventRevision) -> Result<(), String> {
    let id = format!("{}/{} rev {}", rev.source, rev.event, rev.revision);
    if rev.event.trim().is_empty() {
        return Err(format!("{id}: empty event id"));
    }
    if rev.revision == 0 {
        return Err(format!("{id}: revisions start at 1"));
    }
    if rev.areas.is_empty() {
        return Err(format!("{id}: no areas"));
    }
    if rev.text.trim().is_empty() {
        return Err(format!("{id}: empty text"));
    }
    if let (Some(from), Some(until)) = (rev.valid_from, rev.valid_until) {
        if until <= from {
            return Err(format!("{id}: valid_until before valid_from"));
        }
    }
    Ok(())
}
