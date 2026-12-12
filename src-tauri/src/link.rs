//! Ableton Link: tempo e fase dei battiti condivisi con altri programmi e dispositivi sulla rete locale (Ableton Live, Traktor, djay,
//! app per telefono...). Usa l'SDK ufficiale (GPL-2.0-or-later) tramite il crate `rusty_link`; su Android e iOS non c'e'.
//!
//! Due modi, scelti dall'utente:
//! - SEGUI: la linea del tempo di Link e' il riferimento; i deck con SYNC acceso ne inseguono tempo e fase dei battiti.
//! - GUIDA: vale il solito deck guida di SpinLab e il suo tempo viene pubblicato su Link (gli altri partecipanti lo seguono).
//!   L'allineamento dei battiti con gli altri non si puo' imporre senza spostare tutti: c'e' un comando esplicito (ALLINEA).

use std::sync::atomic::{AtomicI64, AtomicU8, Ordering};

/// battiti per battuta usati da Link per la fase
pub const QUANTUM: f64 = 4.0;
pub const MODE_FOLLOW: u8 = 0;
pub const MODE_LEAD: u8 = 1;

/// Parte condivisa fra i comandi dell'interfaccia e il thread audio.
pub struct LinkShared {
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    link: rusty_link::AblLink,
    pub mode: AtomicU8,
    /// correzione manuale della fase (microsecondi) per compensare la latenza dell'uscita audio
    pub offset_us: AtomicI64,
}

/// Informazioni per l'interfaccia.
#[derive(serde::Serialize, Default)]
pub struct LinkInfo {
    pub available: bool,
    pub enabled: bool,
    pub mode: u8,
    pub peers: u64,
    pub tempo: f64,
    /// posizione nella battuta (0..4 battiti) adesso
    pub beat: f64,
    pub offset_ms: f64,
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
mod imp {
    use super::*;
    use rusty_link::{AblLink, SessionState};
    use std::sync::Arc;

    impl LinkShared {
        pub fn new() -> Arc<Self> {
            Arc::new(LinkShared { link: AblLink::new(120.0), mode: AtomicU8::new(MODE_FOLLOW), offset_us: AtomicI64::new(0) })
        }
        pub fn enabled(&self) -> bool {
            self.link.is_enabled()
        }
        pub fn enable(&self, on: bool) {
            self.link.enable(on);
        }
        pub fn peers(&self) -> u64 {
            self.link.num_peers()
        }
        /// tempo della sessione (dal thread dell'interfaccia)
        pub fn tempo(&self) -> f64 {
            let mut st = SessionState::new();
            self.link.capture_app_session_state(&mut st);
            st.tempo()
        }
        /// cambia il tempo di tutta la sessione (dal thread dell'interfaccia)
        pub fn set_tempo(&self, bpm: f64) {
            let bpm = bpm.clamp(20.0, 999.0);
            let mut st = SessionState::new();
            self.link.capture_app_session_state(&mut st);
            st.set_tempo(bpm, self.link.clock_micros());
            self.link.commit_app_session_state(&st);
        }
        pub fn info(&self) -> LinkInfo {
            let mut st = SessionState::new();
            self.link.capture_app_session_state(&mut st);
            let now = self.link.clock_micros();
            LinkInfo {
                available: true,
                enabled: self.link.is_enabled(),
                mode: self.mode.load(Ordering::Relaxed),
                peers: self.link.num_peers(),
                tempo: st.tempo(),
                beat: st.beat_at_time(now + self.offset_us.load(Ordering::Relaxed), QUANTUM).rem_euclid(QUANTUM),
                offset_ms: self.offset_us.load(Ordering::Relaxed) as f64 / 1000.0,
            }
        }
    }

    /// Lato thread audio: stato di sessione proprio, senza blocchi.
    pub struct LinkAudio {
        shared: Arc<LinkShared>,
        st: SessionState,
        /// durata del blocco audio in corso: il suono esce con questo ritardo
        pub latency_s: f64,
        pushed: f64,
    }

