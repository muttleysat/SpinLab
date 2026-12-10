//! Struttura del brano: sezioni di battute intere (intro, build, drop, breakdown, chorus, verse, outro) dalla griglia e dai livelli
//! delle tre bande (bassi, medi, alti) della forma d'onda.
//!
//! Ogni battuta prende il livello medio delle tre bande. Una programmazione dinamica sceglie i tagli che si adattano meglio a quei
//! livelli con meno sezioni possibile (da 8 a 32 battute a passi di 4; 8 e 16 costano meno), cosi' i guizzi brevi non diventano
//! sezioni. La prima e l'ultima possono arrivare a 4 battute (un attacco, una coda). Ogni taglio si sposta fino a 4 battute dove
//! entra o esce il basso; se cambiano anche le percussioni aspetta la cassa sul battito, cosi' un riser prima non conta.
//! Una sezione e' un drop quando basso e livello si avvicinano a quelli della sezione piu' forte del brano, un chorus (il groove
//! principale) quando sono un po' piu' lontani; le altre si chiamano dalla posizione. Le vicine dello stesso tipo si fondono.
//!
//! Il metodo e' quello di openDJ (crates/engine/src/phrases.rs, GPL 2.0 o successiva), adattato ai dati di SpinLab: senza
//! l'armonia (il cromagramma non e' salvato), quindi niente "novelty" e ripetizioni riconosciute dai soli livelli delle bande.

use crate::analysis::Wave;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kind {
    Intro,
    /// Sale verso un drop.
    Build,
    /// Il picco.
    Drop,
    /// Il basso e' sparito (pausa o ponte).
    Breakdown,
    Outro,
    /// Forte ma sotto il picco: il groove principale o un ritornello.
    Chorus,
    /// Una strofa: il basso suona, sotto un ritornello, e torna piu' avanti.
    Verse,
}

