//! County boundaries (PRG) and deterministic resolution of area identifiers.

use serde::Serialize;
use std::collections::{BTreeMap, HashMap};

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Area {
    pub label: String,
    /// "county" (powiat) or "city" (miasto na prawach powiatu).
    pub kind: String,
}

#[derive(Debug, Default)]
pub struct Boundaries {
    by_code: BTreeMap<String, Area>,
    /// Lower-cased PRG name or label → every code carrying it.
    by_name: HashMap<String, Vec<String>>,
}

impl Boundaries {
    /// Reads the properties of `web/public/geo/powiaty.geojson`; geometry is ignored.
    pub fn from_geojson(text: &str) -> Result<Self, String> {
        let doc: serde_json::Value =
            serde_json::from_str(text).map_err(|e| format!("boundaries: {e}"))?;
        let features = doc["features"]
            .as_array()
            .ok_or("boundaries: no features array")?;
        let mut b = Boundaries::default();
        for f in features {
            let p = &f["properties"];
            let get = |k: &str| {
                p[k].as_str()
                    .map(str::to_owned)
                    .ok_or_else(|| format!("boundaries: feature without {k}"))
            };
            let code = get("teryt")?;
            if code.len() != 4 || !code.bytes().all(|c| c.is_ascii_digit()) {
                return Err(format!("boundaries: bad TERYT code {code:?}"));
            }
            let area = Area { label: get("label")?, kind: get("kind")? };
            for n in [get("name")?, area.label.clone()] {
                let entry = b.by_name.entry(n.to_lowercase()).or_default();
                if !entry.contains(&code) {
                    entry.push(code.clone());
                }
            }
            b.by_code.insert(code, area);
        }
        Ok(b)
    }

    /// Codes and labels only (`[{"teryt","name","label","kind"}]`): the same
    /// data as the GeoJSON properties, small enough for the Worker.
    pub fn from_index(text: &str) -> Result<Self, String> {
        let features: Vec<serde_json::Value> =
            serde_json::from_str(text).map_err(|e| format!("boundaries index: {e}"))?;
        let wrapped = serde_json::json!({
            "features": features.into_iter().map(|p| serde_json::json!({ "properties": p })).collect::<Vec<_>>()
        });
        Self::from_geojson(&wrapped.to_string())
    }

    /// Adds the 16 voivodeships (two-digit TERYT codes), so a source that
    /// names a voivodeship resolves to it. A voivodeship has no county layer
    /// on the map, so it is never coloured as if the whole of it were covered.
    pub fn with_voivodeships(mut self) -> Self {
        for (code, name) in VOIVODESHIPS {
            let area = Area { label: format!("województwo {name}"), kind: "voivodeship".into() };
            for n in [name.to_string(), area.label.clone()] {
                self.by_name.entry(n).or_default().push(code.to_string());
            }
            self.by_code.insert(code.to_string(), area);
        }
        self
    }

    pub fn get(&self, code: &str) -> Option<&Area> {
        self.by_code.get(code)
    }

    pub fn len(&self) -> usize {
        self.by_code.len()
    }

    pub fn is_empty(&self) -> bool {
        self.by_code.is_empty()
    }

    /// Exact, unambiguous name match only. "Tarnów" → 1263, "powiat tarnowski" → 1216,
    /// "tarnowski" or a name shared by several counties → None (left unassigned).
    pub fn by_exact_name(&self, name: &str) -> Option<&str> {
        match self.by_name.get(&name.trim().to_lowercase()) {
            Some(codes) if codes.len() == 1 => Some(&codes[0]),
            _ => None,
        }
    }
}

/// TERYT codes and names of the voivodeships (PRG).
pub const VOIVODESHIPS: [(&str, &str); 16] = [
    ("02", "dolnośląskie"),
    ("04", "kujawsko-pomorskie"),
    ("06", "lubelskie"),
    ("08", "lubuskie"),
    ("10", "łódzkie"),
    ("12", "małopolskie"),
    ("14", "mazowieckie"),
    ("16", "opolskie"),
    ("18", "podkarpackie"),
    ("20", "podlaskie"),
    ("22", "pomorskie"),
    ("24", "śląskie"),
    ("26", "świętokrzyskie"),
    ("28", "warmińsko-mazurskie"),
    ("30", "wielkopolskie"),
    ("32", "zachodniopomorskie"),
];

/// Resolves the identifiers a source uses to TERYT codes.
pub struct Resolver<'a> {
    pub boundaries: &'a Boundaries,
    /// source id → (source label → TERYT)
    pub mapping: &'a BTreeMap<String, BTreeMap<String, String>>,
}

/// Sources whose areas are voivodeships only. Their names never resolve to a
/// county, even one with the same name or code: a county would be coloured.
pub const VOIVODESHIP_SOURCES: [&str; 1] = [crate::imgw_hydro::SOURCE_ID];

/// A voivodeship name as PRG writes it ("łódzkie"), case ignored → its code.
pub fn voivodeship_code(name: &str) -> Option<&'static str> {
    let name = name.trim().to_lowercase();
    VOIVODESHIPS.iter().find(|(_, n)| *n == name).map(|(code, _)| *code)
}

impl Resolver<'_> {
    /// Order: explicit mapping for the source, a TERYT code present in PRG,
    /// an exact unambiguous PRG name. Anything else stays unassigned. For a
    /// voivodeship source, only the name of one of the 16 voivodeships.
    pub fn resolve(&self, source: &str, raw: &str) -> Option<String> {
        if VOIVODESHIP_SOURCES.contains(&source) {
            return voivodeship_code(raw).map(str::to_owned);
        }
        if let Some(code) = self.mapping.get(source).and_then(|m| m.get(raw)) {
            return self.boundaries.get(code).map(|_| code.clone());
        }
        if self.boundaries.get(raw).is_some() {
            return Some(raw.to_owned());
        }
        self.boundaries.by_exact_name(raw).map(str::to_owned)
    }
}
