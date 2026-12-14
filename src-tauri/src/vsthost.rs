//! Strumenti VST3: caricamento di uno strumento che suona nel mixer, comandato da note MIDI (voce 16 della to-do).
//! Un solo strumento alla volta per ora. Il plugin sta in un `Arc<Mutex<Plugin>>`: lo usa il thread audio (un blocco alla volta)
//! e, piu' avanti, la finestra del plugin; se la finestra tiene il lucchetto il blocco salta (silenzio) invece di fermare l'audio.

use std::sync::{Arc, Mutex};
use vst3_host::audio::AudioBuffers;
use vst3_host::plugin::Plugin;

/// Blocco massimo che si chiede al plugin; i blocchi del thread audio piu' lunghi si spezzano.
pub const MAX_BLOCK: usize = 4096;

pub type SharedPlugin = Arc<Mutex<Plugin>>;

/// Lo strumento nel mixer: il plugin, il suo volume e il livello per il vu-meter.
pub struct InstSlot {
    pub plugin: Option<SharedPlugin>,
    pub name: String,
    pub vol: f32,
    pub level: f32,
    pub error: String,
    /// tempo e posizione del brano guida passati al plugin (arpeggiatori, LFO a tempo, delay sincronizzati)
    pub sync: bool,
    bufs: Option<AudioBuffers>,
    fails: u32,
    // stato del trasporto passato al plugin
    tp_samples: i64,
    tp_bar: f64,
    tp_last_ph: f64,
    tp_bpm: f64,
    tp_playing: bool,
}

impl Default for InstSlot {
    fn default() -> Self {
        InstSlot { plugin: None, name: String::new(), vol: 0.8, level: 0.0, error: String::new(), sync: true, bufs: None, fails: 0, tp_samples: 0, tp_bar: 0.0, tp_last_ph: 0.0, tp_bpm: 0.0, tp_playing: false }
    }
}

impl InstSlot {
    /// Mette uno strumento gia' caricato e partito (`start_processing`) al posto del precedente, che si restituisce
    /// perche' lo chiuda chi chiama fuori dal lucchetto del mixer (chiudere un plugin puo' richiedere tempo).
    pub fn set(&mut self, name: String, p: SharedPlugin, sr: f64) -> Option<SharedPlugin> {
        self.bufs = Some(AudioBuffers::new(2, 2, MAX_BLOCK, sr));
        self.name = name;
        self.error.clear();
        self.fails = 0;
        self.tp_playing = true; // il plugin puo' essere uno gia' usato: al primo blocco si rimanda lo stato del trasporto
        self.tp_bpm = 0.0;
        self.plugin.replace(p)
    }

    pub fn take(&mut self) -> Option<SharedPlugin> {
        self.name.clear();
        self.level = 0.0;
        self.bufs = None;
        self.plugin.take()
    }

    /// Somma l'uscita dello strumento (stereo interlacciato) in `out`.
    /// `reference` = (bpm, posizione nella battuta 0..4 in battiti, a fine blocco) del brano guida, se c'e'.
    pub fn render(&mut self, out: &mut [f32], sr: f64, reference: Option<(f64, f64)>) {
        let (Some(p), Some(b)) = (self.plugin.as_ref(), self.bufs.as_mut()) else { return };
        let Ok(mut g) = p.try_lock() else { return };
        let frames = out.len() / 2;
        // trasporto: il plugin vede il tempo e la posizione musicale del brano guida, cosi' un arpeggiatore parte sul battito e
        // segue i cambi di tempo. La posizione cresce senza fine (battute intere + posizione nella battuta), come in un programma musicale.
        let want = if self.sync { reference } else { None };
        match want {
            Some((bpm, ph_end)) if bpm > 20.0 => {
                let ph = ph_end - frames as f64 / sr.max(1.0) * bpm / 60.0; // il riferimento e' preso a fine blocco: si torna all'inizio
                let ph = ph.rem_euclid(4.0);
                if ph < self.tp_last_ph - 2.0 {
                    self.tp_bar += 4.0;
                }
                self.tp_last_ph = ph;
                if (bpm - self.tp_bpm).abs() > 0.005 {
                    self.tp_bpm = bpm;
                    let _ = g.set_tempo(bpm);
                }
                if !self.tp_playing {
                    self.tp_playing = true;
                    let _ = g.set_playing(true);
                }
                let _ = g.set_transport_position(vst3_host::plugin::TransportPosition { samples: self.tp_samples, quarter_notes: self.tp_bar + ph });
            }
            _ => {
                if self.tp_playing {
                    self.tp_playing = false;
                    let _ = g.set_playing(false);
                }
            }
        }
        self.tp_samples += frames as i64;
        let (mut done, mut peak, mut failed) = (0usize, 0f32, false);
        while done < frames {
            let n = (frames - done).min(MAX_BLOCK);
            for c in b.inputs.iter_mut().chain(b.outputs.iter_mut()) {
                c.resize(n, 0.0);
                c.fill(0.0);
            }
            b.block_size = n;
            if g.process_audio(b).is_err() {
                failed = true;
                break;
            }
            for i in 0..n {
                let (l, r) = (b.outputs[0][i] * self.vol, b.outputs[1.min(b.outputs.len() - 1)][i] * self.vol);
                out[(done + i) * 2] += l;
                out[(done + i) * 2 + 1] += r;
                peak = peak.max(l.abs()).max(r.abs());
            }
            done += n;
        }
        let fall = 0.5f32.powf(frames as f32 / 48000.0 / 0.08);
        self.level = (self.level * fall).max(peak);
        if failed {
            self.fails += 1;
            if self.fails == 200 {
                self.error = "lo strumento non risponde piu'".into();
            }
        } else {
            self.fails = 0;
        }
    }
}


