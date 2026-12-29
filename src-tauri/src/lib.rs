
mod analysis;
mod beats;
mod audio;
mod covers;
mod cue;
mod camelot;
mod decode;
mod engine;
mod fx;
#[cfg(not(target_os = "android"))]
mod flxdisp;
#[cfg(not(target_os = "android"))]
mod flxdisp_init;
mod gridfit;
mod lame;
mod library;
mod link;
#[cfg(not(target_os = "android"))]
mod midi;
mod mixcloud;
mod neural;
mod phrases;
#[cfg(target_os = "android")]
#[path = "midi_stub.rs"]
mod midi;
mod recorder;
mod seq;
mod preview;
mod stems;
mod stream;
mod tempo;
mod video;
mod vsthost;

use engine::{Mixer, Snapshot, Track, NUM_DECKS, NUM_DRUMS, NUM_PADS};
use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use std::sync::Arc;
use library::{LibTrack, Library, Playlist, TagUpdate};
use preview::{PreviewState, Previewer};
use tauri::{Emitter, Manager, State};

struct App {
    mixer: Arc<Mutex<Mixer>>,
    link: Arc<link::LinkShared>,
    audio: audio::Audio,
    dir: std::path::PathBuf,
}

#[derive(Serialize)]
struct TrackInfo {
    name: String,
    duration: f64,
    bpm: f64,
    key: Option<String>,
    key_name: Option<String>,
    wave: WaveInfo,
    beats: Vec<f64>,
    downbeat: usize,
    fixed: bool,
    /// modalita' della griglia (0 auto, 1 fisso, 2 flessibile) e etichette BPM dove il tempo cambia: (secondi, BPM)
    grid_mode: u8,
    labels: Vec<(f64, f64)>,
    norm_db: f64,
    loudness: f64,
    /// diagnostica del caricamento: tempo totale e di decodifica (ms), analisi gia' in cache o calcolata ora
    ms: u128,
    decode_ms: u128,
    cached: bool,
    /// hot cue salvati del brano (gia' impostati sul deck)
    cues: Vec<library::CueRec>,
}

#[derive(Serialize)]
struct WaveInfo {
    rate: usize,
    lo: Vec<u8>,
    mid: Vec<u8>,
    hi: Vec<u8>,
}

fn file_title(path: &str) -> String {
    std::path::Path::new(path)
        .file_stem()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_else(|| path.to_string())
}

/// avanzamento dell'analisi di un file (0..100) verso l'interfaccia: barra sulla riga del brano
fn emit_progress(app: &tauri::AppHandle, path: &str, pct: u32) {
    let _ = app.emit("analysis-track", (path.to_string(), pct));
}

/// Analisi completa di un brano gia' decodificato, salvata nel database; il 10% iniziale e' la decodifica.
/// numero di caricamenti sui deck in corso: l'analisi in background si ferma finche' non finiscono
static LOADING: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);

/// Numero dell'ultima richiesta di caricamento per deck: se una richiesta lenta finisce dopo una piu' recente, viene scartata.
static LOAD_SEQ: [std::sync::atomic::AtomicU64; NUM_DECKS] = [const { std::sync::atomic::AtomicU64::new(0) }; NUM_DECKS];

struct LoadGuard;
impl LoadGuard {
    fn new() -> Self {
        LOADING.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
        LoadGuard
    }
}
impl Drop for LoadGuard {
    fn drop(&mut self) {
        LOADING.fetch_sub(1, std::sync::atomic::Ordering::SeqCst);
    }
}

/// brani per cui e' in corso l'affinamento dei battiti con la rete neurale
static NEURAL_BUSY: Mutex<Vec<String>> = Mutex::new(Vec::new());

/// Intervallo di tempo in cui si legge il BPM di un brano: quello del suo genere o 60-180 BPM (come in openDJ)
fn tempo_range(lib: &Library, path: &str) -> (f64, f64) {
    tempo::genre_range(&lib.track_genre(path)).unwrap_or_else(tempo::bpm_range)
}

/// Battiti e inizi di battuta con la rete neurale (neural.rs), salvati al posto di quelli del rilevatore DSP. La griglia si adatta
/// come in openDJ; sul deck che sta suonando il brano si aggiorna, salvo se modificata a mano (evento "grid-refined" per l'interfaccia).
fn neural_job(app: &tauri::AppHandle, lib: &Library, path: &str, data: &[f32], sr: u32) -> bool {
    use tauri::Manager;
    while LOADING.load(std::sync::atomic::Ordering::SeqCst) > 0 {
        std::thread::sleep(std::time::Duration::from_millis(100));
    }
    let st = app.state::<App>();
    let Some(n) = neural::refine(&st.dir, data, sr) else { return false };
    let range = tempo_range(lib, path);
    let mode = lib.load_grid(path).map_or(0, |g| g.0);
    let dur = data.len() as f64 / 2.0 / sr.max(1) as f64;
    let bpm = neural::refit(&n.beats, &n.downbeats, range, gridfit::GridMode::from_id(mode).unwrap_or_default()).map_or(0.0, |f| f.grid.main_bpm(dur));
    lib.analysis_put_neural(path, &n.beats, &n.downbeats, bpm);
    let mut m = st.mixer.lock();
    for d in 0..NUM_DECKS {
        if m.decks[d].track.as_ref().is_some_and(|t| t.path == path) {
            m.decks[d].grid_set_source(n.beats.clone(), n.downbeats.clone(), true, bpm, range);
            if let Some(g) = m.decks[d].grid_info() {
                let _ = app.emit("grid-refined", (d, path.to_string(), g.beats, g.labels, g.downbeat, g.bpm));
            }
        }
    }
    true
}

fn spawn_neural(app: tauri::AppHandle, lib: Arc<Library>, path: String, data: Arc<Vec<f32>>, sr: u32) {
    {
        let mut b = NEURAL_BUSY.lock();
        if b.contains(&path) {
            return;
        }
        b.push(path.clone());
    }
    std::thread::spawn(move || {
        stems::background_priority();
        neural_job(&app, &lib, &path, &data, sr);
        NEURAL_BUSY.lock().retain(|p| *p != path);
    });
}

fn run_analysis(app: &tauri::AppHandle, lib: &Library, path: &str, data: &[f32], sr: u32, background: bool) -> analysis::Analysis {
    emit_progress(app, path, 10);
    let mut last = 10u32;
    let a = analysis::analyze_progress(data, sr, &mut |p| {
        // l'analisi in background cede il processore a chi sta caricando un brano sul deck
        while background && LOADING.load(std::sync::atomic::Ordering::SeqCst) > 0 {
            std::thread::sleep(std::time::Duration::from_millis(40));
        }
        let pct = 10 + (p * 89.0) as u32;
        if pct >= last + 2 {
            last = pct;
            emit_progress(app, path, pct);
        }
    });
    lib.analysis_put(path, &a);
    // l'analisi in background (coda, "Analizza") affina subito i battiti; quella sul deck lo fa dopo, a brano gia' caricato
    if background {
        neural_job(app, lib, path, data, sr);
    }
    emit_progress(app, path, 100);
    a
}


/// Una sezione del brano per l'interfaccia (e come si salva quando l'utente la corregge): inizio e fine in secondi, tipo (decide il
/// colore), nome (libero) ed energia 1..10.
#[derive(Serialize, serde::Deserialize, Clone)]
struct PhraseOut {
    start: f64,
    #[serde(default)]
    end: f64,
    kind: String,
    #[serde(default)]
    name: String,
    #[serde(default)]
    energy: u8,
    /// colore scelto a mano (#rrggbb); senza, vale quello del tipo
    #[serde(default, skip_serializing_if = "Option::is_none")]
    color: Option<String>,
}

/// Le sezioni del brano sul deck: quelle corrette dall'utente (salvate nella libreria) o, senza correzioni, quelle dell'analisi
/// (phrases.rs) dalla griglia attuale e dalla forma d'onda. Si richiede dopo il caricamento e a ogni cambio di griglia.
#[derive(Serialize)]
struct PhrasesReply {
    /// true: corrette a mano (l'analisi automatica non le tocca piu')
    user: bool,
    items: Vec<PhraseOut>,
}

#[tauri::command]
async fn phrases_get(app: State<'_, App>, lib: State<'_, Arc<Library>>, deck: usize) -> Result<PhrasesReply, String> {
    let empty = PhrasesReply { user: false, items: vec![] };
    if deck >= NUM_DECKS {
        return Ok(empty);
    }
    let (path, beats, downbeat, duration) = {
        let m = app.mixer.lock();
        let d = &m.decks[deck];
        let Some(t) = d.track.as_ref() else { return Ok(empty) };
        let Some(g) = d.grid_info() else { return Ok(empty) };
        (t.path.clone(), g.beats, g.downbeat, t.duration())
    };
    let l = lib.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        if let Some(mut items) = l.sections_get(&path).and_then(|j| serde_json::from_str::<Vec<PhraseOut>>(&j).ok()) {
            if !items.is_empty() {
                items.sort_by(|a, b| a.start.total_cmp(&b.start));
                let n = items.len();
                for k in 0..n {
                    items[k].end = if k + 1 < n { items[k + 1].start } else { duration };
                    if items[k].name.is_empty() {
                        items[k].name = items[k].kind.clone();
                    }
                }
                return PhrasesReply { user: true, items };
            }
        }
        let Some(c) = l.analysis_get(&path) else { return PhrasesReply { user: false, items: vec![] } };
        let items = phrases::detect(&beats, downbeat, &c.wave, duration)
            .into_iter()
            .map(|p| PhraseOut { start: p.start, end: p.end, kind: p.kind.name().into(), name: p.kind.name().into(), energy: p.energy, color: None })
            .collect();
        PhrasesReply { user: false, items }
    })
    .await
    .map_err(|e| e.to_string())
}

/// Salva le sezioni corrette dall'utente per il brano sul deck (la prima parte da 0; ordinate, almeno mezzo secondo l'una
/// dall'altra). Un elenco vuoto toglie le correzioni e torna all'analisi automatica.
#[tauri::command]
fn phrases_save(app: State<'_, App>, lib: State<'_, Arc<Library>>, deck: usize, items: Vec<PhraseOut>) -> Result<(), String> {
    if deck >= NUM_DECKS {
        return Err("deck non valido".into());
    }
    let path = {
        let m = app.mixer.lock();
        m.decks[deck].track.as_ref().map(|t| t.path.clone()).ok_or("nessun brano sul deck")?
    };
    if items.is_empty() {
        lib.sections_delete(&path);
        return Ok(());
    }
    let mut v: Vec<PhraseOut> = items.into_iter().take(64).collect();
    v.sort_by(|a, b| a.start.total_cmp(&b.start));
    v.dedup_by(|b, a| b.start - a.start < 0.5);
    if let Some(f) = v.first_mut() {
        f.start = 0.0;
    }
    for p in v.iter_mut() {
        p.name = p.name.trim().chars().take(40).collect();
        p.kind = p.kind.chars().take(20).collect();
        // il colore scelto a mano: solo #rrggbb
        p.color = p.color.take().filter(|c| c.len() == 7 && c.starts_with('#') && c[1..].chars().all(|h| h.is_ascii_hexdigit()));
    }
    lib.sections_put(&path, &serde_json::to_string(&v).map_err(|e| e.to_string())?);
    Ok(())
}


/// Un pezzo della forma d'onda degli stem: il segmento (o -1 per tutto il brano), la prima barra e i picchi dei 4 stem
/// (batteria, basso, altro, voce) a `WAVE_RATE` barre al secondo.
#[derive(Serialize)]
struct StemWaveChunk {
    j: i64,
    start: usize,
    data: Vec<Vec<u8>>,
}

#[derive(Serialize)]
struct StemWaveReply {
    rate: usize,
    /// ci sono stem (in separazione o salvati) per questo brano
    available: bool,
    /// tutti i pezzi sono stati consegnati
    complete: bool,
    chunks: Vec<StemWaveChunk>,
}

