//! Copertine dal web (iTunes Search, poi Deezer) per i brani senza copertina incorporata. Parte solo su richiesta dell'utente: a ogni
//! ricerca si inviano ai due servizi soltanto artista e titolo del brano. Le immagini si tengono in `covers/` nella cartella dei dati
//! di SpinLab (i file audio non si toccano).

use std::path::{Path, PathBuf};

pub fn dir(data: &Path) -> PathBuf {
    data.join("covers")
}

/// File della copertina in cache per un brano: nome dall'hash SHA-256 del percorso.
pub fn cache_file(data: &Path, track: &str) -> PathBuf {
    use sha2::{Digest, Sha256};
    let h = Sha256::digest(track.as_bytes());
    let name: String = h.iter().take(10).map(|b| format!("{b:02x}")).collect();
    dir(data).join(format!("{name}.jpg"))
}

fn enc(s: &str) -> String {
    let mut o = String::new();
    for b in s.bytes() {
        if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) {
            o.push(b as char);
        } else {
            o.push_str(&format!("%{b:02X}"));
        }
    }
    o
}

/// scarica un URL (curl, come per i modelli) e ne restituisce i byte
fn get(url: &str) -> Option<Vec<u8>> {
    let curl = if cfg!(windows) { "curl.exe" } else { "curl" };
    let mut c = std::process::Command::new(curl);
    c.args(["-L", "--fail", "-s", "--max-time", "15", "-A", "SpinLab", url]);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        c.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    let out = c.output().ok()?;
    (out.status.success() && !out.stdout.is_empty()).then_some(out.stdout)
}

fn norm(s: &str) -> String {
    s.to_lowercase().chars().filter(|c| c.is_alphanumeric()).collect()
}

/// true se il risultato (artista, titolo) corrisponde abbastanza a quello cercato
fn matches(want_artist: &str, want_title: &str, got_artist: &str, got_title: &str) -> bool {
    let (wa, wt, ga, gt) = (norm(want_artist), norm(want_title), norm(got_artist), norm(got_title));
    let title_ok = wt.is_empty() || gt.contains(&wt) || wt.contains(&gt);
    let artist_ok = wa.is_empty() || ga.contains(&wa) || wa.contains(&ga);
    title_ok && artist_ok
}

fn itunes(artist: &str, title: &str) -> Option<String> {
    let term = format!("{artist} {title}");
    let body = get(&format!("https://itunes.apple.com/search?media=music&entity=song&limit=8&term={}", enc(term.trim())))?;
    let v: serde_json::Value = serde_json::from_slice(&body).ok()?;
    for r in v["results"].as_array()? {
        let (ga, gt) = (r["artistName"].as_str().unwrap_or(""), r["trackName"].as_str().unwrap_or(""));
        if let Some(u) = r["artworkUrl100"].as_str() {
            if matches(artist, title, ga, gt) {
                return Some(u.replace("100x100bb", "600x600bb"));
            }
        }
    }
    None
}

fn deezer(artist: &str, title: &str) -> Option<String> {
    let q = if artist.is_empty() { title.to_string() } else { format!("artist:\"{artist}\" track:\"{title}\"") };
    let body = get(&format!("https://api.deezer.com/search?limit=8&q={}", enc(&q)))?;
    let v: serde_json::Value = serde_json::from_slice(&body).ok()?;
    for r in v["data"].as_array()? {
        let (ga, gt) = (r["artist"]["name"].as_str().unwrap_or(""), r["title"].as_str().unwrap_or(""));
        let al = &r["album"];
        if matches(artist, title, ga, gt) {
            if let Some(u) = al["cover_xl"].as_str().or_else(|| al["cover_big"].as_str()) {
                return Some(u.to_string());
            }
        }
    }
    None
}

/// ultima risorsa: la foto dell'artista
fn deezer_artist(artist: &str) -> Option<String> {
    if artist.trim().is_empty() {
        return None;
    }
    let body = get(&format!("https://api.deezer.com/search/artist?limit=3&q={}", enc(artist)))?;
    let v: serde_json::Value = serde_json::from_slice(&body).ok()?;
    v["data"].as_array()?.iter().find(|r| norm(r["name"].as_str().unwrap_or("")) == norm(artist)).and_then(|r| r["picture_xl"].as_str().or_else(|| r["picture_big"].as_str())).map(str::to_string)
}

/// una copertina candidata: miniatura e immagine grande da scaricare, con la descrizione del risultato
pub struct Cand {
    pub thumb: String,
    pub full: String,
    pub label: String,
}