/// Uno strumento trovato nella scansione.
#[derive(serde::Serialize, serde::Deserialize, Clone, Debug)]
pub struct InstInfo {
    pub name: String,
    pub vendor: String,
    pub category: String,
    pub path: String,
    pub uid: String,
}

/// Cartelle dove di base stanno i plugin VST3 (piu' quelle che aggiunge l'utente).
pub fn scan_roots(extra: &[String]) -> Vec<std::path::PathBuf> {
    let mut v = vst3_host::discovery::scan_standard_paths();
    for e in extra.iter().filter(|e| !e.trim().is_empty()) {
        let p = std::path::PathBuf::from(e.trim());
        if !v.contains(&p) {
            v.push(p);
        }
    }
    v
}

/// Dato letto da un plugin (o il motivo per cui non c'e').
#[derive(serde::Serialize, serde::Deserialize, Clone, Debug)]
struct CacheEntry {
    stamp: u64,
    info: Option<InstInfo>,
}

fn stamp_of(p: &std::path::Path) -> u64 {
    p.metadata().and_then(|m| m.modified()).ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map_or(0, |d| d.as_secs())
}

/// Lavoro del processo figlio `spinlab --vst-probe <plugin> <file>`: carica il plugin, scrive i suoi dati nel file ed esce.
/// Cosi' un plugin che si pianta o che occupa tanta memoria non tocca SpinLab, e la memoria torna libera a ogni plugin.
pub fn probe_main() -> bool {
    let a: Vec<String> = std::env::args().collect();
    if a.len() != 4 || a[1] != "--vst-probe" {
        return false;
    }
    if let Ok(i) = vst3_host::discovery::get_plugin_info(std::path::Path::new(&a[2])) {
        if let Ok(j) = serde_json::to_string(&i) {
            let _ = std::fs::write(&a[3], j);
        }
    }
    std::process::exit(0); // senza scaricare con calma le librerie del plugin: alcune si lamentano
}

fn probe_child(path: &std::path::Path, tmp: &std::path::Path) -> Option<InstInfo> {
    use std::process::{Command, Stdio};
    let _ = std::fs::remove_file(tmp);
    let mut c = Command::new(std::env::current_exe().ok()?);
    c.arg("--vst-probe").arg(path).arg(tmp).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        c.creation_flags(0x0800_0000); // senza finestra
    }
    let mut ch = c.spawn().ok()?;
    let t0 = std::time::Instant::now();
    loop {
        match ch.try_wait() {
            Ok(Some(_)) => break,
            Ok(None) if t0.elapsed().as_secs() > 45 => {
                let _ = ch.kill();
                let _ = ch.wait();
                return None;
            }
            Ok(None) => std::thread::sleep(std::time::Duration::from_millis(30)),
            Err(_) => return None,
        }
    }
    let i: vst3_host::plugin::PluginInfo = serde_json::from_slice(&std::fs::read(tmp).ok()?).ok()?;
    let _ = std::fs::remove_file(tmp);
    if !(i.category.to_ascii_lowercase().contains("instrument") && i.has_midi_input) {
        return None;
    }
    Some(InstInfo { name: i.name, vendor: i.vendor, category: i.category, path: i.path.to_string_lossy().into_owned(), uid: i.uid })
}

