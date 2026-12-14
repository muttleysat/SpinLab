//! Diretta: manda l'uscita master a un server RTMP o RTMPS (Mixcloud Live, YouTube, Twitch, Facebook o un server qualsiasi) con FFmpeg.
//!
//! Come la registrazione, il thread audio non aspetta mai: copia i blocchi del master su un canale (`Tap`) e un thread a parte li passa a
//! FFmpeg, che li codifica in AAC e li invia insieme a un video fisso (un'immagine o uno sfondo scuro: Twitch e YouTube vogliono un video).
//! Se la connessione cade FFmpeg termina: il thread lo rilancia da solo, fino a 30 volte, scartando l'audio nel frattempo.

use crate::recorder::Tap;
use serde::{Deserialize, Serialize};
use std::io::{Read, Write};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::mpsc::{sync_channel, Receiver, RecvTimeoutError};
use std::sync::Arc;
use std::time::{Duration, Instant};

/// Impostazioni di una diretta (arrivano dall'interfaccia).
#[derive(Clone, Debug, Deserialize)]
pub struct Config {
    /// indirizzo del server (rtmp:// o rtmps://), con o senza la chiave in fondo
    pub url: String,
    /// chiave della diretta (si accoda all'indirizzo); vuota se e' gia' nell'indirizzo
    #[serde(default)]
    pub key: String,
    /// kbps dell'audio AAC (128, 192, 256, 320)
    #[serde(default = "d_audio")]
    pub audio_kbps: u32,
    /// "image" (immagine fissa o sfondo scuro) oppure "none" (solo audio)
    #[serde(default = "d_video")]
    pub video: String,
    /// immagine fissa da mostrare (vuota: sfondo scuro)
    #[serde(default)]
    pub image: String,
    #[serde(default = "d_vkbps")]
    pub video_kbps: u32,
}

fn d_audio() -> u32 { 192 }
fn d_video() -> String { "image".into() }
fn d_vkbps() -> u32 { 600 }

impl Config {
    /// indirizzo completo con la chiave
    pub fn full_url(&self) -> String {
        let u = self.url.trim();
        let k = self.key.trim();
        if k.is_empty() { u.to_string() } else { format!("{}/{}", u.trim_end_matches('/'), k) }
    }
}

/// L'indirizzo senza la chiave (per i messaggi: la chiave non deve finire nel registro ne' a schermo).
pub fn redacted(cfg: &Config) -> String {
    let mut s = cfg.full_url();
    for k in [cfg.key.trim()] {
        if !k.is_empty() {
            s = s.replace(k, "••••");
        }
    }
    s
}

/// Gli argomenti di FFmpeg: audio PCM float dal pipe, video fisso, uscita FLV sul server.
pub fn build_args(cfg: &Config, sr: u32) -> Vec<String> {
    build_args_with(cfg, sr, "libopenh264")
}

/// Il primo encoder H.264 che il FFmpeg in uso sa fare (quello di Windows ha libopenh264, quello per Mac h264_videotoolbox, uno di sistema di solito libx264).
fn pick_video_encoder() -> &'static str {
    static ENC: std::sync::OnceLock<&'static str> = std::sync::OnceLock::new();
    ENC.get_or_init(|| {
        let mut cmd = Command::new(crate::decode::ffmpeg_path());
        cmd.args(["-hide_banner", "-encoders"]);
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x0800_0000);
        }
        let out = cmd.output().map(|o| String::from_utf8_lossy(&o.stdout).to_string()).unwrap_or_default();
        for e in ["libopenh264", "libx264", "h264_videotoolbox", "h264_mf", "h264_nvenc", "h264_qsv", "h264_amf"] {
            if out.split_whitespace().any(|w| w == e) {
                return e;
            }
        }
        "libopenh264"
    })
}

