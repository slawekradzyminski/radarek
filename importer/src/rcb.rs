//! Adapter for Alert RCB (`https://www.gov.pl/web/rcb/komunikaty`).
//!
//! RCB has no API: each alert is an article. Its body repeats one block per
//! sending, newest first: an optional heading with the time, the text of the
//! message and the sentence "Alert RCB został wysłany do odbiorców na terenie …"
//! with voivodeships or counties. The Worker reads the list and the recent
//! articles and hands them over as [`Listing`].
//!
//! Voivodes repeat some of these messages in the Regional Warning System (RSO),
//! often sooner than RCB writes its article. Those about air threats are taken
//! as further messages, unless an article already has them ([`Rso`]).
//!
//! The rules are strict on purpose. An article that is not understood in full
//! is still shown, with its text, but is not placed in any county.

use crate::areas::VOIVODESHIPS;
use crate::feed::{same_content, Applied, FeedState, Fetch, STALE_RESPONSE};
use crate::model::{EventRevision, IssuerStatus, Scope, Source};
use crate::polish_time::{utc_to_warsaw, warsaw_to_utc};
use chrono::{DateTime, Datelike, Duration, NaiveDate, NaiveTime, Utc};
use serde::Deserialize;
use std::collections::{BTreeMap, BTreeSet, VecDeque};
use std::sync::OnceLock;

pub const SOURCE_ID: &str = "rcb-alert";
pub const FEED_URL: &str = "https://www.gov.pl/web/rcb/komunikaty";
const SITE: &str = "https://www.gov.pl";

/// Radarek's rule for an air threat whose end RCB has not announced.
const AIR_SHOWN_HOURS: i64 = 24;
/// Alerts that ended longer ago than this are not added when first read.
const ENDED_HOURS: i64 = 12;
/// What stands for the area of an article that could not be placed.
pub const AREA_IN_TEXT: &str = "obszar podany w treści komunikatu";
/// Titles of air alerts; web/src/model/alerts.ts knows them.
const AIR_THREAT: &str = "Zagrożenie atakiem z powietrza";
const AIR_WATCH: &str = "Atak powietrzny na Ukrainę";

pub fn source() -> Source {
    Source {
        id: SOURCE_ID.into(),
        name: "Alert RCB".into(),
        publisher: "Rządowe Centrum Bezpieczeństwa".into(),
        category: "rcb".into(),
        url: FEED_URL.into(),
        stale_after_minutes: 60,
        scope: Scope::County,
        counties: vec![],
    }
}

/// What the Worker read: the articles of the last three days, newest first.
#[derive(Debug, Deserialize)]
pub struct Listing {
    pub articles: Vec<Article>,
    /// Alert RCB as repeated in RSO, of the last three days.
    #[serde(default)]
    pub rso: Vec<Rso>,
    /// Why gov.pl was not read now: `articles` are then those read before.
    #[serde(default)]
    pub failed: Option<String>,
}

/// A message of a voivode titled "Alert RCB" (web/worker/rso.ts).
#[derive(Debug, Deserialize)]
pub struct Rso {
    pub id: String,
    pub text: String,
    /// The hour the voivode typed; near that of the alert.
    pub from: DateTime<Utc>,
    pub to: DateTime<Utc>,
    pub published: DateTime<Utc>,
    /// Taken off the list before its end.
    #[serde(default)]
    pub gone_at: Option<DateTime<Utc>>,
    /// TERYT codes.
    pub voivodeships: Vec<String>,
}

#[derive(Debug, Deserialize)]
pub struct Article {
    /// Publication day as the list shows it, "21.12.2026".
    pub date: String,
    /// "/web/rcb/alert-rcb---silny-wiatr-1912"
    pub path: String,
    pub title: String,
    /// The article's body, HTML.
    pub html: String,
}

// ---------- HTML to lines ----------

fn entity(name: &str) -> Option<char> {
    if let Some(code) = name.strip_prefix('#') {
        let n = match code.strip_prefix(['x', 'X']) {
            Some(hex) => u32::from_str_radix(hex, 16).ok()?,
            None => code.parse().ok()?,
        };
        return char::from_u32(n);
    }
    Some(match name {
        "amp" => '&',
        "lt" => '<',
        "gt" => '>',
        "quot" => '"',
        "apos" => '\'',
        "nbsp" => ' ',
        "oacute" => 'ó',
        "Oacute" => 'Ó',
        "bdquo" => '„',
        "rdquo" => '”',
        "ldquo" => '“',
        "lsquo" => '‘',
        "rsquo" => '’',
        "sbquo" => '‚',
        "ndash" => '–',
        "mdash" => '—',
        "hellip" => '…',
        _ => return None,
    })
}

/// Visible text, one line per block element or `<br>`, spaces collapsed.
fn lines(html: &str) -> Vec<String> {
    let mut text = String::new();
    let mut rest = html;
    while let Some(c) = rest.chars().next() {
        if c == '<' {
            let end = rest.find('>').map_or(rest.len(), |i| i + 1);
            let name: String = rest[1..end]
                .trim_start_matches('/')
                .chars()
                .take_while(char::is_ascii_alphanumeric)
                .collect::<String>()
                .to_lowercase();
            if matches!(name.as_str(), "p" | "br" | "div" | "li" | "ul" | "ol" | "hr" | "tr")
                || (name.len() == 2 && name.starts_with('h'))
            {
                text.push('\n');
            }
            rest = &rest[end..];
            continue;
        }
        if c == '&' {
            if let Some((name, ch)) =
                rest.find(';').filter(|i| *i < 12).and_then(|i| Some((&rest[1..i], entity(&rest[1..i])?)))
            {
                text.push(ch);
                rest = &rest[name.len() + 2..];
                continue;
            }
        }
        // Source line breaks are only spaces; so are the invisible characters.
        text.push(match c {
            '\n' | '\r' | '\t' | '\u{a0}' => ' ',
            '\u{200b}' | '\u{feff}' | '\u{ad}' => {
                rest = &rest[c.len_utf8()..];
                continue;
            }
            other => other,
        });
        rest = &rest[c.len_utf8()..];
    }
    text.split('\n').map(|l| l.split_whitespace().collect::<Vec<_>>().join(" ")).filter(|l| !l.is_empty()).collect()
}

// ---------- blocks of an article ----------

#[derive(Debug, PartialEq)]
struct Block {
    time: Option<NaiveTime>,
    text: String,
    areas: BTreeSet<String>,
}

/// "21:06", "4.06" or "17" from the start of `s`, and what follows.
fn clock(s: &str) -> Option<(NaiveTime, &str)> {
    let digits = |s: &str| s.bytes().take_while(u8::is_ascii_digit).count();
    let h = digits(s);
    if h == 0 || h > 2 {
        return None;
    }
    let (hour, rest) = s.split_at(h);
    if let Some(m) = rest.strip_prefix([':', '.']).filter(|m| digits(m) == 2) {
        return Some((NaiveTime::from_hms_opt(hour.parse().ok()?, m[..2].parse().ok()?, 0)?, &m[2..]));
    }
    Some((NaiveTime::from_hms_opt(hour.parse().ok()?, 0, 0)?, rest))
}

/// A heading above a block: "7. Godz. 21:06", "Aktualizacja! - godz. 8:33",
/// "Aktualizacja:". None for any other line, `Some(None)` for one without a time.
fn heading(line: &str) -> Option<Option<NaiveTime>> {
    let lower = line.to_lowercase();
    let mut s = lower.as_str();
    let number = s.trim_start_matches(|c: char| c.is_ascii_digit());
    // "3.Godz. 16:28" and "3) Godz. 16:28" too, but in "4.06" the digits are an hour.
    let numbered = |r: &&str| number.len() < s.len() && !r.starts_with(|c: char| c.is_ascii_digit());
    if let Some(rest) = number.trim_start().strip_prefix(['.', ')']).filter(numbered) {
        s = rest;
    }
    let trim = |s: &'_ str| s.trim_start_matches([' ', '!', '-', '–', ':']).to_owned();
    let mut s = trim(s);
    let update = s.starts_with("aktualizacja");
    if update {
        s = trim(&s["aktualizacja".len()..]);
    }
    let hour = ["godzina", "godz.", "godz", "g."].iter().find_map(|p| s.strip_prefix(p).map(trim));
    if !update && hour.is_none() {
        return None;
    }
    let s = hour.unwrap_or(s);
    if s.is_empty() {
        return Some(None);
    }
    clock(&s).filter(|(_, rest)| rest.trim_matches([' ', ':', '.']).is_empty()).map(|(t, _)| Some(t))
}

