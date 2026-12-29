//! Display dei jog del Pioneer DDJ-FLX10: waveform, hot cue, copertina, tempo e battiti del brano sul deck.
//!
//! Il protocollo e' stato ricavato da catture USB di un altro programma DJ (vedi tools/usbcap): un SysEx MIDI con un "battito" ogni
//! 200 ms accende i display, poi pacchetti HID da 128 byte (senza numero di report) portano lo stato di ogni deck a 60 Hz e, quando
//! cambia il brano, i blocchi di caricamento. Il modulo resta fermo finche' non trova il controller.

use crate::engine::{Mixer, NUM_DECKS};
use crate::library::Library;
use parking_lot::Mutex;
use std::collections::VecDeque;
use std::sync::Arc;
use std::time::{Duration, Instant};

const VID: u16 = 0x2B73;
const PID: u16 = 0x0041;
const HDR: [u8; 9] = [0xF0, 0x00, 0x40, 0x05, 0x00, 0x00, 0x04, 0x01, 0x00];

type Pkt = [u8; 128];

fn sysex(tail: &[u8]) -> Vec<u8> {
    let mut v = HDR.to_vec();
    v.extend_from_slice(tail);
    v.push(0xF7);
    v
}

/// tempo nel formato del controller: minuti, secondi, millesimi (10 bit, little endian)
fn tm(ms: i64) -> [u8; 4] {
    let ms = ms.max(0);
    [((ms / 60000).min(255)) as u8, (ms / 1000 % 60) as u8, ((ms % 1000) & 255) as u8, ((ms % 1000) >> 8) as u8]
}

/// spezza un blocco di dati in pacchetti: [deck, tipo, indice u16, totale u16, 122 byte]
fn blocks(deck: u8, typ: u8, data: &[u8]) -> Vec<Pkt> {
    let n = data.len().div_ceil(122).max(1);
    (1..=n)
        .map(|i| {
            let mut p = [0u8; 128];
            p[0] = deck;
            p[1] = typ;
            p[2] = (i & 255) as u8;
            p[3] = (i >> 8) as u8;
            p[4] = (n & 255) as u8;
            p[5] = (n >> 8) as u8;
            let a = (i - 1) * 122;
            let b = (a + 122).min(data.len());
            if a < data.len() {
                p[6..6 + (b - a)].copy_from_slice(&data[a..b]);
            }
            p
        })
        .collect()
}

/// Stato di un deck a riposo (modello registrato): byte 2 = stato (0 vuoto, 2 pausa, 4 play), 11..14 = posizione, cue a 31..33 e 55..57.
const STATUS_HEX: &str = "1021020a3c81000280b40e000000000315000000007e700000000080000000000000000000000000000000002000000000000000000304140c0000";

/// stato dei deck vuoti, come lo manda l'altro programma all'avvio (nessun tempo, nessun BPM)
const EMPTY_HEX: [&str; 4] = [
    "1021000a3401000200000e0000000000000000000078402800000080000000000000000000000000000000000000000000800000000000000000031e000d0000",
    "202100083401000100000d0000000000000000000078301900000080000000000000000000000000000000000000000000000000000000000000031e000d0000",
    "302100083401000200000e0000000000000000000078402800000080000000000000000000000000000000000000000000800000000000000000031e000d0000",
    "402100083401000100000e0000000000000000000078301900000080000000000000000000000000000000000000000000000000000000000000031e000d0000",
];

fn status_packet(deck: u8, state: u8, pos_ms: i64, cue_ms: i64, dur_ms: i64) -> Pkt {
    let mut p = [0u8; 128];
    let hex = if state == 0 { EMPTY_HEX[(((deck >> 4) as usize).max(1) - 1).min(3)] } else { STATUS_HEX };
    for (i, b) in (0..hex.len()).step_by(2).enumerate() {
        p[i] = u8::from_str_radix(&hex[b..b + 2], 16).unwrap_or(0);
    }
    p[0] = deck;
    if state == 0 {
        return p;
    }
    p[15..19].copy_from_slice(&tm(dur_ms)); // durata del brano (il tempo residuo lo calcola il controller)
    p[2] = state;
    p[11..15].copy_from_slice(&tm(pos_ms));
    let c = (cue_ms as i32).to_le_bytes();
    p[31..34].copy_from_slice(&c[..3]);
    p[55..58].copy_from_slice(&c[..3]);
    p
}