pub fn build_args_with(cfg: &Config, sr: u32, venc: &str) -> Vec<String> {
    let mut a: Vec<String> = ["-hide_banner", "-loglevel", "warning", "-stats", "-y", "-thread_queue_size", "1024", "-f", "f32le", "-ar"].iter().map(|s| s.to_string()).collect();
    a.push(sr.to_string());
    a.extend(["-ac", "2", "-i", "pipe:0"].map(String::from));
    let video = cfg.video != "none";
    if video {
        if cfg.image.trim().is_empty() {
            a.extend(["-re", "-f", "lavfi", "-i", "color=c=0x0b0910:s=1280x720:r=2"].map(String::from));   // -re: il video corre alla velocita' dell'audio, non piu' veloce
        } else {
            a.extend(["-re", "-loop", "1", "-framerate", "2", "-i"].map(String::from));
            a.push(cfg.image.trim().to_string());
        }
        a.extend(["-map", "0:a", "-map", "1:v"].map(String::from));
        // 1280x720 a 2 fotogrammi al secondo: un'immagine ferma costa quasi niente; un fotogramma chiave ogni 4 (2 s)
        a.extend(["-vf", "scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2:color=0x0b0910,format=yuv420p"].map(String::from));
        a.extend(["-c:v", venc].map(String::from));
        if venc == "libx264" {
            a.extend(["-preset", "veryfast", "-tune", "stillimage"].map(String::from));
        }
        a.push("-b:v".to_string());
        a.push(format!("{}k", cfg.video_kbps.clamp(200, 6000)));
        a.extend(["-g", "4", "-r", "2"].map(String::from));
    } else {
        a.extend(["-map", "0:a", "-vn"].map(String::from));
    }
    a.extend(["-c:a", "aac", "-b:a"].map(String::from));
    a.push(format!("{}k", cfg.audio_kbps.clamp(64, 320)));
    // il video (immagine o sfondo) non finisce mai: senza -shortest, alla fine della diretta FFmpeg continuerebbe a produrre fotogrammi a tutta velocita'
    // (nel file di prova: 68 s di audio e 19 minuti di video). Cosi' l'uscita termina insieme all'audio.
    a.push("-shortest".to_string());
    a.extend(["-f", "flv"].map(String::from));
    a.push(cfg.full_url());
    a
}

/// Come sta andando la diretta, per l'interfaccia.
#[derive(Serialize, Clone, Debug, Default)]
pub struct StreamStatus {
    /// off, connecting, live, reconnecting, error
    pub state: String,
    /// secondi dall'inizio
    pub secs: f64,
    /// kbps inviati (letti da FFmpeg)
    pub kbps: f64,
    /// 1,0 = in tempo reale
    pub speed: f64,
    pub retries: u32,
    /// blocchi audio scartati (rete troppo lenta o FFmpeg fermo)
    pub dropped: u64,
    pub error: String,
}

#[derive(Default)]
struct Shared {
    state: parking_lot::Mutex<String>,
    error: parking_lot::Mutex<String>,
    kbps: AtomicU64,
    speed: AtomicU64,
    retries: AtomicU64,
}

impl Shared {
    fn set(&self, s: &str) {
        *self.state.lock() = s.to_string();
    }
}

/// Lato gestione: tiene il thread che parla con FFmpeg.
pub struct Streamer {
    handle: std::thread::JoinHandle<()>,
    shared: Arc<Shared>,
    stop: Arc<AtomicBool>,
    started: Instant,
    dropped: Arc<AtomicU64>,
}

/// Avvia la diretta. Ritorna il gestore e il `Tap` da dare al mixer.
pub fn start(cfg: Config, sr: u32) -> Result<(Streamer, Tap), String> {
    let u = cfg.url.trim().to_lowercase();
    if !(u.starts_with("rtmp://") || u.starts_with("rtmps://")) {
        return Err("l'indirizzo del server deve cominciare con rtmp:// o rtmps://".into());
    }
    if cfg.video != "none" && !cfg.image.trim().is_empty() && !std::path::Path::new(cfg.image.trim()).is_file() {
        return Err("l'immagine scelta non esiste".into());
    }
    let (tx, rx) = sync_channel::<Vec<f32>>(1024);
    let frames = Arc::new(AtomicU64::new(0));
    let dropped = Arc::new(AtomicU64::new(0));
    let shared = Arc::new(Shared::default());
    shared.set("connecting");
    let stop = Arc::new(AtomicBool::new(false));
    let (sh, st) = (shared.clone(), stop.clone());
    let handle = std::thread::Builder::new().name("diretta".into()).spawn(move || run(cfg, sr, rx, sh, st)).map_err(|e| e.to_string())?;
    Ok((Streamer { handle, shared, stop, started: Instant::now(), dropped: dropped.clone() }, Tap { tx, frames, dropped }))
}