/// Cerca gli strumenti (non gli effetti) nelle cartelle. I plugin gia' letti e non cambiati si prendono dalla memoria (`cache`);
/// gli altri si leggono in processi figli, quattro alla volta. `progress(fatti, totali, nome)`.
pub fn scan(extra: &[String], cache: &std::path::Path, progress: &(dyn Fn(usize, usize, &str) + Sync)) -> Vec<InstInfo> {
    use std::collections::HashMap;
    use std::sync::atomic::{AtomicUsize, Ordering};
    let paths = vst3_host::discovery::scan_directories(&scan_roots(extra)).unwrap_or_default();
    let mut memo: HashMap<String, CacheEntry> = std::fs::read(cache).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
    let todo: Vec<_> = paths.iter().filter(|p| memo.get(&p.to_string_lossy().into_owned()).map_or(true, |e| e.stamp != stamp_of(p))).cloned().collect();
    let total = todo.len();
    let (next, done) = (AtomicUsize::new(0), AtomicUsize::new(0));
    let found: Mutex<Vec<(String, CacheEntry)>> = Mutex::new(Vec::new());
    std::thread::scope(|sc| {
        for w in 0..4 {
            let (todo, next, done, found) = (&todo, &next, &done, &found);
            sc.spawn(move || loop {
                let k = next.fetch_add(1, Ordering::Relaxed);
                let Some(p) = todo.get(k) else { break };
                let tmp = std::env::temp_dir().join(format!("spinlab_vst_{}_{w}.json", std::process::id()));
                let info = probe_child(p, &tmp);
                let name = info.as_ref().map(|i| i.name.clone()).unwrap_or_else(|| p.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default());
                found.lock().unwrap().push((p.to_string_lossy().into_owned(), CacheEntry { stamp: stamp_of(p), info }));
                progress(done.fetch_add(1, Ordering::Relaxed) + 1, total, &name);
            });
        }
    });
    for (k, e) in found.into_inner().unwrap() {
        memo.insert(k, e);
    }
    // il ricordo tiene solo i plugin che ci sono ancora
    let now: std::collections::HashSet<String> = paths.iter().map(|p| p.to_string_lossy().into_owned()).collect();
    memo.retain(|k, _| now.contains(k));
    if let Ok(j) = serde_json::to_vec(&memo) {
        let _ = std::fs::write(cache, j);
    }
    let mut out: Vec<InstInfo> = memo.into_values().filter_map(|e| e.info).collect();
    out.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    out
}

/// L'elenco degli strumenti gia' letti nell'ultima ricerca, senza rifarla (si legge solo la memoria su disco).
pub fn cached(cache: &std::path::Path) -> Vec<InstInfo> {
    let memo: std::collections::HashMap<String, CacheEntry> = std::fs::read(cache).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
    let mut out: Vec<InstInfo> = memo.into_values().filter_map(|e| e.info).collect();
    out.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    out
}

/// Carica uno strumento e lo fa partire con la frequenza di campionamento del mixer.
pub fn load(path: &str, sr: f64) -> Result<(String, SharedPlugin), String> {
    let mut host = vst3_host::Vst3Host::builder().sample_rate(sr).block_size(MAX_BLOCK).with_process_isolation(false).build().map_err(|e| e.to_string())?;
    let mut p = host.load_plugin(path).map_err(|e| format!("non si carica: {e}"))?;
    p.start_processing().map_err(|e| format!("non parte: {e}"))?;
    let name = p.info().name.clone();
    Ok((name, Arc::new(Mutex::new(p))))
}


/// Comandi per il thread dello strumento.
enum Cmd {
    Open(std::sync::mpsc::Sender<Result<(), String>>),
    Close,
    Quit,
}


/// Il thread di uno strumento: carica il plugin e ne tiene la finestra. Il VST3 vuole che l'interfaccia grafica stia sul thread che ha
/// caricato il plugin, e su Windows quel thread deve smistare i messaggi della finestra; l'audio invece lo elabora il thread audio del mixer.
pub struct InstHandle {
    tx: std::sync::mpsc::Sender<Cmd>,
    open: Arc<std::sync::atomic::AtomicBool>,
    pub path: String,
}