    impl LinkAudio {
        pub fn new(shared: Arc<LinkShared>) -> Self {
            LinkAudio { shared, st: SessionState::new(), latency_s: 0.0, pushed: 0.0 }
        }
        pub fn follow(&self) -> bool {
            self.shared.mode.load(Ordering::Relaxed) == MODE_FOLLOW && self.shared.link.is_enabled()
        }
        pub fn lead(&self) -> bool {
            self.shared.mode.load(Ordering::Relaxed) == MODE_LEAD && self.shared.link.is_enabled()
        }
        fn time(&self) -> i64 {
            self.shared.link.clock_micros() + (self.latency_s * 1e6) as i64 + self.shared.offset_us.load(Ordering::Relaxed)
        }
        /// (tempo della sessione, fase del battito 0..1) nell'istante in cui si sentira' il blocco in corso
        pub fn reference(&mut self) -> Option<(f64, f64)> {
            if !self.shared.link.is_enabled() {
                return None;
            }
            let t = self.time();
            self.shared.link.capture_audio_session_state(&mut self.st);
            let bpm = self.st.tempo();
            (bpm > 0.0).then(|| (bpm, self.st.beat_at_time(t, QUANTUM).rem_euclid(1.0)))
        }
        /// pubblica il tempo del deck guida (solo se e' cambiato di almeno 0,01 BPM)
        pub fn push_tempo(&mut self, bpm: f64) {
            if !(20.0..=999.0).contains(&bpm) || (bpm - self.pushed).abs() < 0.01 {
                return;
            }
            self.pushed = bpm;
            let t = self.time();
            self.shared.link.capture_audio_session_state(&mut self.st);
            self.st.set_tempo(bpm, t);
            self.shared.link.commit_audio_session_state(&self.st);
        }
        /// porta la battuta di Link in fase con quella del deck guida (`bar_beat` = posizione nella battuta 0..4). Sposta la linea del
        /// tempo di tutta la sessione: va chiesto esplicitamente dall'utente.
        pub fn force_bar_phase(&mut self, bar_beat: f64) {
            let t = self.time();
            self.shared.link.capture_audio_session_state(&mut self.st);
            self.st.force_beat_at_time(bar_beat.rem_euclid(QUANTUM), t, QUANTUM);
            self.shared.link.commit_audio_session_state(&self.st);
        }
    }
}

#[cfg(any(target_os = "android", target_os = "ios"))]
mod imp {
    use super::*;
    use std::sync::Arc;

    impl LinkShared {
        pub fn new() -> Arc<Self> {
            Arc::new(LinkShared { mode: AtomicU8::new(MODE_FOLLOW), offset_us: AtomicI64::new(0) })
        }
        pub fn enabled(&self) -> bool {
            false
        }
        pub fn enable(&self, _on: bool) {}
        pub fn peers(&self) -> u64 {
            0
        }
        pub fn tempo(&self) -> f64 {
            120.0
        }
        pub fn set_tempo(&self, _bpm: f64) {}
        pub fn info(&self) -> LinkInfo {
            LinkInfo::default()
        }
    }

    pub struct LinkAudio {
        pub latency_s: f64,
    }

    impl LinkAudio {
        pub fn new(_shared: Arc<LinkShared>) -> Self {
            LinkAudio { latency_s: 0.0 }
        }
        pub fn follow(&self) -> bool {
            false
        }
        pub fn lead(&self) -> bool {
            false
        }
        pub fn reference(&mut self) -> Option<(f64, f64)> {
            None
        }
        pub fn push_tempo(&mut self, _bpm: f64) {}
        pub fn force_bar_phase(&mut self, _bar_beat: f64) {}
    }
}

pub use imp::LinkAudio;

#[cfg(all(test, not(any(target_os = "android", target_os = "ios"))))]
mod tests {
    use super::*;

    /// due istanze di Link nello stesso processo si trovano da sole sulla rete locale e condividono il tempo
    #[test]
    fn two_peers_find_each_other_and_share_the_tempo() {
        let (a, b) = (LinkShared::new(), LinkShared::new());
        a.enable(true);
        b.enable(true);
        let mut found = false;
        for _ in 0..80 {
            if a.peers() >= 1 && b.peers() >= 1 {
                found = true;
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(100));
        }
        assert!(found, "i due partecipanti non si sono trovati (rete locale o firewall?)");
        a.set_tempo(133.0);
        let mut t = 0.0;
        for _ in 0..50 {
            t = b.tempo();
            if (t - 133.0).abs() < 0.01 {
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(100));
        }
        assert!((t - 133.0).abs() < 0.01, "il tempo non e' arrivato all'altro partecipante: {t}");
        let (ia, ib) = (a.info(), b.info());
        // stessa linea del tempo: la posizione nella battuta coincide entro pochi millisecondi (a 133 BPM un battito dura 451 ms)
        let d = (ia.beat - ib.beat).abs().min(QUANTUM - (ia.beat - ib.beat).abs());
        assert!(d < 0.1, "fase diversa: {} contro {}", ia.beat, ib.beat);
        a.enable(false);
        b.enable(false);
    }
}
