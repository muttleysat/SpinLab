//! Sequencer a step per la batteria: una griglia di righe (una per pad della batteria) e fino a 64 step, che gira nel motore audio
//! campione per campione e resta a tempo con il brano che suona.
//!
//! Il tempo e la fase arrivano dal chiamante come `Option<(bpm, posizione nella battuta in battiti 0..4)>`: quella del deck guida (AUTO),
//! di un deck scelto, oppure niente (tempo libero, scelto dall'utente). La posizione del sequencer e' continua (`beat`, in battiti dall'inizio
//! del pattern) e segue la fase del riferimento con una correzione dolce a ogni blocco, cosi' non ci sono salti udibili; solo se l'errore supera
//! mezzo battito (per esempio quando parte un brano a sequencer gia' acceso) la posizione si riallinea di colpo.
//!
//! Per ogni blocco audio `block` restituisce i colpi da suonare con il loro scarto in campioni: il motore suona la batteria a tratti e
//! fa partire il colpo esattamente li' (niente ritardo di un blocco).

use crate::engine::NUM_DRUMS;

pub const MAX_STEPS: usize = 64;

/// Un colpo da suonare nel blocco: (scarto in campioni dall'inizio del blocco, riga/pad, velocita' 0..1, al contrario)
pub type Hit = (usize, usize, f32, bool);

pub struct Sequencer {
    /// acceso: gira (o aspetta la prima battuta se `armed`)
    pub running: bool,
    /// partenza richiesta: con un brano che suona aspetta l'inizio della prossima battuta, senza riferimento parte subito
    pub armed: bool,
    /// lunghezza del pattern in step (16, 32 o 64)
    pub len: usize,
    /// step per battito: 1 = semiminime, 2 = crome, 4 = semicrome, 8 = biscrome (1/32), 3 / 6 / 12 = terzine di crome / semicrome / biscrome
    pub div: usize,
    /// ritardo degli step dispari, in frazione di step (0 = dritto, ~0,33 = shuffle)
    pub swing: f32,
    /// da dove prende il tempo: 0 = AUTO (guida), 1..=4 = quel deck, 9 = libero
    pub mode: u8,
    /// tempo scelto dall'utente, usato quando non c'e' riferimento
    pub free_bpm: f64,
    /// volume del sequencer e di ogni riga (0..1), moltiplicano la velocita' dei colpi
    pub vol: f32,
    pub row_vol: [f32; NUM_DRUMS],
    /// griglia e lunghezza propri di ogni riga (0 = quelli generali): permettono per esempio hi-hat in 1/32 e kick in 1/4, o cicli di lunghezza diversa
    pub row_div: [usize; NUM_DRUMS],
    pub row_len: [usize; NUM_DRUMS],
    /// velocita' di ogni step (0 = vuoto, 1..=127); il bit 128 = lo step suona al contrario (reverse)
    pub pat: [[u8; MAX_STEPS]; NUM_DRUMS],
    pub mute: [bool; NUM_DRUMS],
    pub solo: [bool; NUM_DRUMS],
    /// posizione in battiti dall'inizio del pattern
    beat: f64,
    /// ultimo step suonato (assoluto): ogni step suona una sola volta anche se la posizione viene corretta all'indietro
    last_fired: [i64; NUM_DRUMS],
    prev_phase: Option<f64>,
    /// per l'interfaccia
    pub bpm_now: f64,
    pub step_now: i32,
    pub row_step: [i32; NUM_DRUMS],
    pub following: bool,
}

impl Default for Sequencer {
    fn default() -> Self {
        Sequencer {
            running: false,
            armed: false,
            len: 16,
            div: 4,
            swing: 0.0,
            mode: 0,
            free_bpm: 120.0,
            vol: 1.0,
            row_vol: [1.0; NUM_DRUMS],
            row_div: [0; NUM_DRUMS],
            row_len: [0; NUM_DRUMS],
            pat: [[0; MAX_STEPS]; NUM_DRUMS],
            mute: [false; NUM_DRUMS],
            solo: [false; NUM_DRUMS],
            beat: 0.0,
            last_fired: [-1; NUM_DRUMS],
            prev_phase: None,
            bpm_now: 120.0,
            step_now: -1,
            row_step: [-1; NUM_DRUMS],
            following: false,
        }
    }
}

impl Sequencer {
    pub fn start(&mut self) {
        if !self.running {
            self.running = true;
            self.armed = true;
            self.prev_phase = None;
            self.beat = 0.0;
            self.last_fired = [-1; NUM_DRUMS];
            self.step_now = -1;
        }
    }

    pub fn stop(&mut self) {
        self.running = false;
        self.armed = false;
        self.prev_phase = None;
        self.step_now = -1;
        self.row_step = [-1; NUM_DRUMS];
    }

