//! Libreria: database SQLite, tag, playlist e ricerca.

use lofty::file::{AudioFile, TaggedFileExt};
use lofty::tag::Accessor;
use parking_lot::Mutex;
use rusqlite::{params, params_from_iter, Connection};
use serde::{Deserialize, Serialize};
use std::path::Path;

const EXTS: &[&str] = &[
    "mp3", "wav", "flac", "ogg", "oga", "opus", "m4a", "mp4", "aac", "aif", "aiff", "wma", "alac", "ape", "wv", "mka", "webm", "caf", "mpc",
    // video (l'audio si analizza come un brano; l'immagine va sull'uscita video)
    "mov", "mkv", "avi", "m4v", "ts", "mpg", "mpeg",
];

/// analisi di un file salvata nel database
pub struct CachedAnalysis {
    pub bpm: f64,
    pub key: Option<crate::camelot::Key>,
    pub downbeat: usize,
    pub beats: Vec<f64>,
    pub wave: crate::analysis::Wave,
    pub loudness: f64,
    pub peak: f32,
    /// i battiti vengono dalla rete neurale (neural.rs) e non dal solo rilevatore DSP
    pub neural: bool,
    /// inizi di battuta trovati dalla rete (secondi)
    pub downbeats: Vec<f64>,
}

pub struct Library {
    db: Mutex<Connection>,
}

#[derive(Serialize, Clone)]
pub struct LibTrack {
    pub id: i64,
    pub path: String,
    pub title: String,
    pub artist: String,
    pub album: String,
    pub genre: String,
    pub year: i64,
    pub bpm: f64,
    pub key: String,
    pub duration: f64,
    pub rating: i64,
    pub tags: String,
    pub comment: String,
    /// analisi (bpm, chiave, beatgrid, forma d'onda) gia' in cache: il caricamento sul deck e' immediato
    pub analyzed: bool,
    /// il file non c'e' piu' al percorso salvato (spostato, rinominato o disco scollegato); si calcola dopo la ricerca
    pub missing: bool,
}

#[derive(Deserialize)]
pub struct TagUpdate {
    pub title: Option<String>,
    pub artist: Option<String>,
    pub album: Option<String>,
    pub genre: Option<String>,
    pub rating: Option<i64>,
    pub tags: Option<String>,
    pub comment: Option<String>,
}

#[derive(Serialize)]
pub struct Playlist {
    pub id: i64,
    pub name: String,
    pub count: i64,
}

const COLS: &str = "t.id,t.path,t.title,t.artist,t.album,t.genre,t.year,t.bpm,t.key,t.duration,t.rating,t.tags,t.comment,\n    EXISTS(SELECT 1 FROM analysis a WHERE a.path=t.path AND a.version=8)";

/// cambia quando cambia l'algoritmo di analisi: le analisi vecchie vengono rifatte (tenere allineato con COLS)
pub const ANALYSIS_VERSION: i64 = 8;

fn row(r: &rusqlite::Row) -> rusqlite::Result<LibTrack> {
    Ok(LibTrack {
        id: r.get(0)?, path: r.get(1)?, title: r.get(2)?, artist: r.get(3)?, album: r.get(4)?, genre: r.get(5)?,
        year: r.get(6)?, bpm: r.get(7)?, key: r.get(8)?, duration: r.get(9)?, rating: r.get(10)?,
        tags: r.get(11)?, comment: r.get(12)?, analyzed: r.get::<_, i64>(13)? != 0, missing: false,
    })
}

/// (dimensione, data di modifica) del file: serve a capire se un'analisi in cache e' ancora valida
fn file_stamp(path: &str) -> Option<(i64, i64)> {
    let m = std::fs::metadata(path).ok()?;
    let t = m.modified().ok()?.duration_since(std::time::UNIX_EPOCH).ok()?.as_secs() as i64;
    Some((m.len() as i64, t))
}

pub fn is_audio(path: &Path) -> bool {
    let ext = path.extension().and_then(|x| x.to_str()).unwrap_or("").to_lowercase();
    EXTS.contains(&ext.as_str())
}

/// Un hot cue salvato: slot (0..7), posizione in secondi, nome e colore (#rrggbb) scelti dal DJ; senza colore vale quello del tema.
#[derive(serde::Serialize, serde::Deserialize, Clone, Debug, PartialEq)]
pub struct CueRec {
    pub slot: u8,
    pub t: f64,
    #[serde(default)]
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
}

/// Un brano della libreria il cui file non si trova piu' al percorso salvato.
#[derive(Serialize, Clone)]
pub struct MissingTrack {
    pub id: i64,
    pub path: String,
    pub title: String,
    pub artist: String,
    pub duration: f64,
}

/// Dove ritrovare un brano mancante: il file trovato in una cartella scelta dall'utente.
#[derive(Serialize, Clone)]
pub struct RelinkMatch {
    pub id: i64,
    pub old: String,
    pub new: String,
    pub title: String,
    pub artist: String,
}

/// Un brano in un gruppo di doppioni.
#[derive(Serialize, Clone)]
pub struct DupTrack {
    pub id: i64,
    pub path: String,
    pub title: String,
    pub artist: String,
    pub album: String,
    pub duration: f64,
    pub bpm: f64,
    pub rating: i64,
    /// dimensione del file in byte (0 se non c'e')
    pub size: u64,
    /// in quante playlist sta
    pub playlists: i64,
    pub analyzed: bool,
    pub missing: bool,
}

/// L'ultima parte del percorso (nome del file) per qualunque separatore: i percorsi salvati possono venire da Windows o da Mac.
fn file_name_of(path: &str) -> String {
    path.rsplit(|c| c == '/' || c == '\\').next().unwrap_or("").to_string()
}

fn norm_text(s: &str) -> String {
    s.to_lowercase().chars().filter(|c| c.is_alphanumeric()).collect()
}

impl Library {
    /// Tutti i brani della libreria il cui file non esiste piu'.
    pub fn missing_tracks(&self) -> Vec<MissingTrack> {
        let rows: Vec<MissingTrack> = {
            let db = self.db.lock();
            let Ok(mut st) = db.prepare("SELECT id,path,COALESCE(title,''),COALESCE(artist,''),COALESCE(duration,0) FROM tracks ORDER BY artist COLLATE NOCASE, title COLLATE NOCASE") else { return vec![] };
            st.query_map([], |r| Ok(MissingTrack { id: r.get(0)?, path: r.get(1)?, title: r.get(2)?, artist: r.get(3)?, duration: r.get(4)? }))
                .map(|r| r.filter_map(|x| x.ok()).collect())
                .unwrap_or_default()
        };
        rows.into_iter().filter(|t| !Path::new(&t.path).exists()).collect()
    }