impl InstHandle {
    /// Carica il plugin su un thread nuovo. Ritorna nome, plugin condiviso (per il mixer) e la maniglia per la finestra.
    pub fn spawn(path: String, sr: f64) -> Result<(String, SharedPlugin, InstHandle), String> {
        use std::sync::atomic::{AtomicBool, Ordering};
        let open = Arc::new(AtomicBool::new(false));
        let o2 = open.clone();
        let path0 = path.clone();
        let (tx, rx) = std::sync::mpsc::channel::<Cmd>();
        let (ready_tx, ready_rx) = std::sync::mpsc::channel::<Result<(String, SharedPlugin), String>>();
        std::thread::Builder::new()
            .name("vst-instrument".into())
            .stack_size(32 * 1024 * 1024) // l'editor e alcuni plugin usano molto stack
            .spawn(move || {
                init_gui_thread();
                let (name, plugin) = match load(&path, sr) {
                    Ok(x) => x,
                    Err(e) => {
                        let _ = ready_tx.send(Err(e));
                        return;
                    }
                };
                let _ = ready_tx.send(Ok((name, plugin.clone())));
                let mut win: Option<vst3_host::window::PluginWindow> = None;
                'run: loop {
                    pump_messages();
                    loop {
                        match rx.try_recv() {
                            Ok(Cmd::Open(reply)) => {
                                if win.as_ref().map_or(false, |w| w.is_open()) {
                                    let _ = reply.send(Ok(()));
                                    continue;
                                }
                                let mut w = vst3_host::window::PluginWindow::new(plugin.clone());
                                match w.open() {
                                    Ok(()) => {
                                        win = Some(w);
                                        o2.store(true, Ordering::Relaxed);
                                        let _ = reply.send(Ok(()));
                                    }
                                    Err(e) => {
                                        let _ = reply.send(Err(e.to_string()));
                                    }
                                }
                            }
                            Ok(Cmd::Close) => {
                                win = None;
                                o2.store(false, Ordering::Relaxed);
                            }
                            Ok(Cmd::Quit) | Err(std::sync::mpsc::TryRecvError::Disconnected) => break 'run,
                            Err(std::sync::mpsc::TryRecvError::Empty) => break,
                        }
                    }
                    if let Some(w) = win.as_ref() {
                        let _ = w.service_platform_events();
                        if !w.is_open() || w.closed_by_user() {
                            win = None;
                            o2.store(false, Ordering::Relaxed);
                        }
                    }
                    std::thread::sleep(std::time::Duration::from_millis(8));
                }
                drop(win);
                o2.store(false, Ordering::Relaxed);
                // il plugin si ferma ma non si distrugge: alcuni vanno in crash nel distruttore (Massive X). Resta in memoria fino alla chiusura di SpinLab.
                if let Ok(mut g) = plugin.lock() {
                    let _ = g.stop_processing();
                }
                std::mem::forget(plugin);
            })
            .map_err(|e| e.to_string())?;
        let (name, plugin) = ready_rx.recv_timeout(std::time::Duration::from_secs(60)).map_err(|_| "il plugin non si carica (troppo lento)".to_string())??;
        Ok((name, plugin, InstHandle { tx, open, path: path0 }))
    }

    /// Una copia della maniglia per usarla fuori dal lucchetto dello stato (l'apertura puo' durare secondi).
    pub fn clone_sender(&self) -> InstHandle {
        InstHandle { tx: self.tx.clone(), open: self.open.clone(), path: self.path.clone() }
    }

    pub fn is_open(&self) -> bool {
        self.open.load(std::sync::atomic::Ordering::Relaxed)
    }

    /// Apre la finestra del plugin e aspetta l'esito.
    pub fn open_window(&self) -> Result<(), String> {
        let (r_tx, r_rx) = std::sync::mpsc::channel();
        self.tx.send(Cmd::Open(r_tx)).map_err(|_| "lo strumento non c'e' piu'".to_string())?;
        r_rx.recv_timeout(std::time::Duration::from_secs(30)).map_err(|_| "il plugin non apre la finestra".to_string())?
    }

    pub fn close_window(&self) {
        let _ = self.tx.send(Cmd::Close);
    }

    /// Chiude finestra e plugin (il plugin si scarica sul suo thread).
    pub fn quit(&self) {
        let _ = self.tx.send(Cmd::Quit);
    }
}