    /// posizione in battiti (per gli effetti a tempo della mandata)
    pub fn beat_pos(&self) -> f64 {
        self.beat
    }

    fn audible(&self, row: usize) -> bool {
        if self.solo.iter().any(|&s| s) { self.solo[row] } else { !self.mute[row] }
    }

    /// Un blocco di `frames` campioni a `sr` Hz. `rf` = (bpm, posizione nella battuta 0..4) del riferimento, se c'e'.
    /// Riempie `hits` con i colpi del blocco, in ordine di tempo.
    pub fn block(&mut self, frames: usize, sr: u32, rf: Option<(f64, f64)>, hits: &mut Vec<Hit>) {
        hits.clear();
        let rf = rf.filter(|r| r.0 > 1.0);
        self.following = rf.is_some();
        let bpm = rf.map_or(self.free_bpm, |r| r.0).clamp(20.0, 300.0);
        self.bpm_now = bpm;
        if !self.running || frames == 0 || sr == 0 {
            return;
        }
        let len = self.len.clamp(1, MAX_STEPS);
        let div = self.div.clamp(1, 12);
        if self.armed {
            match rf {
                // senza brano parte subito dal primo step
                None => {
                    self.armed = false;
                    self.beat = 0.0;
                    self.last_fired = [-1; NUM_DRUMS];
                }
                // con un brano parte sull'inizio della battuta: la fase torna verso 0 quando la battuta ricomincia
                Some((_, ph)) => {
                    let wrapped = matches!(self.prev_phase, Some(p) if ph < p - 1.0);
                    self.prev_phase = Some(ph);
                    if !wrapped {
                        return;
                    }
                    // l'inizio della battuta e' passato da meno di un blocco: il primo step parte subito, poi si prosegue in fase
                    self.armed = false;
                    for row in 0..NUM_DRUMS {
                        self.push_row(row, 0, 0, hits);
                        self.last_fired[row] = 0;
                    }
                    self.beat = ph.rem_euclid(4.0);
                }
            }
        } else if let Some((_, ph)) = rf {
            // correzione di fase verso il riferimento (battuta di 4 battiti)
            let cur = self.beat.rem_euclid(4.0);
            let mut e = ph - cur;
            if e > 2.0 { e -= 4.0 } else if e < -2.0 { e += 4.0 }
            if e.abs() > 0.5 { self.beat += e } else { self.beat += e * 0.15 }
        }

        let b0 = self.beat;
        let b1 = b0 + frames as f64 * bpm / 60.0 / sr as f64;
        let sw = self.swing.clamp(0.0, 0.7) as f64;
        for row in 0..NUM_DRUMS {
            let d = self.row_div_of(row) as f64;
            let first = ((b0 * d).floor() as i64 - 1).max(0);
            let last = (b1 * d).ceil() as i64 + 1;
            for s in first..=last {
                if s <= self.last_fired[row] {
                    continue;
                }
                let tb = (s as f64 + if s % 2 == 1 { sw } else { 0.0 }) / d;
                if tb < b0 {
                    // in ritardo (dopo una correzione): suona subito
                    if tb < b0 - 0.5 / d {
                        self.last_fired[row] = s;
                        continue;
                    }
                } else if tb >= b1 {
                    break;
                }
                let off = if b1 > b0 { (((tb - b0) / (b1 - b0)) * frames as f64).max(0.0) as usize } else { 0 };
                self.push_row(row, s, off.min(frames - 1), hits);
                self.last_fired[row] = s;
            }
            self.row_step[row] = ((b1 * d).floor() as i64).rem_euclid(self.row_len_of(row) as i64) as i32;
        }
        hits.sort_by_key(|h| h.0);
        self.beat = b1;
        let d = div as f64;
        self.step_now = ((b1 * d).floor() as i64).rem_euclid(len as i64) as i32;
    }

    pub fn row_div_of(&self, row: usize) -> usize {
        if self.row_div[row] > 0 { self.row_div[row] } else { self.div }.clamp(1, 12)
    }

    pub fn row_len_of(&self, row: usize) -> usize {
        if self.row_len[row] > 0 { self.row_len[row] } else { self.len }.clamp(1, MAX_STEPS)
    }