/// A short line that must be a heading, though `heading` cannot read it. Taken
/// for text it would leave its message without an hour, so the article is not
/// understood.
fn unread_heading(line: &str) -> bool {
    let lower = line.to_lowercase();
    let number = lower.trim_start_matches(|c: char| c.is_ascii_digit());
    let rest = number.trim_start_matches([' ', '.', ')', '-', '–', ':', '!']);
    let numbered = number.len() < lower.len() && rest.len() < number.len();
    line.chars().count() <= 40
        && !line.contains(['„', '”', '"'])
        && rest.contains(|c: char| c.is_ascii_digit())
        && (rest.starts_with("godz") || rest.starts_with("aktualizacja") || numbered && rest.contains("godz"))
}

const QUOTES: [char; 9] = ['„', '”', '“', '"', '\'', ',', '’', '‚', ' '];

fn unquote(text: &str) -> String {
    let t = text.trim();
    let t = t.strip_suffix('.').filter(|x| x.ends_with(['”', '"', '\'', '“'])).unwrap_or(t);
    t.trim_matches(QUOTES).to_owned()
}

/// The blocks of an article, newest first as RCB writes them.
fn blocks(lines: &[String]) -> Result<Vec<Block>, String> {
    let mut out: Vec<Block> = Vec::new();
    let (mut time, mut quote): (Option<Option<NaiveTime>>, Vec<&str>) = (None, Vec::new());
    let mut i = 0;
    while i < lines.len() {
        let line = lines[i].as_str();
        i += 1;
        if line.chars().all(|c| matches!(c, '-' | '–' | '—' | '_' | '*' | ' '))
            || line.to_lowercase().starts_with("uwaga! alert rcb")
        {
            continue;
        }
        if let Some(t) = heading(line) {
            if !quote.is_empty() || time.is_some() {
                return Err("a message without its recipients".into());
            }
            time = Some(t);
            continue;
        }
        if unread_heading(line) {
            return Err(format!("unreadable heading {line:?}"));
        }
        let sent = line.find("Alert RCB").filter(|s| line[*s..].contains("do odbiorców"));
        let Some(sent) = sent else {
            quote.push(line);
            continue;
        };
        if !line[..sent].trim().is_empty() {
            quote.push(&line[..sent]);
        }
        let (_, to) = line[sent..].split_once("na terenie").ok_or("recipients without an area")?;
        let mut to = to.to_owned();
        // The list of areas may go on below, one voivodeship per line.
        while let Some(next) = lines.get(i) {
            let goes_on = next.starts_with(['-', '–']) && next.chars().any(char::is_alphabetic);
            if !goes_on && !to.trim_end().ends_with([':', ',', ';']) {
                break;
            }
            to.push_str(" ; ");
            to.push_str(next);
            i += 1;
        }
        let areas = recipients(&to)?;
        let text = unquote(&quote.join(" "));
        if text.is_empty() {
            // The sentence about the recipients written twice.
            match out.last() {
                Some(b) if time.is_none() && areas.is_subset(&b.areas) => continue,
                _ => return Err("recipients without a message".into()),
            }
        }
        out.push(Block { time: time.take().flatten(), text, areas });
        quote.clear();
    }
    if time.is_some() {
        return Err("a message without its recipients".into());
    }
    if out.is_empty() {
        return Err("no message with recipients".into());
    }
    Ok(out)
}

// ---------- recipients to counties ----------

/// Cities with county rights whose genitive is used in "na terenie Szczecina".
const CITY_GENITIVE: [(&str, &str); 66] = [
    ("białegostoku", "białystok"),
    ("białej podlaskiej", "biała podlaska"),
    ("bielska-białej", "bielsko-biała"),
    ("bydgoszczy", "bydgoszcz"),
    ("bytomia", "bytom"),
    ("chełma", "chełm"),
    ("chorzowa", "chorzów"),
    ("częstochowy", "częstochowa"),
    ("dąbrowy górniczej", "dąbrowa górnicza"),
    ("elbląga", "elbląg"),
    ("gdańska", "gdańsk"),
    ("gdyni", "gdynia"),
    ("gliwic", "gliwice"),
    ("gorzowa wielkopolskiego", "gorzów wielkopolski"),
    ("grudziądza", "grudziądz"),
    ("jastrzębia-zdroju", "jastrzębie-zdrój"),
    ("jaworzna", "jaworzno"),
    ("jeleniej góry", "jelenia góra"),
    ("kalisza", "kalisz"),
    ("katowic", "katowice"),
    ("kielc", "kielce"),
    ("konina", "konin"),
    ("koszalina", "koszalin"),
    ("krakowa", "kraków"),
    ("krosna", "krosno"),
    ("legnicy", "legnica"),
    ("leszna", "leszno"),
    ("lublina", "lublin"),
    ("łodzi", "łódź"),
    ("łomży", "łomża"),
    ("mysłowic", "mysłowice"),
    ("nowego sącza", "nowy sącz"),
    ("olsztyna", "olsztyn"),
    ("opola", "opole"),
    ("ostrołęki", "ostrołęka"),
    ("piekar śląskich", "piekary śląskie"),
    ("piotrkowa trybunalskiego", "piotrków trybunalski"),
    ("płocka", "płock"),
    ("poznania", "poznań"),
    ("przemyśla", "przemyśl"),
    ("radomia", "radom"),
    ("rudy śląskiej", "ruda śląska"),
    ("rybnika", "rybnik"),
    ("rzeszowa", "rzeszów"),
    ("siedlec", "siedlce"),
    ("siemianowic śląskich", "siemianowice śląskie"),
    ("skierniewic", "skierniewice"),
    ("słupska", "słupsk"),
    ("sopotu", "sopot"),
    ("sosnowca", "sosnowiec"),
    ("suwałk", "suwałki"),
    ("szczecina", "szczecin"),
    ("świętochłowic", "świętochłowice"),
    ("świnoujścia", "świnoujście"),
    ("tarnobrzega", "tarnobrzeg"),
    ("tarnowa", "tarnów"),
    ("torunia", "toruń"),
    ("tychów", "tychy"),
    ("wałbrzycha", "wałbrzych"),
    ("warszawy", "warszawa"),
    ("włocławka", "włocławek"),
    ("wrocławia", "wrocław"),
    ("zabrza", "zabrze"),
    ("zamościa", "zamość"),
    ("zielonej góry", "zielona góra"),
    ("żor", "żory"),
];

/// Short name in lower case ("włodawski", "nowy sącz") → codes of its counties.
fn counties() -> &'static BTreeMap<String, Vec<String>> {
    static INDEX: OnceLock<BTreeMap<String, Vec<String>>> = OnceLock::new();
    INDEX.get_or_init(|| {
        #[derive(Deserialize)]
        struct County {
            teryt: String,
            label: String,
        }
        let list: Vec<County> =
            serde_json::from_str(include_str!("../../wasm/powiaty-index.json")).expect("valid county index");
        let mut out: BTreeMap<String, Vec<String>> = BTreeMap::new();
        for c in list {
            let label = c.label.to_lowercase();
            out.entry(label.strip_prefix("powiat ").unwrap_or(&label).to_owned()).or_default().push(c.teryt);
        }
        out
    })
}

/// "włodawskiego" → "włodawski", "warszawskiego zachodniego" → "warszawski zachodni".
fn nominative(name: &str) -> String {
    if let Some((_, city)) = CITY_GENITIVE.iter().find(|(genitive, _)| *genitive == name) {
        return (*city).to_owned();
    }
    name.split(' ').map(|w| w.strip_suffix("ego").unwrap_or(w)).collect::<Vec<_>>().join(" ")
}

/// The one county of this name, within a voivodeship if it is known.
fn county(name: &str, voivodeship: Option<&str>) -> Result<String, String> {
    let codes = counties().get(name).or_else(|| counties().get(&nominative(name)));
    let mut found = codes.into_iter().flatten().filter(|c| voivodeship.is_none_or(|v| c.starts_with(v)));
    match (found.next(), found.next()) {
        (Some(code), None) => Ok(code.clone()),
        (None, _) => Err(format!("unknown area {name:?}")),
        _ => Err(format!("ambiguous area {name:?}")),
    }
}

/// "lubelskiego" or "lubelskie" → "06".
fn voivodeship(name: &str) -> Option<&'static str> {
    VOIVODESHIPS
        .iter()
        .find(|(_, n)| *n == name || name.strip_suffix("go").is_some_and(|stem| stem == *n))
        .map(|(code, _)| *code)
}