/// Da quale porta MIDI e su quale canale le note vanno allo strumento (impostato dall'utente nella vista SYNTH).
pub struct Route {
    /// "" = nessuna, "*" = tutte le porte, altrimenti il nome della porta
    pub port: String,
    /// 0 = tutti i canali, 1..=16
    pub channel: u8,
}
pub static ROUTE: parking_lot::Mutex<Route> = parking_lot::Mutex::new(Route { port: String::new(), channel: 0 });

/// Manda al plugin un messaggio MIDI arrivato da `port`, se la porta e il canale sono quelli scelti e uno strumento e' caricato.
/// Ritorna true per le note: cosi' una tastiera usata per suonare lo strumento non fa partire anche i pad della batteria.
pub fn route_midi(m: &Arc<parking_lot::Mutex<crate::engine::Mixer>>, port: &str, msg: &[u8]) -> bool {
    use vst3_host::midi::{MidiChannel, MidiEvent};
    {
        let r = ROUTE.lock();
        if r.port.is_empty() || (r.port != "*" && r.port != port) {
            return false;
        }
        if r.channel != 0 && (msg[0] & 0x0F) + 1 != r.channel {
            return false;
        }
    }
    let Some(channel) = MidiChannel::from_index(msg[0] & 0x0F) else { return false };
    let (d1, d2) = (msg[1], msg.get(2).copied().unwrap_or(0));
    let (ev, is_note) = match msg[0] & 0xF0 {
        0x90 if d2 > 0 => (MidiEvent::NoteOn { channel, note: d1, velocity: d2 }, true),
        0x90 | 0x80 => (MidiEvent::NoteOff { channel, note: d1, velocity: d2 }, true),
        0xB0 => (MidiEvent::ControlChange { channel, controller: d1, value: d2 }, false),
        0xE0 => (MidiEvent::PitchBend { channel, value: (d1 as u16) | ((d2 as u16) << 7) }, false),
        0xA0 => (MidiEvent::PolyAftertouch { channel, note: d1, pressure: d2 }, false),
        0xD0 => (MidiEvent::ChannelAftertouch { channel, pressure: d1 }, false),
        _ => return false,
    };
    let Some(p) = m.lock().inst.plugin.clone() else { return false };
    if let Ok(mut g) = p.lock() {
        let _ = g.send_midi_event(ev);
    }
    is_note
}

/// I plugin con interfaccia grafica si aspettano COM e OLE inizializzati sul thread (come in un programma di musica vero).
#[cfg(windows)]
pub fn init_gui_thread() {
    unsafe {
        use windows_sys::Win32::System::Com::{CoInitializeEx, COINIT_APARTMENTTHREADED};
        let _ = CoInitializeEx(std::ptr::null(), COINIT_APARTMENTTHREADED as _);
        let _ = windows_sys::Win32::System::Ole::OleInitialize(std::ptr::null());
    }
}
#[cfg(not(windows))]
pub fn init_gui_thread() {}

/// Protezione contro le finestre che mandano in crash SpinLab: prima di aprire una finestra si scrive il plugin in un file,
/// a finestra aperta il file si toglie. Se al riavvio il file c'e' ancora, quella finestra ha fatto cadere l'app e il plugin
/// va nell'elenco di quelli la cui finestra non si apre piu' (il suono funziona lo stesso, con la tastiera sul video).
pub fn guard_start(dir: &std::path::Path, plugin: &str) {
    let _ = std::fs::write(dir.join("vst_editor_pending.txt"), plugin);
}
pub fn guard_ok(dir: &std::path::Path) {
    let _ = std::fs::remove_file(dir.join("vst_editor_pending.txt"));
}
pub fn bad_editors(dir: &std::path::Path) -> Vec<String> {
    std::fs::read(dir.join("vst_bad_editors.json")).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
}
/// Toglie un plugin dall'elenco di quelli la cui finestra non si apre, per riprovare.
pub fn allow_editor(dir: &std::path::Path, plugin: &str) {
    let v: Vec<String> = bad_editors(dir).into_iter().filter(|p| p != plugin).collect();
    let _ = std::fs::write(dir.join("vst_bad_editors.json"), serde_json::to_vec(&v).unwrap_or_default());
}
/// All'avvio: se c'e' una finestra rimasta a meta', e' quella che ha fatto cadere l'app. Ritorna il plugin colpevole.
pub fn guard_recover(dir: &std::path::Path) -> Option<String> {
    let p = std::fs::read_to_string(dir.join("vst_editor_pending.txt")).ok()?;
    let p = p.trim().to_string();
    guard_ok(dir);
    if p.is_empty() {
        return None;
    }
    let mut v = bad_editors(dir);
    if !v.contains(&p) {
        v.push(p.clone());
        let _ = std::fs::write(dir.join("vst_bad_editors.json"), serde_json::to_vec(&v).unwrap_or_default());
    }
    Some(p)
}