impl Streamer {
    pub fn status(&self) -> StreamStatus {
        let state = self.shared.state.lock().clone();
        let live = state == "live" || state == "reconnecting" || state == "connecting";
        StreamStatus {
            secs: if live { self.started.elapsed().as_secs_f64() } else { 0.0 },
            kbps: f64::from_bits(self.shared.kbps.load(Ordering::Relaxed)),
            speed: f64::from_bits(self.shared.speed.load(Ordering::Relaxed)),
            retries: self.shared.retries.load(Ordering::Relaxed) as u32,
            dropped: self.dropped.load(Ordering::Relaxed),
            error: self.shared.error.lock().clone(),
            state,
        }
    }

    /// Ferma la diretta: il `Tap` deve essere gia' stato tolto dal mixer (cosi' il canale si chiude e FFmpeg riceve la fine).
    pub fn finish(self) -> StreamStatus {
        self.stop.store(true, Ordering::SeqCst);
        let mut s = self.status();
        let _ = self.handle.join();
        s.state = "off".into();
        s
    }

    /// Il thread e' finito da solo (errori di seguito): la diretta non c'e' piu'.
    pub fn is_dead(&self) -> bool {
        self.handle.is_finished()
    }
}

/// «time=00:01:02.50 bitrate= 192.3kbits/s speed=1.00x» -> (secondi, kbps, velocita')
pub fn parse_stats(line: &str) -> Option<(f64, f64, f64)> {
    let t = line.split("time=").nth(1)?.split_whitespace().next()?;
    let mut p = t.split(':');
    let (h, m, s): (f64, f64, f64) = (p.next()?.parse().ok()?, p.next()?.parse().ok()?, p.next()?.parse().ok()?);
    let num = |key: &str| -> f64 {
        line.split(key).nth(1).map(|r| r.trim_start().chars().take_while(|c| c.is_ascii_digit() || *c == '.').collect::<String>()).and_then(|x| x.parse().ok()).unwrap_or(0.0)
    };
    Some((h * 3600.0 + m * 60.0 + s, num("bitrate="), num("speed=")))
}

fn spawn_ffmpeg(cfg: &Config, sr: u32) -> Result<std::process::Child, String> {
    let mut cmd = Command::new(crate::decode::ffmpeg_path());
    cmd.args(build_args_with(cfg, sr, pick_video_encoder())).stdin(Stdio::piped()).stdout(Stdio::null()).stderr(Stdio::piped());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }
    cmd.spawn().map_err(|e| format!("non riesco ad avviare FFmpeg: {e}"))
}

/// Legge i messaggi di FFmpeg: le statistiche aggiornano lo stato, il resto e' l'ultimo errore (senza la chiave).
fn watch_stderr(stderr: std::process::ChildStderr, shared: Arc<Shared>, key: String) {
    let mut r = std::io::BufReader::new(stderr);
    let mut buf = Vec::new();
    // FFmpeg separa le statistiche con \r, il resto con \n
    let mut byte = [0u8; 1];
    loop {
        buf.clear();
        loop {
            match r.read(&mut byte) {
                Ok(1) => {
                    if byte[0] == b'\r' || byte[0] == b'\n' {
                        break;
                    }
                    buf.push(byte[0]);
                }
                _ => return,
            }
        }
        let line = String::from_utf8_lossy(&buf).to_string();
        if line.trim().is_empty() {
            continue;
        }
        if let Some((_, kbps, speed)) = parse_stats(&line) {
            shared.kbps.store(kbps.to_bits(), Ordering::Relaxed);
            shared.speed.store(speed.to_bits(), Ordering::Relaxed);
            shared.set("live");
            shared.error.lock().clear();
        } else {
            let mut l = line.trim().to_string();
            if !key.is_empty() {
                l = l.replace(&key, "••••");
            }
            if l.to_lowercase().contains("error") || l.contains("refused") || l.contains("failed") || l.contains("Invalid") || l.contains("denied") || l.contains("Could not") || l.contains("Unable") {
                *shared.error.lock() = l;
            }
        }
    }
}