/// Forma d'onda dei 4 stem del brano sul deck. `known`: i segmenti che l'interfaccia ha gia' (4294967295 = tutto il brano, da stem
/// salvati). Durante la separazione arrivano i segmenti man mano che sono pronti; da stem salvati arriva tutto in una volta.
#[tauri::command]
async fn stems_wave(app: State<'_, App>, hub: State<'_, Arc<stems::Hub>>, deck: usize, known: Vec<usize>) -> Result<StemWaveReply, String> {
    let none = StemWaveReply { rate: stems::WAVE_RATE, available: false, complete: false, chunks: vec![] };
    if deck >= NUM_DECKS {
        return Ok(none);
    }
    let path = match app.mixer.lock().decks[deck].track.as_ref() {
        Some(t) => t.path.clone(),
        None => return Ok(none),
    };
    // separazione in corso (o finita) per questo brano
    if let Some(live) = hub.live[deck].lock().clone() {
        if live.path == path {
            let chunks = live
                .peaks_since(&known)
                .into_iter()
                .map(|(j, start, d)| StemWaveChunk { j: j as i64, start, data: d.into_iter().collect() })
                .collect();
            return Ok(StemWaveReply { rate: stems::WAVE_RATE, available: true, complete: live.complete(), chunks });
        }
    }
    if known.contains(&(u32::MAX as usize)) {
        return Ok(StemWaveReply { rate: stems::WAVE_RATE, available: true, complete: true, chunks: vec![] });
    }
    // stem salvati: i picchi stanno in un piccolo file accanto agli stem; se manca (stem preparati prima di questa funzione) si calcola una
    // volta dagli stem e si salva, senza tenerli in memoria
    let (hubc, dir) = (hub.inner().clone(), app.dir.clone());
    tauri::async_runtime::spawn_blocking(move || -> Result<StemWaveReply, String> {
        let none = StemWaveReply { rate: stems::WAVE_RATE, available: false, complete: false, chunks: vec![] };
        let Some(file) = stems::find_cached(&dir, &path) else { return Ok(none) };
        let pk = match stems::read_wave(&file) {
            Some(pk) => pk,
            None => {
                let mem = { hubc.cached[deck].lock().clone().filter(|(p, _)| *p == path).map(|(_, st)| st) };
                let st = match mem {
                    Some(st) => st,
                    None => Arc::new(stems::load(&file)?),
                };
                let pk = stems::wave_of(&st);
                stems::write_wave(&file, &pk);
                pk
            }
        };
        Ok(StemWaveReply { rate: stems::WAVE_RATE, available: true, complete: true, chunks: vec![StemWaveChunk { j: -1, start: 0, data: pk.into_iter().collect() }] })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn load_track(
    handle: tauri::AppHandle,
    app: State<'_, App>,
    lib: State<'_, Arc<Library>>,
    hub: State<'_, Arc<stems::Hub>>,
    deck: usize,
    path: String,
) -> Result<TrackInfo, String> {
    if deck >= NUM_DECKS {
        return Err("deck non valido".into());
    }
    let _guard = LoadGuard::new();
    let my_seq = LOAD_SEQ[deck].fetch_add(1, std::sync::atomic::Ordering::SeqCst) + 1;
    let t_start = std::time::Instant::now();
    let sr = app.mixer.lock().sr;
    let p = path.clone();
    let l = lib.inner().clone();
    // un brano gia' analizzato (in playlist) ha tutto in cache: resta solo la decodifica. Altrimenti si analizza ora.
    let handle_for_neural = handle.clone();
    let (track, wave, loud, cache_hit, decode_ms, neural) = tauri::async_runtime::spawn_blocking(move || -> Result<(Track, analysis::Wave, (f64, f32), bool, u128, Option<(Vec<f64>, Vec<f64>, f64)>), String> {
        let cached = l.analysis_get(&p);
        let hit = cached.is_some();
        // battiti della rete gia' calcolati: la griglia si adatta a quelli
        let neural = cached.as_ref().filter(|c| c.neural).map(|c| (c.beats.clone(), c.downbeats.clone(), c.bpm));
        if cached.is_none() {
            emit_progress(&handle, &p, 0);
        }
        let t_dec = std::time::Instant::now();
        let data = decode::decode_file(&p, sr)?;
        let decode_ms = t_dec.elapsed().as_millis();
        let a = match cached {
            Some(c) => analysis::Analysis { weights: analysis::beat_weights(&data, sr, &c.beats), bpm_curve: analysis::bpm_curve(&c.beats, c.bpm), beats: c.beats, bpm: c.bpm, downbeat: c.downbeat, key: c.key, wave: c.wave, loudness: c.loudness, peak: c.peak },
            None => run_analysis(&handle, &l, &p, &data, sr, false),
        };
        Ok((
            Track { name: file_title(&p), path: p.clone(), data: Arc::new(data), sr, beats: a.beats, bpm: a.bpm, key: a.key, downbeat: a.downbeat },
            a.wave,
            (a.loudness, a.peak),
            hit,
            decode_ms,
            neural,
        ))
    })
    .await
    .map_err(|e| e.to_string())??;
    if LOAD_SEQ[deck].load(std::sync::atomic::Ordering::SeqCst) != my_seq {
        return Err("superato".into()); // nel frattempo e' stato chiesto un altro brano per questo deck
    }
    let saved = lib.load_grid(&path);
    let cues = lib.cues_get(&path);
    let (key, key_name, name, duration) = (track.key.map(camelot::camelot_code), track.key.map(camelot::key_name), track.name.clone(), track.duration());
    let (t_data, t_sr) = (track.data.clone(), track.sr);
    let neural_done = neural.is_some();
    let range = tempo_range(&lib, &path);
    let (beats, downbeat, bpm, mode, labels, norm_db) = {
        let mut m = app.mixer.lock();
        let d = &mut m.decks[deck];
        d.load(Arc::new(track));
        d.loudness = loud.0;
        d.peak = loud.1;
        if let Some((beats, downbeats, bpm)) = neural {
            d.grid_set_source(beats, downbeats, true, bpm, range);
        }
        // modalita' del brano e griglia modificata a mano: hanno la precedenza sull'analisi automatica
        if let Some((mode, edited)) = saved {
            d.grid_apply_saved(mode, edited.map(|g| beats::BeatGrid::from_text(&g)));
        }
        let g = d.grid_info().unwrap();
        // hot cue salvati per questo brano
        for c in &cues {
            if (c.slot as usize) < 16 {
                d.hot_cues[c.slot as usize] = Some(c.t);
            }
        }
        // volume: allineato a quello del brano che sta suonando su un altro deck
        m.normalize_deck(deck);
        (g.beats, g.downbeat, g.bpm, g.mode, g.labels, m.decks[deck].norm_db)
    };
    // battiti con la rete neurale: in sottofondo, a brano gia' suonabile (se non gia' fatti)
    if !neural_done {
        spawn_neural(handle_for_neural, lib.inner().clone(), path.clone(), t_data, t_sr);
    }
    // stem: la sessione del brano precedente si chiude e, se attivo, parte la separazione del nuovo
    stems_attach(app.mixer.clone(), hub.inner().clone(), app.dir.clone(), deck, path.clone());
    Ok(TrackInfo {
        name,
        duration,
        bpm,
        key,
        key_name,
        wave: WaveInfo { rate: wave.rate, lo: wave.lo, mid: wave.mid, hi: wave.hi },
        beats,
        downbeat,
        fixed: mode == 1,
        grid_mode: mode,
        labels,
        norm_db,
        loudness: loud.0,
        ms: t_start.elapsed().as_millis(),
        decode_ms,
        cached: cache_hit,
        cues,
    })
}

/// Allinea i hot cue salvati con quelli del deck (posizioni dal motore; nome e colore restano legati allo slot) e restituisce l'elenco.
fn cues_merge(app: &App, lib: &Library, deck: usize, change: Option<(usize, Option<String>, Option<String>)>) -> Vec<library::CueRec> {
    let (path, times) = {
        let m = app.mixer.lock();
        let d = &m.decks[deck];
        match d.track.as_ref() {
            Some(t) => (t.path.clone(), d.hot_cues),
            None => return vec![],
        }
    };
    let old = lib.cues_get(&path);
    let mut out: Vec<library::CueRec> = vec![];
    for (slot, t) in times.iter().enumerate() {
        let Some(t) = *t else { continue };
        let prev = old.iter().find(|c| c.slot as usize == slot);
        let (mut name, mut color) = prev.map_or((String::new(), None), |c| (c.name.clone(), c.color.clone()));
        if let Some((s, n, c)) = &change {
            if *s == slot {
                if let Some(n) = n {
                    name = n.trim().chars().take(24).collect();
                }
                if let Some(c) = c {
                    color = Some(c.clone()).filter(|c| c.len() == 7 && c.starts_with('#') && c[1..].chars().all(|h| h.is_ascii_hexdigit()));
                }
            }
        }
        out.push(library::CueRec { slot: slot as u8, t, name, color });
    }
    if out != old {
        lib.cues_put(&path, &out);
    }
    out
}

/// Salva i hot cue attuali del deck (chiamato dall'interfaccia quando cambiano) e restituisce l'elenco con nomi e colori.
#[tauri::command]
fn cues_sync(app: State<'_, App>, lib: State<'_, Arc<Library>>, deck: usize) -> Vec<library::CueRec> {
    if deck >= NUM_DECKS {
        return vec![];
    }
    cues_merge(&app, &lib, deck, None)
}

/// Nome e/o colore di un hot cue (`None` = non cambia; colore vuoto = torna a quello del tema).
#[tauri::command]
fn cue_meta(app: State<'_, App>, lib: State<'_, Arc<Library>>, deck: usize, slot: usize, name: Option<String>, color: Option<String>) -> Vec<library::CueRec> {
    if deck >= NUM_DECKS || slot >= 8 {
        return vec![];
    }
    cues_merge(&app, &lib, deck, Some((slot, name, color)))
}

/// Modifica della griglia di un deck; la correzione viene salvata per quel file.
#[tauri::command]
fn grid_cmd(app: State<'_, App>, lib: State<'_, Arc<Library>>, deck: usize, cmd: String, a: f64) -> Option<engine::GridInfo> {
    if deck >= NUM_DECKS {
        return None;
    }
    let mut m = app.mixer.lock();
    let d = &mut m.decks[deck];
    let path = d.track.as_ref()?.path.clone();
    if !d.grid_cmd(&cmd, a) {
        return None;
    }
    let g = d.grid_info()?;
    // si salvano la modalita' e la griglia modificata a mano; in AUTO senza modifiche non resta niente da ricordare
    match d.grid_edited_text() {
        None if g.mode == 0 => lib.delete_grid(&path),
        edited => lib.save_grid(&path, g.mode, edited.as_deref()),
    }
    Some(g)
}

/// Comandi semplici per deck: (nome, a, b)
#[tauri::command]
fn deck_cmd(app: State<'_, App>, deck: usize, cmd: String, a: f64, b: f64) {
    if deck >= NUM_DECKS {
        return;
    }
    let mut m = app.mixer.lock();
    let d = &mut m.decks[deck];
    match cmd.as_str() {
        "unload" => d.unload(),
        "play" => d.play_toggle(),
        "play_q" => d.play_quantized(),
        "cue_press" => d.cue_press(),
        "cue_release" => d.cue_release(),
        "hotcue" => d.hot_cue_press(a as usize),
        "hotcue_clear" => d.hot_cue_clear(a as usize),
        "seek" => d.set_pos_sec(a),
        "hold" => { d.held = a > 0.5; if !d.held { d.scrub_to(None); } }
        "scrub" => d.scrub_to(Some(a)),
        // muovere il pitch a mano spegne il sync
        // muovere a mano il pitch di un deck che segue spegne il suo sync (la guida invece puo' muoversi: gli altri la seguono)
        "tempo" => {
            d.set_tempo_pct(a);
            if m.is_follower(deck) {
                m.decks[deck].sync = false;
            }
        }
        // rientro graduale del pitch verso 0 (a > 0.5 avvia, altrimenti ferma dove e'): un deck che segue il sync lascia il sync, come
        // quando si muove il pitch a mano
        "tempo_ramp" => {
            if a > 0.5 {
                d.start_tempo_ramp(0.0);
                if m.is_follower(deck) {
                    m.decks[deck].sync = false;
                }
            } else {
                d.cancel_tempo_ramp();
            }
        }
        "range" => d.set_range_pct(a),
        "keylock" => d.keylock = a > 0.5,
        "quantize" => d.quantize = a > 0.5,
        "key_wheel" => d.key_wheel(a as i32),
        "key_semitone" => d.key_shift = (d.key_shift + a as i32).clamp(-12, 12),
        "key_reset" => d.key_shift = 0,
        "volume" => d.volume = a as f32,
        "filter" => d.filter = a.clamp(0.0, 1.0) as f32,
        "trim" => d.trim = a.clamp(0.0, 1.0) as f32,
        // Sound Color FX: 0 filtro, 1 space (riverbero), 2 dub echo, 3 crush, 4 pitch, 5 noise
        "color_kind" => d.cfx_kind = match a as i64 { 1 => fx::FxKind::Reverb, 2 => fx::FxKind::Echo, 3 => fx::FxKind::Crush, 4 => fx::FxKind::Pitch, 5 => fx::FxKind::Noise, _ => fx::FxKind::Filter },
        "beatjump" => d.beatjump(a),
        "roll_on" => d.roll_on(a),
        "roll_off" => d.roll_off(),
        "brake_on" => d.brake_on(a),
        "spin_on" => d.spin_on(a),
        "reverse_on" => d.reverse_on(),
        "motion_off" => d.motion_off(),
        "slip" => d.slip = a > 0.5,
        // Beatgrid: pattern 0..7, altrimenti spento
        "grid" => d.slicer = if a >= 0.0 && (a as usize) < engine::GRID_PATTERNS.len() { Some(a as usize) } else { None },
        "nudge" => d.nudge = a.clamp(-0.5, 0.5),
        "loop_toggle" => d.loop_toggle(),
        "loop_in" => d.loop_in_here(),
        "loop_out" => d.loop_out_here(),
        "loop_size" => d.loop_size(a),
        "loop_halve" => d.loop_step(false),
        "loop_double" => d.loop_step(true),
        "eq" => d.eq_knobs[(a as usize).min(2)] = b as f32,
        "xf_assign" => d.xf_assign = a as u8,
        "pfl" => d.pfl = a > 0.5,
        "sync_off" => d.sync = false,
        "sync" => m.sync(deck),
        _ => {}
    }
}

#[tauri::command]
fn fx_set(app: State<'_, App>, deck: usize, kind: String, on: bool, wet: f32, param: f32, param2: Option<f32>, div: Option<u32>, feel: Option<u32>, param3: Option<f32>, wfilt: Option<f32>) {
    if deck > 2 * NUM_DECKS {
        return;
    }
    let mut m = app.mixer.lock();
    // deck < NUM_DECKS: l'effetto del deck; NUM_DECKS: il master; oltre: l'effetto su una sola parte del deck (deck - NUM_DECKS - 1)
    let f = if deck == NUM_DECKS { &mut m.master_fx } else if deck > NUM_DECKS { &mut m.decks[deck - NUM_DECKS - 1].part_fx } else { &mut m.decks[deck].fx };
    let new_kind = fx::FxKind::from_str(&kind);
    if new_kind != f.kind {
        f.reset_state();
    }
    f.kind = new_kind;
    f.on = on;
    if let Some(d) = div {
        f.div = (d as usize).min(fx::DIVS.len() - 1);
    }
    if let Some(fe) = feel {
        f.feel = fe.min(2) as u8;
    }
    f.wet = wet.clamp(0.0, 1.0);
    f.param = param.clamp(0.0, 1.0);
    if let Some(p) = param2 {
        f.param2 = p.clamp(0.0, 1.0);
    }
    if let Some(p) = param3 {
        f.param3 = p.clamp(0.0, 1.0);
    }
    if let Some(p) = wfilt {
        f.wfilt = p.clamp(0.0, 1.0);
    }
}

#[tauri::command]
fn mixer_cmd(app: State<'_, App>, cmd: String, a: f64) {
    let mut m = app.mixer.lock();
    match cmd.as_str() {
        "crossfader" => m.crossfader = a.clamp(0.0, 1.0) as f32,
        "master" => m.master = a as f32,
        "sampler_vol" => m.sampler_vol = a as f32,
        "pad_sync" => m.pad_sync = a > 0.5,
        "drum_vol" => m.drum_vol = a.clamp(0.0, 1.5) as f32,
        "hp_vol" => m.hp_vol = a.clamp(0.0, 1.0) as f32,
        "hp_mix" => m.hp_mix = a.clamp(0.0, 1.0) as f32,
        "pad_pfl" => m.pad_pfl = a > 0.5,
        "cue_mix" => m.cue_mix = a.clamp(0.0, 1.0) as f32,
        "auto_gain" => {
            m.auto_gain = a > 0.5;
            if !m.auto_gain {
                m.decks.iter_mut().for_each(|d| d.norm_db = 0.0);
            } else {
                // riacceso: i brani gia' caricati vengono normalizzati subito
                for i in 0..m.decks.len() {
                    if m.decks[i].track.is_some() { m.normalize_deck(i); }
                }
            }
        }
        _ => {}
    }
}

#[tauri::command]
async fn pad_load(app: State<'_, App>, pad: usize, path: String) -> Result<String, String> {
    if pad >= NUM_PADS {
        return Err("pad non valido".into());
    }
    let sr = app.mixer.lock().sr;
    let p = path.clone();
    let data = tauri::async_runtime::spawn_blocking(move || decode::decode_file(&p, sr))
        .await
        .map_err(|e| e.to_string())??;
    let name = file_title(&path);
    let (d, n) = (Arc::new(data), name.clone());
    let (bpm, first_beat, is_loop) = {
        let d = d.clone();
        tauri::async_runtime::spawn_blocking(move || sample_tempo(&d, sr, &n)).await.map_err(|e| e.to_string())?
    };
    let data = Arc::try_unwrap(d).unwrap_or_else(|d| (*d).clone());
    app.mixer.lock().pads[pad].load(name.clone(), data, bpm, first_beat, is_loop);
    Ok(name)
}

/// BPM del nome del file ("electro-drums_132bpm", "Loop 128 BPM"): i campioni dei pacchetti lo riportano quasi sempre
fn bpm_from_name(name: &str) -> Option<f64> {
    let l = name.to_lowercase();
    let i = l.find("bpm")?;
    let head = l[..i].trim_end_matches(|c: char| c == ' ' || c == '_' || c == '-');
    let digits: String = head.chars().rev().take_while(|c| c.is_ascii_digit() || *c == '.').collect::<Vec<_>>().into_iter().rev().collect();
    digits.parse::<f64>().ok().filter(|b| (40.0..=250.0).contains(b))
}

/// Tempo di un campione del sampler per il modo sync: (bpm, primo battito in frame, e' un loop).
/// Un loop dura un numero intero di battiti; il rilevatore dei battiti vuole almeno qualche secondo di audio,
/// quindi un campione corto viene ripetuto prima dell'analisi (un loop ripetuto resta continuo).
fn sample_tempo(data: &[f32], sr: u32, name: &str) -> (f64, f64, bool) {
    let secs = data.len() as f64 / 2.0 / sr as f64;
    if !(1.2..=90.0).contains(&secs) {
        return (0.0, 0.0, false);
    }
    let whole = |bpm: f64| -> Option<f64> {
        let n = (secs * bpm / 60.0).round();
        (n >= 1.0 && (n * 60.0 / secs - bpm).abs() / bpm < 0.04).then(|| n)
    };
    // il nome del file e' la fonte piu' sicura, se la durata torna con un numero intero di battiti
    if let Some(b) = bpm_from_name(name) {
        if let Some(n) = whole(b) {
            return (n * 60.0 / secs, 0.0, n >= 2.0);
        }
    }
    let reps = (16.0 / secs).ceil().max(1.0) as usize;
    let tiled: Vec<f32> = if reps > 1 { data.iter().copied().cycle().take(data.len() * reps).collect() } else { data.to_vec() };
    let a = analysis::analyze(&tiled, sr);
    if a.bpm <= 0.0 || a.beats.len() < 3 {
        return (0.0, 0.0, false);
    }
    match whole(a.bpm) {
        Some(n) => {
            // un loop comincia sul suo primo battito: il rilevatore a volte mette i battiti in levare (sugli hi-hat), quindi vale l'inizio
            (n * 60.0 / secs, 0.0, n >= 2.0)
        }
        None if reps == 1 => (a.bpm, a.beats[0] * sr as f64, false),
        None => (0.0, 0.0, false),
    }
}

#[tauri::command]
fn pad_cmd(app: State<'_, App>, pad: usize, cmd: String, a: f64) {
    let mut m = app.mixer.lock();
    match cmd.as_str() {
        "trigger" => m.pad_trigger(pad),
        "stop" => m.pad_stop(pad),
        "loop" => {
            if let Some(p) = m.pads.get_mut(pad) {
                p.looped = a > 0.5;
            }
        }
        "gain" => {
            if let Some(p) = m.pads.get_mut(pad) {
                p.gain = a as f32;
            }
        }
        "bpm" => {
            if let Some(p) = m.pads.get_mut(pad) {
                p.set_bpm(a);
            }
        }
        "bpm_half" | "bpm_double" => {
            if let Some(p) = m.pads.get_mut(pad) {
                let b = p.bpm;
                p.set_bpm(if cmd == "bpm_half" { b / 2.0 } else { b * 2.0 });
            }
        }
        _ => {}
    }
}

// ---------------------------------------------------------------- batteria

#[derive(Serialize, serde::Deserialize, Default, Clone)]
struct KitPad {
    path: String,
    gain: f32,
    tune: f32,
    group: u8,
    gate: bool,
    note: u8,
    #[serde(default = "default_at_mode")]
    at_mode: u8,
    /// inviluppo ADSR e direzione (vecchi file: valori iniziali)
    #[serde(default)]
    adsr: Option<[f32; 4]>,
    #[serde(default)]
    reverse: bool,
}

fn default_at_mode() -> u8 { 1 }

/// Salva il kit: campioni (percorso del file), impostazioni di ogni pad e note MIDI, cosi' all'avvio la batteria e' come l'hai lasciata
/// e il pattern del sequencer ritrova i suoi suoni.
fn save_kit(mixer: &Arc<Mutex<Mixer>>, dir: &std::path::Path) {
    let kit: Vec<KitPad> = {
        let m = mixer.lock();
        (0..NUM_DRUMS)
            .map(|i| {
                let d = &m.drums[i];
                KitPad {
                    path: if d.data.is_some() { d.path.clone() } else { String::new() },
                    gain: d.gain,
                    tune: d.tune,
                    group: d.group,
                    gate: d.gate,
                    note: m.drum_notes[i],
                    at_mode: d.at_mode,
                    adsr: Some([d.attack, d.decay, d.sustain, d.release]),
                    reverse: d.reverse,
                }
            })
            .collect()
    };
    let _ = std::fs::write(dir.join("drums.json"), serde_json::to_string_pretty(&kit).unwrap_or_default());
}

/// All'avvio ricarica note MIDI, impostazioni e campioni (quelli il cui file non esiste piu' restano vuoti).
fn load_kit(mixer: &Arc<Mutex<Mixer>>, dir: &std::path::Path) {
    let Some(kit) = std::fs::read_to_string(dir.join("drums.json")).ok().and_then(|t| serde_json::from_str::<Vec<KitPad>>(&t).ok()) else { return };
    let sr = mixer.lock().sr;
    for (i, k) in kit.into_iter().enumerate().take(NUM_DRUMS) {
        let data = if !k.path.is_empty() && std::path::Path::new(&k.path).is_file() { decode::decode_file(&k.path, sr).ok() } else { None };
        let mut m = mixer.lock();
        m.drum_notes[i] = k.note;
        let d = &mut m.drums[i];
        d.at_mode = k.at_mode & 3;
        if let Some(data) = data.filter(|d| d.len() as f64 / 2.0 / (sr as f64) <= 30.0) {
            d.load(file_title(&k.path), k.path.clone(), data);
            d.gain = k.gain.clamp(0.0, 1.5);
            d.tune = k.tune.clamp(-24.0, 24.0);
            d.group = k.group.min(8);
            d.gate = k.gate;
            d.reverse = k.reverse;
            if let Some([a, de, su, re]) = k.adsr {
                d.attack = a.clamp(0.001, 2.0);
                d.decay = de.clamp(0.0, 4.0);
                d.sustain = su.clamp(0.0, 1.0);
                d.release = re.clamp(0.004, 4.0);
            }
        }
    }
}

#[tauri::command]
async fn drum_load(app: State<'_, App>, pad: usize, path: String) -> Result<String, String> {
    if pad >= NUM_DRUMS {
        return Err("pad non valido".into());
    }
    let sr = app.mixer.lock().sr;
    let p = path.clone();
    let data = tauri::async_runtime::spawn_blocking(move || decode::decode_file(&p, sr)).await.map_err(|e| e.to_string())??;
    if data.len() as f64 / 2.0 / sr as f64 > 30.0 {
        return Err("campione troppo lungo per un pad della batteria (massimo 30 s): usa il campionatore".into());
    }
    let name = file_title(&path);
    app.mixer.lock().drums[pad].load(name.clone(), path, data);
    save_kit(&app.mixer, &app.dir);
    Ok(name)
}

/// Asincrono: gira su un thread del pool e non sul thread principale (un comando sincrono aspetterebbe che il thread principale
/// sia libero, e il colpo del pad arriverebbe in ritardo).
#[tauri::command]
async fn drum_cmd(app: State<'_, App>, pad: usize, cmd: String, a: f64) -> Result<(), String> {
    if pad >= NUM_DRUMS {
        return Ok(());
    }
    let mut save = true;
    {
        let mut m = app.mixer.lock();
        match cmd.as_str() {
            "trigger" => { m.drum_trigger(pad, a as f32); save = false; }
            "release" => { m.drum_release(pad); save = false; }
            "gain" => m.drums[pad].gain = a.clamp(0.0, 1.5) as f32,
            "tune" => m.drums[pad].tune = a.clamp(-24.0, 24.0) as f32,
            "group" => m.drums[pad].group = a.clamp(0.0, 8.0) as u8,
            "gate" => m.drums[pad].gate = a > 0.5,
            "aftertouch" => m.drums[pad].at_mode = (a as u8).min(3),
            "attack" => m.drums[pad].attack = a.clamp(0.001, 2.0) as f32,
            "decay" => m.drums[pad].decay = a.clamp(0.0, 4.0) as f32,
            "sustain" => m.drums[pad].sustain = a.clamp(0.0, 1.0) as f32,
            // tempo di rilascio dell'ADSR: "release" e' gia' il pad lasciato, quindi la manopola usa "release_time"
            "release_time" => m.drums[pad].release = a.clamp(0.004, 4.0) as f32,
            "reverse" => m.drums[pad].reverse = a > 0.5,
            "clear" => { m.drums[pad].clear(); m.drum_notes[pad] = 36 + pad as u8; }
            "note" => m.drum_notes[pad] = a.clamp(0.0, 255.0) as u8,
            "learn" => { m.learn = if a > 0.5 { Some(pad) } else { None }; save = false; }
            _ => save = false,
        }
    }
    if save {
        save_kit(&app.mixer, &app.dir);
    }
    Ok(())
}

/// Impostazioni e pattern del sequencer a step (l'interfaccia li tiene e li manda tutti insieme a ogni modifica).
#[derive(Deserialize)]
struct SeqCfg {
    len: usize,
    div: usize,
    swing: f32,
    mode: u8,
    free_bpm: f64,
    vol: f32,
    row_vol: Vec<f32>,
    /// griglia e lunghezza di ogni riga (0 = quelle generali)
    #[serde(default)]
    row_div: Vec<usize>,
    #[serde(default)]
    row_len: Vec<usize>,
    /// NUM_DRUMS righe da MAX_STEPS step, una dopo l'altra (velocita' 0..127)
    pat: Vec<u8>,
    mute: u32,
    solo: u32,
}

#[tauri::command]
fn seq_set(app: State<'_, App>, cfg: SeqCfg) {
    let mut m = app.mixer.lock();
    let q = &mut m.seq;
    q.len = if matches!(cfg.len, 16 | 32 | 64) { cfg.len } else { 16 };
    q.div = if matches!(cfg.div, 1 | 2 | 3 | 4 | 6 | 8 | 12) { cfg.div } else { 4 };
    q.swing = cfg.swing.clamp(0.0, 0.7);
    q.mode = if matches!(cfg.mode, 0..=4 | 9) { cfg.mode } else { 0 };
    q.free_bpm = cfg.free_bpm.clamp(20.0, 300.0);
    q.vol = cfg.vol.clamp(0.0, 1.0);
    for (r, v) in cfg.row_vol.iter().take(NUM_DRUMS).enumerate() {
        q.row_vol[r] = v.clamp(0.0, 1.0);
    }
    for (r, row) in cfg.pat.chunks(seq::MAX_STEPS).take(NUM_DRUMS).enumerate() {
        for (k, v) in row.iter().enumerate() {
            q.pat[r][k] = *v; // il bit 128 e' il reverse dello step
        }
    }
    for r in 0..NUM_DRUMS {
        let d = cfg.row_div.get(r).copied().unwrap_or(0);
        q.row_div[r] = if matches!(d, 1 | 2 | 3 | 4 | 6 | 8 | 12) { d } else { 0 };
        let l = cfg.row_len.get(r).copied().unwrap_or(0);
        q.row_len[r] = if (1..=seq::MAX_STEPS).contains(&l) { l } else { 0 };
    }
    for r in 0..NUM_DRUMS {
        q.mute[r] = cfg.mute >> r & 1 == 1;
        q.solo[r] = cfg.solo >> r & 1 == 1;
    }
}

/// Mandata effetti della batteria (pad e sequencer): effetto, parametri e quantita' inviata.
#[tauri::command]
fn seq_fx_set(app: State<'_, App>, kind: String, on: bool, send: f32, wet: f32, param: f32, param2: f32, param3: f32, div: u32) {
    let mut m = app.mixer.lock();
    let f = &mut m.seq_fx;
    let k = fx::FxKind::from_str(&kind);
    if k != f.kind {
        f.reset_state();
    }
    f.kind = k;
    f.on = on;
    f.wet = wet.clamp(0.0, 1.0);
    f.param = param.clamp(0.0, 1.0);
    f.param2 = param2.clamp(0.0, 1.0);
    f.param3 = param3.clamp(0.0, 1.0);
    f.div = (div as usize).min(fx::DIVS.len() - 1);
    m.seq_send = send.clamp(0.0, 1.0);
}

#[tauri::command]
fn seq_run(app: State<'_, App>, on: bool) {
    let mut m = app.mixer.lock();
    if on { m.seq.start() } else { m.seq.stop() }
}

/// salva note MIDI e impostazioni dopo un apprendimento
#[tauri::command]
fn drum_save(app: State<'_, App>) {
    save_kit(&app.mixer, &app.dir);
}

/// controller MIDI collegati
#[tauri::command]
fn midi_ports() -> Vec<String> {
    midi::PORTS.lock().clone()
}

/// porte MIDI di uscita (per i LED del controller) e quella aperta
#[derive(Serialize)]
struct MidiOutInfo {
    ports: Vec<String>,
    current: String,
}

#[tauri::command]
fn midi_out_info() -> MidiOutInfo {
    MidiOutInfo { ports: midi::out_ports(), current: midi::out_current() }
}

#[tauri::command]
fn midi_out_select(name: String) -> Result<(), String> {
    midi::out_select(&name)
}

/// Ultimo valore noto di manopole e fader dei controller: l'interfaccia lo applica all'avvio per partire dalle posizioni reali.
#[tauri::command]
fn midi_state() -> Vec<(String, u8, u8, u8)> {
    midi::last_cc()
}

/// true se il modulo dei display FLX10 e' acceso (SPINLAB_FLXDISP): il controller e' comandato dal computer
#[tauri::command]
fn flxdisp_active() -> bool {
    std::env::var("SPINLAB_FLXDISP").is_ok()
}

/// SysEx (o altri messaggi lunghi) verso l'uscita MIDI aperta
#[tauri::command]
fn midi_send_long(bytes: Vec<u8>) {
    midi::send_long(&bytes);
}

#[tauri::command]
fn midi_send(bytes: Vec<u8>) {
    midi::send(&bytes);
}

/// mappatura dei controller (JSON gestito dall'interfaccia)
#[tauri::command]
fn midi_map_get(a: State<'_, App>) -> String {
    std::fs::read_to_string(a.dir.join("midimap.json")).unwrap_or_default()
}

#[tauri::command]
fn midi_map_set(a: State<'_, App>, json: String) -> Result<(), String> {
    std::fs::write(a.dir.join("midimap.json"), json).map_err(|e| e.to_string())
}

/// Salva un file di testo scelto dall'utente (tracklist TXT / CSV)
#[tauri::command]
fn write_text_file(path: String, text: String) -> Result<(), String> {
    std::fs::write(path, text).map_err(|e| e.to_string())
}

// ---------------------------------------------------------------- registrazione

#[derive(Default)]
struct RecState(Mutex<Option<recorder::Recorder>>);

/// Diretta in corso (stream.rs).
#[derive(Default)]
struct LiveState(Mutex<Option<stream::Streamer>>);

/// Avvia la diretta dell'uscita master verso un server RTMP o RTMPS (Mixcloud Live, YouTube, Twitch...). Si puo' registrare nello stesso tempo.
#[tauri::command]
fn live_start(app: State<'_, App>, live: State<'_, LiveState>, cfg: stream::Config) -> Result<(), String> {
    let mut g = live.0.lock();
    if let Some(s) = g.as_ref() {
        if !s.is_dead() {
            return Err("c'e' gia' una diretta in corso".into());
        }
    }
    let sr = app.mixer.lock().sr;
    eprintln!("[{:.0}] diretta: avvio verso {}", engine::now_ms(), stream::redacted(&cfg));
    let (s, tap) = stream::start(cfg, sr)?;
    app.mixer.lock().live = Some(tap);
    *g = Some(s);
    Ok(())
}

/// Ferma la diretta.
#[tauri::command]
fn live_stop(app: State<'_, App>, live: State<'_, LiveState>) -> stream::StreamStatus {
    let s = live.0.lock().take();
    app.mixer.lock().live = None; // il canale si chiude e FFmpeg riceve la fine
    s.map(|s| s.finish()).unwrap_or_default()
}

/// Cerca gli strumenti VST3 installati (cartelle standard + quelle aggiunte). Manda l'avanzamento con l'evento `inst-scan` ([fatti, totali, nome]).
#[tauri::command]
async fn inst_scan(app: tauri::AppHandle, st: State<'_, App>, extra: Vec<String>) -> Result<Vec<vsthost::InstInfo>, String> {
    let cache = st.dir.join("vst_cache.json");
    tauri::async_runtime::spawn_blocking(move || vsthost::scan(&extra, &cache, &|d, t, n| { let _ = app.emit("inst-scan", (d, t, n.to_string())); })).await.map_err(|e| e.to_string())
}

/// Gli strumenti caricati in questa sessione. Un plugin tolto dal mixer non si distrugge (alcuni vanno in crash nel distruttore: Serum 2,
/// Massive X) e non se ne puo' avere una seconda copia viva (Elka-X non apre piu' la finestra): resta qui, fermo, e se lo ricarichi
/// si riusa la stessa istanza. Si liberano tutti alla chiusura di SpinLab.
#[derive(Default)]
struct InstPool {
    cur: Option<String>,
    map: std::collections::HashMap<String, (String, vsthost::SharedPlugin, vsthost::InstHandle)>,
}
#[derive(Default)]
struct EditorState(Mutex<InstPool>);

/// Toglie lo strumento dal mixer (senza distruggerlo): chiude la finestra e spegne le note.
fn park_instrument(app: &App, ed: &EditorState) {
    let old = app.mixer.lock().inst.take();
    if let Some(p) = old {
        if let Ok(mut g) = p.lock() {
            for n in 0..128u8 {
                let _ = g.send_midi_note_off(n, vst3_host::midi::MidiChannel::Ch1);
            }
        }
    }
    let mut g = ed.0.lock();
    if let Some(path) = g.cur.take() {
        if let Some((_, _, h)) = g.map.get(&path) {
            h.close_window();
        }
    }
}

/// Strumenti trovati nell'ultima ricerca (dalla memoria su disco, senza rifare la ricerca).
#[tauri::command]
fn inst_cached(st: State<'_, App>) -> Vec<vsthost::InstInfo> {
    vsthost::cached(&st.dir.join("vst_cache.json"))
}

/// Carica uno strumento VST3 nel mixer al posto di quello che c'e'.
#[tauri::command]
async fn inst_load(app: State<'_, App>, ed: State<'_, EditorState>, path: String) -> Result<String, String> {
    park_instrument(&app, &ed);
    let sr = app.mixer.lock().sr as f64;
    let have = ed.0.lock().map.get(&path).map(|(n, p, _)| (n.clone(), p.clone()));
    let (name, p) = match have {
        Some(x) => x,
        None => {
            let pc = path.clone();
            let (name, p, h) = tauri::async_runtime::spawn_blocking(move || vsthost::InstHandle::spawn(pc, sr)).await.map_err(|e| e.to_string())??;
            ed.0.lock().map.insert(path.clone(), (name.clone(), p.clone(), h));
            (name, p)
        }
    };
    app.mixer.lock().inst.set(name.clone(), p, sr);
    ed.0.lock().cur = Some(path);
    Ok(name)
}

/// Toglie lo strumento dal mixer.
#[tauri::command]
fn inst_unload(app: State<'_, App>, ed: State<'_, EditorState>) {
    park_instrument(&app, &ed);
}

/// Nota MIDI per lo strumento (on = true: suona; false: rilascia). `vel` 0..127.
#[tauri::command]
fn inst_note(app: State<'_, App>, note: u8, vel: u8, on: bool) -> Result<(), String> {
    use vst3_host::midi::MidiChannel;
    let Some(p) = app.mixer.lock().inst.plugin.clone() else { return Ok(()) };
    let mut g = p.lock().map_err(|e| e.to_string())?;
    if on { g.send_midi_note(note, vel.max(1), MidiChannel::Ch1) } else { g.send_midi_note_off(note, MidiChannel::Ch1) }.map_err(|e| e.to_string())
}

/// Tutte le note spente (panico).
#[tauri::command]
fn inst_panic(app: State<'_, App>) -> Result<(), String> {
    use vst3_host::midi::MidiChannel;
    let Some(p) = app.mixer.lock().inst.plugin.clone() else { return Ok(()) };
    let mut g = p.lock().map_err(|e| e.to_string())?;
    for n in 0..128u8 {
        let _ = g.send_midi_note_off(n, MidiChannel::Ch1);
    }
    Ok(())
}

/// Da quale porta MIDI e canale arrivano le note per lo strumento ("" nessuna, "*" tutte; canale 0 = tutti).
#[tauri::command]
fn inst_midi(port: String, channel: u8) {
    *vsthost::ROUTE.lock() = vsthost::Route { port, channel: channel.min(16) };
}

#[tauri::command]
fn inst_sync(app: State<'_, App>, on: bool) {
    app.mixer.lock().inst.sync = on;
}

#[tauri::command]
fn inst_vol(app: State<'_, App>, v: f32) {
    app.mixer.lock().inst.vol = v.clamp(0.0, 1.5);
}

/// Apre la finestra dello strumento caricato (la sua interfaccia grafica).
#[tauri::command]
async fn inst_editor_open(app: State<'_, App>, ed: State<'_, EditorState>) -> Result<(), String> {
    let h = {
        let g = ed.0.lock();
        let path = g.cur.clone().ok_or("nessuno strumento caricato")?;
        g.map.get(&path).map(|(_, _, h)| h.clone_sender()).ok_or("nessuno strumento caricato")?
    };
    let dir = app.dir.clone();
    if vsthost::bad_editors(&dir).contains(&h.path) {
        return Err("la finestra di questo plugin ha gia' fatto cadere SpinLab e non si apre piu'. Lo strumento suona lo stesso con la tastiera sul video.".into());
    }
    vsthost::guard_start(&dir, &h.path);
    let r = tauri::async_runtime::spawn_blocking(move || h.open_window()).await.map_err(|e| e.to_string())?;
    vsthost::guard_ok(&dir);
    r
}

/// Toglie il blocco a un plugin la cui finestra aveva fatto cadere SpinLab, per riprovare.
#[tauri::command]
fn inst_editor_allow(app: State<'_, App>, ed: State<'_, EditorState>) {
    let path = { let g = ed.0.lock(); g.cur.clone() };
    if let Some(p) = path {
        vsthost::allow_editor(&app.dir, &p);
    }
}

#[tauri::command]
fn inst_editor_close(ed: State<'_, EditorState>) {
    let g = ed.0.lock();
    if let Some((_, _, h)) = g.cur.as_ref().and_then(|p| g.map.get(p)) {
        h.close_window();
    }
}

#[tauri::command]
fn inst_editor_is_open(ed: State<'_, EditorState>) -> bool {
    let g = ed.0.lock();
    g.cur.as_ref().and_then(|p| g.map.get(p)).map_or(false, |(_, _, h)| h.is_open())
}

/// Annullo della pubblicazione su Mixcloud in corso.
#[derive(Default)]
struct McCancel(Mutex<Option<Arc<std::sync::atomic::AtomicBool>>>);

/// Carica sul tuo account Mixcloud un set registrato, con la tracklist (sezioni). Manda l'avanzamento con l'evento `mixcloud-progress` ([byte mandati, totali]).
#[tauri::command]
async fn mixcloud_upload(app: tauri::AppHandle, mc: State<'_, McCancel>, upload: mixcloud::Upload) -> Result<String, String> {
    let flag = Arc::new(std::sync::atomic::AtomicBool::new(false));
    {
        let mut g = mc.0.lock();
        if g.is_some() {
            return Err("c'e' gia' una pubblicazione in corso".into());
        }
        *g = Some(flag.clone());
    }
    let a2 = app.clone();
    let f2 = flag.clone();
    let res = tauri::async_runtime::spawn_blocking(move || mixcloud::upload(&upload, f2, Box::new(move |s, t| { let _ = a2.emit("mixcloud-progress", (s, t)); }))).await.map_err(|e| e.to_string());
    *mc.0.lock() = None;
    res?
}

/// Ferma la pubblicazione su Mixcloud.
#[tauri::command]
fn mixcloud_cancel(mc: State<'_, McCancel>) {
    if let Some(f) = mc.0.lock().as_ref() {
        f.store(true, std::sync::atomic::Ordering::Relaxed);
    }
}

/// Come va la diretta (stato, tempo, kbps, velocita', tentativi, errore): l'interfaccia lo chiede ogni secondo.
#[tauri::command]
fn live_status(app: State<'_, App>, live: State<'_, LiveState>) -> stream::StreamStatus {
    let mut g = live.0.lock();
    match g.as_ref() {
        Some(s) if s.is_dead() => {
            let mut st = s.status();
            if st.state != "error" {
                st.state = "off".into();
            }
            // il thread e' finito (troppi errori): si libera il mixer
            app.mixer.lock().live = None;
            *g = None;
            st
        }
        Some(s) => s.status(),
        None => stream::StreamStatus { state: "off".into(), ..Default::default() },
    }
}

#[derive(Serialize)]
struct RecResult {
    path: String,
    secs: f64,
    dropped: u64,
    bytes: u64,
}

/// Avvia la registrazione dell'uscita master (tutto: deck, effetti, campionatore, batteria) nel file scelto.
/// `format`: wav16, wav24, mp3-128, mp3-192, mp3-256, mp3-320.
#[tauri::command]
fn rec_start(app: State<'_, App>, rec: State<'_, RecState>, path: String, format: String) -> Result<(), String> {
    let mut g = rec.0.lock();
    if g.is_some() {
        return Err("c'e' gia' una registrazione in corso".into());
    }
    let sr = app.mixer.lock().sr;
    let (r, tap) = recorder::start(std::path::Path::new(&path), recorder::Format::parse(&format), sr)?;
    app.mixer.lock().rec = Some(tap);
    video::mark_audio_start();
    *g = Some(r);
    Ok(())
}

/// Ferma la registrazione e chiude il file.
#[tauri::command]
fn rec_stop(app: State<'_, App>, rec: State<'_, RecState>) -> Result<RecResult, String> {
    let r = rec.0.lock().take().ok_or("nessuna registrazione in corso")?;
    app.mixer.lock().rec = None; // il canale si chiude e il thread scrive la fine del file
    let f = r.finish()?;
    Ok(RecResult { path: f.path.to_string_lossy().into_owned(), secs: f.secs, dropped: f.dropped, bytes: f.bytes })
}

// async: un comando sincrono gira nel thread principale e, se e' occupato, la risposta (e la posizione della waveform) arriva in ritardo
#[tauri::command]
async fn get_state(app: State<'_, App>) -> Result<Snapshot, String> {
    let t = std::time::Instant::now();
    let g = app.mixer.lock();
    let wait = t.elapsed();
    let s = g.snapshot();
    drop(g);
    // diagnostica: attesa del mixer (occupato da audio, stem, caricamenti...) o esecuzione lenta
    if t.elapsed() > std::time::Duration::from_millis(15) {
        eprintln!("[{:.0}] get_state lento: attesa mixer {:.0} ms, totale {:.0} ms", engine::now_ms(), wait.as_secs_f64() * 1000.0, t.elapsed().as_secs_f64() * 1000.0);
    }
    Ok(s)
}

// ---------------------------------------------------------------- libreria

#[tauri::command]
async fn lib_scan(app: tauri::AppHandle, lib: State<'_, Arc<Library>>, folder: String) -> Result<usize, String> {
    let l = lib.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        l.scan_folder(&folder, |n| {
            let _ = app.emit("lib-progress", n);
        })
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn lib_add_files(lib: State<'_, Arc<Library>>, paths: Vec<String>) -> Vec<i64> {
    // le cartelle trascinate vengono esplorate (sottocartelle comprese)
    let files: Vec<String> = paths.into_iter().flat_map(|p| if std::path::Path::new(&p).is_dir() { audio_files(&p, true) } else { vec![p] }).collect();
    files.iter().filter_map(|p| lib.add_file(p).ok()).collect()
}

// async + thread a parte: la ricerca interroga tutto il database (anche mentre l'analisi in coda scrive) e, come comando sincrono, bloccava
// il thread principale, da cui passano anche le risposte dello stato del motore (waveform a scatti)
#[tauri::command]
async fn lib_search(lib: State<'_, Arc<Library>>, query: String, playlist: Option<i64>, sort: String, desc: bool) -> Result<Vec<LibTrack>, String> {
    let l = lib.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let t = std::time::Instant::now();
        let mut r = l.search(&query, playlist, &sort, desc);
        r.iter_mut().for_each(|t| t.missing = !std::path::Path::new(&t.path).exists());
        if t.elapsed() > std::time::Duration::from_millis(20) {
            eprintln!("[{:.0}] lib_search lento: {:.0} ms ({} brani)", engine::now_ms(), t.elapsed().as_secs_f64() * 1000.0, r.len());
        }
        r
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn lib_update_tags(lib: State<'_, Arc<Library>>, id: i64, update: TagUpdate) -> Result<(), String> {
    lib.update_tags(id, update)
}

#[tauri::command]
fn lib_remove(lib: State<'_, Arc<Library>>, ids: Vec<i64>) {
    lib.remove_tracks(&ids)
}

/// Playlist intelligenti (filtri salvati) con il numero di brani che rispondono ora.
#[tauri::command]
fn smart_list(lib: State<'_, Arc<Library>>) -> Vec<library::SmartPl> {
    lib.smart_list()
}

#[tauri::command]
fn smart_save(lib: State<'_, Arc<Library>>, id: Option<i64>, name: String, filter: library::SmartFilter) -> Result<i64, String> {
    let name = name.trim();
    if name.is_empty() {
        return Err("serve un nome".into());
    }
    lib.smart_save(id, name, &filter)
}

#[tauri::command]
fn smart_delete(lib: State<'_, Arc<Library>>, id: i64) {
    lib.smart_delete(id)
}

/// Brani che rispondono ai filtri (anche per l'anteprima mentre si modificano), con la ricerca della barra e l'ordinamento.
#[tauri::command]
async fn smart_search(lib: State<'_, Arc<Library>>, filter: library::SmartFilter, query: String, sort: String, desc: bool) -> Result<Vec<LibTrack>, String> {
    let l = lib.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let mut r = l.smart_search(&filter, &query, &sort, desc);
        r.iter_mut().for_each(|t| t.missing = !std::path::Path::new(&t.path).exists());
        r
    })
    .await.map_err(|e| e.to_string())
}

#[tauri::command]
fn smart_count(lib: State<'_, Arc<Library>>, filter: library::SmartFilter) -> i64 {
    lib.smart_count(&filter)
}

#[tauri::command]
fn playlists(lib: State<'_, Arc<Library>>) -> Vec<Playlist> {
    lib.playlists()
}

#[tauri::command]
fn playlist_create(lib: State<'_, Arc<Library>>, name: String) -> Result<i64, String> {
    lib.playlist_create(&name)
}

#[tauri::command]
fn playlist_rename(lib: State<'_, Arc<Library>>, id: i64, name: String) {
    lib.playlist_rename(id, &name)
}

#[tauri::command]
fn playlist_delete(lib: State<'_, Arc<Library>>, id: i64) {
    lib.playlist_delete(id)
}

#[tauri::command]
fn playlist_add(app: tauri::AppHandle, st: State<'_, App>, lib: State<'_, Arc<Library>>, q: State<'_, Arc<AnalysisQueue>>, id: i64, tracks: Vec<i64>) {
    lib.playlist_add(id, &tracks);
    queue_analysis(&app, q.inner(), lib.inner(), lib.paths_of(&tracks));
    cover_auto(&app, st.dir.clone(), lib.inner().clone(), tracks);
}

#[tauri::command]
fn playlist_remove(lib: State<'_, Arc<Library>>, id: i64, tracks: Vec<i64>) {
    lib.playlist_remove(id, &tracks)
}

#[tauri::command]
fn playlist_move(lib: State<'_, Arc<Library>>, id: i64, track: i64, to: i64) {
    lib.playlist_move(id, track, to)
}

/// La copertina di un brano: incorporata nel file o, senza, quella scaricata (cache `covers/`); `None` se non ce n'e'.
fn art_bytes(data_dir: &std::path::Path, path: &str) -> Option<Vec<u8>> {
    use lofty::file::TaggedFileExt;
    if let Ok(f) = lofty::read_from_path(path) {
        if let Some(pic) = f.primary_tag().or_else(|| f.first_tag()).and_then(|t| t.pictures().first().map(|p| p.data().to_vec())) {
            return Some(pic);
        }
    }
    std::fs::read(covers::cache_file(data_dir, path)).ok()
}

/// Copertina del brano (incorporata o scaricata), ridotta a `size` pixel e codificata come data URL JPEG.
#[tauri::command]
async fn track_art(app: State<'_, App>, path: String, size: u32) -> Result<Option<String>, ()> {
    let dir = app.dir.clone();
    Ok(tauri::async_runtime::spawn_blocking(move || -> Option<String> {
        use base64::Engine as _;
        let img = image::load_from_memory(&art_bytes(&dir, &path)?).ok()?;
        let size = size.clamp(16, 512);
        let thumb = img.thumbnail(size, size).to_rgb8();
        let mut out = std::io::Cursor::new(Vec::new());
        image::DynamicImage::ImageRgb8(thumb).write_to(&mut out, image::ImageFormat::Jpeg).ok()?;
        Some(format!("data:image/jpeg;base64,{}", base64::engine::general_purpose::STANDARD.encode(out.into_inner())))
    })
    .await
    .ok()
    .flatten())
}

/// brani con ricerca delle copertine in corso (una sola alla volta)
static COVER_BUSY: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// Cerca online le copertine dei brani scelti (iTunes, poi Deezer) e le salva in cache. Con `only_missing` salta i brani che ne hanno gia'
/// una. Avanzamento: evento "cover-progress" (fatti, totale, trovate), per ogni copertina "cover-done" (percorso).
#[tauri::command]
fn cover_fetch(app: tauri::AppHandle, st: State<'_, App>, lib: State<'_, Arc<Library>>, ids: Vec<i64>, only_missing: bool) -> Result<(), String> {
    use std::sync::atomic::Ordering::SeqCst;
    if COVER_BUSY.swap(true, SeqCst) {
        return Err("ricerca copertine gia' in corso".into());
    }
    let (dir, lib) = (st.dir.clone(), lib.inner().clone());
    std::thread::spawn(move || {
        stems::background_priority();
        let total = ids.len();
        let mut found = 0usize;
        for (k, id) in ids.iter().enumerate() {
            if let Some((path, artist, title)) = lib.track_meta(*id) {
                if !(only_missing && art_bytes(&dir, &path).is_some()) {
                    if matches!(covers::fetch(&covers::cache_file(&dir, &path), &artist, &title), Ok(true)) {
                        found += 1;
                        let _ = app.emit("cover-done", path);
                    }
                    // pochi richieste al secondo: i servizi gratuiti hanno dei limiti
                    std::thread::sleep(std::time::Duration::from_millis(350));
                }
            }
            let _ = app.emit("cover-progress", (k + 1, total, found));
        }
        COVER_BUSY.store(false, SeqCst);
    });
    Ok(())
}

/// Scarica da sole le copertine mancanti dei brani aggiunti a una playlist (opzione in Impostazioni → Interfaccia, accesa di base).
static COVER_AUTO: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(true);
/// brani in attesa della ricerca automatica (la ricerca va un brano alla volta, e una lista in corso non si perde)
static COVER_QUEUE: Mutex<Vec<i64>> = Mutex::new(Vec::new());

#[tauri::command]
fn cover_auto_set(on: bool) {
    COVER_AUTO.store(on, std::sync::atomic::Ordering::SeqCst);
}

/// Mette in coda la ricerca delle copertine mancanti. Non fa niente se l'opzione e' spenta. Parte solo se non c'e' gia' una ricerca in corso
/// (in quel caso il lavoro in corso prende anche questi brani appena ha finito).
fn cover_auto(app: &tauri::AppHandle, dir: std::path::PathBuf, lib: Arc<Library>, ids: Vec<i64>) {
    use std::sync::atomic::Ordering::SeqCst;
    if !COVER_AUTO.load(SeqCst) || ids.is_empty() {
        return;
    }
    COVER_QUEUE.lock().extend(ids);
    if COVER_BUSY.swap(true, SeqCst) {
        return;
    }
    let app = app.clone();
    std::thread::spawn(move || {
        stems::background_priority();
        let (mut done, mut found) = (0usize, 0usize);
        loop {
            let batch: Vec<i64> = std::mem::take(&mut *COVER_QUEUE.lock());
            if batch.is_empty() {
                break;
            }
            let total = done + batch.len();
            for id in batch {
                if let Some((path, artist, title)) = lib.track_meta(id) {
                    if !(artist.trim().is_empty() && title.trim().is_empty()) && art_bytes(&dir, &path).is_none() {
                        if matches!(covers::fetch(&covers::cache_file(&dir, &path), &artist, &title), Ok(true)) {
                            found += 1;
                            let _ = app.emit("cover-done", path);
                        }
                        std::thread::sleep(std::time::Duration::from_millis(350));
                    }
                }
                done += 1;
                let _ = app.emit("cover-progress", (done, total, found));
            }
        }
        COVER_BUSY.store(false, SeqCst);
    });
}

#[derive(Serialize)]
struct CoverCand {
    /// miniatura come data URL
    thumb: String,
    full: String,
    label: String,
}

/// Le copertine candidate per un brano (iTunes e Deezer), con le miniature, per sceglierne una a mano.
#[tauri::command]
async fn cover_candidates(lib: State<'_, Arc<Library>>, id: i64) -> Result<Vec<CoverCand>, String> {
    let (_, artist, title) = lib.track_meta(id).ok_or("brano non trovato")?;
    tauri::async_runtime::spawn_blocking(move || {
        let cands = covers::candidates(&artist, &title);
        // le miniature si scaricano in parallelo
        let thumbs: Vec<Option<String>> = std::thread::scope(|s| {
            let hs: Vec<_> = cands.iter().map(|c| s.spawn(|| covers::thumb_data_url(&c.thumb))).collect();
            hs.into_iter().map(|h| h.join().ok().flatten()).collect()
        });
        cands.into_iter().zip(thumbs).filter_map(|(c, t)| Some(CoverCand { thumb: t?, full: c.full, label: c.label })).collect()
    })
    .await
    .map_err(|e| e.to_string())
}

/// Usa come copertina del brano la candidata scelta (indirizzo preso da `cover_candidates`).
#[tauri::command]
async fn cover_set(app: tauri::AppHandle, st: State<'_, App>, lib: State<'_, Arc<Library>>, id: i64, url: String) -> Result<(), String> {
    let (path, _, _) = lib.track_meta(id).ok_or("brano non trovato")?;
    let dest = covers::cache_file(&st.dir, &path);
    tauri::async_runtime::spawn_blocking(move || covers::save_url(&dest, &url)).await.map_err(|e| e.to_string())??;
    let _ = app.emit("cover-done", path);
    Ok(())
}

/// Toglie le copertine scaricate dei brani (quelle incorporate nei file non si toccano). Restituisce quante ne ha tolte.
#[tauri::command]
fn cover_remove(app: tauri::AppHandle, st: State<'_, App>, lib: State<'_, Arc<Library>>, ids: Vec<i64>) -> usize {
    let mut n = 0;
    for id in ids {
        if let Some((path, _, _)) = lib.track_meta(id) {
            if std::fs::remove_file(covers::cache_file(&st.dir, &path)).is_ok() {
                n += 1;
                let _ = app.emit("cover-done", path);
            }
        }
    }
    n
}

// ---------------------------------------------------------------- stem (voce / strumentale)

/// Coda di separazione degli stem: un solo brano alla volta (usa tutti i core), i richiesti dal deck passano avanti.
#[derive(Default)]
struct StemQueue {
    pending: Mutex<std::collections::VecDeque<String>>,
    running: std::sync::atomic::AtomicBool,
}

fn queue_stems(app: &tauri::AppHandle, q: &Arc<StemQueue>, dir: &std::path::Path, paths: Vec<String>, front: bool) {
    use std::sync::atomic::Ordering::SeqCst;
    {
        let mut p = q.pending.lock();
        for path in paths {
            if stems::has_cached(dir, &path) {
                let _ = app.emit("stems-ready", (path, true));
            } else if let Some(i) = p.iter().position(|x| *x == path) {
                if front {
                    p.remove(i);
                    p.push_front(path);
                }
            } else if front {
                p.push_front(path);
            } else {
                p.push_back(path);
            }
        }
    }
    if q.pending.lock().is_empty() || q.running.swap(true, SeqCst) {
        return;
    }
    let (q, app, dir) = (q.clone(), app.clone(), dir.to_path_buf());
    std::thread::spawn(move || {
        loop {
            let Some(path) = q.pending.lock().pop_front() else { break };
            let _ = app.emit("stems-progress", (path.clone(), 0u32));
            let model = stems::model_path(&dir);
            let mut last = 0u32;
            let r = stems::ensure_model(&model).and_then(|_| stems::separate(&path, &model, &mut |p| {
                // chi sta caricando un brano sul deck ha la precedenza
                while LOADING.load(SeqCst) > 0 {
                    std::thread::sleep(std::time::Duration::from_millis(40));
                }
                let pct = (p * 100.0) as u32;
                if pct != last {
                    last = pct;
                    let _ = app.emit("stems-progress", (path.clone(), pct));
                }
                true
            }).and_then(|st| stems::save_for(&dir, &path, &st).map(|_| ())));
            if let Err(e) = &r {
                let _ = app.emit("stems-error", (path.clone(), e.clone()));
            }
            let _ = app.emit("stems-ready", (path, r.is_ok()));
        }
        q.running.store(false, SeqCst);
    });
}

/// Separa gli stem di alcuni brani (ids della libreria) in background.
#[tauri::command]
fn stems_queue(app: tauri::AppHandle, a: State<'_, App>, lib: State<'_, Arc<Library>>, q: State<'_, Arc<StemQueue>>, ids: Vec<i64>, front: bool) {
    let paths = lib.paths_of(&ids);
    queue_stems(&app, &q, &a.dir, paths, front);
}

/// Prepara gli stem di tutti i brani di una playlist.
#[tauri::command]
fn stems_queue_playlist(app: tauri::AppHandle, a: State<'_, App>, lib: State<'_, Arc<Library>>, q: State<'_, Arc<StemQueue>>, id: i64) {
    let paths = lib.playlist_paths(id);
    queue_stems(&app, &q, &a.dir, paths, false);
}

/// Separa il brano di un percorso (dal deck).
#[tauri::command]
fn stems_queue_path(app: tauri::AppHandle, a: State<'_, App>, q: State<'_, Arc<StemQueue>>, path: String) {
    queue_stems(&app, &q, &a.dir, vec![path], true);
}

/// Quali brani hanno gia' gli stem pronti.
#[tauri::command]
fn stems_have(a: State<'_, App>, paths: Vec<String>) -> Vec<bool> {
    paths.iter().map(|p| stems::has_cached(&a.dir, p)).collect()
}

/// Come lavorano gli stem su questo PC: 0 automatico (in base alla velocita' misurata), 1 sempre in tempo reale, 2 solo stem preparati.
static STEM_MODE: std::sync::atomic::AtomicU8 = std::sync::atomic::AtomicU8::new(0);
/// velocita' di separazione misurata (secondi di musica al secondo, bit di f32; 0 = mai misurata)
static STEM_SPEED: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);
/// sotto questa velocita' il tempo reale non regge (due deck che separano insieme dimezzano la velocita' di ciascuno)
const REALTIME_MIN_SPEED: f32 = 2.0;

fn stem_speed() -> f32 {
    f32::from_bits(STEM_SPEED.load(std::sync::atomic::Ordering::SeqCst))
}

/// Gli stem in tempo reale sono consentiti? Se il PC e' lento si usano solo quelli preparati prima.
fn realtime_ok() -> bool {
    match STEM_MODE.load(std::sync::atomic::Ordering::SeqCst) {
        1 => true,
        2 => false,
        _ => stem_speed() <= 0.0 || stem_speed() >= REALTIME_MIN_SPEED,
    }
}

fn stem_cfg_path(dir: &std::path::Path) -> std::path::PathBuf {
    dir.join("stems.json")
}

fn stem_cfg_load(dir: &std::path::Path) {
    use std::sync::atomic::Ordering::SeqCst;
    if let Some(v) = std::fs::read_to_string(stem_cfg_path(dir)).ok().and_then(|t| serde_json::from_str::<serde_json::Value>(&t).ok()) {
        STEM_MODE.store(v["mode"].as_u64().unwrap_or(0).min(2) as u8, SeqCst);
        // la velocita' vale solo per il modello con cui e' stata misurata (es. arriva il modello per telefoni): se no si rimisura
        let same = v["model"].as_str().map_or(true, |m| m == stems::model_name(&stems::model_path(dir)));
        let speed = if same { v["speed"].as_f64().unwrap_or(0.0) as f32 } else { 0.0 };
        STEM_SPEED.store(speed.to_bits(), SeqCst);
    }
}

fn stem_cfg_save(dir: &std::path::Path) {
    use std::sync::atomic::Ordering::SeqCst;
    let v = serde_json::json!({ "mode": STEM_MODE.load(SeqCst), "speed": stem_speed(), "model": stems::model_name(&stems::model_path(dir)) });
    let _ = std::fs::write(stem_cfg_path(dir), v.to_string());
}

/// Misura quanto e' veloce la separazione su questo PC (stesso percorso dell'uso reale: CPU o GPU come per gli stem).
fn stem_bench(dir: &std::path::Path) -> Result<f32, String> {
    let model = stems::model_path(dir);
    stems::ensure_model(&model)?;
    let mut x = 12345u32;
    let planar: Vec<f32> = (0..2 * stems::SEG)
        .map(|i| {
            x = x.wrapping_mul(1664525).wrapping_add(1013904223);
            ((x >> 9) as f32 / 4_194_304.0 - 1.0) * 0.2 + (i as f32 * 0.03).sin() * 0.3
        })
        .collect();
    // la prima esecuzione apre il modello: si misura la seconda
    stems::infer_segment(&model, planar.clone(), stems::SEG)?;
    while LOADING.load(std::sync::atomic::Ordering::SeqCst) > 0 {
        std::thread::sleep(std::time::Duration::from_millis(100));
    }
    // il migliore di due: una sola misura e' rumorosa (su Android oscilla del 10-15% e la soglia e' vicina)
    let mut secs = f64::MAX;
    for _ in 0..2 {
        let t = std::time::Instant::now();
        stems::infer_segment(&model, planar.clone(), stems::SEG)?;
        secs = secs.min(t.elapsed().as_secs_f64().max(1e-3));
    }
    let speed = (stems::STRIDE as f64 / stems::SR as f64 / secs) as f32;
    eprintln!("stem: bench {speed:.2}x tempo reale ({secs:.2} s per segmento)");
    STEM_SPEED.store(speed.to_bits(), std::sync::atomic::Ordering::SeqCst);
    stem_cfg_save(dir);
    Ok(speed)
}

#[derive(Serialize)]
struct StemCfg {
    /// "auto", "realtime" oppure "prepared"
    mode: &'static str,
    /// velocita' misurata (0 = mai misurata)
    speed: f32,
    /// gli stem in tempo reale sono attivi adesso
    realtime: bool,
    min_speed: f32,
}

fn stem_cfg_now() -> StemCfg {
    StemCfg {
        mode: match STEM_MODE.load(std::sync::atomic::Ordering::SeqCst) { 1 => "realtime", 2 => "prepared", _ => "auto" },
        speed: stem_speed(),
        realtime: realtime_ok(),
        min_speed: REALTIME_MIN_SPEED,
    }
}

#[tauri::command]
fn stems_cfg() -> StemCfg {
    stem_cfg_now()
}

#[tauri::command]
fn stems_cfg_set(a: State<'_, App>, mode: String) -> StemCfg {
    STEM_MODE.store(match mode.as_str() { "realtime" => 1, "prepared" => 2, _ => 0 }, std::sync::atomic::Ordering::SeqCst);
    stem_cfg_save(&a.dir);
    stem_cfg_now()
}

/// Misura la velocita' degli stem su questo PC e applica la modalita' automatica.
#[tauri::command]
async fn stems_bench_cmd(a: State<'_, App>) -> Result<StemCfg, String> {
    let dir = a.dir.clone();
    tauri::async_runtime::spawn_blocking(move || stem_bench(&dir)).await.map_err(|e| e.to_string())??;
    Ok(stem_cfg_now())
}

/// Elimina gli stem preparati di alcuni brani (ids della libreria).
#[tauri::command]
fn stems_delete(app: tauri::AppHandle, a: State<'_, App>, lib: State<'_, Arc<Library>>, ids: Vec<i64>) {
    for path in lib.paths_of(&ids) {
        stems::delete_for(&a.dir, &path);
        let _ = app.emit("stems-ready", (path, false));
    }
}

/// separazione degli stem dei brani sui deck mentre si caricano (se spenta parte solo quando serve)
static AUTO_STEM: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(true);

fn stem_publish(mixer: Arc<Mutex<Mixer>>) -> impl Fn(usize, &str, Arc<Vec<f32>>, bool) -> bool + Send + Sync {
    move |deck, path, view, fade| {
        let mut m = mixer.lock();
        let d = &mut m.decks[deck];
        // la vista vale solo se il deck ha ancora lo stesso brano e gli stem sono attivi
        if d.track.as_ref().map(|t| t.path.as_str()) == Some(path) && d.stems_active() {
            d.set_view(Some(view), fade);
            true
        } else {
            false
        }
    }
}

/// Prepara la separazione progressiva del brano sul deck (decodifica a 44,1 kHz e registra la sessione).
fn stems_live(mixer: &Arc<Mutex<Mixer>>, hub: &Arc<stems::Hub>, deck: usize) -> Result<Arc<stems::Live>, String> {
    let (path, sr, base) = {
        let m = mixer.lock();
        let Some(t) = m.decks[deck].track.clone() else { return Err("nessun brano".into()) };
        (t.path.clone(), m.sr, t.data.clone())
    };
    if let Some(l) = hub.live[deck].lock().clone() {
        if l.path == path && l.alive.load(std::sync::atomic::Ordering::SeqCst) {
            return Ok(l);
        }
    }
    let mix44 = decode::decode_file(&path, stems::SR)?;
    let live = Arc::new(stems::Live::new(&path, deck, mix44, sr, base));
    if let Some(old) = hub.live[deck].lock().replace(live.clone()) {
        old.alive.store(false, std::sync::atomic::Ordering::SeqCst);
    }
    hub.wake();
    Ok(live)
}

/// Un brano appena caricato su un deck: scarta la sessione del brano precedente e, se serve, prepara la separazione in anticipo.
fn stems_attach(mixer: Arc<Mutex<Mixer>>, hub: Arc<stems::Hub>, dir: std::path::PathBuf, deck: usize, path: String) {
    if let Some(old) = hub.live[deck].lock().take() {
        old.alive.store(false, std::sync::atomic::Ordering::SeqCst);
    }
    *hub.cached[deck].lock() = None;
    if !AUTO_STEM.load(std::sync::atomic::Ordering::SeqCst) || !realtime_ok() || stems::has_cached(&dir, &path) {
        return;
    }
    std::thread::spawn(move || {
        // il brano potrebbe essere stato cambiato nel frattempo
        if mixer.lock().decks[deck].track.as_ref().map(|t| t.path.as_str()) == Some(path.as_str()) {
            let _ = stems_live(&mixer, &hub, deck);
        }
    });
}

/// Accende o spegne la separazione automatica dei brani caricati.
#[tauri::command]
fn stems_auto(app: State<'_, App>, hub: State<'_, Arc<stems::Hub>>, on: bool) {
    AUTO_STEM.store(on, std::sync::atomic::Ordering::SeqCst);
    if on && realtime_ok() {
        for d in 0..NUM_DECKS {
            let path = app.mixer.lock().decks[d].track.as_ref().map(|t| t.path.clone());
            if let Some(path) = path {
                if hub.live[d].lock().is_none() && !stems::has_cached(&app.dir, &path) {
                    let (mx, hb) = (app.mixer.clone(), hub.inner().clone());
                    std::thread::spawn(move || { let _ = stems_live(&mx, &hb, d); });
                }
            }
        }
    }
}

/// Z-MIX acceso o spento: con Z-MIX il crossfader muove gli stem dei due lati (serve che i brani abbiano gli stem gia' preparati).
#[tauri::command]
fn zmix_set(app: State<'_, App>, on: bool) {
    app.mixer.lock().zmix = on;
}

/// Consegna a un deck in Z-MIX gli stem di una regione appena separata (a pezzi, perche' il mixer resti libero per l'audio).
fn z_feed(mixer: &Arc<Mutex<Mixer>>, deck: usize, path: &str, a: usize, data: [Vec<i16>; 4]) {
    const CHUNK: usize = 16384;
    let n = data[0].len() / 2;
    let mut off = 0;
    while off < n {
        let e = (off + CHUNK).min(n);
        {
            let mut m = mixer.lock();
            let Some(z) = m.decks[deck].z_for(path) else { return };
            z.feed(a + off, [0, 1, 2, 3].map(|s| &data[s][off * 2..e * 2]));
        }
        off = e;
    }
    if let Some(z) = mixer.lock().decks[deck].z_for(path) {
        z.mark_ready(a, n);
    }
}

/// Stile della transizione di Z-MIX: 0 classica, 1 bass swap, 2 batteria prima, 3 voce libera, 4 taglio sulla frase.
#[tauri::command]
fn zmix_style(app: State<'_, App>, style: u8) {
    app.mixer.lock().zmix_style = style.min(4);
}

/// Prepara gli stem di un deck per lo Z-MIX. Ritorna false se il brano non ha gli stem in cache (allora il deck usa il crossfader normale).
#[tauri::command]
async fn zmix_prepare(app: State<'_, App>, hub: State<'_, Arc<stems::Hub>>, deck: usize) -> Result<bool, String> {
    if deck >= NUM_DECKS {
        return Err("deck non valido".into());
    }
    let (path, sr, frames) = {
        let m = app.mixer.lock();
        let Some(t) = m.decks[deck].track.clone() else { return Ok(false) };
        if m.decks[deck].z.as_ref().map_or(false, |z| z.path == t.path) {
            return Ok(true);
        }
        (t.path.clone(), m.sr, t.frames())
    };
    let (mixer, hubc, dir) = (app.mixer.clone(), hub.inner().clone(), app.dir.clone());
    tauri::async_runtime::spawn_blocking(move || -> Result<bool, String> {
        let cached = hubc.cached[deck].lock().clone();
        let st = match cached {
            Some((p, st)) if p == path => st,
            _ => {
                let Some(file) = stems::find_cached(&dir, &path) else {
                    // niente stem su disco: si separa in tempo reale e i pezzi pronti entrano man mano (altrove suona il brano intero)
                    if !realtime_ok() {
                        return Ok(false);
                    }
                    let live = stems_live(&mixer, &hubc, deck)?;
                    {
                        let mut m = mixer.lock();
                        if m.decks[deck].track.as_ref().map(|t| t.path.as_str()) != Some(path.as_str()) {
                            return Ok(false);
                        }
                        m.decks[deck].z = Some(engine::ZStems::new_live(path.clone(), frames));
                    }
                    for j in 0..live.n {
                        if let Some((a, data)) = live.z_region(j) {
                            z_feed(&mixer, deck, &path, a, data);
                        }
                    }
                    hubc.wake();
                    return Ok(true);
                };
                let st = Arc::new(stems::load(&file)?);
                *hubc.cached[deck].lock() = Some((path.clone(), st.clone()));
                st
            }
        };
        let z = engine::ZStems::new(path.clone(), st, sr, frames);
        let mut m = mixer.lock();
        if m.decks[deck].track.as_ref().map(|t| t.path.as_str()) == Some(path.as_str()) {
            m.decks[deck].z = Some(z);
            return Ok(true);
        }
        Ok(false)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Sceglie gli stem ascoltati su un deck: un volume per stem (batteria, basso, altro, voce); tutti a 1 = brano intero.
/// Il cambio e' immediato: gli stem gia' separati entrano subito, il resto si separa partendo dalla testina.
#[tauri::command]
async fn deck_stems(app: State<'_, App>, hub: State<'_, Arc<stems::Hub>>, deck: usize, gains: Vec<f32>) -> Result<(), String> {
    if deck >= NUM_DECKS || gains.len() != 4 {
        return Err("deck o volumi non validi".into());
    }
    let gains = [0, 1, 2, 3].map(|s| gains[s].clamp(0.0, 1.0));
    let (path, sr, frames) = {
        let m = app.mixer.lock();
        let Some(t) = m.decks[deck].track.clone() else { return Err("nessun brano".into()) };
        (t.path.clone(), m.sr, t.frames())
    };
    let publish = stem_publish(app.mixer.clone());
    if gains.iter().all(|g| *g >= 0.999) {
        app.mixer.lock().decks[deck].set_stems([1.0; 4], None);
        if let Some(l) = hub.live[deck].lock().clone() {
            l.set_gains([1.0; 4], &publish);
        }
        return Ok(());
    }
    // i pulsanti si accendono subito; l'audio cambia appena la vista e' pronta
    {
        let mut m = app.mixer.lock();
        let d = &mut m.decks[deck];
        d.stem_gains = gains;
        d.stem_mask = (0..4).fold(0u8, |mk, s| if gains[s] > 0.001 { mk | (1 << s) } else { mk });
    }
    let (mixer, hubc, dir) = (app.mixer.clone(), hub.inner().clone(), app.dir.clone());
    tauri::async_runtime::spawn_blocking(move || -> Result<(), String> {
        // 1) stem gia' interi in cache
        let cached = {
            let c = hubc.cached[deck].lock().clone();
            match c {
                Some((p, st)) if p == path => Some(st),
                _ => None,
            }
        };
        let cached = match cached {
            Some(st) => Some(st),
            None => {
                if let Some(file) = stems::find_cached(&dir, &path) {
                    let st = Arc::new(stems::load(&file)?);
                    *hubc.cached[deck].lock() = Some((path.clone(), st.clone()));
                    Some(st)
                } else {
                    None
                }
            }
        };
        if let Some(st) = cached {
            let view = stems::mix(&st, gains, sr, frames);
            let mut m = mixer.lock();
            if m.decks[deck].track.as_ref().map(|t| t.path.as_str()) == Some(path.as_str()) && m.decks[deck].stem_gains == gains {
                m.decks[deck].set_stems(gains, Some(Arc::new(view)));
            }
            return Ok(());
        }
        // 2) separazione progressiva (solo se questo PC regge il tempo reale)
        if !realtime_ok() {
            return Err("Stem non ancora preparati: su questo PC vanno preparati prima (clic destro sul brano → Crea stem)".into());
        }
        let live = stems_live(&mixer, &hubc, deck)?;
        live.set_gains(gains, &publish);
        hubc.wake();
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Effetto su una sola parte del brano: `mask` = stem scelti (bit 1 batteria, 2 basso, 4 altro, 8 voce); 0 = tutto il deck.
/// Costruisce la vista dei soli stem scelti (ai loro volumi attuali); servono gli stem gia' preparati.
#[tauri::command]
async fn deck_part(app: State<'_, App>, hub: State<'_, Arc<stems::Hub>>, deck: usize, mask: u8) -> Result<(), String> {
    if deck >= NUM_DECKS {
        return Err("deck non valido".into());
    }
    let (path, sr, frames, gains) = {
        let m = app.mixer.lock();
        let Some(t) = m.decks[deck].track.clone() else { return Err("nessun brano".into()) };
        (t.path.clone(), m.sr, t.frames(), m.decks[deck].stem_gains)
    };
    if mask == 0 {
        app.mixer.lock().decks[deck].set_part(path, None, 0);
        return Ok(());
    }
    let (mixer, hubc, dir) = (app.mixer.clone(), hub.inner().clone(), app.dir.clone());
    tauri::async_runtime::spawn_blocking(move || -> Result<(), String> {
        let cached = { let c = hubc.cached[deck].lock().clone(); match c { Some((p, st)) if p == path => Some(st), _ => None } };
        let st = match cached {
            Some(st) => st,
            None => match stems::find_cached(&dir, &path) {
                Some(file) => { let st = Arc::new(stems::load(&file)?); *hubc.cached[deck].lock() = Some((path.clone(), st.clone())); st }
                None => return Err("Stem non preparati per questo brano: clic destro sul brano → Crea stem".into()),
            },
        };
        let g = [0, 1, 2, 3].map(|s| if mask & (1 << s) != 0 { gains[s] } else { 0.0 });
        let view = stems::mix(&st, g, sr, frames);
        let mut m = mixer.lock();
        if m.decks[deck].track.as_ref().map(|t| t.path.as_str()) == Some(path.as_str()) {
            m.decks[deck].set_part(path, Some(Arc::new(view)), mask);
        }
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}

// ---------------------------------------------------------------- analisi in background

/// Coda di analisi: i brani messi in playlist vengono analizzati (bpm, chiave, beatgrid, forma d'onda) e salvati nel
/// database, cosi' il caricamento sul deck non deve rifare l'analisi.
#[derive(Default)]
struct AnalysisQueue {
    pending: Mutex<std::collections::VecDeque<String>>,
    workers: std::sync::atomic::AtomicUsize,
    total: std::sync::atomic::AtomicUsize,
    done: std::sync::atomic::AtomicUsize,
}

fn queue_analysis(app: &tauri::AppHandle, q: &Arc<AnalysisQueue>, lib: &Arc<Library>, paths: Vec<String>) {
    use std::sync::atomic::Ordering::SeqCst;
    {
        let mut p = q.pending.lock();
        for path in paths {
            if lib.analysis_get(&path).is_none() && !p.contains(&path) {
                p.push_back(path);
                q.total.fetch_add(1, SeqCst);
            }
        }
    }
    let want = std::thread::available_parallelism().map_or(2, |n| n.get().saturating_sub(1).clamp(1, 4));
    while q.workers.load(SeqCst) < want && !q.pending.lock().is_empty() {
        q.workers.fetch_add(1, SeqCst);
        let (q, lib, app) = (q.clone(), lib.clone(), app.clone());
        std::thread::spawn(move || {
            stems::background_priority();
            loop {
                let Some(path) = q.pending.lock().pop_front() else { break };
                if lib.analysis_get(&path).is_none() {
                    emit_progress(&app, &path, 0);
                    match decode::decode_file(&path, 44100) {
                        Ok(data) => {
                            run_analysis(&app, &lib, &path, &data, 44100, true);
                        }
                        Err(_) => emit_progress(&app, &path, 100),
                    }
                }
                let done = q.done.fetch_add(1, SeqCst) + 1;
                let _ = app.emit("analysis-progress", (done, q.total.load(SeqCst)));
            }
            if q.workers.fetch_sub(1, SeqCst) == 1 {
                // ultimo worker: azzera i contatori per il prossimo giro
                q.total.store(0, SeqCst);
                q.done.store(0, SeqCst);
                let _ = app.emit("analysis-progress", (0usize, 0usize));
            }
        });
    }
}

/// Analizza brani (ids della libreria) in background.
#[tauri::command]
fn analyze_tracks(app: tauri::AppHandle, lib: State<'_, Arc<Library>>, q: State<'_, Arc<AnalysisQueue>>, ids: Vec<i64>) {
    let paths = lib.paths_of(&ids);
    // richiesta esplicita sui brani scelti: si rifa' anche se l'analisi salvata e' valida
    for p in &paths {
        lib.analysis_forget(p);
    }
    queue_analysis(&app, q.inner(), lib.inner(), paths);
}

/// Analizza tutti i brani di una playlist.
#[tauri::command]
fn analyze_playlist(app: tauri::AppHandle, lib: State<'_, Arc<Library>>, q: State<'_, Arc<AnalysisQueue>>, id: i64) {
    let paths = lib.playlist_paths(id);
    queue_analysis(&app, q.inner(), lib.inner(), paths);
}

// ---------------------------------------------------------------- Ableton Link

/// Stato di Ableton Link per l'interfaccia (da richiedere spesso: serve anche alla fase dei battiti).
#[tauri::command]
fn link_state(app: State<'_, App>) -> link::LinkInfo {
    app.link.info()
}

/// Accende o spegne Link e sceglie il modo (0 SEGUI, 1 GUIDA) e la correzione di fase in millisecondi. All'accensione il tempo di Link parte
/// da quello del deck guida, se suona; se in rete c'e' gia' una sessione, Link adotta quella.
#[tauri::command]
fn link_set(app: State<'_, App>, enabled: bool, mode: u8, offset_ms: f64) {
    use std::sync::atomic::Ordering::Relaxed;
    app.link.mode.store(if mode == link::MODE_LEAD { link::MODE_LEAD } else { link::MODE_FOLLOW }, Relaxed);
    app.link.offset_us.store((offset_ms.clamp(-500.0, 500.0) * 1000.0) as i64, Relaxed);
    if enabled && !app.link.enabled() {
        if let Some(b) = app.mixer.lock().leader_bpm() {
            app.link.set_tempo(b);
        }
    }
    app.link.enable(enabled);
}

/// Cambia il tempo di tutta la sessione Link.
#[tauri::command]
fn link_tempo(app: State<'_, App>, bpm: f64) {
    if bpm.is_finite() {
        app.link.set_tempo(bpm);
    }
}

/// Allinea la battuta di Link a quella del deck guida (sposta la linea del tempo di tutti i partecipanti).
#[tauri::command]
fn link_align(app: State<'_, App>) -> bool {
    app.mixer.lock().link_align_to_leader()
}

// ---------------------------------------------------------------- manutenzione della libreria: file mancanti e doppioni

/// Brani della libreria il cui file non c'e' piu'.
#[tauri::command]
async fn lib_missing(lib: State<'_, Arc<Library>>) -> Result<Vec<library::MissingTrack>, String> {
    let l = lib.inner().clone();
    tauri::async_runtime::spawn_blocking(move || l.missing_tracks()).await.map_err(|e| e.to_string())
}

#[derive(Serialize)]
struct RelinkScan {
    found: Vec<library::RelinkMatch>,
    left: usize,
}

/// Cerca in una cartella i file dei brani mancanti `ids` (non cambia nulla: l'interfaccia mostra l'anteprima).
#[tauri::command]
async fn lib_relink_scan(lib: State<'_, Arc<Library>>, folder: String, ids: Vec<i64>) -> Result<RelinkScan, String> {
    let l = lib.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let missing: Vec<library::MissingTrack> = l.missing_tracks().into_iter().filter(|m| ids.contains(&m.id)).collect();
        let (found, left) = l.relink_scan(&folder, &missing);
        RelinkScan { found, left }
    })
    .await
    .map_err(|e| e.to_string())
}

/// Applica i ricollegamenti scelti (id del brano, nuovo percorso). Anche le copertine scaricate seguono il file.
#[tauri::command]
fn lib_relink_apply(st: State<'_, App>, lib: State<'_, Arc<Library>>, pairs: Vec<(i64, String)>) -> usize {
    let done = lib.relink_apply(&pairs);
    for (old, new) in &done {
        let (a, b) = (covers::cache_file(&st.dir, old), covers::cache_file(&st.dir, new));
        if a.exists() && !b.exists() {
            let _ = std::fs::rename(a, b);
        }
    }
    done.len()
}

/// Gruppi di doppioni (stesso titolo e artista, durata simile).
#[tauri::command]
async fn lib_duplicates(lib: State<'_, Arc<Library>>) -> Result<Vec<Vec<library::DupTrack>>, String> {
    let l = lib.inner().clone();
    tauri::async_runtime::spawn_blocking(move || l.duplicates()).await.map_err(|e| e.to_string())
}

/// Unisce i doppioni in un solo brano (le playlist passano a quello tenuto; i file restano sul disco).
#[tauri::command]
fn lib_merge(lib: State<'_, Arc<Library>>, keep: i64, remove: Vec<i64>) -> usize {
    lib.merge_tracks(keep, &remove)
}

/// Toglie brani dalla libreria e dalle playlist (i file restano sul disco).
#[tauri::command]
fn lib_forget(lib: State<'_, Arc<Library>>, ids: Vec<i64>) -> usize {
    lib.forget_tracks(&ids)
}

// ---------------------------------------------------------------- esplora risorse

#[derive(Serialize)]
struct FsNode {
    name: String,
    path: String,
}

/// Unita' del computer e cartelle utente piu' comuni.
#[tauri::command]
fn fs_roots() -> Vec<FsNode> {
    let mut out = vec![];
    if let Some(home) = std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME")) {
        let home = std::path::PathBuf::from(home);
        for (label, sub) in [("Musica", "Music"), ("Desktop", "Desktop"), ("Download", "Downloads"), ("Documenti", "Documents")] {
            let p = home.join(sub);
            if p.is_dir() {
                out.push(FsNode { name: label.into(), path: p.to_string_lossy().into_owned() });
            }
        }
    }
    // su Android HOME non esiste: le cartelle dell'utente stanno nell'archivio condiviso
    #[cfg(target_os = "android")]
    for (label, sub) in [("Musica", "Music"), ("Download", "Download"), ("Documenti", "Documents"), ("Archivio interno", "")] {
        let p = std::path::Path::new("/storage/emulated/0").join(sub);
        if p.is_dir() {
            out.push(FsNode { name: label.into(), path: p.to_string_lossy().trim_end_matches('/').to_string() });
        }
    }
    #[cfg(windows)]
    for c in b'A'..=b'Z' {
        let root = format!("{}:\\", c as char);
        if std::path::Path::new(&root).exists() {
            out.push(FsNode { name: format!("Unità ({}:)", c as char), path: root });
        }
    }
    #[cfg(not(windows))]
    out.push(FsNode { name: "/".into(), path: "/".into() });
    out
}

fn hidden(e: &std::fs::DirEntry) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        if let Ok(m) = e.metadata() {
            return m.file_attributes() & 0x6 != 0; // nascosto o di sistema
        }
    }
    e.file_name().to_string_lossy().starts_with('.')
}

/// Sottocartelle di una cartella.
#[tauri::command]
fn fs_list(path: String) -> Vec<FsNode> {
    let Ok(rd) = std::fs::read_dir(&path) else { return vec![] };
    let mut v: Vec<FsNode> = rd
        .filter_map(|e| e.ok())
        .filter(|e| e.path().is_dir() && !hidden(e))
        .map(|e| FsNode { name: e.file_name().to_string_lossy().into_owned(), path: e.path().to_string_lossy().into_owned() })
        .collect();
    v.sort_by_key(|n| n.name.to_lowercase());
    v
}

fn audio_files(folder: &str, recursive: bool) -> Vec<String> {
    let mut v: Vec<String> = if recursive {
        walkdir::WalkDir::new(folder)
            .into_iter()
            .filter_map(|e| e.ok())
            .filter(|e| e.file_type().is_file() && library::is_audio(e.path()))
            .map(|e| e.path().to_string_lossy().into_owned())
            .collect()
    } else {
        std::fs::read_dir(folder)
            .map(|rd| {
                rd.filter_map(|e| e.ok())
                    .filter(|e| e.path().is_file() && !hidden(e) && library::is_audio(&e.path()))
                    .map(|e| e.path().to_string_lossy().into_owned())
                    .collect()
            })
            .unwrap_or_default()
    };
    v.sort_by_key(|p| p.to_lowercase());
    v
}

/// Brani audio contenuti in una cartella (senza sottocartelle).
#[tauri::command]
async fn fs_tracks(lib: State<'_, Arc<Library>>, path: String) -> Result<Vec<LibTrack>, String> {
    let l = lib.inner().clone();
    tauri::async_runtime::spawn_blocking(move || l.tracks_for_paths(&audio_files(&path, false))).await.map_err(|e| e.to_string())
}

/// Aggiunge a una playlist tutti i brani di una cartella, sottocartelle comprese, e li fa analizzare.
#[tauri::command]
async fn playlist_add_folder(
    app: tauri::AppHandle,
    st: State<'_, App>,
    lib: State<'_, Arc<Library>>,
    q: State<'_, Arc<AnalysisQueue>>,
    id: i64,
    folder: String,
) -> Result<usize, String> {
    let l = lib.inner().clone();
    let tracks = tauri::async_runtime::spawn_blocking(move || {
        let t = l.tracks_for_paths(&audio_files(&folder, true));
        let ids: Vec<i64> = t.iter().map(|t| t.id).collect();
        l.playlist_add(id, &ids);
        t
    })
    .await
    .map_err(|e| e.to_string())?;
    queue_analysis(&app, q.inner(), lib.inner(), tracks.iter().map(|t| t.path.clone()).collect());
    cover_auto(&app, st.dir.clone(), lib.inner().clone(), tracks.iter().map(|t| t.id).collect());
    Ok(tracks.len())
}

// ---------------------------------------------------------------- anteprima (cuffia)

/// Ascolta un brano sull'uscita di anteprima. `start` e' la posizione di partenza (0..1). Se il brano e' gia'
/// analizzato la sua loudness viene portata a -14 LUFS, cosi' le anteprime hanno tutte lo stesso volume.
#[tauri::command]
async fn preview_play(lib: State<'_, Arc<Library>>, pv: State<'_, Arc<Previewer>>, path: String, start: f64) -> Result<(), String> {
    let sr = pv.sample_rate();
    if sr == 0 {
        return Err("Nessuna uscita per l'anteprima: scegli un dispositivo in Impostazioni audio".into());
    }
    let (l, p, pvc) = (lib.inner().clone(), path.clone(), pv.inner().clone());
    tauri::async_runtime::spawn_blocking(move || -> Result<(), String> {
        let data = decode::decode_file(&p, sr)?;
        let gain = l
            .analysis_get(&p)
            .filter(|a| a.loudness > -69.0)
            .map_or(0.8, |a| {
                let g = 10f64.powf((engine::REFERENCE_LUFS - a.loudness).clamp(-12.0, 9.0) / 20.0) as f32;
                (g * 0.8).min(0.8 / a.peak.max(0.01))
            });
        pvc.play(&p, data, start, gain);
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
fn preview_stop(pv: State<'_, Arc<Previewer>>) {
    pv.stop()
}

#[tauri::command]
fn preview_seek(pv: State<'_, Arc<Previewer>>, frac: f64) {
    pv.seek(frac)
}

#[tauri::command]
fn preview_state(pv: State<'_, Arc<Previewer>>) -> PreviewState {
    pv.state()
}

// ---------------------------------------------------------------- impostazioni audio

fn settings_path(app: &App) -> std::path::PathBuf {
    app.dir.join("audio.json")
}

/// file passati da riga di comando (o "Apri con"): vengono caricati sui deck all'avvio
#[tauri::command]
fn startup_files() -> Vec<String> {
    std::env::args().skip(1).filter(|a| std::path::Path::new(a).is_file()).collect()
}

#[derive(Serialize)]
struct AudioListFull {
    #[serde(flatten)]
    list: audio::AudioList,
    /// dispositivo scelto per l'anteprima (None = predefinito) e se l'uscita e' attiva
    preview_device: Option<String>,
    preview_ok: bool,
    /// dispositivi Windows (WASAPI) per le cuffie: l'anteprima usa sempre quelli, anche se l'uscita principale e' ASIO
    preview_devices: Vec<String>,
}

/// stato dell'uscita attiva, senza interrogare i driver (con ASIO farlo ferma l'audio)
#[tauri::command]
fn audio_current(app: State<'_, App>) -> audio::AudioInfo {
    app.audio.current()
}

#[tauri::command]
fn audio_info(app: State<'_, App>, pv: State<'_, Arc<Previewer>>, driver: Option<String>) -> AudioListFull {
    let preview_devices = audio::device_names(&cpal::default_host());
    AudioListFull { list: app.audio.list(driver), preview_device: pv.device.lock().clone(), preview_ok: pv.sample_rate() > 0, preview_devices }
}

#[tauri::command]
async fn audio_set(app: State<'_, App>, pv: State<'_, Arc<Previewer>>, settings: audio::Settings) -> Result<audio::AudioInfo, String> {
    if app.mixer.lock().rec.is_some() {
        return Err("Ferma la registrazione prima di cambiare le impostazioni audio".into());
    }
    // la riconfigurazione puo' ricampionare i brani caricati: fuori dal thread UI
    let info = app.audio.reconfigure(settings.clone())?;
    // uscita di anteprima: se non si apre resta spenta, senza compromettere l'uscita principale
    let preview_err = pv.reopen(settings.preview_device.clone().filter(|d| !d.is_empty())).err();
    let mut settings = settings;
    if settings.driver.as_deref().map_or(false, |d| !d.eq_ignore_ascii_case(&info.driver)) {
        settings.driver = None;
        settings.device = None;
        settings.sample_rate = None;
        settings.buffer = None;
    }
    let _ = std::fs::write(settings_path(&app), serde_json::to_string_pretty(&settings).unwrap_or_default());
    let mut info = info;
    if let Some(e) = preview_err {
        info.error = Some(format!("uscita anteprima: {e}"));
    }
    Ok(info)
}

// ---------------------------------------------------------------- registrazione (licenza)

#[cfg_attr(mobile, tauri::mobile_entry_point)]
/// Se SpinLab e' stato lanciato come lettore di un plugin (`--vst-probe`), fa quel lavoro e dice che non serve aprire l'app.
pub fn vst_probe_main() -> bool {
    vsthost::probe_main()
}

/// Registro degli errori (panic Rust ed errori JS) in `crash.log` nella cartella dati: dopo un blocco si capisce cosa e' successo.
static CRASH_LOG: std::sync::OnceLock<std::path::PathBuf> = std::sync::OnceLock::new();
fn crash_write(kind: &str, msg: &str) {
    use std::io::Write;
    let Some(p) = CRASH_LOG.get() else { return };
    if std::fs::metadata(p).map(|m| m.len() > 512 * 1024).unwrap_or(false) {
        let _ = std::fs::rename(p, p.with_extension("old"));
    }
    let t = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
    if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(p) {
        let _ = writeln!(f, "[{t}] {kind} v{} {}", env!("CARGO_PKG_VERSION"), msg.replace('\n', " | "));
    }
}
#[tauri::command]
fn log_js_error(msg: String) {
    crash_write("js", &msg.chars().take(600).collect::<String>());
}

pub fn run() {
    let builder = tauri::Builder::default().plugin(tauri_plugin_dialog::init()).on_window_event(|window, event| {
        // chiudendo la finestra principale si chiude tutto: l'uscita video (una finestra a parte, magari a schermo intero su un altro
        // monitor) non deve restare aperta tenendo vivo il programma
        if window.label() == "main" && matches!(event, tauri::WindowEvent::CloseRequested { .. } | tauri::WindowEvent::Destroyed) {
            video::shutdown(window.app_handle());
        }
    });
    // link esterni (donazioni con PayPal, sito) nel browser di sistema: solo desktop
    #[cfg(desktop)]
    let builder = builder.plugin(tauri_plugin_opener::init());
    builder
        .setup(|app| {
            // Gli stati leggeri si registrano per primi: l'interfaccia puo' chiamare i comandi mentre il resto di
            // `setup` (audio, libreria) e' ancora in corso, soprattutto su Android dove la libreria e' lenta da aprire.
            let q = Arc::new(AnalysisQueue::default());
            app.manage(q.clone());
            app.manage(Arc::new(StemQueue::default()));
            app.manage(RecState::default());
            app.manage(LiveState::default());
            app.manage(McCancel::default());
            app.manage(EditorState::default());
            if let Ok(d) = app.path().app_data_dir() {
                let _ = std::fs::create_dir_all(&d);
                let _ = CRASH_LOG.set(d.join("crash.log"));
                let prev = std::panic::take_hook();
                std::panic::set_hook(Box::new(move |info| {
                    let th = std::thread::current();
                    crash_write("panic", &format!("[{}] {}", th.name().unwrap_or("?"), info));
                    prev(info);
                }));
            }
            if let Some(bad) = app.path().app_data_dir().ok().and_then(|d| vsthost::guard_recover(&d)) {
                eprintln!("[{:.0}] la finestra del plugin {} ha fatto cadere l'app: non si aprira' piu'", engine::now_ms(), bad);
            }
            // separazione degli stem in tempo reale per i deck (il thread parte piu' sotto, a mixer pronto)
            let hub = stems::Hub::new();
            app.manage(hub.clone());
            let dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&dir)?;
            stem_cfg_load(&dir);
            let saved: audio::Settings = std::fs::read_to_string(dir.join("audio.json"))
                .ok()
                .and_then(|t| serde_json::from_str(&t).ok())
                .unwrap_or_default();
            // se le impostazioni salvate non funzionano piu' (dispositivo scollegato) usa quelle predefinite
            let aud = audio::Audio::start(&saved).or_else(|_| audio::Audio::start(&audio::Settings::default()))?;
            let mixer = aud.mixer.clone();
            // Ableton Link: spento finche' l'utente non lo accende
            let link_shared = link::LinkShared::new();
            mixer.lock().link = Some(link::LinkAudio::new(link_shared.clone()));
            app.manage(App { mixer, audio: aud, dir: dir.clone(), link: link_shared });
            // batteria: ricarica il kit salvato e apre l'ingresso MIDI
            {
                let st = app.state::<App>();
                let (mx, d2) = (st.mixer.clone(), st.dir.clone());
                midi::start(mx.clone(), Some(app.handle().clone()));
                std::thread::spawn(move || load_kit(&mx, &d2));
            }
            let bus = app.state::<App>().mixer.lock().cue_bus.clone();
            app.manage(Arc::new(Previewer::start(saved.preview_device.clone().filter(|d| !d.is_empty()), bus, app.state::<App>().audio.inline.clone())));
            let lib = Library::open(&dir.join("library.db"))?;
            lib.prune_orphans();
            app.manage(Arc::new(lib));
            #[cfg(not(target_os = "android"))]
            {
                let st = app.state::<App>();
                flxdisp::start(st.mixer.clone(), app.state::<Arc<Library>>().inner().clone(), st.dir.clone());
            }
            {
                let mx = app.state::<App>().mixer.clone();
                let (mx2, mx3, mx4, mx5, h) = (mx.clone(), mx.clone(), mx.clone(), mx.clone(), app.handle().clone());
                let (h2, h3) = (h.clone(), h.clone());
                hub.spawn(dir.clone(), stems::Callbacks {
                    publish: Box::new(stem_publish(mx)),
                    deck_pos: Box::new(move |d| {
                        let m = mx2.lock();
                        let dk = &m.decks[d];
                        dk.track.as_ref().map(|_| (dk.pos_sec(), dk.playing, dk.stems_active() || dk.z_on))
                    }),
                    progress: Box::new(move |_, path, pct, gpu| { let _ = h2.emit("stems-progress", (path.to_string(), pct, gpu)); }),
                    busy: Box::new(|| LOADING.load(std::sync::atomic::Ordering::SeqCst) > 0),
                    finished: Box::new(move |path, ok| { let _ = h3.emit("stems-ready", (path.to_string(), ok)); }),
                    zwant: Box::new(move |d, path| mx4.lock().decks[d].z.as_ref().map_or(false, |z| z.path == path && z.is_live())),
                    zfeed: Box::new(move |d, path, a, data| z_feed(&mx5, d, path, a, data)),
                });
                let _ = &mx3;
                // il modello si carica subito in background: al primo uso degli stem e' gia' pronto
                let model = stems::model_path(&dir);
                let d4 = dir.clone();
                std::thread::spawn(move || {
                    stems::background_priority();
                    stems::warm(&model);
                    // prima misura della velocita' (poi si rifa solo su richiesta dalle impostazioni)
                    if stem_speed() <= 0.0 && model.exists() {
                        if let Err(e) = stem_bench(&d4) {
                            eprintln!("stem: bench non riuscito: {e}");
                        }
                    }
                });
            }
            // i brani gia' in playlist ma non ancora analizzati vengono analizzati subito, in background
            let (h, l) = (app.handle().clone(), app.state::<Arc<Library>>().inner().clone());
            let paths = l.all_playlist_paths();
            queue_analysis(&h, &q, &l, paths);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            load_track, deck_cmd, fx_set, mixer_cmd, pad_load, pad_cmd, get_state, lib_scan, lib_add_files,
            lib_search, lib_update_tags, phrases_get, phrases_save, stems_wave, lib_remove, playlists, playlist_create, playlist_rename, playlist_delete,
            playlist_add, cover_auto_set, playlist_remove, playlist_move, audio_info, audio_set, startup_files, grid_cmd,
            fs_roots, fs_list, fs_tracks, playlist_add_folder, analyze_tracks, analyze_playlist,
            preview_play, preview_stop, preview_seek, preview_state,
            stems_queue, stems_queue_playlist, stems_queue_path, stems_have, stems_cfg, stems_cfg_set, stems_bench_cmd, stems_delete, deck_stems, stems_auto, track_art, link_state, link_set, link_tempo, link_align, lib_missing, lib_relink_scan, lib_relink_apply, lib_duplicates, lib_merge, lib_forget, smart_list, smart_save, smart_delete, smart_search, smart_count, cues_sync, cue_meta, cover_fetch, cover_candidates, cover_set, cover_remove,
            drum_load, drum_cmd, drum_save, zmix_set, zmix_style, zmix_prepare, seq_set, seq_run, seq_fx_set, deck_part, flxdisp_active, log_js_error, midi_state, midi_send_long, midi_ports, midi_out_info, midi_out_select, midi_send, midi_map_get, midi_map_set, write_text_file, audio_current, rec_start, rec_stop, live_start, live_stop, live_status, mixcloud_upload, mixcloud_cancel, inst_editor_open, inst_editor_allow, inst_editor_close, inst_editor_is_open, inst_midi, inst_sync, inst_scan, inst_cached, inst_load, inst_unload, inst_note, inst_panic, inst_vol,
            video::video_monitors, video::video_open, video::video_close, video::video_is_open, video::video_log, video::video_proxy, video::video_cleanup, video::video_hw, video::video_bench_clip, video::video_bench_clean, video::video_bench_decode, video::video_rec_prepare, video::video_rec_start, video::video_rec_frame, video::video_rec_stop, video::video_rec_mux
        ])
        .build(tauri::generate_context!())
        .expect("errore avvio SpinLab")
        .run(|_app, event| {
            // all'uscita i LED del controller restano come sono: li spegniamo noi
            #[cfg(not(target_os = "android"))]
            if let tauri::RunEvent::Exit = event {
                flxdisp::shutdown();
            }
            #[cfg(target_os = "android")]
            let _ = event;
        });
}

#[cfg(test)]
mod pad_tempo_tests {
    use super::*;

    #[test]
    fn bpm_from_file_name() {
        assert_eq!(bpm_from_name("electro-drums_132bpm"), Some(132.0));
        assert_eq!(bpm_from_name("Loop 128 BPM"), Some(128.0));
        assert_eq!(bpm_from_name("break-87.5bpm-Am"), Some(87.5));
        assert_eq!(bpm_from_name("kick"), None);
        assert_eq!(bpm_from_name("bpm"), None);
    }

    /// un loop corto (meno del minimo del rilevatore dei battiti) e' riconosciuto con il suo tempo anche senza BPM nel nome
    #[test]
    fn short_loop_tempo_is_detected() {
        let sr = 44100;
        let bpm = 132.0;
        let spb = (60.0 / bpm * sr as f64) as usize;
        let frames = spb * 16;
        let mut data = vec![0f32; frames * 2];
        for b in 0..16 {
            for k in 0..2000 {
                let v = (-(k as f32) / 300.0).exp() * (k as f32 * 0.03).sin();
                data[(b * spb + k) * 2] = v;
                data[(b * spb + k) * 2 + 1] = v;
            }
        }
        let (b, fb, looped) = sample_tempo(&data, sr, "loop");
        assert!((b - bpm).abs() < 0.5, "bpm {b}");
        assert!(fb == 0.0 && looped);
    }
}