/// indici colore dei pad (palette del controller): per ora una sequenza fissa per slot, da tarare
const CUE_COLORS: [u8; 8] = [0x2a, 0x25, 0x01, 0x20, 0x15, 0x34, 0x0b, 0x39];

fn jpeg(img: &image::RgbImage) -> Vec<u8> {
    let mut out = Vec::new();
    let enc = image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, 85);
    let _ = img.write_with_encoder(enc);
    out
}

fn cover_images(dir: &std::path::Path, path: &str) -> (Vec<u8>, Vec<u8>) {
    let img = crate::art_bytes(dir, path)
        .and_then(|b| image::load_from_memory(&b).ok())
        .map(|i| i.to_rgb8())
        .unwrap_or_else(|| {
            // senza copertina: il logo di SpinLab con la scritta
            image::load_from_memory(include_bytes!("../assets/flx_logo.png")).map(|i| i.to_rgb8()).unwrap_or_else(|_| image::RgbImage::new(240, 240))
        });
    let (w, h) = img.dimensions();
    let s = w.min(h);
    let sq = image::imageops::crop_imm(&img, (w - s) / 2, (h - s) / 2, s, s).to_image();
    let big = image::imageops::resize(&sq, 240, 240, image::imageops::FilterType::Triangle);
    let small = image::imageops::resize(&sq, 80, 80, image::imageops::FilterType::Triangle);
    let (jb, js) = (jpeg(&big), jpeg(&small));
    let mut c240 = (jb.len() as u32).to_le_bytes()[..3].to_vec();
    c240.extend_from_slice(&jb);
    let mut c80 = (js.len() as u16).to_le_bytes().to_vec();
    c80.extend_from_slice(&js);
    (c240, c80)
}

/// campioni a 3 bande dal campionamento della forma d'onda di SpinLab: `n` campioni (a coppie uguali, come fa il controller)
fn wave_samples(w: &crate::analysis::Wave, n: usize, per_sec: f64, scale: f32) -> Vec<u8> {
    let len = w.lo.len().min(w.mid.len()).min(w.hi.len());
    let mut out = Vec::with_capacity(n * 3);
    if len == 0 || w.rate == 0 {
        return vec![0; n * 3];
    }
    let at = |v: &Vec<u8>, i: usize| v[i.min(len - 1)] as f32 / 255.0 * scale;
    for k in 0..n {
        let t = |kk: usize| (kk / 2) as f64 / (per_sec / 2.0);
        let i1 = (t(k) * w.rate as f64) as usize;
        let i0 = (t(k + 1) * w.rate as f64) as usize;
        out.push(at(&w.lo, i0).min(255.0) as u8);
        out.push(at(&w.mid, i1).min(255.0) as u8);
        out.push(at(&w.hi, i1).min(255.0) as u8);
    }
    out
}

struct Loaded {
    key: String,
}

