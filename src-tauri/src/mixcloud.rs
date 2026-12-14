//! Pubblicazione di un set registrato su Mixcloud (API di upload: https://www.mixcloud.com/developers/).
//! Si usa un token personale «Read and write» creato dall'utente nella pagina sviluppatori di Mixcloud (nessun OAuth, nessun segreto nel programma).
//! Il corpo multipart si costruisce a mano e si manda in streaming: il file audio (fino a 4 GB) non finisce mai tutto in memoria.

use serde::Deserialize;
use std::io::Read;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

const URL: &str = "https://upload-api.mixcloud.com/";

#[derive(Deserialize, Clone, Debug)]
pub struct Section {
    pub artist: String,
    pub song: String,
    /// secondi dall'inizio del file
    pub start: u32,
}

#[derive(Deserialize, Clone, Debug)]
pub struct Upload {
    pub token: String,
    pub file: String,
    pub name: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(default)]
    pub picture: String,
    #[serde(default)]
    pub unlisted: bool,
    #[serde(default)]
    pub sections: Vec<Section>,
}

fn field(out: &mut Vec<u8>, boundary: &str, name: &str, value: &str) {
    out.extend_from_slice(format!("--{boundary}\r\nContent-Disposition: form-data; name=\"{name}\"\r\n\r\n{value}\r\n").as_bytes());
}

fn file_header(boundary: &str, name: &str, filename: &str, mime: &str) -> Vec<u8> {
    let f: String = filename.chars().filter(|c| *c != '"' && *c != '\r' && *c != '\n').collect();
    format!("--{boundary}\r\nContent-Disposition: form-data; name=\"{name}\"; filename=\"{f}\"\r\nContent-Type: {mime}\r\n\r\n").into_bytes()
}

fn mime_of(path: &str, default: &str) -> &'static str {
    match path.rsplit('.').next().map(|e| e.to_ascii_lowercase()).as_deref() {
        Some("mp3") => "audio/mpeg",
        Some("m4a") | Some("mp4") => "audio/mp4",
        Some("jpg") | Some("jpeg") => "image/jpeg",
        Some("png") => "image/png",
        _ if default == "image" => "image/jpeg",
        _ => "application/octet-stream",
    }
}

/// Parte prima del file audio (campi di testo + copertina + intestazione del file) e parte dopo (chiusura).
/// Il file audio e' l'ultimo pezzo, cosi' lo si puo' mandare in streaming.
pub fn build_parts(u: &Upload, boundary: &str, picture: Option<Vec<u8>>) -> (Vec<u8>, Vec<u8>) {
    let mut head = Vec::new();
    field(&mut head, boundary, "name", u.name.trim());
    let d: String = u.description.chars().take(1000).collect();
    if !d.trim().is_empty() {
        field(&mut head, boundary, "description", &d);
    }
    for (k, t) in u.tags.iter().map(|t| t.trim()).filter(|t| !t.is_empty()).take(5).enumerate() {
        field(&mut head, boundary, &format!("tags-{k}-tag"), t);
    }
    if u.unlisted {
        field(&mut head, boundary, "unlisted", "1");
    }
    for (k, s) in u.sections.iter().enumerate() {
        field(&mut head, boundary, &format!("sections-{k}-artist"), s.artist.trim());
        field(&mut head, boundary, &format!("sections-{k}-song"), s.song.trim());
        field(&mut head, boundary, &format!("sections-{k}-start_time"), &s.start.to_string());
    }
    if let Some(p) = picture {
        head.extend_from_slice(&file_header(boundary, "picture", &u.picture.rsplit(['\\', '/']).next().unwrap_or("cover.jpg").to_string(), mime_of(&u.picture, "image")));
        head.extend_from_slice(&p);
        head.extend_from_slice(b"\r\n");
    }
    let fname = u.file.rsplit(['\\', '/']).next().unwrap_or("set.mp3").to_string();
    head.extend_from_slice(&file_header(boundary, "mp3", &fname, mime_of(&u.file, "audio")));
    (head, format!("\r\n--{boundary}--\r\n").into_bytes())
}

/// Lettore che manda prima `head`, poi il file, poi `tail`, contando i byte del file mandati e fermandosi se l'utente annulla.
struct Body {
    head: std::io::Cursor<Vec<u8>>,
    file: std::fs::File,
    tail: std::io::Cursor<Vec<u8>>,
    sent: u64,
    total: u64,
    cancel: Arc<AtomicBool>,
    on_progress: Box<dyn FnMut(u64, u64) + Send>,
    last: std::time::Instant,
}