fn run(cfg: Config, sr: u32, rx: Receiver<Vec<f32>>, shared: Arc<Shared>, stop: Arc<AtomicBool>) {
    let mut tries = 0u32;
    let key = cfg.key.trim().to_string();
    loop {
        shared.set(if tries == 0 { "connecting" } else { "reconnecting" });
        let mut child = match spawn_ffmpeg(&cfg, sr) {
            Ok(c) => c,
            Err(e) => {
                *shared.error.lock() = e;
                shared.set("error");
                return;
            }
        };
        let stderr = child.stderr.take();
        let reader = stderr.map(|e| {
            let (sh, k) = (shared.clone(), key.clone());
            std::thread::spawn(move || watch_stderr(e, sh, k))
        });
        let mut stdin = child.stdin.take().expect("stdin del pipe");
        let mut ended = false;
        let mut bytes: Vec<u8> = Vec::with_capacity(16384);
        loop {
            match rx.recv_timeout(Duration::from_millis(100)) {
                Ok(block) => {
                    bytes.clear();
                    for v in &block {
                        bytes.extend_from_slice(&v.clamp(-1.0, 1.0).to_le_bytes());
                    }
                    if stdin.write_all(&bytes).is_err() {
                        break;
                    }
                }
                Err(RecvTimeoutError::Timeout) => {
                    if let Ok(Some(_)) = child.try_wait() {
                        break;
                    }
                }
                Err(RecvTimeoutError::Disconnected) => {
                    ended = true;
                    break;
                }
            }
        }
        drop(stdin);
        if ended || stop.load(Ordering::SeqCst) {
            // fine voluta: FFmpeg chiude i file e la connessione; se non basta in 5 secondi si ferma
            let t = Instant::now();
            loop {
                match child.try_wait() {
                    Ok(Some(_)) => break,
                    _ if t.elapsed() > Duration::from_secs(5) => {
                        let _ = child.kill();
                        let _ = child.wait();
                        break;
                    }
                    _ => std::thread::sleep(Duration::from_millis(50)),
                }
            }
            if let Some(r) = reader {
                let _ = r.join();
            }
            shared.set("off");
            return;
        }
        // FFmpeg e' finito da solo (connessione caduta, server che rifiuta...): si riprova
        let _ = child.kill();
        let _ = child.wait();
        if let Some(r) = reader {
            let _ = r.join();
        }
        tries += 1;
        shared.retries.store(tries as u64, Ordering::Relaxed);
        if tries > 30 {
            shared.set("error");
            return;
        }
        shared.set("reconnecting");
        // si aspetta 3 secondi scartando l'audio (non si manda audio vecchio alla ripresa)
        let wait = Instant::now();
        while wait.elapsed() < Duration::from_secs(3) {
            match rx.recv_timeout(Duration::from_millis(100)) {
                Err(RecvTimeoutError::Disconnected) => {
                    shared.set("off");
                    return;
                }
                _ => {}
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn cfg() -> Config {
        Config { url: "rtmp://rtmp.mixcloud.com/broadcast".into(), key: "SEGRETA123".into(), audio_kbps: 192, video: "image".into(), image: String::new(), video_kbps: 600 }
    }

    #[test]
    fn the_key_joins_the_address_and_never_shows() {
        let c = cfg();
        assert_eq!(c.full_url(), "rtmp://rtmp.mixcloud.com/broadcast/SEGRETA123");
        assert!(!redacted(&c).contains("SEGRETA123"));
        let mut c2 = cfg();
        c2.url = "rtmp://x/live/".into();
        assert_eq!(c2.full_url(), "rtmp://x/live/SEGRETA123");
        c2.key.clear();
        assert_eq!(c2.full_url(), "rtmp://x/live/", "senza chiave l'indirizzo resta com'e'");
    }

    #[test]
    fn ffmpeg_arguments_cover_audio_video_and_audio_only() {
        let a = build_args(&cfg(), 48000);
        let j = a.join(" ");
        assert!(j.contains("-f f32le -ar 48000 -ac 2 -i pipe:0"), "{j}");
        assert!(j.contains("color=c=0x0b0910:s=1280x720"), "sfondo scuro senza immagine: {j}");
        assert!(j.contains("-c:v libopenh264") && j.contains("-c:a aac -b:a 192k"), "{j}");
        assert!(j.ends_with("-f flv rtmp://rtmp.mixcloud.com/broadcast/SEGRETA123"), "{j}");
        let mut c = cfg();
        c.image = "C:\\img\\logo.png".into();
        assert!(build_args(&c, 44100).join(" ").contains("-loop 1 -framerate 2 -i C:\\img\\logo.png"));
        c.video = "none".into();
        let j = build_args(&c, 44100).join(" ");
        assert!(j.contains("-vn") && !j.contains("libopenh264"), "solo audio: {j}");
    }

    #[test]
    fn ffmpeg_statistics_are_read() {
        let (t, k, s) = parse_stats("frame=  120 fps=2.0 q=-0.0 size=    768KiB time=00:01:02.50 bitrate= 192.3kbits/s speed=1.00x").unwrap();
        assert!((t - 62.5).abs() < 1e-6 && (k - 192.3).abs() < 1e-6 && (s - 1.0).abs() < 1e-6, "{t} {k} {s}");
        assert!(parse_stats("Connection refused").is_none());
    }

    #[test]
    fn wrong_addresses_are_refused_before_starting() {
        let mut c = cfg();
        c.url = "http://example.com/live".into();
        assert!(start(c, 44100).is_err());
        let mut c = cfg();
        c.image = "C:\\non\\esiste.png".into();
        assert!(start(c, 44100).is_err());
    }

    /// Prova completa con un server RTMP locale (un secondo FFmpeg in ascolto): invia 4 secondi di tono e controlla che il ricevitore abbia
    /// audio e video. Serve FFmpeg nel PATH (come `ffmpeg`) e la porta 19351; si lancia con `cargo test ... -- --ignored live_to_a_local_server`.
    #[test]
    #[ignore]
    fn live_to_a_local_server() {
        let out = std::env::temp_dir().join("spinlab_live_test.flv");
        let _ = std::fs::remove_file(&out);
        let ff = crate::decode::ffmpeg_path();
        let mut rx = Command::new(&ff)
            .args(["-hide_banner", "-loglevel", "warning", "-listen", "1", "-i", "rtmp://127.0.0.1:19351/live/prova", "-c", "copy", "-y", "-f", "flv"])
            .arg(&out)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .expect("ricevitore");
        std::thread::sleep(Duration::from_millis(1500));
        let c = Config { url: "rtmp://127.0.0.1:19351/live".into(), key: "prova".into(), audio_kbps: 128, video: "image".into(), image: String::new(), video_kbps: 400 };
        let (s, tap) = start(c, 44100).unwrap();
        // 4 s di tono a 440 Hz in blocchi da 1024 frame, in tempo reale
        let mut t = 0usize;
        for _ in 0..(44100 * 4 / 1024) {
            let block: Vec<f32> = (0..1024).flat_map(|i| { let v = (2.0 * std::f32::consts::PI * 440.0 * (t + i) as f32 / 44100.0).sin() * 0.4; [v, v] }).collect();
            t += 1024;
            tap.push(&block);
            std::thread::sleep(Duration::from_millis(23));
        }
        let during = s.status();
        drop(tap);
        let fin = s.finish();
        let _ = rx.wait();
        assert!(during.state == "live" || during.state == "connecting", "stato {:?}", during);
        assert_eq!(fin.state, "off");
        let info = Command::new(&ff).args(["-hide_banner", "-i"]).arg(&out).output().unwrap();
        let txt = String::from_utf8_lossy(&info.stderr).to_string();
        assert!(txt.contains("Audio: aac") && txt.contains("Video: h264"), "il ricevitore non ha audio e video:\n{txt}");
    }
}