/// Smista i messaggi di Windows del thread (ridisegno, mouse, tastiera del plugin).
#[cfg(windows)]
fn pump_messages() {
    unsafe {
        use windows_sys::Win32::UI::WindowsAndMessaging::{DispatchMessageW, PeekMessageW, TranslateMessage, MSG, PM_REMOVE};
        let mut m: MSG = std::mem::zeroed();
        while PeekMessageW(&mut m, std::ptr::null_mut(), 0, 0, PM_REMOVE) != 0 {
            TranslateMessage(&m);
            DispatchMessageW(&m);
        }
    }
}
#[cfg(not(windows))]
fn pump_messages() {}

#[cfg(test)]
mod tests {
    use vst3_host::audio::AudioBuffers;
    use vst3_host::midi::MidiChannel;

    /// Prova a mano: `SPINLAB_VST=1 cargo test --lib vst_prova -- --nocapture`. Elenca gli strumenti installati.
    #[test]
    fn vst_prova_elenco() {
        if std::env::var("SPINLAB_VST").is_err() {
            return;
        }
        let paths = vst3_host::discovery::scan_directories(&vst3_host::discovery::scan_standard_paths()).unwrap_or_default();
        println!("{} plugin trovati", paths.len());
        for p in paths.iter() {
            match vst3_host::discovery::get_plugin_info(p) {
                Ok(i) => println!("{:<40} cat={:<28} midi_in={} gui={} out={}", i.name, i.category, i.has_midi_input, i.has_gui, i.audio_outputs),
                Err(e) => println!("{} -> ERRORE {e}", p.display()),
            }
        }
    }

    /// Apre la finestra del plugin: `SPINLAB_VST_LOAD=<percorso> cargo test --lib vst_finestra -- --nocapture`
    #[test]
    fn vst_finestra() {
        let Ok(path) = std::env::var("SPINLAB_VST_LOAD") else { return };
        let (_n, _p, h) = super::InstHandle::spawn(path, 48000.0).unwrap();
        println!("caricato nel thread dello strumento");
        if std::env::var("SPINLAB_NO_OPEN").is_ok() {
            h.quit();
            std::thread::sleep(std::time::Duration::from_millis(500));
            return;
        }
        let r = h.open_window();
        println!("apertura: {r:?}");
        r.unwrap();
        std::thread::sleep(std::time::Duration::from_secs(3));
        println!("dopo 3 s aperta = {}", h.is_open());
        h.close_window();
        std::thread::sleep(std::time::Duration::from_millis(300));
        println!("chiusa = {}", !h.is_open());
        h.quit();
    }

    /// Finestra aperta direttamente da un thread con molto stack: `SPINLAB_VST_LOAD=<percorso> cargo test --lib vst_finestra_diretta -- --nocapture`
    #[test]
    fn vst_finestra_diretta() {
        let Ok(path) = std::env::var("SPINLAB_VST_LOAD") else { return };
        let t = std::thread::Builder::new().stack_size(64 << 20).spawn(move || {
            super::init_gui_thread();
            let (_n, p) = super::load(&path, 48000.0).unwrap();
            println!("caricato");
            let mut w = vst3_host::window::PluginWindow::new(p.clone());
            let r = w.open();
            println!("open = {r:?}");
            for _ in 0..100 {
                super::pump_messages();
                let _ = w.service_platform_events();
                std::thread::sleep(std::time::Duration::from_millis(20));
            }
            println!("aperta = {}", w.is_open());
            w.close();
            println!("chiusa");
        }).unwrap();
        t.join().unwrap();
    }