#[derive(Debug, PartialEq)]
enum Token {
    Voivodeship,
    County,
    /// A dash or colon between a voivodeship and its counties.
    Link,
    Separator,
    Open,
    Close,
    Name(String),
}

/// Tokens of the sentence, and whether it speaks of a part of a voivodeship.
fn tokens(text: &str) -> (Vec<Token>, bool) {
    let mut spaced = String::new();
    let chars: Vec<char> = text.to_lowercase().chars().collect();
    for (i, &c) in chars.iter().enumerate() {
        let next_to_space = |j: Option<usize>| j.and_then(|j| chars.get(j)).is_none_or(|c| c.is_whitespace());
        match c {
            ',' | ';' | ':' | '(' | ')' => spaced.extend([' ', c, ' ']),
            // A hyphen inside a name ("bielsko-biała") stays in it.
            '-' | '–' | '—' if next_to_space(i.checked_sub(1)) || next_to_space(Some(i + 1)) => {
                spaced.push_str(" - ")
            }
            _ => spaced.push(c),
        }
    }
    let (mut out, mut name, mut partial) = (Vec::new(), Vec::new(), false);
    fn flush(name: &mut Vec<String>, out: &mut Vec<Token>) {
        if !name.is_empty() {
            out.push(Token::Name(std::mem::take(name).join(" ")));
        }
    }
    for word in spaced.split_whitespace() {
        let token = match word {
            "," | ";" | "i" | "oraz" | "." => Some(Token::Separator),
            "-" | ":" => Some(Token::Link),
            "(" => Some(Token::Open),
            ")" => Some(Token::Close),
            "woj." | "woj" => Some(Token::Voivodeship),
            "pow." => Some(Token::County),
            "m." | "miasta" | "miasto" | "miast" => Some(Token::Separator),
            "części" => {
                partial = true;
                continue;
            }
            "na" | "terenie" | "również" => continue,
            w if w.starts_with("województw") => Some(Token::Voivodeship),
            "powiat" | "powiatu" | "powiaty" | "powiatów" => Some(Token::County),
            _ => None,
        };
        if let Some(t) = token {
            flush(&mut name, &mut out);
            out.push(t);
        } else if let Some(w) = word.strip_suffix('.') {
            name.push(w.to_owned());
            flush(&mut name, &mut out);
            out.push(Token::Separator);
        } else {
            name.push(word.to_owned());
        }
    }
    flush(&mut name, &mut out);
    (out, partial)
}

/// County codes of "części województwa lubelskiego - powiaty: włodawski, …" or
/// "powiatu polickiego (woj. zachodniopomorskie)". A whole voivodeship means
/// all its counties. Any word not understood is an error, never a guess.
fn recipients(text: &str) -> Result<BTreeSet<String>, String> {
    let (tokens, partial) = tokens(text);
    let mut out = BTreeSet::new();
    // Names still waiting for "(woj. …)" behind them.
    let mut waiting: Vec<&str> = Vec::new();
    // The voivodeship named before its counties, and whether any was listed.
    let mut group: Option<(&str, bool)> = None;
    let (mut of_voivodeship, mut in_brackets) = (false, false);
    let close = |group: Option<(&str, bool)>, out: &mut BTreeSet<String>| match group {
        Some((v, false)) if partial => Err(format!("part of voivodeship {v} without its counties")),
        Some((v, false)) => {
            out.extend(counties().values().flatten().filter(|c| c.starts_with(v)).cloned());
            Ok(())
        }
        _ => Ok(()),
    };
    for (i, t) in tokens.iter().enumerate() {
        match t {
            Token::Voivodeship => of_voivodeship = true,
            Token::County => of_voivodeship = false,
            Token::Open => in_brackets = true,
            Token::Close => (in_brackets, of_voivodeship) = (false, false),
            Token::Link | Token::Separator => {}
            Token::Name(n) if in_brackets => {
                let v = voivodeship(n).filter(|_| of_voivodeship).ok_or(format!("unknown voivodeship {n:?}"))?;
                if waiting.is_empty() {
                    return Err(format!("voivodeship {n:?} without its counties"));
                }
                for name in waiting.drain(..) {
                    out.insert(county(name, Some(v))?);
                }
            }
            Token::Name(n) => {
                let after = tokens[i + 1..].iter().find(|t| **t != Token::Link);
                match voivodeship(n).filter(|_| of_voivodeship || after == Some(&Token::County)) {
                    Some(v) => {
                        close(group.take(), &mut out)?;
                        group = Some((v, false));
                    }
                    None => match &mut group {
                        Some((v, listed)) => {
                            out.insert(county(n, Some(v))?);
                            *listed = true;
                        }
                        None if of_voivodeship => return Err(format!("unknown voivodeship {n:?}")),
                        None => waiting.push(n),
                    },
                }
            }
        }
    }
    close(group, &mut out)?;
    for name in waiting {
        out.insert(county(name, None)?);
    }
    if out.is_empty() {
        return Err("no area".into());
    }
    Ok(out)
}

// ---------- what a message says ----------

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Air {
    /// An attack on Ukraine is watched; no threat in Poland is announced.
    Watch,
    /// "Zagrożenie atakiem z powietrza. Znajdź bezpieczne miejsce."
    Threat,
    /// It is over.
    End,
}

/// Lower case without Polish letters: SMS texts are sometimes written so.
fn plain_letters(text: &str) -> String {
    let fold = |c| match c {
        'ą' => 'a',
        'ć' => 'c',
        'ę' => 'e',
        'ł' => 'l',
        'ń' => 'n',
        'ó' => 'o',
        'ś' => 's',
        'ź' | 'ż' => 'z',
        other => other,
    };
    text.to_lowercase().chars().map(fold).collect()
}

fn air(text: &str) -> Option<Air> {
    let t = plain_letters(text);
    let has = |words: &[&str]| words.iter().any(|w| t.contains(w));
    // The words of a voivode; an exercise may name the signal too.
    let alarm = has(&["alarm powietrzny", "alarmu powietrznego"]) && !drill(text);
    if alarm && calls_off(text)
        || has(&["zakonczyl sie atak", "odwolano zagrozenie", "zagrozenie minelo", "alarm odwolany"])
    {
        Some(Air::End)
    } else if has(&["zagrozenie atakiem z powietrza", "zagrozeniem atakiem z powietrza"])
        || alarm
        // Told to take shelter: more than an attack that is only watched.
        || has(&["atak powietrzny"]) && has(&["znajdz bezpieczne", "znajdz schronienie", "udaj sie do schronu"])
    {
        Some(Air::Threat)
    } else if has(&["atak powietrzny"]) {
        Some(Air::Watch)
    } else {
        None
    }
}

/// Whether the text calls something off. "Do odwołania" is the opposite.
fn calls_off(text: &str) -> bool {
    let t = plain_letters(text).replace("do odwolania", "");
    ["odwola", "odwoluj", "zakoncz", "koniec alarmu", "minelo"].iter().any(|w| t.contains(w))
}

/// Whether the text speaks of an exercise, wherever the word stands. "To nie
/// są ćwiczenia" is the opposite.
///
/// The Worker repeats this rule for the voivodes' messages (web/worker/rso.ts);
/// both run the cases of examples/zasady/cwiczenia.json.
pub fn drill(text: &str) -> bool {
    let mut t = plain_letters(text);
    for denial in
        ["to nie sa cwiczenia", "nie sa to cwiczenia", "to nie cwiczenia", "to nie jest trening", "to nie trening"]
    {
        t = t.replace(denial, "");
    }
    t.contains("cwicze") || t.contains("trening")
}

/// Exercise or not, decided before anything else is read from the message.
/// Signs that contradict each other are an error: the article is then shown
/// with its text, neither as an exercise nor as an alarm in a county.
fn is_exercise(title: &str, text: &str) -> Result<bool, String> {
    match (drill(title), drill(text), air(text)) {
        (_, true, Some(_)) => Err("an exercise that also speaks of an air threat".into()),
        (true, false, _) => Err("an exercise in the title only".into()),
        (_, exercise, _) => Ok(exercise),
    }
}

fn day(text: &str) -> Result<NaiveDate, String> {
    NaiveDate::parse_from_str(text.trim(), "%d.%m.%Y").map_err(|_| format!("unreadable date {text:?}"))
}

/// Midnight in Poland at the start of `day`; `hours` later on the clock.
fn local(day: NaiveDate, time: NaiveTime) -> Result<DateTime<Utc>, String> {
    warsaw_to_utc(day.and_time(time))
}