impl Kind {
    pub fn name(self) -> &'static str {
        match self {
            Kind::Intro => "intro",
            Kind::Build => "build",
            Kind::Drop => "drop",
            Kind::Breakdown => "breakdown",
            Kind::Outro => "outro",
            Kind::Chorus => "chorus",
            Kind::Verse => "verse",
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Phrase {
    /// Inizio e fine in secondi (la prima parte da 0, l'ultima finisce a fine brano).
    pub start: f64,
    pub end: f64,
    pub kind: Kind,
    /// Intensita' rispetto al resto del brano: 1 (la parte piu' tenue) .. 10 (il picco).
    pub energy: u8,
}

/// Sezione piu' corta e piu' lunga in battute, tranne la prima e l'ultima.
const MIN_BARS: usize = 8;
const MAX_BARS: usize = 32;
/// La prima e l'ultima possono essere piu' corte.
const MIN_EDGE_BARS: usize = 4;
/// Sotto queste battute il brano e' troppo corto per le sezioni.
const MIN_TRACK_BARS: usize = 16;
/// Peso delle bande nell'adattamento: il basso conta di piu', perche' e' quello che cambia in drop e breakdown.
const BAND_WEIGHT: [f32; 3] = [1.5, 1.0, 0.7];
/// Costo di una sezione in piu' (in unita' di livello al quadrato): piu' alto = sezioni piu' lunghe e meno numerose.
const PER_SECTION: f32 = 1.2;
/// Costo di una lunghezza non multipla di 8 battute e di una prima/ultima sezione non multipla di 4.
const NOT_EIGHT: f32 = 0.4;
const NOT_FOUR: f32 = 0.8;
/// Di quanto si puo' spostare un taglio verso dove entra o esce il basso, e quanto grande deve essere il salto.
const SNAP_BARS: usize = 4;
const SNAP_JUMP: f32 = 0.2;
/// La cassa entra (o esce) con il basso quando il lato con le percussioni ne ha almeno tanto di piu', e almeno tante volte.
const KICK_JUMP: f32 = 0.03;
const KICK_RATIO: f32 = 2.0;
/// Un drop: basso e livello almeno questa parte di quelli della sezione piu' forte del brano.
const DROP_SHARE: f32 = 0.85;
/// Un chorus: sotto il drop, ma basso e livello almeno queste parti.
const CHORUS_LOW_SHARE: f32 = 0.6;
const CHORUS_LEVEL_SHARE: f32 = 0.7;
/// Due sezioni le cui battute combaciano almeno cosi' (0..1) sono la stessa parte suonata di nuovo.
const REPEAT_SIM: f32 = 0.8;
/// Differenza fra le bande (media quadratica pesata) a cui due battute smettono di sembrare uguali.
const BAND_APART: f32 = 0.4;
/// Una strofa tiene il basso e buona parte del livello: almeno queste parti di quelli della sezione piu' forte.
const VERSE_LOW_SHARE: f32 = 0.35;
const VERSE_LEVEL_SHARE: f32 = 0.45;

/// Cosa si misura in ogni battuta intera.
#[derive(Clone, Debug)]
struct BarFeatures {
    /// Dove inizia ogni battuta, in secondi.
    starts: Vec<f64>,
    /// Livelli di bassi, medi e alti, ogni banda scalata in modo che le battute forti (90° percentile) valgano 1.
    levels: Vec<[f32; 3]>,
    /// La cassa sul battito (vedi `kick`), scalata allo stesso modo.
    kicks: Vec<f32>,
}

/// Le sezioni di un brano, in ordine; vuote senza griglia o forma d'onda, sotto le 16 battute o se tutto suona uguale.
/// `beats`: i battiti in secondi; `downbeat`: l'indice di un battito che apre la battuta; `duration`: durata in secondi.
pub fn detect(beats: &[f64], downbeat: usize, wave: &Wave, duration: f64) -> Vec<Phrase> {
    let Some(f) = bar_features(beats, downbeat, wave, duration) else { return vec![] };
    let cuts = segment(&f.levels);
    from_cuts(&f, &cuts, duration)
}

/// Le battute del brano e come suonano. None senza griglia o forma d'onda, o sotto le 16 battute.
fn bar_features(beats: &[f64], downbeat: usize, wave: &Wave, duration: f64) -> Option<BarFeatures> {
    let (lo, mid, hi) = (&wave.lo, &wave.mid, &wave.hi);
    let rate = wave.rate as f64;
    if beats.len() < 2 + 4 * MIN_TRACK_BARS || lo.is_empty() || rate <= 0.0 || mid.len() != lo.len() || hi.len() != lo.len() {
        return None;
    }
    let slice = |s: f64| ((s.max(0.0) * rate) as usize).min(lo.len());
    // la prima battuta intera: il primo indice con la fase del «1» il cui battito cade a 0 secondi o dopo
    let mut k0 = downbeat % 4;
    while k0 < beats.len() && beats[k0] < -1e-6 {
        k0 += 4;
    }
    if k0 >= beats.len() {
        return None;
    }
    let at = |k: usize, off: f64| -> f64 {
        let i = k + off.floor() as usize;
        let f = off - off.floor();
        if f == 0.0 { beats[i] } else { beats[i] + f * (beats[i + 1] - beats[i]) }
    };
    let (mut starts, mut levels, mut kicks) = (vec![], vec![], vec![]);
    let mut k = k0;
    while k + 4 < beats.len() {
        let (a, b) = (beats[k], beats[k + 4]);
        if b > duration {
            break;
        }
        let (i, j) = (slice(a), slice(b));
        if i >= j {
            break;
        }
        // i valori sono radici quadrate del livello: al quadrato tornano livelli
        let mut sum = [0f32; 3];
        for x in i..j {
            sum[0] += (lo[x] as f32 / 255.0).powi(2);
            sum[1] += (mid[x] as f32 / 255.0).powi(2);
            sum[2] += (hi[x] as f32 / 255.0).powi(2);
        }
        starts.push(a);
        levels.push(sum.map(|s| s / (j - i) as f32));
        kicks.push(kick(lo, |off| slice(at(k, off))));
        k += 4;
    }
    if levels.len() < MIN_TRACK_BARS {
        return None;
    }
    normalise(&mut levels);
    normalise_one(&mut kicks);
    Some(BarFeatures { starts, levels, kicks })
}

/// Le sezioni che iniziano alle battute `cuts` (crescenti, la prima 0): ognuna si sposta sul basso, poi si chiama; le vicine dello
/// stesso tipo si fondono.
fn from_cuts(f: &BarFeatures, cuts: &[usize], duration: f64) -> Vec<Phrase> {
    let (levels, starts) = (&f.levels, &f.starts);
    let cuts = refine(levels, &f.kicks, cuts);
    let repeats = repeats(levels, &cuts);
    let kinds = classify(levels, &cuts, &repeats);
    let energy = Energy::of(levels);
    let n = levels.len();
    let mut phrases: Vec<Phrase> = vec![];
    let mut first_bars: Vec<usize> = vec![];
    for (i, (&cut, kind)) in cuts.iter().zip(kinds).enumerate() {
        if phrases.last().is_some_and(|p| p.kind == kind) {
            continue;
        }
        phrases.push(Phrase { start: if i == 0 { 0.0 } else { starts[cut] }, end: duration, kind, energy: 0 });
        first_bars.push(cut);
    }
    for i in 0..phrases.len() {
        let end_bar = first_bars.get(i + 1).copied().unwrap_or(n);
        phrases[i].energy = energy.of_bars(levels, first_bars[i], end_bar);
        phrases[i].end = phrases.get(i + 1).map_or(duration, |p| p.start);
    }
    // una sola sezione per tutto il brano non dice niente
    if phrases.len() < 2 {
        phrases.clear();
    }
    phrases
}

/// Quanto due battute si somigliano, 0..1, dai livelli delle bande.
fn bar_sim(levels: &[[f32; 3]], a: usize, b: usize) -> f32 {
    let w: f32 = BAND_WEIGHT.iter().sum();
    let d = ((0..3).map(|k| BAND_WEIGHT[k] * (levels[a][k] - levels[b][k]).powi(2)).sum::<f32>() / w).sqrt();
    (1.0 - d / BAND_APART).clamp(0.0, 1.0)
}

/// Per ogni coppia di sezioni (`cuts`: le loro prime battute), se la seconda suona di nuovo la prima: le battute combaciano, in
/// ordine, almeno `REPEAT_SIM` in media, con fino a 2 battute di gioco su dove e' stata tagliata ciascuna, e nessuna sotto meta'
/// della lunghezza dell'altra.
fn repeats(levels: &[[f32; 3]], cuts: &[usize]) -> Vec<Vec<bool>> {
    let n = levels.len();
    let ends: Vec<usize> = cuts.iter().skip(1).copied().chain([n]).collect();
    let s = cuts.len();
    let mut out = vec![vec![false; s]; s];
    for x in 0..s {
        for y in x + 1..s {
            let (lx, ly) = (ends[x] - cuts[x], ends[y] - cuts[y]);
            if 2 * lx.min(ly) < lx.max(ly) {
                continue;
            }
            let best = (-2i64..=2)
                .filter_map(|shift| {
                    let a0 = cuts[x];
                    let b0 = cuts[y] as i64 + shift;
                    if b0 < 0 {
                        return None;
                    }
                    let b0 = b0 as usize;
                    let len = lx.min(ly).min(n.saturating_sub(b0));
                    (len >= MIN_EDGE_BARS).then(|| (0..len).map(|k| bar_sim(levels, a0 + k, b0 + k)).sum::<f32>() / len as f32)
                })
                .fold(0.0, f32::max);
            if best >= REPEAT_SIM {
                out[x][y] = true;
                out[y][x] = true;
            }
        }
    }
    out
}

/// La scala di energia del brano: l'intensita' delle battute (basso in testa) fra il 5° e il 95° percentile diventa da 1 a 10.
struct Energy {
    low: f32,
    high: f32,
}

impl Energy {
    fn bar(l: &[f32; 3]) -> f32 {
        0.6 * l[0] + 0.2 * l[1] + 0.2 * l[2]
    }

    fn of(levels: &[[f32; 3]]) -> Self {
        let mut v: Vec<f32> = levels.iter().map(Self::bar).collect();
        v.sort_by(f32::total_cmp);
        let at = |q: usize| v[(v.len() - 1) * q / 100];
        Energy { low: at(5), high: at(95) }
    }

    fn of_bars(&self, levels: &[[f32; 3]], a: usize, b: usize) -> u8 {
        let mean = levels[a..b].iter().map(Self::bar).sum::<f32>() / (b - a).max(1) as f32;
        let span = (self.high - self.low).max(1e-6);
        let t = ((mean - self.low) / span).clamp(0.0, 1.0);
        (1.0 + 9.0 * t).round() as u8
    }
}

/// La cassa di una battuta: quanto il basso e' piu' forte sul primo quarto di ogni battito (una semicroma) che sul resto del
/// battito, in media sui 4 battiti. Una linea di basso o un riser sotto il battito non ce l'ha; le percussioni si'.
/// `at` da' l'indice della fetta di forma d'onda a un certo battito della battuta.
fn kick(lo: &[u8], at: impl Fn(f64) -> usize) -> f32 {
    let low = |i: usize, j: usize| {
        let n = j.saturating_sub(i);
        if n == 0 {
            return 0.0;
        }
        lo[i..j].iter().map(|&b| (b as f32 / 255.0).powi(2)).sum::<f32>() / n as f32
    };
    (0..4)
        .map(|b| {
            let (s, m, e) = (at(b as f64), at(b as f64 + 0.25), at(b as f64 + 1.0));
            (low(s, m) - low(m, e)).max(0.0)
        })
        .sum::<f32>()
        / 4.0
}

/// Scala una misura in modo che le battute forti (90° percentile) valgano 1.
fn normalise_one(v: &mut [f32]) {
    let mut s = v.to_vec();
    if s.is_empty() {
        return;
    }
    s.sort_by(f32::total_cmp);
    let top = s[(s.len() - 1) * 9 / 10].max(1e-6);
    v.iter_mut().for_each(|x| *x /= top);
}

/// Scala ogni banda in modo che le battute forti (90° percentile) valgano 1.
fn normalise(levels: &mut [[f32; 3]]) {
    for k in 0..3 {
        let mut v: Vec<f32> = levels.iter().map(|l| l[k]).collect();
        v.sort_by(f32::total_cmp);
        let top = v[(v.len() - 1) * 9 / 10].max(1e-6);
        levels.iter_mut().for_each(|l| l[k] /= top);
    }
}

/// Il prezzo di una sezione lunga `len` battute, o None dove non e' ammessa; `edge` per la prima e l'ultima.
fn length_price(len: usize, edge: bool) -> Option<f32> {
    if len > MAX_BARS || len < if edge { MIN_EDGE_BARS } else { MIN_BARS } {
        return None;
    }
    if len % 4 != 0 {
        return edge.then_some(NOT_FOUR + NOT_EIGHT);
    }
    Some(if len % 8 == 0 { 0.0 } else { NOT_EIGHT })
}

/// La prima battuta di ogni sezione, crescenti, a partire da 0.
fn segment(levels: &[[f32; 3]]) -> Vec<usize> {
    let n = levels.len();
    // somme cumulate dei livelli pesati e dei loro quadrati: lo scarto quadratico di una sezione dalla sua media e' poche sottrazioni
    let mut s1 = vec![[0f32; 3]; n + 1];
    let mut s2 = vec![0f32; n + 1];
    for (i, l) in levels.iter().enumerate() {
        let w = [0, 1, 2].map(|k| l[k] * BAND_WEIGHT[k]);
        s1[i + 1] = [0, 1, 2].map(|k| s1[i][k] + w[k]);
        s2[i + 1] = s2[i] + w.iter().map(|v| v * v).sum::<f32>();
    }
    let sse = |a: usize, b: usize| {
        let len = (b - a) as f32;
        s2[b] - s2[a] - (0..3).map(|k| (s1[b][k] - s1[a][k]).powi(2)).sum::<f32>() / len
    };
    // best[j]: il modo piu' economico di coprire le battute 0..j; from[j]: dove inizia la sua ultima sezione
    let mut best = vec![f32::INFINITY; n + 1];
    let mut from = vec![0usize; n + 1];
    best[0] = 0.0;
    for j in 1..=n {
        for i in j.saturating_sub(MAX_BARS)..j {
            if !best[i].is_finite() {
                continue;
            }
            let Some(price) = length_price(j - i, i == 0 || j == n) else { continue };
            let cost = best[i] + sse(i, j) + PER_SECTION + price;
            if cost < best[j] {
                best[j] = cost;
                from[j] = i;
            }
        }
    }
    if !best[n].is_finite() {
        return vec![0];
    }
    let mut cuts = vec![];
    let mut j = n;
    while j > 0 {
        j = from[j];
        cuts.push(j);
    }
    cuts.reverse();
    cuts
}

/// Sposta ogni taglio dove il basso entra o esce davvero, fino a `SNAP_BARS` da una parte o dall'altra: l'adattamento preferisce
/// sezioni intere da 8 e 16 battute, e una cassa che entra da sola qualche battuta prima finirebbe dentro l'intro. Il basso
/// attraversa meta' fra i livelli dei due lati; vince il primo attraversamento a portata. Dove cambia anche la cassa, deve
/// attraversare insieme al basso.
fn refine(levels: &[[f32; 3]], kicks: &[f32], cuts: &[usize]) -> Vec<usize> {
    let n = levels.len();
    let low = |a: usize, b: usize| levels[a..b].iter().map(|l| l[0]).sum::<f32>() / (b - a) as f32;
    let kick = |a: usize, b: usize| kicks[a..b].iter().sum::<f32>() / (b - a) as f32;
    let mut out = cuts.to_vec();
    for i in 1..cuts.len() {
        let (a, c) = (out[i - 1], cuts[i]);
        let b = cuts.get(i + 1).copied().unwrap_or(n);
        let (before, after) = (low(a, c), low(c, b));
        if (after - before).abs() < SNAP_JUMP {
            continue;
        }
        let half = (before + after) / 2.0;
        let rises = after > before;
        let (kick_before, kick_after) = (kick(a, c), kick(c, b));
        let (lo_kick, hi_kick) = if rises { (kick_before, kick_after) } else { (kick_after, kick_before) };
        let kick_half = (hi_kick - lo_kick >= KICK_JUMP && hi_kick >= KICK_RATIO * lo_kick).then_some((kick_before + kick_after) / 2.0);
        let kicked = |x: usize| {
            kick_half.map_or(true, |h| {
                let next = [kicks[x], kicks[(x + 1).min(n - 1)]];
                if rises { next.iter().all(|&k| k >= h) } else { next.iter().all(|&k| k < h) }
            })
        };
        let min_left = if i == 1 { MIN_EDGE_BARS } else { MIN_BARS };
        let min_right = if i + 1 == cuts.len() { MIN_EDGE_BARS } else { MIN_BARS };
        let lo = c.saturating_sub(SNAP_BARS).max(a + min_left);
        let hi = (c + SNAP_BARS).min(b.saturating_sub(min_right));
        // un attraversamento: una battuta dal lato vecchio di meta', poi due dal nuovo
        let crosses = |x: usize| {
            let next = [levels[x][0], levels[(x + 1).min(n - 1)][0]];
            if rises { levels[x - 1][0] < half && next.iter().all(|&l| l >= half) } else { levels[x - 1][0] >= half && next.iter().all(|&l| l < half) }
        };
        if lo <= hi {
            if let Some(x) = (lo..=hi).find(|&x| x > 0 && crosses(x) && kicked(x)) {
                out[i] = x;
            }
        }
    }
    out
}

/// Il tipo di ogni sezione (`cuts` sono le loro prime battute; `repeats` dice quali ne suonano un'altra di nuovo).
fn classify(levels: &[[f32; 3]], cuts: &[usize], repeats: &[Vec<bool>]) -> Vec<Kind> {
    let n = levels.len();
    let mean = |a: usize, b: usize| {
        let mut m = [0f32; 3];
        for l in &levels[a..b] {
            (0..3).for_each(|k| m[k] += l[k] / (b - a) as f32);
        }
        m
    };
    let level = |m: [f32; 3]| (m[0] + m[1] + m[2]) / 3.0;
    let ends: Vec<usize> = cuts.iter().skip(1).copied().chain([n]).collect();
    let means: Vec<[f32; 3]> = cuts.iter().zip(&ends).map(|(&a, &b)| mean(a, b)).collect();
    let top_low = means.iter().map(|m| m[0]).fold(0.0, f32::max);
    let top_level = means.iter().map(|m| level(*m)).fold(0.0, f32::max);
    let drop: Vec<bool> = means.iter().map(|m| m[0] >= DROP_SHARE * top_low && level(*m) >= DROP_SHARE * top_level).collect();
    let chorus: Vec<bool> = means.iter().map(|m| m[0] >= CHORUS_LOW_SHARE * top_low && level(*m) >= CHORUS_LEVEL_SHARE * top_level).collect();
    let first_drop = drop.iter().position(|&d| d);
    let strong = |s: usize| drop[s] || chorus[s];
    let middle = |s: usize| s > 0 && s + 1 < cuts.len();
    // una sezione che suona di nuovo un drop o un chorus, un po' piu' piano (un ultimo chorus piu' rado), e' quel chorus che torna
    let chorus_again: Vec<bool> = (0..cuts.len())
        .map(|s| middle(s) && level(means[s]) >= 0.5 * top_level && (0..cuts.len()).any(|o| o != s && strong(o) && repeats[s][o]))
        .collect();
    // canzoni: una parte forte che torna. Allora una parte sotto di essa, con il basso che suona, che torna anch'essa e' una strofa
    let song = (0..cuts.len()).any(|a| strong(a) && (0..cuts.len()).any(|b| b != a && strong(b) && repeats[a][b]));
    let verse: Vec<bool> = (0..cuts.len())
        .map(|s| {
            song && middle(s)
                && !strong(s)
                && means[s][0] >= VERSE_LOW_SHARE * top_low
                && level(means[s]) >= VERSE_LEVEL_SHARE * top_level
                && !rising(levels, cuts[s], ends[s])
                && (0..cuts.len()).any(|o| o != s && middle(o) && !strong(o) && repeats[s][o])
        })
        .collect();
    // l'outro e' l'ultima sezione e quelle piu' piano che portano a lei dopo l'ultima parte forte: un groove pieno dopo l'ultimo
    // drop non e' ancora l'outro
    let last_strong = (0..cuts.len()).rposition(|s| drop[s] || chorus[s]);
    (0..cuts.len())
        .map(|s| {
            let strong_next = drop.get(s + 1) == Some(&true) || chorus.get(s + 1) == Some(&true);
            if drop[s] {
                Kind::Drop
            } else if s == 0 {
                Kind::Intro
            } else if s + 1 == cuts.len() {
                Kind::Outro
            } else if chorus[s] || chorus_again[s] {
                Kind::Chorus
            } else if verse[s] && last_strong.map_or(true, |l| s < l) {
                Kind::Verse
            } else if last_strong.is_some_and(|l| s > l) {
                Kind::Outro
            } else if first_drop.map_or(true, |f| s < f) || strong_next && rising(levels, cuts[s], ends[s]) {
                Kind::Build
            } else {
                Kind::Breakdown
            }
        })
        .collect()
}

/// Se il livello sale lungo le battute `a..b`: l'ultimo quarto e' chiaramente piu' forte del primo.
fn rising(levels: &[[f32; 3]], a: usize, b: usize) -> bool {
    let q = ((b - a) / 4).max(1);
    let avg = |r: &[[f32; 3]]| r.iter().map(|l| l[0] + l[1] + l[2]).sum::<f32>() / r.len() as f32;
    avg(&levels[b - q..b]) > avg(&levels[a..a + q]) * 1.25
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Un brano sintetico a 128 bpm di `bars` battute: ogni sezione ha un livello di basso/medi/alti e la cassa sul battito.
    /// `plan`: (battute, basso, medi, alti, cassa).
    fn synth(plan: &[(usize, f32, f32, f32, bool)]) -> (Vec<f64>, Wave, f64) {
        let rate = 400usize;
        let beat = 60.0 / 128.0;
        let bars: usize = plan.iter().map(|p| p.0).sum();
        let duration = bars as f64 * 4.0 * beat;
        let n = (duration * rate as f64) as usize + 1;
        let (mut lo, mut mid, mut hi) = (vec![0u8; n], vec![0u8; n], vec![0u8; n]);
        let mut bar = 0usize;
        for &(len, l, m, h, kick) in plan {
            for b in bar..bar + len {
                let t0 = b as f64 * 4.0 * beat;
                for i in 0..((4.0 * beat * rate as f64) as usize) {
                    let x = (t0 * rate as f64) as usize + i;
                    if x >= n {
                        break;
                    }
                    // la cassa: il basso e' piu' forte nel primo quarto di ogni battito
                    let in_beat = (i as f64 / rate as f64 / beat).fract();
                    let kicked = if kick && in_beat < 0.25 { 1.0 } else if kick { 0.55 } else { 1.0 };
                    lo[x] = (255.0 * (l * kicked).sqrt().min(1.0)) as u8;
                    mid[x] = (255.0 * m.sqrt()) as u8;
                    hi[x] = (255.0 * h.sqrt()) as u8;
                }
            }
            bar += len;
        }
        let beats: Vec<f64> = (0..bars * 4 + 8).map(|k| k as f64 * beat).collect();
        (beats, Wave { rate, lo, mid, hi }, duration)
    }

    /// intro tenue, build che sale, drop, breakdown senza basso, drop, outro: ogni parte dalla musica da ballo
    #[test]
    fn a_dance_track_gets_its_sections() {
        let (beats, wave, dur) = synth(&[
            (16, 0.0, 0.2, 0.2, false),
            (16, 0.3, 0.5, 0.4, true),
            (32, 1.0, 0.9, 0.8, true),
            (16, 0.0, 0.5, 0.3, false),
            (32, 1.0, 0.9, 0.8, true),
            (16, 0.1, 0.2, 0.2, false),
        ]);
        let p = detect(&beats, 0, &wave, dur);
        let kinds: Vec<Kind> = p.iter().map(|x| x.kind).collect();
        assert_eq!(kinds.first(), Some(&Kind::Intro), "{kinds:?}");
        assert_eq!(kinds.last(), Some(&Kind::Outro), "{kinds:?}");
        assert_eq!(kinds.iter().filter(|&&k| k == Kind::Drop).count(), 2, "{kinds:?}");
        assert!(kinds.contains(&Kind::Breakdown), "{kinds:?}");
        // i tagli cadono sulle battute giuste (16, 32, 64, 80, 112 battute)
        let bar = 4.0 * 60.0 / 128.0;
        let starts: Vec<f64> = p.iter().map(|x| (x.start / bar).round()).collect();
        assert!(starts.contains(&32.0) && starts.contains(&64.0) && starts.contains(&80.0), "{starts:?}");
        assert_eq!(p[0].start, 0.0);
        assert!((p.last().unwrap().end - dur).abs() < 1e-6);
        assert!(p.iter().all(|x| (1..=10).contains(&x.energy)));
    }

    #[test]
    fn short_or_flat_tracks_have_no_sections() {
        let (beats, wave, dur) = synth(&[(12, 1.0, 0.8, 0.8, true)]);
        assert!(detect(&beats, 0, &wave, dur).is_empty(), "troppo corto");
        let (beats, wave, dur) = synth(&[(64, 0.8, 0.7, 0.7, true)]);
        assert!(detect(&beats, 0, &wave, dur).is_empty(), "tutto uguale");
    }

    /// la fase del «1» sposta l'inizio delle battute, non i confini fra le sezioni
    #[test]
    fn the_bar_phase_follows_the_downbeat() {
        let (beats, wave, dur) = synth(&[(16, 0.0, 0.2, 0.2, false), (32, 1.0, 0.9, 0.8, true), (16, 0.1, 0.2, 0.2, false)]);
        for phase in 0..4 {
            let p = detect(&beats, phase, &wave, dur);
            assert!(p.len() >= 2, "fase {phase}: {p:?}");
            assert_eq!(p[0].start, 0.0);
        }
    }
}