impl Read for Body {
    fn read(&mut self, buf: &mut [u8]) -> std::io::Result<usize> {
        if self.cancel.load(Ordering::Relaxed) {
            return Err(std::io::Error::new(std::io::ErrorKind::Interrupted, "annullato"));
        }
        let n = self.head.read(buf)?;
        if n > 0 {
            return Ok(n);
        }
        if self.sent < self.total {
            let n = self.file.read(buf)?;
            if n > 0 {
                self.sent += n as u64;
                if self.last.elapsed().as_millis() >= 300 || self.sent >= self.total {
                    self.last = std::time::Instant::now();
                    (self.on_progress)(self.sent, self.total);
                }
                return Ok(n);
            }
            return Err(std::io::Error::new(std::io::ErrorKind::UnexpectedEof, "il file audio e' piu' corto del previsto"));
        }
        self.tail.read(buf)
    }
}

/// Carica il set. Ritorna il testo della risposta di Mixcloud.
pub fn upload(u: &Upload, cancel: Arc<AtomicBool>, on_progress: Box<dyn FnMut(u64, u64) + Send>) -> Result<String, String> {
    if u.token.trim().is_empty() {
        return Err("manca il token di Mixcloud (Impostazioni di Mixcloud nella finestra di pubblicazione)".into());
    }
    if u.name.trim().is_empty() {
        return Err("manca il titolo del set".into());
    }
    let meta = std::fs::metadata(&u.file).map_err(|e| format!("file audio non leggibile: {e}"))?;
    if meta.len() > 4_000_000_000 {
        return Err("il file supera il limite di 4 GB di Mixcloud".into());
    }
    let picture = if u.picture.trim().is_empty() {
        None
    } else {
        let p = std::fs::read(&u.picture).map_err(|e| format!("copertina non leggibile: {e}"))?;
        if p.len() > 10_000_000 {
            return Err("la copertina supera il limite di 10 MB di Mixcloud".into());
        }
        Some(p)
    };
    let boundary = format!("----spinlab{:016x}", std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(1) as u64);
    let (head, tail) = build_parts(u, &boundary, picture);
    let len = head.len() as u64 + meta.len() + tail.len() as u64;
    let body = Body {
        head: std::io::Cursor::new(head),
        file: std::fs::File::open(&u.file).map_err(|e| e.to_string())?,
        tail: std::io::Cursor::new(tail),
        sent: 0,
        total: meta.len(),
        cancel: cancel.clone(),
        on_progress,
        last: std::time::Instant::now(),
    };
    let agent = ureq::AgentBuilder::new().timeout_connect(std::time::Duration::from_secs(20)).timeout_read(std::time::Duration::from_secs(600)).timeout_write(std::time::Duration::from_secs(600)).build();
    let res = agent
        .post(&std::env::var("SPINLAB_MIXCLOUD_URL").unwrap_or_else(|_| URL.to_string()))
        .set("Authorization", &format!("Bearer {}", u.token.trim()))
        .set("Content-Type", &format!("multipart/form-data; boundary={boundary}"))
        .set("Content-Length", &len.to_string())
        .send(body);
    match res {
        Ok(r) => Ok(r.into_string().unwrap_or_default()),
        Err(ureq::Error::Status(code, r)) => {
            let t = r.into_string().unwrap_or_default();
            Err(match code {
                401 | 403 if t.contains("RateLimit") => format!("Mixcloud: troppe richieste, riprova piu' tardi ({t})"),
                401 => format!("Mixcloud rifiuta il token (scaduto o senza permesso di scrittura): {t}"),
                _ => format!("Mixcloud ha risposto {code}: {t}"),
            })
        }
        Err(e) => {
            if cancel.load(Ordering::Relaxed) {
                Err("annullato".into())
            } else {
                Err(format!("connessione a Mixcloud non riuscita: {e}"))
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample() -> Upload {
        Upload {
            token: "t".into(),
            file: "C:\\musica\\Set 1.mp3".into(),
            name: " Il mio set ".into(),
            description: "ciao".into(),
            tags: vec!["house".into(), " ".into(), "techno".into(), "a".into(), "b".into(), "c".into(), "d".into()],
            picture: String::new(),
            unlisted: true,
            sections: vec![Section { artist: "Artista".into(), song: "Titolo".into(), start: 0 }, Section { artist: "B".into(), song: "C".into(), start: 225 }],
        }
    }

    #[test]
    fn multipart_ha_i_campi_di_mixcloud() {
        let (h, t) = build_parts(&sample(), "BND", None);
        let h = String::from_utf8(h).unwrap();
        assert!(h.contains("name=\"name\"\r\n\r\nIl mio set\r\n"));
        assert!(h.contains("name=\"tags-0-tag\"\r\n\r\nhouse\r\n"));
        assert!(h.contains("name=\"tags-1-tag\"\r\n\r\ntechno\r\n"), "i tag vuoti si saltano e la numerazione resta continua");
        assert!(h.contains("name=\"tags-4-tag\"") && !h.contains("tags-5-tag"), "massimo 5 tag");
        assert!(h.contains("name=\"unlisted\"\r\n\r\n1\r\n"));
        assert!(h.contains("name=\"sections-1-artist\"\r\n\r\nB\r\n"));
        assert!(h.contains("name=\"sections-1-start_time\"\r\n\r\n225\r\n"));
        assert!(h.ends_with("name=\"mp3\"; filename=\"Set 1.mp3\"\r\nContent-Type: audio/mpeg\r\n\r\n"));
        assert_eq!(String::from_utf8(t).unwrap(), "\r\n--BND--\r\n");
    }

    #[test]
    fn la_copertina_precede_il_file_audio() {
        let mut u = sample();
        u.picture = "C:\\img\\cover.png".into();
        let (h, _) = build_parts(&u, "BND", Some(vec![1, 2, 3]));
        let s = String::from_utf8_lossy(&h).into_owned();
        let p = s.find("name=\"picture\"; filename=\"cover.png\"").expect("copertina");
        assert!(p < s.find("name=\"mp3\"").unwrap());
        assert!(s.contains("Content-Type: image/png"));
    }

    /// Prova vera dell'invio HTTP contro un server locale finto (nessun account): `SPINLAB_MC_FAKE=1 cargo test mixcloud_http`.
    #[test]
    fn mixcloud_http_contro_server_finto() {
        if std::env::var("SPINLAB_MC_FAKE").is_err() {
            return;
        }
        let dir = std::env::temp_dir().join(format!("spin_mc2_{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let f = dir.join("set.mp3");
        std::fs::write(&f, vec![9u8; 3_000_000]).unwrap();
        let mut u = sample();
        u.file = f.to_string_lossy().into_owned();
        u.token = "TOKEN123".into();
        let seen = Arc::new(std::sync::atomic::AtomicU64::new(0));
        let s2 = seen.clone();
        let r = upload(&u, Arc::new(AtomicBool::new(false)), Box::new(move |s, _| s2.store(s, Ordering::Relaxed)));
        assert_eq!(r.unwrap(), "{\"result\": {\"success\": true}}");
        assert_eq!(seen.load(Ordering::Relaxed), 3_000_000);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn invio_in_streaming_con_avanzamento_e_annullo() {
        let dir = std::env::temp_dir().join(format!("spin_mc_{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let f = dir.join("a.mp3");
        std::fs::write(&f, vec![7u8; 100_000]).unwrap();
        let cancel = Arc::new(AtomicBool::new(false));
        let seen = Arc::new(std::sync::atomic::AtomicU64::new(0));
        let s2 = seen.clone();
        let mut b = Body {
            head: std::io::Cursor::new(b"HEAD".to_vec()),
            file: std::fs::File::open(&f).unwrap(),
            tail: std::io::Cursor::new(b"TAIL".to_vec()),
            sent: 0,
            total: 100_000,
            cancel: cancel.clone(),
            on_progress: Box::new(move |s, _| s2.store(s, Ordering::Relaxed)),
            last: std::time::Instant::now(),
        };
        let mut out = Vec::new();
        b.read_to_end(&mut out).unwrap();
        assert_eq!(out.len(), 4 + 100_000 + 4);
        assert!(out.starts_with(b"HEAD") && out.ends_with(b"TAIL"));
        assert_eq!(seen.load(Ordering::Relaxed), 100_000);
        cancel.store(true, Ordering::Relaxed);
        assert!(b.read(&mut [0u8; 8]).is_err());
        let _ = std::fs::remove_dir_all(&dir);
    }
}
