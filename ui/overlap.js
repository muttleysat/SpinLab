"use strict";
/* ============================================================ WAVEFORM IN PARALLELO (pulsante PARALLEL, accanto a VERT)
   Una striscia a tutta larghezza sopra i deck con due corsie una sopra l'altra: la forma d'onda del deck 1 in alto e quella del deck 2
   in basso, nei colori dei deck, con la stessa scala e la testina nello stesso punto. Serve per il beatmatch: i battiti dei due deck
   si confrontano in verticale. La scala e' in tempo d'uscita (ogni forma segue il pitch del suo deck). */

const OVW = { on: localStorage.getItem("spinlab.overlap") === "1", cls: false, tiles: [null, null], key: "" };
const OV_TILE = 1024;

function ovTile(i, n, H, pps) {
  const d = decks[i], key = `${H}@${pps.toFixed(5)}`;
  if (!OVW.tiles[i] || OVW.tiles[i].key !== key || OVW.tiles[i].wave !== d.wave) OVW.tiles[i] = { key, wave: d.wave, map: new Map() };
  const map = OVW.tiles[i].map;
  let cv = map.get(n);
  if (cv) return cv;
  cv = document.createElement("canvas"); cv.width = OV_TILE; cv.height = H;
  const g = cv.getContext("2d"), rate = d.wave.rate, mid = H / 2, amp = mid * 0.94 / 255, pal = PAL[i];
  for (let x = 0; x < OV_TILE; x++) {
    const t = (n * OV_TILE + x) / pps, k0 = Math.floor(t * rate), k1 = Math.max(k0, Math.floor((t + 1 / pps) * rate));
    if (k1 < 0) continue;
    const hl = bandMax(d.wave.lo, k0, k1), hm = bandMax(d.wave.mid, k0, k1), hh = bandMax(d.wave.hi, k0, k1);
    if (hl + hm + hh === 0) continue;
    drawCol(g, x, mid, hl * amp, hm * amp, hh * amp, 1, pal);
  }
  map.set(n, cv);
  if (map.size > 40) map.delete(map.keys().next().value);
  return cv;
}

function ovDraw() {
  const c = $("#ovCv"); if (!c || !c.width || c.offsetParent === null) return;
  const g = c.getContext("2d"), W = c.width, H = c.height, half = Math.round(W / 2), gap = 2, LH = Math.floor((H - gap) / 2);
  g.globalAlpha = 1; g.clearRect(0, 0, W, H);
  const win = Math.max(2, decks[0].zoom || 8), pps = W / win;
  for (let i = 0; i < 2; i++) {
    const y0 = i * (LH + gap), d = decks[i];
    g.fillStyle = "rgba(255,255,255,.04)"; g.fillRect(0, y0, W, LH);
    if (!d.wave || !d.dur) continue;
    const s = d.snap;
    const pos = smoothPos(i) - (d.scrub == null && s?.playing ? (audioLatency + visOffset) * (1 + s.tempo_pct / 100) : 0);
    const k = 1 + (s?.tempo_pct || 0) / 100;                 // scala in tempo d'uscita: due deck a tempo uguale hanno i battiti alla stessa distanza
    const sx = pps * k;                                      // pixel per secondo di brano
    const t0 = pos - half / sx, t1 = pos + (W - half) / sx;
    const n0 = Math.floor((t0 * pps) / OV_TILE), n1 = Math.floor((t1 * pps) / OV_TILE);
    g.save(); g.beginPath(); g.rect(0, y0, W, LH); g.clip();
    for (let n = Math.max(0, n0); n <= n1; n++) {
      const x = half + (n * OV_TILE / pps - pos) * sx;
      g.drawImage(ovTile(i, n, LH, pps), x, y0, OV_TILE * k, LH);
    }
    // battiti: una linea sottile per battito, piu' marcata all'inizio della battuta; cosi' si confrontano i due deck in verticale
    let lo = 0, hi = d.beats.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (d.beats[m] < t0) lo = m + 1; else hi = m; }
    for (let bb = lo; bb < d.beats.length && d.beats[bb] <= t1; bb++) {
      const x = Math.round(half + (d.beats[bb] - pos) * sx), bar = (((bb - d.downbeat) % 4) + 4) % 4 === 0;
      g.fillStyle = bar ? "rgba(255,255,255,.85)" : "rgba(255,255,255,.28)"; g.fillRect(x - (bar ? 1 : 0), y0, bar ? 2 : 1, LH);
    }
    g.restore();
    g.font = `700 ${Math.round(LH * 0.5)}px ${UI_FONT}`; g.textBaseline = "top"; g.fillStyle = PAL[i].c; g.globalAlpha = 0.9; g.fillText(String(i + 1), 8, y0 + 2); g.globalAlpha = 1;
  }
  g.fillStyle = "#fff"; g.shadowColor = "#fff"; g.shadowBlur = 8; g.fillRect(half - 1, 0, 2, H); g.shadowBlur = 0;
}

function ovApply() {
  const b = document.body, want = OVW.on && b.classList.contains("vw-ok") && !b.classList.contains("ultrawide");
  if (want !== OVW.cls) { OVW.cls = want; b.classList.toggle("ovw", want); window.dispatchEvent(new Event("resize")); }
  const btn = $("#ovBtn"); if (btn) { btn.classList.toggle("on", OVW.on); btn.setAttribute("aria-pressed", String(OVW.on)); }
}

function ovLoop() {
  ovApply();
  if (OVW.cls) { try { ovDraw(); } catch (e) { /* un fotogramma non riuscito: si riprova al prossimo */ } }
  requestAnimationFrame(ovLoop);
}

$("#ovBtn").onclick = () => { OVW.on = !OVW.on; localStorage.setItem("spinlab.overlap", OVW.on ? "1" : "0"); ovApply(); };
requestAnimationFrame(ovLoop);