/// The last day the text names, "(19/20.12)", if it is the article's day or the next.
fn named_day(text: &str, published: NaiveDate) -> Option<NaiveDate> {
    let compact: String = text.replace(". ", ".");
    let mut found = None;
    for (i, _) in compact.match_indices('.') {
        let before: String =
            compact[..i].chars().rev().take_while(char::is_ascii_digit).collect::<Vec<_>>().into_iter().rev().collect();
        let after: String = compact[i + 1..].chars().take_while(char::is_ascii_digit).collect();
        let (Ok(d), Ok(m), 2) = (before.parse::<u32>(), after.parse::<u32>(), after.len()) else { continue };
        let candidates = [published, published + Duration::days(1)];
        found = found.max(candidates.into_iter().find(|c| (c.day(), c.month()) == (d, m)));
    }
    found
}

/// "w godz. 09:00-10:00", "w godz. 17-18", "o godz. 11:00".
fn hours(text: &str) -> Option<(NaiveTime, Option<NaiveTime>)> {
    let (_, rest) = text.split_once("godz.")?;
    let (from, rest) = clock(rest.trim_start())?;
    let rest = rest.trim_start();
    let to = ["-", "–", "do "].iter().find_map(|p| rest.strip_prefix(p)).and_then(|r| clock(r.trim_start()));
    Some((from, to.map(|(t, _)| t).filter(|t| *t > from)))
}

/// "Alert RCB - silny wiatr (19/20.12)" → "Silny wiatr".
fn short_title(title: &str) -> String {
    let t = title.trim();
    let t = if t.to_lowercase().starts_with("alert rcb") { &t["alert rcb".len()..] } else { t };
    let t = t.split('(').next().unwrap_or(t).trim_matches([' ', '-', '–', ':']);
    let mut c = t.chars();
    c.next().map_or("Alert RCB".into(), |first| first.to_uppercase().chain(c).collect())
}

// ---------- articles to events ----------

fn revision(article: &Article, id: String, time: DateTime<Utc>, date_only: bool) -> EventRevision {
    EventRevision {
        source: SOURCE_ID.into(),
        event: id,
        revision: 1,
        time,
        status: IssuerStatus::Active,
        areas: vec![],
        text: String::new(),
        title: None,
        level: None,
        valid_from: None,
        valid_until: None,
        probability: None,
        issued_by: None,
        comment: None,
        observed_at: None,
        area_notes: BTreeMap::new(),
        area_parts: BTreeMap::new(),
        measurement: None,
        url: Some(link(article)),
        exercise: false,
        end_assumed: false,
        date_only,
    }
}

fn slug(a: &Article) -> &str {
    a.path.rsplit('/').next().unwrap_or(&a.path)
}

/// Where an article is, or a message in RSO, whose path is already whole.
fn link(a: &Article) -> String {
    if a.path.starts_with('/') {
        format!("{SITE}{}", a.path)
    } else {
        a.path.clone()
    }
}

/// When a message was sent, whether only its day is known, and what it says.
type Timed = (DateTime<Utc>, bool, Block);

/// One message about an air threat, with its place among those of all articles.
struct Message<'a> {
    article: &'a Article,
    /// The id of the event it may begin.
    event: String,
    /// Not shown longer than this.
    cap: Option<DateTime<Utc>>,
    time: DateTime<Utc>,
    date_only: bool,
    block: Block,
    /// When it is taken into account; differs from `time` if no hour is given.
    order: DateTime<Utc>,
}

/// The messages of one article, oldest first, or one message from RSO.
struct Said<'a> {
    article: &'a Article,
    messages: Vec<Timed>,
    /// The id of the event each of them may begin.
    events: Vec<String>,
    cap: Option<DateTime<Utc>>,
}

// ---------- the same alerts in RSO ----------

/// The hours of one message in RSO and in the article differ by minutes.
const SAME_MESSAGE_MINUTES: i64 = 30;

fn near(a: DateTime<Utc>, b: DateTime<Utc>) -> bool {
    (a - b).abs() <= Duration::minutes(SAME_MESSAGE_MINUTES)
}

/// An air threat, or its end, as a voivode repeated it.
struct Repeated {
    /// "rso-23640194/1"; the event keeps it when the article comes.
    event: String,
    kind: Air,
    time: DateTime<Utc>,
    block: Block,
    voivodeships: Vec<String>,
    /// Its own end, for one taken down.
    gone: Option<DateTime<Utc>>,
    /// Taken down as another voivode announced the end for all of Poland.
    over: bool,
}

/// When a message taken off the list was over, though its own voivode wrote no
/// end: another one then repeated RCB's "Brak zagrożenia na terenie Polski".
/// Taken down alone, or such an end alone, is not enough.
fn over_elsewhere(r: &Rso, all: &[Rso]) -> Option<DateTime<Utc>> {
    let gone = r.gone_at?;
    all.iter()
        .any(|e| {
            e.voivodeships != r.voivodeships
                && sent_at(e) > sent_at(r)
                && near(sent_at(e), gone)
                && !drill(&e.text)
                && air(&e.text) == Some(Air::End)
                && plain_letters(&e.text).contains("brak zagrozenia na terenie polski")
        })
        .then_some(gone)
}

/// The typed hour, unless it is far from the publication.
fn sent_at(r: &Rso) -> DateTime<Utc> {
    if r.from <= r.published && r.from > r.published - Duration::hours(1) {
        r.from
    } else {
        r.published
    }
}

/// A letter: "…na terenie województw(a):", a line of counties for each
/// voivodeship ("PODKARPACKIEGO: dębicki, Rzeszów"), "wysłano Alert RCB o
/// treści:" and the text of the SMS.
fn letter(whole: &str) -> Result<Option<(String, BTreeSet<String>)>, String> {
    let lines: Vec<&str> = whole.lines().map(str::trim).filter(|l| !l.is_empty()).collect();
    let Some(sent) = lines.iter().position(|l| plain_letters(l).starts_with("wyslano alert rcb o tresci")) else {
        return Ok(None);
    };
    let head = lines[..sent].iter().position(|l| l.ends_with(':')).ok_or("a letter without its counties")?;
    let mut areas = BTreeSet::new();
    for line in &lines[head + 1..sent] {
        let (name, list) = line.split_once(':').ok_or("a line of counties without its voivodeship")?;
        areas.extend(recipients(&format!("części województwa {} - powiaty: {list}", name.to_lowercase()))?);
    }
    if areas.is_empty() {
        return Err("a letter without its counties".into());
    }
    // The SMS sometimes begins on the same line.
    let begun = lines[sent].split_once(':').map(|(_, rest)| rest.trim()).filter(|rest| !rest.is_empty());
    let after: Vec<&str> = begun.into_iter().chain(lines[sent + 1..].iter().copied()).collect();
    if after.iter().any(|l| plain_letters(l).starts_with("wyslano alert rcb o tresci")) {
        return Err("two alerts in one letter".into());
    }
    // The SMS ends where the letter goes on; a part of it is sometimes pasted again.
    let goes_on = |l: &str| ["wiadomosc wyslano", "szanowni panstwo"].iter().any(|w| plain_letters(l).starts_with(w));
    let said: Vec<&str> = after.iter().copied().take_while(|l| !goes_on(l)).collect();
    Ok(Some((said.join(" "), areas)))
}

/// "…województw(a): ALARM POWIETRZNY - DLA POWIATÓW: - MIASTO KROSNO; - POWIAT
/// LESKI": what is said, without the beginning of the letter, and the list.
fn for_counties(whole: &str) -> Result<Option<(String, String)>, String> {
    const MARK: &str = "dla powiatow:";
    let flat = whole.split_whitespace().collect::<Vec<_>>().join(" ");
    let here = |i: usize| plain_letters(&flat[i..].chars().take(MARK.len()).collect::<String>()) == MARK;
    let found: Vec<usize> = flat.char_indices().map(|(i, _)| i).filter(|i| here(*i)).collect();
    let i = match found.as_slice() {
        [] => return Ok(None),
        [i] => *i,
        _ => return Err("two lists of counties".into()),
    };
    let (said, list) = (&flat[..i], flat[i..].split_once(':').map_or("", |(_, list)| list));
    let said = match said.rsplit_once(':') {
        Some((_, rest)) if plain_letters(said).starts_with("szanowni panstwo") => rest,
        _ => said,
    };
    Ok(Some((said.trim_matches([' ', '-', '–']).to_owned(), list.to_owned())))
}