    /// MIDI dalla porta scelta: `SPINLAB_VST_LOAD=<percorso> cargo test --lib vst_midi_instradato -- --nocapture`
    #[test]
    fn vst_midi_instradato() {
        let Ok(path) = std::env::var("SPINLAB_VST_LOAD") else { return };
        let m = std::sync::Arc::new(parking_lot::Mutex::new(crate::engine::Mixer::new(48000)));
        let (_h, p) = {
            let (n, p) = super::load(&path, 48000.0).unwrap();
            m.lock().inst.set(n, p.clone(), 48000.0);
            ((), p)
        };
        let _ = p;
        let mut out = vec![0f32; 2 * 512];
        // nessuna porta scelta: la nota non va allo strumento e non e' consumata
        *super::ROUTE.lock() = super::Route { port: String::new(), channel: 0 };
        assert!(!super::route_midi(&m, "Tastiera", &[0x90, 60, 100]));
        for _ in 0..40 { m.lock().render(&mut out); }
        assert!(out.iter().all(|v| v.abs() < 1e-3));
        // porta sbagliata e canale sbagliato: niente
        *super::ROUTE.lock() = super::Route { port: "Altra".into(), channel: 0 };
        assert!(!super::route_midi(&m, "Tastiera", &[0x90, 60, 100]));
        *super::ROUTE.lock() = super::Route { port: "Tastiera".into(), channel: 3 };
        assert!(!super::route_midi(&m, "Tastiera", &[0x90, 60, 100]), "canale 1 con filtro sul 3");
        // porta e canale giusti: la nota suona e viene consumata (non va ai pad)
        assert!(super::route_midi(&m, "Tastiera", &[0x92, 60, 100]));
        let mut peak = 0f32;
        for _ in 0..60 { m.lock().render(&mut out); peak = out.iter().fold(peak, |a, v| a.max(v.abs())); }
        println!("picco = {peak}");
        assert!(peak > 0.001);
        assert!(super::route_midi(&m, "Tastiera", &[0x82, 60, 0]));
        *super::ROUTE.lock() = super::Route { port: String::new(), channel: 0 };
        let _ = m.lock().inst.take();
    }

    /// Il plugin riceve tempo e posizione del brano guida: `SPINLAB_VST_LOAD=<percorso> cargo test --lib vst_trasporto -- --nocapture`
    #[test]
    fn vst_trasporto() {
        let Ok(path) = std::env::var("SPINLAB_VST_LOAD") else { return };
        let (n, p) = super::load(&path, 48000.0).unwrap();
        let mut slot = super::InstSlot::default();
        slot.set(n, p.clone(), 48000.0);
        let (bpm, frames) = (128.0f64, 480usize);
        let mut out = vec![0f32; frames * 2];
        let step = frames as f64 / 48000.0 * bpm / 60.0;
        let mut ph = 1.0f64;
        let mut last_q = -1.0f64;
        let mut wraps = 0;
        for k in 0..2000 {
            ph = (ph + step).rem_euclid(4.0);
            slot.render(&mut out, 48000.0, Some((bpm, ph)));
            let q = p.lock().unwrap().transport_position().unwrap().quarter_notes;
            if k > 0 {
                assert!(q > last_q, "la posizione deve crescere sempre (blocco {k}: {last_q} -> {q})");
                assert!((q - last_q - step).abs() < 0.01, "passo di {} battiti invece di {step}", q - last_q);
                if (ph - step) < 0.0 { wraps += 1; }
            }
            last_q = q;
        }
        println!("battiti totali = {last_q:.2}, battute girate = {wraps}");
        assert!(wraps >= 4);
        // senza brano guida o con SYNC spento il trasporto non avanza piu' e il plugin e' fermo
        slot.sync = false;
        slot.render(&mut out, 48000.0, Some((bpm, 1.0)));
        slot.take();
    }