/// tutti i pacchetti di caricamento di un brano
fn load_packets(deck: u8, lib: &Library, dir: &std::path::Path, path: &str, duration: f64, beats: &[f64], downbeat: usize, cues: &[(u8, f64)]) -> VecDeque<Pkt> {
    let dur_ms = (duration * 1000.0) as i64;
    let recs = lib.cues_get(path);
    // 0x39: etichetta + nome e colore di ogni hot cue (32 byte a voce)
    let mut names = vec![0u8; 366];
    names[1..8].copy_from_slice(b"HOTCUES");
    let mut list = cues.to_vec();
    list.sort_by(|a, b| a.1.partial_cmp(&b.1).unwrap_or(std::cmp::Ordering::Equal));
    for (k, (slot, _)) in list.iter().enumerate().take(8) {
        let o = (k + 1) * 32;
        if o + 32 > names.len() {
            break;
        }
        names[o] = CUE_COLORS[*slot as usize % 8];
        let nm = recs.iter().find(|c| c.slot == *slot).map(|c| c.name.clone()).filter(|n| !n.is_empty()).unwrap_or_else(|| format!("Cue {}", slot + 1));
        let b = nm.as_bytes();
        let l = b.len().min(30);
        names[o + 1..o + 1 + l].copy_from_slice(&b[..l]);
    }
    // 0x30: hot cue [01, colore, tempo]
    let mut cue_blk = tm(dur_ms).to_vec();
    for (slot, t) in &list {
        cue_blk.extend_from_slice(&[1, CUE_COLORS[*slot as usize % 8]]);
        cue_blk.extend_from_slice(&tm((*t * 1000.0) as i64));
    }
    // 0x2d: durata e nessun punto di sezione (per ora)
    let mut sec_blk = tm(dur_ms).to_vec();
    sec_blk.extend_from_slice(&[0, 0, 0, 0]);
    // 0x2f: battiti [conteggio u16, 3, (ms u24, numero 1..4)*]
    let mut grid = (beats.len() as u16).to_le_bytes().to_vec();
    grid.push(3);
    for (i, b) in beats.iter().enumerate() {
        let ms = ((*b * 1000.0) as i64).clamp(0, 0xFF_FFFF) as u32;
        grid.extend_from_slice(&ms.to_le_bytes()[..3]);
        grid.push(((i + 4 - downbeat % 4) % 4) as u8 + 1);
    }
    // forme d'onda
    let analysis = lib.analysis_get(path);
    let (detail, overview) = match &analysis {
        Some(a) => {
            let n = ((duration * 150.0) as usize).max(2);
            let mut d = (n as u32).to_le_bytes()[..3].to_vec();
            d.extend_from_slice(&wave_samples(&a.wave, n, 150.0, 250.0));
            let m = 1197usize;
            let mut o = vec![0x80, 0, 0, 1, 0, 0, 1];
            o.extend_from_slice(&wave_samples(&a.wave, m, m as f64 / duration.max(1.0), 55.0));
            (d, o)
        }
        None => (vec![0, 0, 0], vec![0x80, 0, 0, 1, 0, 0, 1]),
    };
    let (c240, c80) = cover_images(dir, path);
    let mut q = VecDeque::new();
    q.extend(blocks(deck, 0x39, &names));
    q.extend(blocks(deck, 0x2d, &sec_blk));
    q.extend(blocks(deck, 0x30, &cue_blk));
    q.extend(blocks(deck, 0x2f, &grid));
    q.extend(blocks(deck, 0x33, &c240));
    q.extend(blocks(deck, 0x2b, &c80));
    for _ in 0..2 {
        q.extend(blocks(deck, 0x37, &overview));
    }
    for _ in 0..2 {
        q.extend(blocks(deck, 0x38, &detail));
    }
    q
}

/// brano vuoto: solo la copertina di SpinLab
fn empty_packets(deck: u8, dir: &std::path::Path) -> VecDeque<Pkt> {
    let (c240, c80) = cover_images(dir, "");
    let mut q = VecDeque::new();
    q.extend(blocks(deck, 0x33, &c240));
    q.extend(blocks(deck, 0x2b, &c80));
    q
}

struct Link {
    hid: hidapi::HidDevice,
}

fn open_hid() -> Option<Link> {
    let api = hidapi::HidApi::new().ok()?;
    let info = api.device_list().find(|d| d.vendor_id() == VID && d.product_id() == PID && (d.interface_number() == 5 || d.usage_page() == 0xFF00 + 0xA0))?;
    let hid = api.open_path(info.path()).ok()?;
    Some(Link { hid })
}

fn midi_ready() -> bool {
    let cur = crate::midi::out_current();
    if cur.contains("FLX10") {
        return true;
    }
    if !cur.is_empty() {
        return false; // l'utente usa un'altra uscita MIDI per i LED
    }
    match crate::midi::out_ports().into_iter().find(|n| n.contains("DDJ-FLX10")) {
        Some(n) => crate::midi::out_select(&n).is_ok(),
        None => false,
    }
}

pub fn start(mixer: Arc<Mutex<Mixer>>, lib: Arc<Library>, dir: std::path::PathBuf) {
    // in prova: si attiva solo con SPINLAB_FLXDISP=1 (il controller passa al comando dei LED dal computer)
    if std::env::var("SPINLAB_FLXDISP").is_err() {
        return;
    }
    std::thread::spawn(move || {
        loop {
            // controller assente: riprova fra un po'
            let Some(link) = open_hid() else {
                std::thread::sleep(Duration::from_secs(3));
                continue;
            };
            if !midi_ready() {
                std::thread::sleep(Duration::from_secs(3));
                continue;
            }
            eprintln!("[flxdisp] controller trovato: parte l'accensione");
            if let Err(e) = run(&link, &mixer, &lib, &dir) {
                eprintln!("[flxdisp] {e}");
            }
            std::thread::sleep(Duration::from_secs(2));
        }
    });
}

fn write(link: &Link, p: &Pkt) -> Result<(), String> {
    let mut b = [0u8; 129];
    b[1..].copy_from_slice(p);
    link.hid.write(&b).map(|_| ()).map_err(|e| e.to_string())
}