/// The text of the message and its counties: after "Dotyczy:" or "dla
/// powiatów:", on the last line, or in a letter. Another shape is an error, never a guess.
fn repeated(r: &Rso) -> Result<Option<Repeated>, String> {
    if drill(&r.text) {
        return Ok(None);
    }
    let whole = r.text.trim();
    let (text, areas) = match letter(whole)? {
        Some(found) => found,
        None => {
            // ASCII only, so the places of the letters stay the same.
            let (text, list) = match (for_counties(whole)?, whole.to_ascii_lowercase().rfind("dotyczy")) {
                (Some(_), Some(_)) => return Err("two lists of counties".into()),
                (Some(found), None) => found,
                (None, Some(i)) => (whole[..i].to_owned(), whole[i + "dotyczy".len()..].to_owned()),
                (None, None) => {
                    let (text, list) = whole.rsplit_once('\n').ok_or("no list of counties")?;
                    (text.to_owned(), list.to_owned())
                }
            };
            let list = list.trim_matches([' ', ':', '.', '\n', '\r']);
            let areas = match r.voivodeships.as_slice() {
                [v] => {
                    let (_, name) = VOIVODESHIPS.iter().find(|(code, _)| code == v).ok_or("unknown voivodeship")?;
                    recipients(&format!("części województwa {name} - powiaty: {list}"))?
                }
                _ => recipients(list)?,
            };
            (text, areas)
        }
    };
    if !r.voivodeships.is_empty() && areas.iter().any(|c| !r.voivodeships.iter().any(|v| c.starts_with(v.as_str()))) {
        return Err("counties outside the voivodeship of the message".into());
    }
    // The Worker hands over only what speaks of a threat or its end.
    let kind = air(&text).ok_or("neither a threat nor its end")?;
    Ok(Some(Repeated {
        event: format!("rso-{}/1", r.id),
        kind,
        time: sent_at(r),
        block: Block { time: None, text: unquote(&text.split_whitespace().collect::<Vec<_>>().join(" ")), areas },
        voivodeships: r.voivodeships.clone(),
        gone: r.gone_at.map(|_| r.to),
        over: false,
    }))
}

/// An end that names no county at all, only "Brak zagrożenia na terenie Polski".
/// It ends the alerts its voivode has taken off the list since the last end,
/// and none that is still on it.
fn end_without_counties(r: &Rso, earlier: &[Repeated]) -> Option<Repeated> {
    let text = r.text.split_whitespace().collect::<Vec<_>>().join(" ");
    let plain = plain_letters(&text);
    // Anything after these words may be a list we could not read.
    let whole = plain.trim_end_matches(['.', ' ', '!']).ends_with("brak zagrozenia na terenie polski");
    if drill(&text) || air(&text) != Some(Air::End) || !whole || plain.contains("dotyczy") || r.voivodeships.len() != 1
    {
        return None;
    }
    let time = sent_at(r);
    let own = || earlier.iter().filter(|e| e.voivodeships == r.voivodeships && e.time < time);
    let last_end = own().filter(|e| e.kind == Air::End).map(|e| e.time).max();
    let open = || own().filter(|e| e.kind != Air::End && last_end.is_none_or(|t| e.time > t));
    let listed: BTreeSet<&String> = open().filter(|e| e.gone.is_none()).flat_map(|e| &e.block.areas).collect();
    let areas: BTreeSet<String> = open()
        .filter(|e| e.gone.is_some() && time - e.time < Duration::hours(AIR_SHOWN_HOURS))
        .flat_map(|e| &e.block.areas)
        .filter(|c| !listed.contains(c))
        .cloned()
        .collect();
    (!areas.is_empty()).then(|| Repeated {
        event: format!("rso-{}/1", r.id),
        kind: Air::End,
        time,
        block: Block { time: None, text: unquote(&text), areas },
        voivodeships: r.voivodeships.clone(),
        gone: None,
        over: false,
    })
}

/// A threat whose counties we could not read: its text, in no county, so that
/// no place in its voivodeship looks free of alerts. `None` for an end, and for
/// what an article already says about the voivodeship. It is over when its
/// voivode has taken it off the list and announced an end after it.
fn unread_threat(r: &Rso, all: &[Rso], said: &[Said]) -> Option<EventRevision> {
    let kind = air(&r.text);
    if drill(&r.text) || kind == Some(Air::End) || kind.is_none() && calls_off(&r.text) {
        return None;
    }
    let time = sent_at(r);
    let in_article = said.iter().flat_map(|s| &s.messages).any(|(t, date_only, b)| {
        !date_only
            && near(*t, time)
            && air(&b.text) != Some(Air::End)
            && b.areas.iter().any(|c| r.voivodeships.iter().any(|v| c.starts_with(v.as_str())))
    });
    if in_article {
        return None;
    }
    let voivodeship = match r.voivodeships.as_slice() {
        [v] => VOIVODESHIPS.iter().find(|(code, _)| code == v).map(|(_, name)| *name),
        _ => None,
    };
    let source = rso_article(time, &r.voivodeships);
    let mut rev = revision(&source, format!("rso-{}/1", r.id), time, false);
    rev.title = Some(match kind {
        Some(Air::Threat) => AIR_THREAT.into(),
        Some(_) => AIR_WATCH.into(),
        None => "Alert RCB".into(),
    });
    rev.text = r.text.trim().chars().take(1500).collect();
    // web/src/model/alerts.ts reads the voivodeship back from these words.
    rev.areas = vec![voivodeship.map_or(AREA_IN_TEXT.into(), |v| format!("województwo {v}, {AREA_IN_TEXT}"))];
    rev.valid_from = Some(time);
    rev.valid_until = Some(
        over_elsewhere(r, all)
            .unwrap_or(r.to)
            .min(time + Duration::hours(AIR_SHOWN_HOURS))
            .max(time + Duration::minutes(1)),
    );
    rev.end_assumed = true;
    let end = all
        .iter()
        .filter(|e| r.gone_at.is_some() && e.voivodeships == r.voivodeships && sent_at(e) > time)
        .filter(|e| !drill(&e.text) && (air(&e.text) == Some(Air::End) || air(&e.text).is_none() && calls_off(&e.text)))
        .min_by_key(|e| sent_at(e));
    if let Some(e) = end.filter(|e| Some(sent_at(e)) < rev.valid_until) {
        (rev.status, rev.time) = (IssuerStatus::Cancelled, sent_at(e));
        rev.text = e.text.trim().chars().take(1500).collect();
    }
    Some(rev)
}

/// Leaves only what the articles do not have yet. An event first known from
/// RSO keeps its id once its article comes, so it stays one alert.
fn without_copies(said: &mut [Said], repeated: Vec<Repeated>, known: &BTreeSet<String>) -> Vec<Repeated> {
    let ends: Vec<(DateTime<Utc>, BTreeSet<String>)> = said
        .iter()
        .flat_map(|s| s.messages.iter())
        .filter(|(_, date_only, b)| !date_only && air(&b.text) == Some(Air::End))
        .map(|(t, _, b)| (*t, b.areas.clone()))
        .chain(repeated.iter().filter(|r| r.kind == Air::End).map(|r| (r.time, r.block.areas.clone())))
        .collect();
    // Everything said, to find what a message repeats.
    let earlier: Vec<(DateTime<Utc>, Air, BTreeSet<String>)> = said
        .iter()
        .flat_map(|s| s.messages.iter())
        .filter_map(|(t, _, b)| Some((*t, air(&b.text)?, b.areas.clone())))
        .chain(repeated.iter().map(|r| (r.time, r.kind, r.block.areas.clone())))
        .collect();
    let before = |r: &Repeated| {
        let same = |(t, kind, areas): &&(DateTime<Utc>, Air, BTreeSet<String>)| {
            *t < r.time && *kind == r.kind && !areas.is_disjoint(&r.block.areas)
        };
        earlier.iter().filter(same).max_by_key(|(t, ..)| *t)
    };
    let mut alone: Vec<Repeated> = Vec::new();
    for r in repeated {
        let copied = said
            .iter_mut()
            .flat_map(|s| s.messages.iter().zip(s.events.iter_mut()))
            .filter(|((t, date_only, b), _)| {
                // A threat after an end is a new one, however soon it comes.
                let ended = r.kind != Air::End
                    && ends.iter().any(|(e, areas)| t < e && *e < r.time && !areas.is_disjoint(&r.block.areas));
                air(&b.text) == Some(r.kind)
                    && !b.areas.is_disjoint(&r.block.areas)
                    && (near(*t, r.time) || *date_only && *t <= r.time && r.time < *t + Duration::days(1))
                    && !ended
            })
            .min_by_key(|((t, ..), _)| (*t - r.time).abs());
        if let Some((_, event)) = copied {
            if known.contains(&r.event) && !event.starts_with("rso-") {
                *event = r.event;
            }
            continue;
        }
        // One alert sent to several voivodeships is there once for each. Two that
        // each repeat an alert of their own stay apart, as those alerts are.
        let other = alone.iter_mut().find(|a| {
            a.kind == r.kind
                && a.over == r.over
                && (a.time - r.time).abs() <= Duration::minutes(10)
                && a.block.areas.is_disjoint(&r.block.areas)
                && !matches!((before(a), before(&r)), (Some(x), Some(y)) if x != y)
        });
        match other {
            Some(a) => {
                a.block.areas.extend(r.block.areas);
                a.voivodeships.extend(r.voivodeships);
                a.gone = a.gone.and_then(|x| r.gone.map(|y| x.max(y)));
            }
            None => alone.push(r),
        }
    }
    alone
}