    /// Cerca in `folder` (sottocartelle comprese) i file dei brani mancanti, per nome; con piu' file omonimi vince quello il cui percorso
    /// somiglia di piu' (componenti finali uguali) a quello vecchio. Restituisce i ritrovamenti e quanti brani restano senza file.
    pub fn relink_scan(&self, folder: &str, missing: &[MissingTrack]) -> (Vec<RelinkMatch>, usize) {
        let mut by_name: std::collections::HashMap<String, Vec<String>> = std::collections::HashMap::new();
        let walk = walkdir::WalkDir::new(folder).into_iter().filter_entry(|e| !(e.depth() > 0 && e.file_type().is_dir() && e.file_name().eq_ignore_ascii_case("stems")));
        for e in walk.filter_map(|e| e.ok()) {
            if e.file_type().is_file() && is_audio(e.path()) {
                by_name.entry(e.file_name().to_string_lossy().to_lowercase()).or_default().push(e.path().to_string_lossy().into_owned());
            }
        }
        let comps = |p: &str| -> Vec<String> { p.split(|c| c == '/' || c == '\\').filter(|s| !s.is_empty()).map(|s| s.to_lowercase()).rev().collect() };
        let mut out = vec![];
        let mut left = 0;
        for m in missing {
            let name = file_name_of(&m.path).to_lowercase();
            let Some(cands) = by_name.get(&name) else { left += 1; continue };
            let old = comps(&m.path);
            let best = cands.iter().max_by_key(|c| comps(c).iter().zip(old.iter()).take_while(|(a, b)| a == b).count()).cloned();
            match best {
                Some(new) => out.push(RelinkMatch { id: m.id, old: m.path.clone(), new, title: m.title.clone(), artist: m.artist.clone() }),
                None => left += 1,
            }
        }
        (out, left)
    }

    /// Porta i brani sui nuovi percorsi (dati e analisi legati al percorso seguono). Se il nuovo percorso e' gia' un altro brano della
    /// libreria, le due voci si fondono (le playlist passano a quello esistente). Restituisce le coppie (vecchio, nuovo) applicate.
    pub fn relink_apply(&self, pairs: &[(i64, String)]) -> Vec<(String, String)> {
        let mut done = vec![];
        let db = self.db.lock();
        for (id, new) in pairs {
            let Ok(old) = db.query_row("SELECT path FROM tracks WHERE id=?", [id], |r| r.get::<_, String>(0)) else { continue };
            if &old == new {
                continue;
            }
            let other: Option<i64> = db.query_row("SELECT id FROM tracks WHERE path=?", [new], |r| r.get(0)).ok();
            match other {
                Some(o) if o != *id => {
                    let _ = db.execute("UPDATE playlist_tracks SET track_id=? WHERE track_id=? AND playlist_id NOT IN (SELECT playlist_id FROM playlist_tracks WHERE track_id=?)", params![o, id, o]);
                    let _ = db.execute("DELETE FROM tracks WHERE id=?", [id]);
                }
                _ => {
                    let _ = db.execute("UPDATE tracks SET path=? WHERE id=?", params![new, id]);
                }
            }
            for t in ["analysis", "grids", "sections", "cues"] {
                let _ = db.execute(&format!("UPDATE OR IGNORE {t} SET path=? WHERE path=?"), params![new, old]);
            }
            done.push((old, new.clone()));
        }
        done
    }

    /// Gruppi di brani che sembrano lo stesso (stesso titolo e artista, durata entro 3 secondi), solo con almeno due voci.
    pub fn duplicates(&self) -> Vec<Vec<DupTrack>> {
        let all: Vec<DupTrack> = {
            let db = self.db.lock();
            let Ok(mut st) = db.prepare(
                "SELECT t.id,t.path,COALESCE(t.title,''),COALESCE(t.artist,''),COALESCE(t.album,''),COALESCE(t.duration,0),COALESCE(t.bpm,0),COALESCE(t.rating,0),
                 (SELECT COUNT(*) FROM playlist_tracks pt WHERE pt.track_id=t.id),
                 EXISTS(SELECT 1 FROM analysis a WHERE a.path=t.path AND a.version=8) FROM tracks t",
            ) else { return vec![] };
            st.query_map([], |r| {
                Ok(DupTrack { id: r.get(0)?, path: r.get(1)?, title: r.get(2)?, artist: r.get(3)?, album: r.get(4)?, duration: r.get(5)?, bpm: r.get(6)?, rating: r.get(7)?,
                    size: 0, playlists: r.get(8)?, analyzed: r.get::<_, i64>(9)? != 0, missing: false })
            })
            .map(|r| r.filter_map(|x| x.ok()).collect())
            .unwrap_or_default()
        };
        let mut groups: std::collections::BTreeMap<(String, String), Vec<DupTrack>> = std::collections::BTreeMap::new();
        for t in all {
            let key = (norm_text(&t.title), norm_text(&t.artist));
            if key.0.is_empty() {
                continue;
            }
            groups.entry(key).or_default().push(t);
        }
        let mut out: Vec<Vec<DupTrack>> = vec![];
        for (_, mut v) in groups {
            if v.len() < 2 {
                continue;
            }
            v.sort_by(|a, b| a.duration.total_cmp(&b.duration));
            // durate entro 3 s dalla prima del gruppo: versioni diverse (remix, radio edit) restano separate
            let mut cur: Vec<DupTrack> = vec![];
            for t in v {
                if cur.first().is_some_and(|f| (t.duration - f.duration).abs() > 3.0) {
                    if cur.len() > 1 {
                        out.push(std::mem::take(&mut cur));
                    } else {
                        cur.clear();
                    }
                }
                cur.push(t);
            }
            if cur.len() > 1 {
                out.push(cur);
            }
        }
        for g in out.iter_mut() {
            for t in g.iter_mut() {
                let md = std::fs::metadata(&t.path);
                t.missing = md.is_err();
                t.size = md.map_or(0, |m| m.len());
            }
        }
        out
    }

    /// Unisce le voci doppie in `keep`: le playlist e la valutazione piu' alta passano a lui, le altre voci escono dalla libreria
    /// (i file restano sul disco). Restituisce quante voci sono state tolte.
    pub fn merge_tracks(&self, keep: i64, remove: &[i64]) -> usize {
        let db = self.db.lock();
        let mut n = 0;
        for r in remove.iter().filter(|r| **r != keep) {
            let _ = db.execute("UPDATE playlist_tracks SET track_id=? WHERE track_id=? AND playlist_id NOT IN (SELECT playlist_id FROM playlist_tracks WHERE track_id=?)", params![keep, r, keep]);
            let _ = db.execute("UPDATE tracks SET rating=MAX(COALESCE(rating,0), COALESCE((SELECT rating FROM tracks WHERE id=?),0)) WHERE id=?", params![r, keep]);
            n += db.execute("DELETE FROM tracks WHERE id=?", [r]).unwrap_or(0);
        }
        n
    }

    /// Toglie i brani dalla libreria (e dalle playlist); i file sul disco non si toccano.
    pub fn forget_tracks(&self, ids: &[i64]) -> usize {
        let db = self.db.lock();
        ids.iter().map(|i| db.execute("DELETE FROM tracks WHERE id=?", [i]).unwrap_or(0)).sum()
    }
}