    fn push_row(&self, row: usize, s: i64, off: usize, hits: &mut Vec<Hit>) {
        let idx = s.rem_euclid(self.row_len_of(row) as i64) as usize;
        let raw = self.pat[row][idx];
        let v = raw & 127;
        if v > 0 && self.audible(row) {
            hits.push((off, row, v as f32 / 127.0 * self.vol * self.row_vol[row], raw & 128 != 0));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SR: u32 = 48000;

    fn run(sq: &mut Sequencer, secs: f64, blk: usize, mut rf: impl FnMut(f64) -> Option<(f64, f64)>) -> Vec<(f64, usize, f32)> {
        let mut out = vec![];
        let mut hits = vec![];
        let mut t = 0.0;
        while t < secs {
            sq.block(blk, SR, rf(t), &mut hits);
            for &(off, row, v, _) in &hits {
                out.push((t + off as f64 / SR as f64, row, v));
            }
            t += blk as f64 / SR as f64;
        }
        out
    }

    #[test]
    fn free_tempo_plays_the_pattern_on_time() {
        let mut s = Sequencer::default();
        s.free_bpm = 120.0; // un battito = 0,5 s, uno step (semicroma) = 0,125 s
        for k in [0, 4, 8, 12] { s.pat[0][k] = 127; } // cassa in quattro
        s.pat[1][4] = 64;
        s.start();
        let hits = run(&mut s, 1.9, 512, |_| None);
        let kicks: Vec<f64> = hits.iter().filter(|h| h.1 == 0).map(|h| h.0).collect();
        assert_eq!(kicks.len(), 4, "una battuta = 4 colpi di cassa: {kicks:?}");
        for (k, t) in kicks.iter().enumerate() {
            assert!((t - k as f64 * 0.5).abs() < 1.0 / SR as f64 + 1e-6, "colpo {k} a {t}, atteso {}", k as f64 * 0.5);
        }
        let sn = hits.iter().find(|h| h.1 == 1).unwrap();
        assert!((sn.0 - 0.5).abs() < 1e-3 && (sn.2 - 64.0 / 127.0).abs() < 1e-6);
        // al secondo giro ricomincia
        let mut s2 = Sequencer::default();
        s2.pat[0][0] = 127;
        s2.start();
        let h = run(&mut s2, 4.1, 512, |_| None);
        assert_eq!(h.len(), 3, "a 120 bpm la battuta dura 2 s: colpi a 0, 2 e 4: {h:?}");
    }

    #[test]
    fn reverse_flag_is_per_step() {
        let mut s = Sequencer::default();
        s.pat[0][0] = 100;
        s.pat[0][1] = 100 | 128;
        s.pat[1][0] = 128; // senza velocita' e' uno step vuoto, anche con il bit del reverse
        s.start();
        let mut hits = vec![];
        let mut all = vec![];
        let mut t = 0.0;
        while t < 0.3 {
            s.block(256, SR, None, &mut hits);
            all.extend(hits.iter().cloned());
            t += 256.0 / SR as f64;
        }
        assert!(all.iter().any(|h| h.1 == 0 && !h.3), "il primo step e' normale");
        assert!(all.iter().any(|h| h.1 == 0 && h.3 && (h.2 - 100.0 / 127.0).abs() < 1e-6), "il secondo step e' al contrario con la sua velocita'");
        assert!(all.iter().all(|h| h.1 != 1), "una riga con il solo bit del reverse non suona");
    }

    #[test]
    fn volume_and_finer_grids() {
        // volume del sequencer e della riga moltiplicano la velocita'
        let mut s = Sequencer::default();
        s.pat[0][0] = 127;
        s.vol = 0.5;
        s.row_vol[0] = 0.5;
        s.start();
        let h = run(&mut s, 0.1, 256, |_| None);
        assert!((h[0].2 - 0.25).abs() < 1e-6, "1 * 0,5 * 0,5: {}", h[0].2);
        // 1/32: 8 step per battito, a 120 bpm uno step dura 62,5 ms
        let mut g = Sequencer::default();
        g.div = 8;
        g.pat[0][0] = 100;
        g.pat[0][1] = 100;
        g.pat[0][2] = 100;
        g.start();
        let h = run(&mut g, 0.3, 256, |_| None);
        let t: Vec<f64> = h.iter().map(|x| x.0).collect();
        assert!(t.len() >= 3 && (t[1] - 0.0625).abs() < 2e-4 && (t[2] - 0.125).abs() < 2e-4, "griglia 1/32: {t:?}");
        // terzine di biscrome: 12 step per battito
        let mut q = Sequencer::default();
        q.div = 12;
        q.pat[0][0] = 100;
        q.pat[0][1] = 100;
        q.start();
        let h = run(&mut q, 0.2, 256, |_| None);
        assert!((h[1].0 - 0.5 / 12.0).abs() < 2e-4, "{:?}", h);
    }

    #[test]
    fn swing_delays_odd_steps_and_mute_solo_work() {
        let mut s = Sequencer::default();
        s.free_bpm = 120.0;
        s.pat[0][0] = 100; s.pat[0][1] = 100;
        s.pat[2][0] = 100;
        s.swing = 0.5;
        s.start();
        let h = run(&mut s, 0.3, 256, |_| None);
        let r0: Vec<f64> = h.iter().filter(|x| x.1 == 0).map(|x| x.0).collect();
        assert!((r0[1] - (1.5 * 0.125)).abs() < 2e-4, "lo step 1 ritardato di mezzo step: {r0:?}");
        s.stop();
        s.mute[2] = true;
        s.start();
        let h = run(&mut s, 0.1, 256, |_| None);
        assert!(h.iter().all(|x| x.1 != 2), "la riga muta non suona");
        s.stop();
        s.mute = [false; NUM_DRUMS];
        s.solo[2] = true;
        s.start();
        let h = run(&mut s, 0.3, 256, |_| None);
        assert!(h.iter().all(|x| x.1 == 2) && !h.is_empty(), "con il solo suona solo quella riga");
    }

    #[test]
    fn starts_on_the_bar_of_the_playing_track_and_follows_its_tempo() {
        let mut s = Sequencer::default();
        s.pat[0][0] = 127;
        s.pat[0][8] = 127;
        s.start();
        // il brano e' a 130 bpm e la battuta ricomincia a t = 3,0 s (posizione 0 in quel momento)
        let bpm = 130.0;
        let bar = 4.0 * 60.0 / bpm;
        let ph0 = 1.7; // all'inizio la fase e' a 1,7 battiti
        let rf = |t: f64| Some((bpm, (ph0 + t * bpm / 60.0).rem_euclid(4.0)));
        let h = run(&mut s, 6.0, 512, rf);
        assert!(!h.is_empty());
        // la battuta ricomincia quando ph0 + t*bpm/60 = 4, 8, ...
        let t_bar = (4.0 - ph0) * 60.0 / bpm;
        let first = h[0].0;
        assert!(first >= t_bar - 1e-6 && first - t_bar < 512.0 / SR as f64 + 1e-6, "parte sulla battuta: {first} vs {t_bar}");
        // i colpi di cassa sono a una battuta di distanza dal quarto step, cioe' a bar/2
        let t2 = h.iter().find(|x| x.0 > first + 0.1).unwrap().0;
        assert!((t2 - first - bar / 2.0).abs() < 0.01, "step 8 a meta' battuta: {} vs {}", t2 - first, bar / 2.0);
        assert!((s.bpm_now - bpm).abs() < 1e-9 && s.following);
    }

    #[test]
    fn stays_in_phase_with_a_slightly_drifting_reference() {
        let mut s = Sequencer::default();
        for k in 0..16 { s.pat[0][k] = 100; }
        s.start();
        // il riferimento va a 128 bpm; quando e' presente la fase e' quella vera, anche dopo una correzione
        let rf = |t: f64| Some((128.0, (0.3 + t * 128.0 / 60.0).rem_euclid(4.0)));
        let h = run(&mut s, 8.0, 480, rf);
        // dopo l'aggancio, ogni colpo cade su un multiplo di mezza... di uno step (0,25 battiti) del riferimento, con la tolleranza di un blocco
        let skip = 1.2;
        for &(t, _, _) in h.iter().filter(|x| x.0 > skip) {
            let beat = 0.3 + t * 128.0 / 60.0;
            let r = (beat * 4.0).rem_euclid(1.0);
            let err = r.min(1.0 - r) / 4.0 * 60.0 / 128.0;
            assert!(err < 0.012, "colpo a {t}: fuori tempo di {err} s");
        }
    }

    #[test]
    fn each_row_can_have_its_own_grid_and_length() {
        let mut sq = Sequencer::default();
        sq.free_bpm = 120.0;
        sq.div = 4;
        for k in 0..16 { sq.pat[0][k] = 100; }
        for k in 0..4 { sq.pat[1][k] = 100; }
        sq.row_div[0] = 8; // riga 0: biscrome
        sq.row_div[1] = 1; // riga 1: semiminime
        sq.row_len[1] = 3; // ciclo di 3 battiti
        sq.start();
        let h = run(&mut sq, 3.9, 256, |_| None);
        let r0: Vec<f64> = h.iter().filter(|x| x.1 == 0).map(|x| x.0).collect();
        let r1: Vec<f64> = h.iter().filter(|x| x.1 == 1).map(|x| x.0).collect();
        assert!((r0[1] - r0[0] - 0.0625).abs() < 2e-3, "riga 0 in 1/32: {r0:?}");
        assert!(r1.len() >= 7 && (r1[1] - r1[0] - 0.5).abs() < 2e-3, "riga 1 a battiti: {r1:?}");
    }
}