/// The list of RSO where the message is; it has no page of its own.
fn rso_article(time: DateTime<Utc>, voivodeships: &[String]) -> Article {
    let name = match voivodeships {
        [v] => VOIVODESHIPS.iter().find(|(code, _)| code == v).map(|(_, name)| plain_letters(name)),
        _ => None,
    };
    Article {
        date: utc_to_warsaw(time).format("%d.%m.%Y").to_string(),
        path: format!(
            "https://komunikaty.tvp.pl/komunikaty/{}/atak-z-powietrza/0",
            name.unwrap_or_else(|| "wszystkie".into())
        ),
        title: "Alert RCB".into(),
        html: String::new(),
    }
}

/// The messages of all the articles in one order of time. An article goes on
/// for hours, so its end may come after another article has begun.
///
/// The order inside an article is kept. At the same minute an end comes before
/// a threat from another article, so the threat stays. A message without an
/// hour is not earlier than the first one of an older article of that day; a
/// threat without an hour is taken as late as it can be, so an end from
/// another article does not close it by a guess.
fn in_order(articles: Vec<Said<'_>>) -> Result<Vec<Message<'_>>, String> {
    let mut queues: Vec<VecDeque<Message>> = Vec::new();
    let mut begun: BTreeMap<&str, DateTime<Utc>> = BTreeMap::new();
    for Said { article, messages, events, cap } in articles {
        let day_end = local(day(&article.date)? + Duration::days(1), NaiveTime::MIN)?;
        let first_timed = messages.iter().find(|(_, date_only, _)| !date_only).map(|(t, ..)| *t);
        let latest = first_timed.unwrap_or(day_end);
        let earliest = begun.get(article.date.as_str()).copied();
        let mut queue: VecDeque<Message> = VecDeque::new();
        for ((time, date_only, block), event) in messages.into_iter().zip(events) {
            let order = match (date_only, air(&block.text)) {
                (false, _) => time,
                (true, Some(Air::Threat)) => latest,
                (true, _) => earliest.unwrap_or(time).max(time).min(latest),
            };
            let order = queue.back().map_or(order, |m| m.order.max(order));
            queue.push_back(Message { article, event, cap, time, date_only, block, order });
        }
        if let Some(t) = first_timed {
            begun.entry(&article.date).and_modify(|b| *b = t.max(*b)).or_insert(t);
        }
        queues.push(queue);
    }
    let mut out = Vec::new();
    let rank = |m: &Message| (m.order, m.date_only || air(&m.block.text) != Some(Air::End));
    while let Some(next) = queues.iter_mut().filter(|q| !q.is_empty()).min_by_key(|q| rank(&q[0])) {
        out.extend(next.pop_front());
    }
    Ok(out)
}

/// Counties whose newest message is the same one: an air threat or a watched
/// attack, from its first message to its end.
struct Episode {
    kind: Air,
    rev: EventRevision,
    areas: BTreeSet<String>,
    open: bool,
}

impl Episode {
    fn in_force(&self, at: DateTime<Utc>) -> bool {
        self.open && self.rev.valid_until > Some(at)
    }

    /// The moment of its newest version; never before the one it had.
    fn changed(&mut self, m: &Message) {
        if m.time >= self.rev.time {
            (self.rev.time, self.rev.date_only) = (m.time, m.date_only);
        }
    }
}

/// How long a threat is shown when nobody announces its end. Without an hour
/// it may have been sent late in the evening: then until the next noon.
fn shown_until(m: &Message) -> Result<DateTime<Utc>, String> {
    if m.date_only {
        return local(day(&m.article.date)? + Duration::days(1), NaiveTime::from_hms_opt(12, 0, 0).expect("noon"));
    }
    let until = m.time + Duration::hours(AIR_SHOWN_HOURS);
    Ok(m.cap.map_or(until, |c| until.min(c.max(m.time + Duration::minutes(1)))))
}

/// Takes the next message. In each county the newest one decides: a threat
/// replaces a watched attack there and an end closes both. The other counties
/// of an episode keep their text, link and end.
fn follow(episodes: &mut Vec<Episode>, m: Message) -> Result<(), String> {
    let kind = air(&m.block.text).expect("checked by the caller");
    for e in episodes.iter_mut().filter(|e| e.in_force(m.order) && e.kind != kind) {
        let left: BTreeSet<String> = e.areas.difference(&m.block.areas).cloned().collect();
        if left.len() == e.areas.len() {
            continue;
        }
        e.changed(&m);
        if !left.is_empty() {
            e.areas = left;
            continue;
        }
        // The areas stay as they were, so the end is seen where it applied.
        e.open = false;
        if kind == Air::End {
            e.rev.status = IssuerStatus::Cancelled;
            e.rev.text = m.block.text.clone();
        } else {
            e.rev.valid_until = Some(m.order);
        }
    }
    if kind == Air::End {
        return Ok(());
    }
    let until = shown_until(&m)?;
    let mut fresh = m.block.areas.clone();
    let mut renewed: Option<usize> = None;
    for (i, e) in episodes.iter_mut().enumerate().filter(|(_, e)| e.in_force(m.order) && e.kind == kind) {
        if e.areas.is_disjoint(&m.block.areas) {
            continue;
        }
        fresh.retain(|c| !e.areas.contains(c));
        e.changed(&m);
        if e.areas.is_subset(&m.block.areas) {
            // Sent again to all of them: the same alert, for longer.
            e.rev.text = m.block.text.clone();
            e.rev.url = Some(link(m.article));
            e.rev.valid_until = e.rev.valid_until.max(Some(until));
            renewed = renewed.or(Some(i));
        } else {
            // Only some of them: those go on with the new message.
            fresh.extend(e.areas.intersection(&m.block.areas).cloned());
            e.areas = e.areas.difference(&m.block.areas).cloned().collect();
        }
    }
    if let Some(i) = renewed {
        episodes[i].areas.extend(fresh);
        return Ok(());
    }
    let mut rev = revision(m.article, m.event, m.time, m.date_only);
    rev.title = Some(if kind == Air::Threat { AIR_THREAT } else { AIR_WATCH }.into());
    rev.text = m.block.text;
    rev.valid_from = (!m.date_only).then_some(m.time);
    rev.valid_until = Some(until);
    rev.end_assumed = true;
    episodes.push(Episode { kind, rev, areas: fresh, open: true });
    Ok(())
}

/// Times of the blocks, oldest first. A clock that jumps back by hours means
/// the next day; the oldest block may have no time, only the article's day.
fn timed(published: NaiveDate, newest_first: Vec<Block>) -> Result<Vec<Timed>, String> {
    let mut day = published;
    let mut out: Vec<Timed> = Vec::new();
    for b in newest_first.into_iter().rev() {
        let last = out.last().map(|(t, d, _)| (*t, *d));
        let (time, date_only) = match (b.time, last) {
            (None, None) => (local(day, NaiveTime::MIN)?, true),
            (None, Some(last)) => last,
            (Some(t), None) => (local(day, t)?, false),
            (Some(t), Some((before, _))) => {
                if local(day, t)? < before - Duration::hours(6) {
                    day += Duration::days(1);
                }
                (local(day, t)?.max(before), false)
            }
        };
        out.push((time, date_only, b));
    }
    Ok(out)
}

/// Any other message: weather, smoke, a siren exercise. Blocks with the same
/// text are one alert sent to more areas.
fn plain(article: &Article, published: NaiveDate, blocks: Vec<Block>) -> Result<Vec<EventRevision>, String> {
    let mut merged: Vec<Block> = Vec::new();
    for b in blocks.into_iter().rev() {
        match merged.iter_mut().find(|m| m.text == b.text) {
            Some(m) => m.areas.extend(b.areas),
            None => merged.push(b),
        }
    }
    let mut out = Vec::new();
    for (n, b) in merged.into_iter().enumerate() {
        let lower = plain_letters(&b.text);
        if lower.contains("odwolan") || lower.contains("zagrozenie minelo") {
            // An end without a rule for what it ends must not look like an alert.
            return Err("a cancellation that is not about an air threat".into());
        }
        let time = match b.time {
            Some(t) => local(published, t)?,
            None => local(published, NaiveTime::MIN)?,
        };
        let mut rev = revision(article, format!("{}/{}", slug(article), n + 1), time, b.time.is_none());
        rev.exercise = is_exercise(&article.title, &b.text)?;
        rev.title = Some(if rev.exercise && lower.contains("syren") {
            "Trening syren alarmowych".into()
        } else {
            short_title(&article.title)
        });
        let named = named_day(&b.text, published);
        let last_day = named.unwrap_or(published);
        let next = last_day + Duration::days(1);
        match hours(&b.text).filter(|_| rev.exercise) {
            Some((from, Some(to))) => {
                rev.valid_from = Some(local(last_day, from)?);
                rev.valid_until = Some(local(last_day, to)?);
            }
            Some((from, None)) => {
                rev.valid_from = Some(local(last_day, from)?);
                rev.valid_until = Some(local(next, NaiveTime::MIN)?);
                rev.end_assumed = true;
            }
            None => {
                // A day named in the text ends at midnight. Without one the
                // alert stays until noon, so one from late evening is not lost.
                let end =
                    if named.is_some() { NaiveTime::MIN } else { NaiveTime::from_hms_opt(12, 0, 0).expect("noon") };
                rev.valid_until = Some(local(next, end)?);
                rev.end_assumed = true;
            }
        }
        rev.areas = b.areas.into_iter().collect();
        rev.text = b.text;
        out.push(rev);
    }
    Ok(out)
}

/// An article the rules do not cover: its text, in no county.
fn unplaced(article: &Article, published: NaiveDate, lines: &[String]) -> Result<EventRevision, String> {
    let mut rev = revision(article, slug(article).to_owned(), local(published, NaiveTime::MIN)?, true);
    rev.title = Some(short_title(&article.title));
    rev.text = if lines.is_empty() { article.title.trim().to_owned() } else { lines.join("\n") };
    if rev.text.chars().count() > 1500 {
        rev.text = rev.text.chars().take(1500).chain(['…']).collect();
    }
    rev.areas = vec![AREA_IN_TEXT.into()];
    rev.valid_until =
        Some(local(published + Duration::days(1), NaiveTime::from_hms_opt(12, 0, 0).expect("valid time"))?);
    rev.end_assumed = true;
    Ok(rev)
}

/// What the articles say at `at`, and why some were left out or not placed.
#[derive(Debug, Default)]
pub struct Parsed {
    pub alerts: Vec<EventRevision>,
    pub notes: Vec<String>,
}

pub fn parse_listing(body: &str, at: DateTime<Utc>) -> Result<Parsed, String> {
    let listing: Listing = serde_json::from_str(body).map_err(|e| format!("invalid JSON: {e}"))?;
    parse(&listing, at, &BTreeSet::new())
}

/// `known`: ids of the events in the state.
fn parse(listing: &Listing, at: DateTime<Utc>, known: &BTreeSet<String>) -> Result<Parsed, String> {
    let mut out = Parsed::default();
    let mut episodes: Vec<Episode> = Vec::new();
    // Oldest first: an end may come in a later article than its start.
    let mut said: Vec<Said> = Vec::new();
    for article in listing.articles.iter().rev() {
        let published = day(&article.date)?;
        if !article.title.trim().to_lowercase().starts_with("alert rcb") {
            out.notes.push(format!("{}: not an Alert RCB", slug(article)));
            continue;
        }
        let lines = lines(&article.html);
        let read = blocks(&lines).and_then(|blocks| {
            blocks.iter().try_for_each(|b| is_exercise(&article.title, &b.text).map(|_| ()))?;
            if blocks.iter().all(|b| air(&b.text).is_none()) {
                return Ok((plain(article, published, blocks)?, None));
            }
            if blocks.iter().any(|b| air(&b.text).is_none()) {
                return Err("an air threat mixed with another message".into());
            }
            let timed = timed(published, blocks)?;
            if timed.last().is_some_and(|(t, ..)| *t > at + Duration::minutes(10)) {
                return Err("a message from the future".into());
            }
            Ok((vec![], Some(timed)))
        });
        match read {
            Ok((alerts, timed)) => {
                out.alerts.extend(alerts);
                said.extend(timed.map(|messages| Said {
                    article,
                    events: (1..=messages.len()).map(|n| format!("{}/{n}", slug(article))).collect(),
                    messages,
                    cap: None,
                }));
            }
            Err(why) => {
                out.notes.push(format!("{}: not placed: {why}", slug(article)));
                out.alerts.push(unplaced(article, published, &lines)?);
            }
        }
    }
    let mut in_rso = Vec::new();
    let mut unread = Vec::new();
    for r in listing.rso.iter().filter(|r| r.published <= at + Duration::minutes(10)) {
        match repeated(r) {
            Ok(found) => in_rso.extend(found.map(|m| match over_elsewhere(r, &listing.rso) {
                Some(end) if m.kind != Air::End => Repeated { gone: Some(end), over: true, ..m },
                _ => m,
            })),
            Err(why) => unread.push((r, why)),
        }
    }
    unread.sort_by_key(|(r, _)| sent_at(r));
    for (r, why) in unread {
        match end_without_counties(r, &in_rso) {
            Some(end) => in_rso.push(end),
            None => {
                out.notes.push(format!("rso-{}: not placed: {why}", r.id));
                out.alerts.extend(unread_threat(r, &listing.rso, &said));
            }
        }
    }
    in_rso.sort_by(|a, b| (a.time, &a.event).cmp(&(b.time, &b.event)));
    let alone: Vec<(Article, Repeated)> = without_copies(&mut said, in_rso, known)
        .into_iter()
        .map(|r| (rso_article(r.time, &r.voivodeships), r))
        .collect();
    for (article, r) in &alone {
        let block = Block { time: None, text: r.block.text.clone(), areas: r.block.areas.clone() };
        said.push(Said { article, messages: vec![(r.time, false, block)], events: vec![r.event.clone()], cap: r.gone });
    }
    for message in in_order(said)? {
        follow(&mut episodes, message)?;
    }
    out.alerts.extend(episodes.into_iter().filter_map(|e| {
        let mut rev = e.rev;
        // Replaced at the very moment it was sent: it was never in force alone.
        let empty = rev.valid_from.is_some() && rev.valid_until <= rev.valid_from;
        rev.areas = e.areas.into_iter().collect();
        (!empty).then_some(rev)
    }));
    let long_ago = at - Duration::hours(ENDED_HOURS);
    out.alerts.retain(|r| {
        let ended = if r.status == IssuerStatus::Cancelled { Some(r.time) } else { r.valid_until };
        ended.is_none_or(|t| t > long_ago)
    });
    Ok(out)
}

/// The hours of RSO and of the article differ a little; that alone is no new
/// version, and never makes a newer message look like a delayed copy.
fn settle(rev: &mut EventRevision, prev: &EventRevision) {
    let cancelled = |r: &EventRevision| r.status == IssuerStatus::Cancelled;
    if cancelled(rev) != cancelled(prev) || !near(rev.time, prev.time) {
        return;
    }
    let same_end = match (rev.valid_until, prev.valid_until) {
        (Some(a), Some(b)) => rev.end_assumed && prev.end_assumed && near(a, b),
        (a, b) => a == b,
    };
    if cancelled(rev) || (same_end && rev.areas == prev.areas && rev.text == prev.text) {
        (rev.time, rev.date_only, rev.valid_until) = (prev.time, prev.date_only, prev.valid_until);
    } else {
        rev.time = rev.time.max(prev.time);
    }
}

/// An alert older than its known version is a delayed copy, or a page we
/// misread. The known version stays, and nothing counts as taken down, since
/// the rest may be old too. New alerts are still taken: one doubtful message
/// must not hide them. Returns why the check failed, if it did.
fn hold(
    alerts: &mut Vec<EventRevision>,
    last: &BTreeMap<String, (EventRevision, DateTime<Utc>)>,
    gone: &BTreeSet<String>,
    at: DateTime<Utc>,
) -> Option<String> {
    let mut why = None;
    alerts.retain_mut(|rev| {
        let Some((prev, _)) = last.get(&rev.event) else { return true };
        let taken_down = gone.contains(&rev.event);
        if rev.time >= prev.time || !taken_down && same_content(prev, rev) {
            return true;
        }
        why.get_or_insert(format!(
            "{STALE_RESPONSE}: {} published at {}, but a version from {} is known",
            rev.event, rev.time, prev.time
        ));
        *rev = prev.clone();
        !taken_down
    });
    why.as_ref()?;
    let listed: BTreeSet<String> = alerts.iter().map(|r| r.event.clone()).collect();
    let open = |r: &EventRevision| r.status != IssuerStatus::Cancelled && r.valid_until.is_none_or(|u| u > at);
    let missing = last.values().map(|(r, _)| r).filter(|r| open(r) && !listed.contains(&r.event));
    alerts.extend(missing.filter(|r| !gone.contains(&r.event)).cloned());
    why
}

/// Records one check of the RCB articles made at `at`.
pub fn apply(state: &mut FeedState, at: DateTime<Utc>, fetch: Fetch) -> Applied {
    let mut skipped = Vec::new();
    let mut failed = None;
    // Not listed any more when last read.
    let mut gone: BTreeMap<&str, (u32, bool)> = BTreeMap::new();
    for r in state.revisions.iter().filter(|r| r.source == SOURCE_ID) {
        let newest = gone.entry(&r.event).or_default();
        *newest = (*newest).max((r.revision, r.status == IssuerStatus::Withdrawn));
    }
    let gone: BTreeSet<String> = gone.into_iter().filter(|(_, (_, w))| *w).map(|(id, _)| id.to_owned()).collect();
    // The newest version the issuer published, and the latest time of any.
    let mut last: BTreeMap<String, (EventRevision, DateTime<Utc>)> = BTreeMap::new();
    for r in state.revisions.iter().filter(|r| r.source == SOURCE_ID && r.status != IssuerStatus::Withdrawn) {
        let (newest, time) = last.entry(r.event.clone()).or_insert_with(|| (r.clone(), r.time));
        *time = r.time.max(*time);
        if r.revision > newest.revision {
            *newest = r.clone();
        }
    }
    let applied = state.apply_source(SOURCE_ID, at, fetch, |body| {
        let mut listing: Listing = serde_json::from_str(body).map_err(|e| format!("invalid JSON: {e}"))?;
        failed = listing.failed.take();
        let mut parsed = parse(&listing, at, &last.keys().cloned().collect())?;
        skipped = parsed.notes;
        for rev in &mut parsed.alerts {
            let Some((prev, time)) = last.get(&rev.event) else { continue };
            // An article read late may end an alert before its newest version.
            // An end is always taken; an alert back in force with an earlier
            // time is still a delayed copy, see `hold`.
            let closed = rev.status == IssuerStatus::Cancelled || rev.valid_until <= Some(rev.time);
            if closed && rev.time < *time {
                rev.time = *time;
            }
            if !listing.rso.is_empty() {
                settle(rev, prev);
            }
        }
        if let Some(why) = hold(&mut parsed.alerts, &last, &gone, at) {
            failed.get_or_insert(why);
        }
        Ok(parsed.alerts)
    });
    if let (Some(error), Some(check), None) = (failed, state.checks.last_mut(), &applied.rejected) {
        // What is new was taken, but the articles are old: the check of RCB failed.
        (check.ok, check.error) = (false, Some(error.clone()));
        return Applied { skipped, rejected: Some(error), ..applied };
    }
    Applied { skipped, ..applied }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn codes(text: &str) -> Result<Vec<String>, String> {
        recipients(text).map(|s| s.into_iter().collect())
    }

    #[test]
    fn every_city_with_county_rights_has_a_genitive() {
        let cities: BTreeSet<&str> = CITY_GENITIVE.iter().map(|(_, city)| *city).collect();
        let list: Vec<serde_json::Value> = serde_json::from_str(include_str!("../../wasm/powiaty-index.json")).unwrap();
        let index: BTreeSet<String> =
            list.iter().filter(|c| c["kind"] == "city").map(|c| c["label"].as_str().unwrap().to_lowercase()).collect();
        assert_eq!(cities.into_iter().map(str::to_owned).collect::<BTreeSet<_>>(), index);
    }

    #[test]
    fn recipients_as_rcb_writes_them() {
        for (text, expected) in [
            ("Szczecina i powiatu polickiego (woj. zachodniopomorskie).", vec!["3211", "3262"]),
            ("miasta Katowice (woj. śląskie).", vec!["2469"]),
            // The county, not the voivodeship.
            ("powiatu lubelskiego (woj. lubelskie).", vec!["0609"]),
            ("części województwa lubelskiego - włodawski, Chełm.", vec!["0619", "0662"]),
            ("części województwa podkarpackiego -powiaty: : jasielski, Krosno", vec!["1805", "1861"]),
            (
                "części województwa: śląskiego - powiaty: bielski, Bielsko-Biała, woj. małopolskiego - powiaty: suski.",
                vec!["1215", "2402", "2461"],
            ),
            (
                "województwa: śląskiego - powiaty: żywiecki oraz małopolskiego - powiat tatrzański.",
                vec!["1217", "2417"],
            ),
            (
                "części województwa: ; - lubelskiego - powiaty: Zamość; ; - podkarpackiego - powiaty: Rzeszów.",
                vec!["0664", "1863"],
            ),
            ("powiatów: gorlickiego, m. Nowy Sącz i wadowickiego (woj. małopolskie).", vec!["1205", "1218", "1262"]),
            ("części województwa lubelskiego - powiaty: rycki. Podkarpackiego- powiaty: Krosno.", vec!["0616", "1861"]),
        ] {
            assert_eq!(codes(text).unwrap(), expected, "{text}");
        }
    }

    #[test]
    fn a_whole_voivodeship_is_all_its_counties() {
        assert_eq!(codes("województwa lubuskiego.").unwrap().len(), 14);
        let two = codes("woj. lubelskiego i podkarpackiego.").unwrap();
        assert!(two.iter().all(|c| c.starts_with("06") || c.starts_with("18")));
        assert_eq!(two.len(), 24 + 25);
    }

    #[test]
    fn anything_unclear_is_an_error() {
        for text in [
            "gminy Ełk",
            "części województwa lubelskiego",
            "powiatu bielskiego",
            "powiatu nowotarskiego z wyłączeniem gminy Rabka-Zdrój (woj. małopolskie)",
            "powiatu włodawskiego (woj. śląskie)",
            "całej Polski",
            "",
        ] {
            assert!(codes(text).is_err(), "{text}: {:?}", codes(text));
        }
    }

    #[test]
    fn headings() {
        let t = |h, m| Some(NaiveTime::from_hms_opt(h, m, 0));
        assert_eq!(heading("7. Godz. 21:06"), t(21, 6));
        assert_eq!(heading("1.  Godz. 4.06"), t(4, 6));
        assert_eq!(heading("3.Godz. 16:28"), t(16, 28));
        assert_eq!(heading("2.Aktualizacja - g. 10:53"), t(10, 53));
        assert_eq!(heading("3) Godzina 16:28"), t(16, 28));
        assert_eq!(heading("4.06"), None);
        assert!(
            ["3. Wysłano o godz. 16:28", "Godz. 16:28 (zmiana)", "Aktualizacja nr 2: 16:28"].map(unread_heading)
                == [true; 3]
        );
        assert!(!unread_heading("w godz. 12-14 na terenie Bolesławca"));
        assert!(!unread_heading("„Godz. 16:28 syreny”"));
        assert_eq!(heading("Aktualizacja! - godz. 8:33"), t(8, 33));
        assert_eq!(heading("2. Aktualizacja - g. 10:53"), t(10, 53));
        assert_eq!(heading("Aktualizacja! - 23:06"), t(23, 6));
        assert_eq!(heading("Aktualizacja:"), Some(None));
        assert_eq!(heading("„UWAGA! Rosyjski atak powietrzny na Ukrainie."), None);
    }

    #[test]
    fn days_and_hours_in_the_text() {
        let d = |d, m| NaiveDate::from_ymd_opt(2026, m, d);
        let published = d(19, 12).unwrap();
        assert_eq!(named_day("Dziś i jutro (19/20.12) prognozowany", published), d(20, 12));
        assert_eq!(named_day("Dziś (19. 12) w godz. 12:00-13:00", published), d(19, 12));
        assert_eq!(named_day("Pożar hali.", published), None);
        let t = |h, m| NaiveTime::from_hms_opt(h, m, 0).unwrap();
        assert_eq!(hours("w godz. 09-13 na"), Some((t(9, 0), Some(t(13, 0)))));
        assert_eq!(hours("w godz. 11:00-11:40 na"), Some((t(11, 0), Some(t(11, 40)))));
        assert_eq!(hours("o godz. 11:00 na"), Some((t(11, 0), None)));
    }
}