/// Filtri di una playlist intelligente: tutti insieme (AND); un campo vuoto o a zero non filtra.
#[derive(serde::Serialize, serde::Deserialize, Clone, Debug, Default)]
#[serde(default)]
pub struct SmartFilter {
    /// parole da cercare in titolo, artista, album, tag, commento
    pub text: String,
    /// generi separati da virgola (basta che ne compaia uno)
    pub genre: String,
    pub tags: String,
    pub bpm_min: f64,
    pub bpm_max: f64,
    /// tonalita' Camelot (es. "8A 9A"), separate da spazi o virgole
    pub keys: String,
    /// con `keys`: anche le tonalita' compatibili (+/-1 e la relativa)
    pub key_compat: bool,
    pub rating_min: i64,
    /// solo i brani aggiunti negli ultimi N giorni
    pub added_days: i64,
    pub year_min: i64,
    pub year_max: i64,
}

#[derive(Serialize)]
pub struct SmartPl {
    pub id: i64,
    pub name: String,
    pub filter: SmartFilter,
    pub count: i64,
}

/// la tonalita' Camelot (es. "8A") con le compatibili: +/-1 sulla stessa lettera e la relativa (stesso numero, altra lettera)
pub fn camelot_compatible(code: &str) -> Vec<String> {
    let code = code.trim().to_uppercase();
    let (num, letter) = code.split_at(code.len().saturating_sub(1));
    let Ok(n) = num.parse::<u32>() else { return vec![] };
    if !(1..=12).contains(&n) || !(letter == "A" || letter == "B") {
        return vec![];
    }
    let other = if letter == "A" { "B" } else { "A" };
    let wrap = |x: i32| ((x - 1).rem_euclid(12) + 1) as u32;
    vec![format!("{n}{letter}"), format!("{}{letter}", wrap(n as i32 - 1)), format!("{}{letter}", wrap(n as i32 + 1)), format!("{n}{other}")]
}

impl SmartFilter {
    /// condizioni SQL (sulla tabella `t`) e parametri da legare, nell'ordine; i numeri sono scritti nel testo SQL (hanno tipo numerico)
    fn conditions(&self) -> (Vec<String>, Vec<String>) {
        let mut wh: Vec<String> = vec![];
        let mut args: Vec<String> = vec![];
        for w in self.text.split_whitespace() {
            wh.push("(t.title||' '||t.artist||' '||t.album||' '||t.tags||' '||t.comment) LIKE ?".into());
            args.push(format!("%{w}%"));
        }
        let genres: Vec<&str> = self.genre.split(',').map(str::trim).filter(|g| !g.is_empty()).collect();
        if !genres.is_empty() {
            wh.push(format!("({})", genres.iter().map(|_| "t.genre LIKE ?").collect::<Vec<_>>().join(" OR ")));
            args.extend(genres.iter().map(|g| format!("%{g}%")));
        }
        for w in self.tags.split(|c: char| c == ',' || c.is_whitespace()).filter(|w| !w.is_empty()) {
            wh.push("t.tags LIKE ?".into());
            args.push(format!("%{w}%"));
        }
        if self.bpm_min > 0.0 {
            wh.push(format!("t.bpm >= {}", self.bpm_min));
        }
        if self.bpm_max > 0.0 {
            wh.push(format!("t.bpm > 0 AND t.bpm <= {}", self.bpm_max));
        }
        let mut keys: Vec<String> = vec![];
        for k in self.keys.split(|c: char| c == ',' || c.is_whitespace()).filter(|k| !k.is_empty()) {
            if self.key_compat {
                keys.extend(camelot_compatible(k));
            } else {
                keys.push(k.trim().to_uppercase());
            }
        }
        keys.sort();
        keys.dedup();
        if !keys.is_empty() {
            wh.push(format!("t.key IN ({})", keys.iter().map(|_| "?").collect::<Vec<_>>().join(",")));
            args.extend(keys);
        }
        if self.rating_min > 0 {
            wh.push(format!("t.rating >= {}", self.rating_min.clamp(1, 5)));
        }
        if self.added_days > 0 {
            wh.push(format!("t.added >= CAST(strftime('%s','now') AS INTEGER) - {}", self.added_days.clamp(1, 36500) * 86400));
        }
        if self.year_min > 0 {
            wh.push(format!("t.year >= {}", self.year_min));
        }
        if self.year_max > 0 {
            wh.push(format!("t.year > 0 AND t.year <= {}", self.year_max));
        }
        (wh, args)
    }
}

impl Library {
    pub fn open(path: &Path) -> Result<Self, String> {
        let db = Connection::open(path).map_err(|e| e.to_string())?;
        db.execute_batch(
            "PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
             CREATE TABLE IF NOT EXISTS tracks(
               id INTEGER PRIMARY KEY, path TEXT UNIQUE NOT NULL, title TEXT, artist TEXT, album TEXT, genre TEXT,
               year INTEGER DEFAULT 0, bpm REAL DEFAULT 0, key TEXT DEFAULT '', duration REAL DEFAULT 0,
               rating INTEGER DEFAULT 0, tags TEXT DEFAULT '', comment TEXT DEFAULT '', added INTEGER DEFAULT (strftime('%s','now')));
             CREATE TABLE IF NOT EXISTS playlists(id INTEGER PRIMARY KEY, name TEXT NOT NULL);
             CREATE TABLE IF NOT EXISTS playlist_tracks(
               playlist_id INTEGER REFERENCES playlists(id) ON DELETE CASCADE,
               track_id INTEGER REFERENCES tracks(id) ON DELETE CASCADE,
               position INTEGER NOT NULL);
             CREATE TABLE IF NOT EXISTS grids(path TEXT PRIMARY KEY, beats TEXT NOT NULL, downbeat INTEGER, bpm REAL, fixed INTEGER);
             CREATE TABLE IF NOT EXISTS sections(path TEXT PRIMARY KEY, json TEXT NOT NULL);
             CREATE TABLE IF NOT EXISTS cues(path TEXT PRIMARY KEY, json TEXT NOT NULL);
             CREATE TABLE IF NOT EXISTS smart(id INTEGER PRIMARY KEY, name TEXT NOT NULL, json TEXT NOT NULL);
             CREATE TABLE IF NOT EXISTS analysis(
               path TEXT PRIMARY KEY, size INTEGER, mtime INTEGER, version INTEGER, bpm REAL, key_pc INTEGER, key_minor INTEGER,
               downbeat INTEGER, beats TEXT, wave_rate INTEGER, lo BLOB, mid BLOB, hi BLOB);
             CREATE INDEX IF NOT EXISTS pt_idx ON playlist_tracks(playlist_id, position);",
        )
        .map_err(|e| e.to_string())?;
        // ancoraggi manuali (indici e tempi dei marker verificati) e griglia automatica originale: fanno da riferimento
        // per tarare l'algoritmo; le colonne mancano nei database creati con versioni precedenti
        // grid: griglia modificata a mano nel formato di openDJ («secondi:bpm» separati da spazi); NULL = solo la modalita' (fixed)
        for col in ["pins TEXT", "anchors TEXT", "auto_beats TEXT", "grid TEXT"] {
            let _ = db.execute(&format!("ALTER TABLE grids ADD COLUMN {col}"), []);
        }
        for col in ["loudness REAL", "peak REAL", "neural INTEGER DEFAULT 0", "downbeats TEXT"] {
            let _ = db.execute(&format!("ALTER TABLE analysis ADD COLUMN {col}"), []);
        }
        Ok(Library { db: Mutex::new(db) })
    }