/// Fino a una decina di candidate da iTunes e Deezer (senza il filtro severo di `fetch`: sceglie l'utente).
pub fn candidates(artist: &str, title: &str) -> Vec<Cand> {
    let mut out: Vec<Cand> = vec![];
    let mut push = |c: Cand| {
        if !out.iter().any(|o| o.full == c.full) {
            out.push(c);
        }
    };
    let term = format!("{artist} {title}");
    if let Some(v) = get(&format!("https://itunes.apple.com/search?media=music&entity=song&limit=8&term={}", enc(term.trim()))).and_then(|b| serde_json::from_slice::<serde_json::Value>(&b).ok()) {
        for r in v["results"].as_array().into_iter().flatten() {
            if let Some(u) = r["artworkUrl100"].as_str() {
                let label = format!("{} - {}", r["artistName"].as_str().unwrap_or(""), r["collectionName"].as_str().unwrap_or(""));
                push(Cand { thumb: u.replace("100x100bb", "200x200bb"), full: u.replace("100x100bb", "600x600bb"), label });
            }
        }
    }
    let q = if artist.is_empty() { title.to_string() } else { format!("artist:\"{artist}\" track:\"{title}\"") };
    if let Some(v) = get(&format!("https://api.deezer.com/search?limit=8&q={}", enc(&q))).and_then(|b| serde_json::from_slice::<serde_json::Value>(&b).ok()) {
        for r in v["data"].as_array().into_iter().flatten() {
            let al = &r["album"];
            if let (Some(t), Some(f)) = (al["cover_medium"].as_str(), al["cover_xl"].as_str().or_else(|| al["cover_big"].as_str())) {
                let label = format!("{} - {}", r["artist"]["name"].as_str().unwrap_or(""), al["title"].as_str().unwrap_or(""));
                push(Cand { thumb: t.to_string(), full: f.to_string(), label });
            }
        }
    }
    if let Some(u) = deezer_artist(artist) {
        push(Cand { thumb: u.replace("1000x1000", "250x250"), full: u, label: format!("{artist} (foto dell'artista)") });
    }
    out.truncate(12);
    out
}

/// solo gli indirizzi delle immagini dei due servizi si possono scaricare (l'indirizzo arriva dall'interfaccia)
pub fn allowed(url: &str) -> bool {
    let Some(rest) = url.strip_prefix("https://") else { return false };
    let host = rest.split('/').next().unwrap_or("");
    host.ends_with(".mzstatic.com") || host.ends_with(".dzcdn.net") || host == "api.deezer.com" || host.ends_with(".deezer.com")
}

/// Scarica `url` (immagine) e la salva come copertina in `dest` (JPEG, 600 px al massimo).
pub fn save_url(dest: &Path, url: &str) -> Result<(), String> {
    if !allowed(url) {
        return Err("indirizzo non consentito".into());
    }
    let bytes = get(url).ok_or("download non riuscito")?;
    let img = image::load_from_memory(&bytes).map_err(|e| e.to_string())?;
    let img = image::DynamicImage::ImageRgb8(img.thumbnail(600, 600).to_rgb8());
    if let Some(d) = dest.parent() {
        std::fs::create_dir_all(d).map_err(|e| e.to_string())?;
    }
    img.save_with_format(dest, image::ImageFormat::Jpeg).map_err(|e| e.to_string())
}

/// Miniatura (data URL) di un indirizzo consentito.
pub fn thumb_data_url(url: &str) -> Option<String> {
    use base64::Engine as _;
    if !allowed(url) {
        return None;
    }
    let bytes = get(url)?;
    image::load_from_memory(&bytes).ok()?;
    Some(format!("data:image/jpeg;base64,{}", base64::engine::general_purpose::STANDARD.encode(bytes)))
}

/// Cerca e salva la copertina di un brano in `dest` (JPEG, al massimo 600 px). Ok(true) se trovata, Ok(false) se nessun servizio ce l'ha.
pub fn fetch(dest: &Path, artist: &str, title: &str) -> Result<bool, String> {
    let (artist, title) = (artist.trim(), title.trim());
    if artist.is_empty() && title.is_empty() {
        return Ok(false);
    }
    // una fonte alla volta, nell'ordine, e ci si ferma alla prima che da' un'immagine valida (meno richieste ai servizi)
    let sources: [&dyn Fn() -> Option<String>; 3] = [&|| itunes(artist, title), &|| deezer(artist, title), &|| deezer_artist(artist)];
    for src in sources {
        let Some(url) = src() else { continue };
        let Some(bytes) = get(&url) else { continue };
        let Ok(img) = image::load_from_memory(&bytes) else { continue };
        let img = image::DynamicImage::ImageRgb8(img.thumbnail(600, 600).to_rgb8());
        if let Some(d) = dest.parent() {
            std::fs::create_dir_all(d).map_err(|e| e.to_string())?;
        }
        img.save_with_format(dest, image::ImageFormat::Jpeg).map_err(|e| e.to_string())?;
        return Ok(true);
    }
    Ok(false)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn match_is_lenient_but_not_blind() {
        assert!(matches("Duran Duran", "Rio", "Duran Duran", "Rio - 2009 Remaster"));
        assert!(matches("Eurythmics", "Love Is a Stranger", "Eurythmics, Annie Lennox", "Love Is a Stranger (Remastered)"));
        assert!(!matches("Duran Duran", "Rio", "Other Band", "Rio"));
        assert!(!matches("Duran Duran", "Rio", "Duran Duran", "Hungry Like the Wolf"));
    }

    #[test]
    fn encodes_url_parts() {
        assert_eq!(enc("a b&c"), "a%20b%26c");
        assert!(allowed("https://is1-ssl.mzstatic.com/image/x/600x600bb.jpg"));
        assert!(allowed("https://cdn-images.dzcdn.net/images/cover/x/1000x1000.jpg"));
        assert!(!allowed("http://is1-ssl.mzstatic.com/x.jpg"));
        assert!(!allowed("https://evil.example.com/mzstatic.com"));
        assert!(!allowed("https://mzstatic.com.evil.com/x.jpg"));
    }
}