fn run(link: &Link, mixer: &Arc<Mutex<Mixer>>, lib: &Arc<Library>, dir: &std::path::Path) -> Result<(), String> {
    // accensione: i messaggi MIDI registrati all'avvio dell'altro programma (SysEx, LED, impostazioni), con gli stessi tempi
    let hb = sysex(&[0x50, 0x00]);
    let t0 = Instant::now();
    // prova: SPINLAB_FLXSKIP="97,98,..." salta i messaggi dell'avvio con quel primo byte (esadecimale), per capire quali servono
    let skip: Vec<u8> = std::env::var("SPINLAB_FLXSKIP").map(|v| v.split(',').filter_map(|x| u8::from_str_radix(x.trim(), 16).ok()).collect()).unwrap_or_default();
    for (ms, m) in crate::flxdisp_init::INIT {
        if skip.contains(&m[0]) {
            continue;
        }
        let at = Duration::from_millis(*ms as u64);
        if t0.elapsed() < at {
            std::thread::sleep(at - t0.elapsed());
        }
        if !crate::midi::send_long(m) {
            return Err("uscita MIDI chiusa o cambiata".into());
        }
    }

    let mut loaded: Vec<Option<Loaded>> = (0..NUM_DECKS).map(|_| None).collect();
    let mut queue: Vec<VecDeque<Pkt>> = (0..NUM_DECKS).map(|_| VecDeque::new()).collect();
    for (i, q) in queue.iter_mut().enumerate() {
        *q = empty_packets(((i + 1) * 0x10) as u8, dir);
    }
    let (mut last_hb, mut next) = (Instant::now(), Instant::now());
    loop {
        // lettura dei deck: un colpo di lock
        let snap: Vec<_> = {
            let m = mixer.lock();
            m.decks
                .iter()
                .map(|d| {
                    let t = d.track.as_ref();
                    (
                        t.map(|t| (t.path.clone(), t.duration(), t.beats.clone(), t.downbeat)),
                        d.playing,
                        d.pos_sec(),
                        d.cue_point,
                        d.hot_cues,
                    )
                })
                .collect()
        };
        for (i, (trk, playing, pos, cue, hot)) in snap.iter().enumerate() {
            let id = ((i + 1) * 0x10) as u8;
            let cues: Vec<(u8, f64)> = hot.iter().enumerate().filter_map(|(s, t)| t.map(|t| (s as u8, t))).collect();
            let key = trk.as_ref().map(|(p, ..)| format!("{p}|{}", cues.iter().map(|(s, t)| format!("{s}:{:.3}", t)).collect::<Vec<_>>().join(","))).unwrap_or_default();
            let cur = loaded[i].as_ref().map(|l| l.key.as_str()).unwrap_or("");
            if key != cur {
                queue[i].clear();
                match trk {
                    Some((p, dur, beats, db)) => queue[i] = load_packets(id, lib, dir, p, *dur, beats, *db, &cues),
                    None => queue[i] = empty_packets(id, dir),
                }
                loaded[i] = Some(Loaded { key });
            }
            let state = if trk.is_none() { 0 } else if *playing { 4 } else { 2 };
            let dur_ms = trk.as_ref().map(|(_, d, ..)| (*d * 1000.0) as i64).unwrap_or(0);
            write(link, &status_packet(id, state, (*pos * 1000.0) as i64, (*cue * 1000.0) as i64, dur_ms))?;
            for _ in 0..6 {
                if let Some(p) = queue[i].pop_front() {
                    write(link, &p)?;
                }
            }
        }
        if last_hb.elapsed() >= Duration::from_millis(200) {
            if !crate::midi::send_long(&hb) {
                return Err("uscita MIDI chiusa o cambiata".into());
            }
            last_hb = Instant::now();
        }
        next += Duration::from_micros(16_667);
        let now = Instant::now();
        if next > now {
            std::thread::sleep(next - now);
        } else {
            next = now;
        }
    }
}

/// Alla chiusura di SpinLab spegne tutti i LED del DDJ-FLX10 (tasti, pad, frecce di pagina): il controller li tiene accesi finche' qualcuno non li spegne
pub fn shutdown() {
    if !crate::midi::out_current().contains("FLX10") {
        return;
    }
    for ch in 0..16u8 {
        for note in 0..128u8 {
            crate::midi::send_long(&[0x90 | ch, note, 0]);
        }
    }
}