    /// Analisi in cache per un file, valida solo se file e versione non sono cambiati.
    pub fn analysis_get(&self, path: &str) -> Option<CachedAnalysis> {
        let (size, mtime) = file_stamp(path)?;
        let db = self.db.lock();
        db.query_row(
            "SELECT bpm,key_pc,key_minor,downbeat,beats,wave_rate,lo,mid,hi,loudness,peak,COALESCE(neural,0),downbeats FROM analysis WHERE path=? AND size=? AND mtime=? AND version=?",
            params![path, size, mtime, ANALYSIS_VERSION],
            |r| {
                let pc: Option<i64> = r.get(1)?;
                let beats: String = r.get(4)?;
                Ok(CachedAnalysis {
                    bpm: r.get(0)?,
                    key: pc.map(|pc| crate::camelot::Key { pc: pc as u8, minor: r.get::<_, i64>(2).unwrap_or(0) != 0 }),
                    downbeat: r.get::<_, i64>(3)? as usize,
                    beats: serde_json::from_str(&beats).unwrap_or_default(),
                    wave: crate::analysis::Wave { rate: r.get::<_, i64>(5)? as usize, lo: r.get(6)?, mid: r.get(7)?, hi: r.get(8)? },
                    loudness: r.get::<_, Option<f64>>(9)?.unwrap_or(-70.0),
                    peak: r.get::<_, Option<f32>>(10)?.unwrap_or(1.0),
                    // i battiti della rete salvati senza i loro inizi di battuta (versioni precedenti) vanno ricalcolati
                    neural: r.get::<_, i64>(11)? != 0 && r.get::<_, Option<String>>(12)?.is_some(),
                    downbeats: r.get::<_, Option<String>>(12)?.and_then(|d| serde_json::from_str(&d).ok()).unwrap_or_default(),
                })
            },
        )
        .ok()
    }
    /// Dimentica l'analisi salvata: la prossima richiesta di analisi rifa' il brano da capo.
    pub fn analysis_forget(&self, path: &str) {
        let _ = self.db.lock().execute("DELETE FROM analysis WHERE path=?", params![path]);
    }

    /// Sostituisce i battiti salvati con quelli della rete neurale e i suoi inizi di battuta (resta tutto il resto dell'analisi).
    /// `bpm` e' il tempo principale della griglia che ne risulta.
    pub fn analysis_put_neural(&self, path: &str, beats: &[f64], downbeats: &[f64], bpm: f64) {
        let js = serde_json::to_string(beats).unwrap_or_default();
        let dj = serde_json::to_string(downbeats).unwrap_or_default();
        let db = self.db.lock();
        let _ = db.execute("UPDATE analysis SET beats=?, downbeats=?, downbeat=0, bpm=?, neural=1 WHERE path=?", params![js, dj, bpm, path]);
        let _ = db.execute("UPDATE tracks SET bpm=? WHERE path=?", params![bpm, path]);
    }

    pub fn analysis_put(&self, path: &str, a: &crate::analysis::Analysis) {
        let Some((size, mtime)) = file_stamp(path) else { return };
        let beats = serde_json::to_string(&a.beats).unwrap_or_default();
        let db = self.db.lock();
        let _ = db.execute(
            "INSERT OR REPLACE INTO analysis(path,size,mtime,version,bpm,key_pc,key_minor,downbeat,beats,wave_rate,lo,mid,hi,loudness,peak)
             VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            params![
                path, size, mtime, ANALYSIS_VERSION, a.bpm, a.key.map(|k| k.pc as i64), a.key.map_or(0, |k| k.minor as i64),
                a.downbeat as i64, beats, a.wave.rate as i64, a.wave.lo, a.wave.mid, a.wave.hi, a.loudness, a.peak
            ],
        );
        let key = a.key.map(crate::camelot::camelot_code).unwrap_or_default();
        let _ = db.execute("UPDATE tracks SET bpm=?, key=? WHERE path=?", params![a.bpm, key, path]);
    }