    /// Finestra aperta mentre il thread audio suona e riceve note: `SPINLAB_VST_LOAD=<percorso> cargo test --lib vst_finestra_con_audio -- --exact --nocapture`
    #[test]
    fn vst_finestra_con_audio() {
        use std::sync::atomic::{AtomicBool, Ordering};
        let Ok(path) = std::env::var("SPINLAB_VST_LOAD") else { return };
        let m = std::sync::Arc::new(parking_lot::Mutex::new(crate::engine::Mixer::new(48000)));
        let (n, p, h) = super::InstHandle::spawn(path, 48000.0).unwrap();
        m.lock().inst.set(n, p.clone(), 48000.0);
        let stop = std::sync::Arc::new(AtomicBool::new(false));
        let (m2, s2) = (m.clone(), stop.clone());
        let audio = std::thread::spawn(move || {
            let mut out = vec![0f32; 2 * 256];
            while !s2.load(Ordering::Relaxed) {
                m2.lock().render(&mut out);
                std::thread::sleep(std::time::Duration::from_micros(4000));
            }
        });
        for k in 0..30u8 {
            let _ = p.lock().unwrap().send_midi_note(48 + k % 12, 100, vst3_host::midi::MidiChannel::Ch1);
            std::thread::sleep(std::time::Duration::from_millis(30));
        }
        let r = h.open_window();
        println!("apertura con audio: {r:?}");
        for k in 0..100u8 {
            let _ = p.lock().unwrap().send_midi_note(40 + k % 24, 100, vst3_host::midi::MidiChannel::Ch1);
            std::thread::sleep(std::time::Duration::from_millis(40));
        }
        println!("finestra ancora aperta = {}", h.is_open());
        h.close_window();
        std::thread::sleep(std::time::Duration::from_millis(500));
        stop.store(true, Ordering::Relaxed);
        let _ = audio.join();
        let _ = m.lock().inst.take();
        h.quit();
        std::thread::sleep(std::time::Duration::from_millis(300));
        println!("fine");
    }

    /// Carica, apre la finestra, scarica e ricarica lo stesso plugin: `SPINLAB_VST_LOAD=<percorso> cargo test --lib vst_ricarica -- --exact --nocapture`
    #[test]
    fn vst_ricarica() {
        let Ok(path) = std::env::var("SPINLAB_VST_LOAD") else { return };
        for giro in 1..=3 {
            let (_n, _p, h) = super::InstHandle::spawn(path.clone(), 48000.0).unwrap();
            let r = h.open_window();
            println!("giro {giro}: apertura {r:?}");
            std::thread::sleep(std::time::Duration::from_secs(1));
            h.quit();
            std::thread::sleep(std::time::Duration::from_millis(500));
        }
        println!("fine");
    }

    /// Lo strumento nel mixer vero: `SPINLAB_VST_LOAD=<percorso> cargo test --lib vst_nel_mixer -- --nocapture`
    #[test]
    fn vst_nel_mixer() {
        let Ok(path) = std::env::var("SPINLAB_VST_LOAD") else { return };
        let mut m = crate::engine::Mixer::new(48000);
        let (name, p) = super::load(&path, 48000.0).unwrap();
        m.inst.set(name, p.clone(), 48000.0);
        let mut out = vec![0f32; 2 * 1000]; // blocco di 1000 frame: non e' multiplo del blocco massimo
        m.render(&mut out);
        assert!(out.iter().all(|v| v.abs() < 1e-3), "senza note deve tacere");
        p.lock().unwrap().send_midi_note(60, 100, vst3_host::midi::MidiChannel::Ch1).unwrap();
        let mut peak = 0f32;
        for _ in 0..100 {
            m.render(&mut out);
            peak = out.iter().fold(peak, |a, v| a.max(v.abs()));
        }
        println!("picco master = {peak}, livello strumento = {}", m.inst.level);
        assert!(peak > 0.001, "lo strumento non arriva al master");
        let _ = m.inst.take();
    }

    /// `SPINLAB_VST_LOAD="C:\...\x.vst3" cargo test --lib vst_prova_suono -- --nocapture`
    #[test]
    fn vst_prova_suono() {
        let Ok(path) = std::env::var("SPINLAB_VST_LOAD") else { return };
        let mut host = vst3_host::Vst3Host::builder().sample_rate(48000.0).block_size(512).build().unwrap();
        let mut p = host.load_plugin(&path).unwrap();
        println!("caricato: {:?}", p.info());
        p.start_processing().unwrap();
        let ch = p.audio_bus_layout().map(|l| format!("{l:?}")).unwrap_or_default();
        println!("bus: {ch}");
        let mut b = AudioBuffers::new(2, 2, 512, 48000.0);
        p.send_midi_note(60, 100, MidiChannel::Ch1).unwrap();
        let mut peak = 0f32;
        for blk in 0..200 {
            b.clear();
            p.process_audio(&mut b).unwrap();
            for c in b.outputs.iter() {
                for v in c.iter() {
                    peak = peak.max(v.abs());
                }
            }
            if blk == 20 {
                p.send_midi_note_off(60, MidiChannel::Ch1).unwrap();
            }
        }
        println!("picco = {peak}");
        assert!(peak > 0.0001, "nessun suono");
    }
}