    /// Tracce note per percorso, nello stesso ordine dei percorsi (quelle sconosciute vengono aggiunte).
    pub fn tracks_for_paths(&self, paths: &[String]) -> Vec<LibTrack> {
        let mut out = Vec::with_capacity(paths.len());
        for p in paths {
            let known = self.db.lock().query_row("SELECT 1 FROM tracks WHERE path=?", [p], |_| Ok(())).is_ok();
            if !known && self.add_file(p).is_err() {
                continue;
            }
            let db = self.db.lock();
            if let Ok(t) = db.query_row(&format!("SELECT {COLS} FROM tracks t WHERE t.path=?"), [p], row) {
                out.push(t);
            }
        }
        out
    }
    /// Percorso, artista e titolo di un brano (per cercarne la copertina online).
    pub fn track_meta(&self, id: i64) -> Option<(String, String, String)> {
        self.db.lock().query_row("SELECT path, COALESCE(artist,''), COALESCE(title,'') FROM tracks WHERE id=?", [id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?))).ok()
    }
    pub fn paths_of(&self, ids: &[i64]) -> Vec<String> {
        let db = self.db.lock();
        ids.iter().filter_map(|id| db.query_row("SELECT path FROM tracks WHERE id=?", [id], |r| r.get(0)).ok()).collect()
    }
    pub fn playlist_paths(&self, pid: i64) -> Vec<String> {
        let db = self.db.lock();
        let Ok(mut st) = db.prepare("SELECT t.path FROM tracks t JOIN playlist_tracks pt ON pt.track_id=t.id WHERE pt.playlist_id=? ORDER BY pt.position") else {
            return vec![];
        };
        st.query_map([pid], |r| r.get(0)).map(|r| r.filter_map(|x| x.ok()).collect()).unwrap_or_default()
    }
    /// Percorsi di tutti i brani che stanno in almeno una playlist.
    pub fn all_playlist_paths(&self) -> Vec<String> {
        let db = self.db.lock();
        let Ok(mut st) = db.prepare("SELECT DISTINCT t.path FROM tracks t JOIN playlist_tracks pt ON pt.track_id=t.id") else { return vec![] };
        st.query_map([], |r| r.get(0)).map(|r| r.filter_map(|x| x.ok()).collect()).unwrap_or_default()
    }
    /// Toglie dal database i brani che non stanno in nessuna playlist (i file restano sul disco; le analisi restano in cache).
    pub fn prune_orphans(&self) {
        let _ = self.db.lock().execute("DELETE FROM tracks WHERE id NOT IN (SELECT track_id FROM playlist_tracks)", []);
    }

    /// Scansiona ricorsivamente una cartella; ritorna il numero di brani aggiunti.
    pub fn scan_folder(&self, folder: &str, mut progress: impl FnMut(usize)) -> usize {
        let mut added = 0;
        let mut seen = 0;
        let walk = walkdir::WalkDir::new(folder).into_iter().filter_entry(|e| !(e.depth() > 0 && e.file_type().is_dir() && e.file_name().eq_ignore_ascii_case("stems")));
        for e in walk.filter_map(|e| e.ok()) {
            let p = e.path();
            let ext = p.extension().and_then(|x| x.to_str()).unwrap_or("").to_lowercase();
            if !e.file_type().is_file() || !EXTS.contains(&ext.as_str()) {
                continue;
            }
            seen += 1;
            if self.add_file(&p.to_string_lossy()).is_ok() {
                added += 1;
            }
            if seen % 20 == 0 {
                progress(seen);
            }
        }
        progress(seen);
        added
    }

    pub fn add_file(&self, path: &str) -> Result<i64, String> {
        let (mut title, mut artist, mut album, mut genre, mut year, mut dur) =
            (String::new(), String::new(), String::new(), String::new(), 0i64, 0f64);
        let mut bpm = 0f64;
        if let Ok(f) = lofty::read_from_path(path) {
            dur = f.properties().duration().as_secs_f64();
            if let Some(t) = f.primary_tag().or_else(|| f.first_tag()) {
                title = t.title().map(|s| s.to_string()).unwrap_or_default();
                artist = t.artist().map(|s| s.to_string()).unwrap_or_default();
                album = t.album().map(|s| s.to_string()).unwrap_or_default();
                genre = t.genre().map(|s| s.to_string()).unwrap_or_default();
                year = t.year().unwrap_or(0) as i64;
                if let Some(b) = t.get_string(&lofty::tag::ItemKey::IntegerBpm) {
                    bpm = b.parse().unwrap_or(0.0);
                }
            }
        }
        if title.is_empty() {
            title = Path::new(path).file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
        }
        let db = self.db.lock();
        db.execute(
            "INSERT INTO tracks(path,title,artist,album,genre,year,bpm,duration) VALUES(?,?,?,?,?,?,?,?)
             ON CONFLICT(path) DO UPDATE SET duration=excluded.duration",
            params![path, title, artist, album, genre, year, bpm, dur],
        )
        .map_err(|e| e.to_string())?;
        // il brano puo' essere stato tolto dalla libreria all'avvio (prune_orphans) mentre l'analisi e' rimasta in cache:
        // ripristina bpm e tonalita' calcolati, altrimenti sembrerebbe da rianalizzare
        if let Ok((abpm, pc, minor)) = db.query_row(
            "SELECT bpm,key_pc,key_minor FROM analysis WHERE path=? AND version=?",
            params![path, ANALYSIS_VERSION],
            |r| Ok((r.get::<_, f64>(0)?, r.get::<_, Option<i64>>(1)?, r.get::<_, Option<i64>>(2)?.unwrap_or(0))),
        ) {
            let key = pc.map(|pc| crate::camelot::camelot_code(crate::camelot::Key { pc: pc as u8, minor: minor != 0 })).unwrap_or_default();
            let _ = db.execute("UPDATE tracks SET bpm=?, key=? WHERE path=?", params![abpm, key, path]);
        }
        db.query_row("SELECT id FROM tracks WHERE path=?", [path], |r| r.get(0)).map_err(|e| e.to_string())
    }

    /// Ricerca testuale: ogni parola deve comparire in titolo/artista/album/genere/tag/commento/chiave/bpm.
    /// Con `playlist` cerca solo dentro quella playlist.
    pub fn search(&self, query: &str, playlist: Option<i64>, sort: &str, desc: bool) -> Vec<LibTrack> {
        let mut sql = format!("SELECT {COLS} FROM tracks t ");
        let mut args: Vec<String> = vec![];
        let mut wh: Vec<String> = vec![];
        if let Some(p) = playlist {
            sql += "JOIN playlist_tracks pt ON pt.track_id=t.id ";
            wh.push(format!("pt.playlist_id={p}"));
        }
        for w in query.split_whitespace() {
            wh.push(
                "(t.title||' '||t.artist||' '||t.album||' '||t.genre||' '||t.tags||' '||t.comment||' '||t.key||' '||CAST(CAST(t.bpm AS INTEGER) AS TEXT)) LIKE ?"
                    .into(),
            );
            args.push(format!("%{w}%"));
        }
        if !wh.is_empty() {
            sql += &format!("WHERE {} ", wh.join(" AND "));
        }
        let col = match sort {
            "artist" => "t.artist",
            "bpm" => "t.bpm",
            "key" => "t.key",
            "duration" => "t.duration",
            "album" => "t.album",
            "genre" => "t.genre",
            "rating" => "t.rating",
            "added" => "t.added",
            "title" => "t.title",
            _ => {
                if playlist.is_some() {
                    "pt.position"
                } else {
                    "t.title"
                }
            }
        };
        sql += &format!("ORDER BY {col} COLLATE NOCASE {} LIMIT 5000", if desc { "DESC" } else { "ASC" });
        let db = self.db.lock();
        let Ok(mut st) = db.prepare(&sql) else { return vec![] };
        st.query_map(params_from_iter(args.iter()), row)
            .map(|r| r.filter_map(|x| x.ok()).collect())
            .unwrap_or_default()
    }

    pub fn update_tags(&self, id: i64, u: TagUpdate) -> Result<(), String> {
        let db = self.db.lock();
        macro_rules! set {
            ($f:ident, $col:literal) => {
                if let Some(v) = &u.$f {
                    db.execute(concat!("UPDATE tracks SET ", $col, "=? WHERE id=?"), params![v, id]).map_err(|e| e.to_string())?;
                }
            };
        }
        set!(title, "title");
        set!(artist, "artist");
        set!(album, "album");
        set!(genre, "genre");
        set!(rating, "rating");
        set!(tags, "tags");
        set!(comment, "comment");
        Ok(())
    }

    /// Griglia di un file: la modalita' (0 auto, 1 fisso, 2 flessibile) e, se modificata a mano, la griglia nel formato di openDJ.
    /// Le griglie salvate dalle versioni precedenti (battiti con ancore) non si usano piu': ne resta la modalita'.
    pub fn save_grid(&self, path: &str, mode: u8, edited: Option<&str>) {
        let _ = self.db.lock().execute(
            "INSERT INTO grids(path,beats,fixed,grid) VALUES(?,'[]',?,?)
             ON CONFLICT(path) DO UPDATE SET beats='[]', downbeat=NULL, bpm=NULL, fixed=excluded.fixed, pins=NULL, anchors=NULL,
               auto_beats=NULL, grid=excluded.grid",
            params![path, mode as i64, edited],
        );
    }
    pub fn load_grid(&self, path: &str) -> Option<(u8, Option<String>)> {
        let db = self.db.lock();
        db.query_row("SELECT COALESCE(fixed,0),grid FROM grids WHERE path=?", [path], |r| {
            Ok((r.get::<_, i64>(0)?.clamp(0, 2) as u8, r.get::<_, Option<String>>(1)?))
        })
        .ok()
    }
    /// Brani che rispondono ai filtri (e alla ricerca testuale della barra), ordinati come in `search`.
    pub fn smart_search(&self, f: &SmartFilter, query: &str, sort: &str, desc: bool) -> Vec<LibTrack> {
        let (mut wh, mut args) = f.conditions();
        for w in query.split_whitespace() {
            wh.push("(t.title||' '||t.artist||' '||t.album||' '||t.genre||' '||t.tags||' '||t.comment||' '||t.key||' '||CAST(CAST(t.bpm AS INTEGER) AS TEXT)) LIKE ?".into());
            args.push(format!("%{w}%"));
        }
        let mut sql = format!("SELECT {COLS} FROM tracks t ");
        if !wh.is_empty() {
            sql += &format!("WHERE {} ", wh.join(" AND "));
        }
        let col = match sort {
            "artist" => "t.artist", "bpm" => "t.bpm", "key" => "t.key", "duration" => "t.duration", "album" => "t.album", "genre" => "t.genre",
            "rating" => "t.rating", "added" => "t.added", _ => "t.title",
        };
        sql += &format!("ORDER BY {col} COLLATE NOCASE {} LIMIT 5000", if desc { "DESC" } else { "ASC" });
        let db = self.db.lock();
        let Ok(mut st) = db.prepare(&sql) else { return vec![] };
        st.query_map(params_from_iter(args.iter()), row).map(|r| r.filter_map(|x| x.ok()).collect()).unwrap_or_default()
    }
    pub fn smart_count(&self, f: &SmartFilter) -> i64 {
        let (wh, args) = f.conditions();
        let mut sql = "SELECT COUNT(*) FROM tracks t ".to_string();
        if !wh.is_empty() {
            sql += &format!("WHERE {}", wh.join(" AND "));
        }
        self.db.lock().query_row(&sql, params_from_iter(args.iter()), |r| r.get(0)).unwrap_or(0)
    }
    pub fn smart_list(&self) -> Vec<SmartPl> {
        let rows: Vec<(i64, String, String)> = {
            let db = self.db.lock();
            let Ok(mut st) = db.prepare("SELECT id,name,json FROM smart ORDER BY name COLLATE NOCASE") else { return vec![] };
            st.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?))).map(|r| r.filter_map(|x| x.ok()).collect()).unwrap_or_default()
        };
        rows.into_iter()
            .map(|(id, name, js)| {
                let filter: SmartFilter = serde_json::from_str(&js).unwrap_or_default();
                let count = self.smart_count(&filter);
                SmartPl { id, name, filter, count }
            })
            .collect()
    }
    pub fn smart_save(&self, id: Option<i64>, name: &str, f: &SmartFilter) -> Result<i64, String> {
        let js = serde_json::to_string(f).map_err(|e| e.to_string())?;
        let db = self.db.lock();
        match id {
            Some(id) => {
                db.execute("UPDATE smart SET name=?, json=? WHERE id=?", params![name, js, id]).map_err(|e| e.to_string())?;
                Ok(id)
            }
            None => {
                db.execute("INSERT INTO smart(name,json) VALUES(?,?)", params![name, js]).map_err(|e| e.to_string())?;
                Ok(db.last_insert_rowid())
            }
        }
    }
    pub fn smart_delete(&self, id: i64) {
        let _ = self.db.lock().execute("DELETE FROM smart WHERE id=?", [id]);
    }

    /// Hot cue salvati del brano (posizione, nome e colore per ogni slot 0..7).
    pub fn cues_get(&self, path: &str) -> Vec<CueRec> {
        let js: Option<String> = self.db.lock().query_row("SELECT json FROM cues WHERE path=?", [path], |r| r.get(0)).ok();
        js.and_then(|j| serde_json::from_str(&j).ok()).unwrap_or_default()
    }
    pub fn cues_put(&self, path: &str, cues: &[CueRec]) {
        let db = self.db.lock();
        if cues.is_empty() {
            let _ = db.execute("DELETE FROM cues WHERE path=?", params![path]);
        } else {
            let js = serde_json::to_string(cues).unwrap_or_default();
            let _ = db.execute("INSERT INTO cues(path,json) VALUES(?,?) ON CONFLICT(path) DO UPDATE SET json=excluded.json", params![path, js]);
        }
    }
    /// genere del brano in libreria (sceglie l'intervallo di tempo in cui si legge il BPM, come in openDJ)
    pub fn track_genre(&self, path: &str) -> String {
        self.db.lock().query_row("SELECT genre FROM tracks WHERE path=?", [path], |r| r.get::<_, Option<String>>(0)).ok().flatten().unwrap_or_default()
    }
    /// Le sezioni del brano corrette a mano (JSON: elenco di {start, name, kind, energy}); None = vale l'analisi automatica.
    pub fn sections_get(&self, path: &str) -> Option<String> {
        self.db.lock().query_row("SELECT json FROM sections WHERE path=?", [path], |r| r.get(0)).ok()
    }
    pub fn sections_put(&self, path: &str, json: &str) {
        let _ = self.db.lock().execute(
            "INSERT INTO sections(path,json) VALUES(?,?) ON CONFLICT(path) DO UPDATE SET json=excluded.json",
            params![path, json],
        );
    }
    pub fn sections_delete(&self, path: &str) {
        let _ = self.db.lock().execute("DELETE FROM sections WHERE path=?", [path]);
    }

    pub fn delete_grid(&self, path: &str) {
        let _ = self.db.lock().execute("DELETE FROM grids WHERE path=?", [path]);
    }

    pub fn remove_tracks(&self, ids: &[i64]) {
        let db = self.db.lock();
        for id in ids {
            let _ = db.execute("DELETE FROM tracks WHERE id=?", [id]);
        }
    }

    pub fn playlists(&self) -> Vec<Playlist> {
        let db = self.db.lock();
        let Ok(mut st) = db.prepare(
            "SELECT p.id,p.name,(SELECT COUNT(*) FROM playlist_tracks WHERE playlist_id=p.id) FROM playlists p ORDER BY p.name COLLATE NOCASE",
        ) else {
            return vec![];
        };
        st.query_map([], |r| Ok(Playlist { id: r.get(0)?, name: r.get(1)?, count: r.get(2)? }))
            .map(|r| r.filter_map(|x| x.ok()).collect())
            .unwrap_or_default()
    }
    pub fn playlist_create(&self, name: &str) -> Result<i64, String> {
        let db = self.db.lock();
        db.execute("INSERT INTO playlists(name) VALUES(?)", [name]).map_err(|e| e.to_string())?;
        Ok(db.last_insert_rowid())
    }
    pub fn playlist_rename(&self, id: i64, name: &str) {
        let _ = self.db.lock().execute("UPDATE playlists SET name=? WHERE id=?", params![name, id]);
    }
    pub fn playlist_delete(&self, id: i64) {
        let db = self.db.lock();
        let _ = db.execute("DELETE FROM playlist_tracks WHERE playlist_id=?", [id]);
        let _ = db.execute("DELETE FROM playlists WHERE id=?", [id]);
    }
    pub fn playlist_add(&self, pid: i64, ids: &[i64]) {
        let db = self.db.lock();
        let mut pos: i64 = db
            .query_row("SELECT COALESCE(MAX(position),-1)+1 FROM playlist_tracks WHERE playlist_id=?", [pid], |r| r.get(0))
            .unwrap_or(0);
        for id in ids {
            let dup = db
                .query_row("SELECT 1 FROM playlist_tracks WHERE playlist_id=? AND track_id=?", params![pid, id], |_| Ok(()))
                .is_ok();
            if dup {
                continue;
            }
            let _ = db.execute("INSERT INTO playlist_tracks(playlist_id,track_id,position) VALUES(?,?,?)", params![pid, id, pos]);
            pos += 1;
        }
    }
    pub fn playlist_remove(&self, pid: i64, ids: &[i64]) {
        let db = self.db.lock();
        for id in ids {
            let _ = db.execute("DELETE FROM playlist_tracks WHERE playlist_id=? AND track_id=?", params![pid, id]);
        }
    }
    /// sposta un brano alla posizione `to` (riordino con drag & drop)
    pub fn playlist_move(&self, pid: i64, track: i64, to: i64) {
        let db = self.db.lock();
        let Ok(mut st) = db.prepare("SELECT track_id FROM playlist_tracks WHERE playlist_id=? ORDER BY position") else { return };
        let mut order: Vec<i64> = st.query_map([pid], |r| r.get(0)).map(|r| r.filter_map(|x| x.ok()).collect()).unwrap_or_default();
        drop(st);
        if let Some(i) = order.iter().position(|&t| t == track) {
            order.remove(i);
            order.insert((to.max(0) as usize).min(order.len()), track);
            for (p, t) in order.iter().enumerate() {
                let _ = db.execute(
                    "UPDATE playlist_tracks SET position=? WHERE playlist_id=? AND track_id=?",
                    params![p as i64, pid, t],
                );
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// le sezioni corrette a mano si salvano per brano, si sostituiscono e si tolgono
    #[test]
    fn sections_are_kept_per_track() {
        let dir = std::env::temp_dir().join(format!("spinlab_test_sections_{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let lib = Library::open(&dir.join("s.db")).unwrap();
        assert!(lib.sections_get("a.wav").is_none());
        lib.sections_put("a.wav", "[{\"start\":0.0,\"kind\":\"intro\",\"name\":\"Intro\"}]");
        lib.sections_put("b.wav", "[]");
        assert!(lib.sections_get("a.wav").unwrap().contains("Intro"));
        lib.sections_put("a.wav", "[{\"start\":0.0,\"kind\":\"verse\",\"name\":\"Strofa 1\"}]");
        assert!(lib.sections_get("a.wav").unwrap().contains("Strofa 1"), "la seconda scrittura sostituisce la prima");
        lib.sections_delete("a.wav");
        assert!(lib.sections_get("a.wav").is_none());
        assert!(lib.sections_get("b.wav").is_some(), "le altre tracce non cambiano");
    }

    /// i hot cue (posizione, nome, colore) si salvano per brano e si sostituiscono per intero
    #[test]
    fn smart_filters_select_the_right_tracks() {
        let dir = std::env::temp_dir().join(format!("spinlab_test_smart_{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let lib = Library::open(&dir.join("m.db")).unwrap();
        {
            let db = lib.db.lock();
            for (p, ti, ar, ge, bpm, key, rt, yr, age) in [
                ("a", "Rio", "Duran Duran", "New Wave", 107.0, "8A", 5, 1982, 400),
                ("b", "Love", "Eurythmics", "Pop", 122.0, "9A", 3, 1983, 5),
                ("c", "Tek", "Dj X", "House", 126.0, "8B", 4, 2020, 2),
                ("d", "Slow", "Y", "Pop", 70.0, "3A", 0, 0, 1),
            ] {
                db.execute("INSERT INTO tracks(path,title,artist,album,genre,bpm,key,rating,year,added) VALUES(?,?,?,'',?,?,?,?,?,CAST(strftime('%s','now') AS INTEGER)-?*86400)", params![p, ti, ar, ge, bpm, key, rt, yr, age]).unwrap();
            }
        }
        let ids = |f: &SmartFilter| -> Vec<String> { lib.smart_search(f, "", "title", false).into_iter().map(|t| t.path).collect() };
        assert_eq!(ids(&SmartFilter { genre: "pop, house".into(), ..Default::default() }).len(), 3);
        assert_eq!(ids(&SmartFilter { bpm_min: 120.0, bpm_max: 126.0, ..Default::default() }), vec!["b", "c"]);
        assert_eq!(ids(&SmartFilter { keys: "8A".into(), ..Default::default() }), vec!["a"]);
        assert_eq!(ids(&SmartFilter { keys: "8A".into(), key_compat: true, ..Default::default() }).len(), 3, "8A, 9A e la relativa 8B");
        assert_eq!(ids(&SmartFilter { rating_min: 4, ..Default::default() }).len(), 2);
        assert_eq!(ids(&SmartFilter { added_days: 7, ..Default::default() }).len(), 3);
        assert_eq!(ids(&SmartFilter { year_max: 1990, year_min: 1980, ..Default::default() }).len(), 2);
        assert_eq!(ids(&SmartFilter { text: "duran rio".into(), ..Default::default() }), vec!["a"]);
        assert_eq!(lib.smart_count(&SmartFilter::default()), 4);
        let id = lib.smart_save(None, "Test", &SmartFilter { genre: "pop".into(), ..Default::default() }).unwrap();
        assert_eq!(lib.smart_list()[0].count, 2);
        lib.smart_save(Some(id), "Test2", &SmartFilter::default()).unwrap();
        assert_eq!(lib.smart_list()[0].name, "Test2");
        lib.smart_delete(id);
        assert!(lib.smart_list().is_empty());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn missing_files_are_found_and_relinked() {
        let dir = std::env::temp_dir().join(format!("spinlab_test_relink_{}", std::process::id()));
        let new_dir = dir.join("nuova").join("Album");
        std::fs::create_dir_all(&new_dir).unwrap();
        std::fs::create_dir_all(dir.join("altra")).unwrap();
        // il file esiste in due cartelle: vince quella con il percorso piu' simile a quello vecchio
        std::fs::write(new_dir.join("Rio.mp3"), b"x").unwrap();
        std::fs::write(dir.join("altra").join("Rio.mp3"), b"x").unwrap();
        std::fs::write(dir.join("presente.mp3"), b"x").unwrap();
        let lib = Library::open(&dir.join("r.db")).unwrap();
        let present = dir.join("presente.mp3").to_string_lossy().into_owned();
        {
            let db = lib.db.lock();
            for (p, t) in [("D:\\Musica\\Album\\Rio.mp3", "Rio"), (present.as_str(), "Presente"), ("D:\\Musica\\Sparito.mp3", "Sparito")] {
                db.execute("INSERT INTO tracks(path,title,artist,album,genre) VALUES(?,?,'X','','')", params![p, t]).unwrap();
            }
            db.execute("INSERT INTO cues(path,json) VALUES('D:\\Musica\\Album\\Rio.mp3','[]')", []).unwrap();
        }
        let missing = lib.missing_tracks();
        assert_eq!(missing.len(), 2);
        let (found, left) = lib.relink_scan(dir.to_str().unwrap(), &missing);
        assert_eq!((found.len(), left), (1, 1));
        assert!(found[0].new.contains("Album"), "{}", found[0].new);
        let done = lib.relink_apply(&[(found[0].id, found[0].new.clone())]);
        assert_eq!(done.len(), 1);
        assert_eq!(lib.missing_tracks().len(), 1);
        assert_eq!(lib.cues_get(&found[0].new).len(), 0);
        assert!(lib.db.lock().query_row("SELECT COUNT(*) FROM cues WHERE path=?", [&found[0].new], |r| r.get::<_, i64>(0)).unwrap() == 1, "i dati legati al percorso seguono il file");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn duplicates_are_grouped_and_merged() {
        let dir = std::env::temp_dir().join(format!("spinlab_test_dups_{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let lib = Library::open(&dir.join("d.db")).unwrap();
        let pl = lib.playlist_create("P").unwrap();
        let pl2 = lib.playlist_create("Q").unwrap();
        {
            let db = lib.db.lock();
            for (p, t, a, d, r) in [("1", "Rio", "Duran Duran", 337.0, 2), ("2", "RIO", "duran duran", 338.5, 5), ("3", "Rio (Extended)", "Duran Duran", 480.0, 0), ("4", "Rio", "Duran Duran", 480.5, 0), ("5", "Altro", "Z", 100.0, 0)] {
                db.execute("INSERT INTO tracks(path,title,artist,album,genre,duration,rating) VALUES(?,?,?,'','',?,?)", params![p, t, a, d, r]).unwrap();
            }
        }
        let id = |p: &str| lib.db.lock().query_row("SELECT id FROM tracks WHERE path=?", [p], |r| r.get::<_, i64>(0)).unwrap();
        lib.playlist_add(pl, &[id("1")]);
        lib.playlist_add(pl2, &[id("2")]);
        let groups = lib.duplicates();
        // 1 e 2 (337 e 338,5 s) sono doppioni; 3 e 4 hanno titoli diversi; "Rio" da 480 s e' solo
        assert_eq!(groups.len(), 1, "{:?}", groups.iter().map(|g| g.len()).collect::<Vec<_>>());
        assert_eq!(groups[0].len(), 2);
        assert_eq!(lib.merge_tracks(id("2"), &[id("1")]), 1);
        let keep = id("2");
        let members: i64 = lib.db.lock().query_row("SELECT COUNT(*) FROM playlist_tracks WHERE track_id=?", [keep], |r| r.get(0)).unwrap();
        assert_eq!(members, 2, "le playlist dell'altro brano passano a quello tenuto");
        assert_eq!(lib.db.lock().query_row("SELECT rating FROM tracks WHERE path='2'", [], |r| r.get::<_, i64>(0)).unwrap(), 5);
        let five = id("5");
        assert_eq!(lib.forget_tracks(&[five]), 1);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn camelot_neighbours() {
        assert_eq!(camelot_compatible("8A"), vec!["8A", "7A", "9A", "8B"]);
        assert_eq!(camelot_compatible("1b"), vec!["1B", "12B", "2B", "1A"]);
        assert!(camelot_compatible("x").is_empty());
    }

    #[test]
    fn cues_are_kept_per_track() {
        let dir = std::env::temp_dir().join(format!("spinlab_test_cues_{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let lib = Library::open(&dir.join("c.db")).unwrap();
        assert!(lib.cues_get("a.wav").is_empty());
        let c = vec![CueRec { slot: 0, t: 12.5, name: "Drop".into(), color: Some("#ff3b4e".into()) }, CueRec { slot: 3, t: 40.0, name: String::new(), color: None }];
        lib.cues_put("a.wav", &c);
        lib.cues_put("b.wav", &c[..1]);
        assert_eq!(lib.cues_get("a.wav"), c);
        lib.cues_put("a.wav", &c[1..]);
        assert_eq!(lib.cues_get("a.wav"), c[1..].to_vec());
        lib.cues_put("a.wav", &[]);
        assert!(lib.cues_get("a.wav").is_empty());
        assert_eq!(lib.cues_get("b.wav").len(), 1, "le altre tracce non cambiano");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn analysis_cache_roundtrip_and_playlists() {
        let dir = std::env::temp_dir().join(format!("spinlab_test_{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let wav = dir.join("a.wav");
        std::fs::write(&wav, b"RIFF....WAVE").unwrap();
        let path = wav.to_string_lossy().to_string();
        let lib = Library::open(&dir.join("t.db")).unwrap();
        assert!(lib.analysis_get(&path).is_none());
        let a = crate::analysis::Analysis {
            beats: vec![0.5, 1.0, 1.5], bpm: 120.0, downbeat: 2, weights: vec![0.75, 0.5, 1.0], bpm_curve: vec![120.0; 3], key: Some(crate::camelot::Key { pc: 9, minor: true }),
            wave: crate::analysis::Wave { rate: 400, lo: vec![1, 2], mid: vec![3, 4], hi: vec![5, 6] },
            loudness: -12.5, peak: 0.9,
        };
        let id = lib.add_file(&path).unwrap_or_else(|_| 0);
        lib.analysis_put(&path, &a);
        let c = lib.analysis_get(&path).expect("in cache");
        assert_eq!((c.bpm, c.downbeat, c.beats.len()), (120.0, 2, 3));
        assert_eq!(c.key, Some(crate::camelot::Key { pc: 9, minor: true }));
        assert_eq!(c.wave.lo, vec![1, 2]);
        assert!((c.loudness + 12.5).abs() < 1e-9 && (c.peak - 0.9).abs() < 1e-6);
        // se il file cambia, l'analisi non vale piu'
        std::fs::write(&wav, b"RIFF....WAVE-modificato").unwrap();
        assert!(lib.analysis_get(&path).is_none());
        // brani fuori dalle playlist vengono tolti; quelli in playlist restano e non si duplicano
        let t = lib.tracks_for_paths(&[path.clone()]);
        assert_eq!(t.len(), 1);
        let _ = id;
        let pid = lib.playlist_create("p").unwrap();
        lib.playlist_add(pid, &[t[0].id]);
        lib.playlist_add(pid, &[t[0].id]);
        assert_eq!(lib.playlist_paths(pid).len(), 1);
        lib.prune_orphans();
        assert_eq!(lib.tracks_for_paths(&[path.clone()]).len(), 1);
        lib.playlist_remove(pid, &[t[0].id]);
        lib.prune_orphans();
        assert!(lib.db.lock().query_row("SELECT COUNT(*) FROM tracks", [], |r| r.get::<_, i64>(0)).unwrap() == 0);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
