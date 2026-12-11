"use strict";
/* ============================================================ SUGGERIMENTI ARMONICI IN LIBRERIA
   Con un brano in riproduzione (o caricato) sul deck, nell'elenco si evidenziano i brani che ci stanno bene dopo:
   - tonalita' (ruota di Camelot): stessa chiave (verde); ±1 sulla stessa lettera o la relativa, stesso numero e A/B diversa (azzurro);
     energia, ±2 o diagonale (viola);
   - tempo: entro ±6% dal tempo con cui il deck suona adesso (pitch compreso), contando anche meta' e doppio;
   - riga completa evidenziata quando sono compatibili sia la tonalita' sia il tempo.
   Il pulsante ARMONICI in alto scorre fra: spento, evidenzia, solo compatibili. Il riferimento e' il deck che si sente (suona e ha segnale);
   se nessuno suona, l'ultimo brano caricato. */

const HM = { mode: +(localStorage.getItem("spinlab.hm") ?? 1), tol: 0.06, ref: null, sig: "", t: [0, 0, 0, 0], path: [null, null, null, null], lv: [0, 0, 0, 0], cur: null, chg: null };
const HM_MODES = ["ARMONICI", "ARMONICI ✓", "SOLO COMPATIBILI"];
const HM_TIPS = ["Suggerimenti armonici spenti. Clic: evidenzia nell'elenco i brani compatibili con quello sul deck (tonalità Camelot e tempo)",
  "Evidenzia i brani compatibili con quello sul deck: tonalità Camelot (verde = stessa, azzurro = ±1 o relativa, viola = ±2 o diagonale) e tempo (entro ±6%). Clic: mostra solo i compatibili",
  "Mostra solo i brani compatibili per tonalità e tempo con quello sul deck. Clic: spegne"];

function hmKey(k) { const m = /^(\d{1,2})([AB])$/i.exec(k || ""); return m ? { n: +m[1], l: m[2].toUpperCase() } : null; }
// Ruota di Camelot. 0 = stessa chiave; 1 = vicina: ±1 sulla stessa lettera o la relativa (stesso numero, altra lettera); 2 = energia: ±2 sulla
// stessa lettera o il passo in diagonale (±1 e altra lettera), che cambiano l'umore senza stonare; null = non compatibile o chiave sconosciuta.
function hmRel(a, b) {
  const x = hmKey(a), y = hmKey(b); if (!x || !y) return null;
  const dn = Math.min((x.n - y.n + 12) % 12, (y.n - x.n + 12) % 12);
  if (x.l === y.l) return dn === 0 ? 0 : dn === 1 ? 1 : dn === 2 ? 2 : null;
  return dn === 0 ? 1 : dn === 1 ? 2 : null;
}
function hmBpmOk(ref, bpm) {
  if (!ref || !bpm) return false;
  let r = bpm / ref; while (r > 1.5) r /= 2; while (r < 0.67) r *= 2;
  return Math.abs(r - 1) <= HM.tol;
}

// Il riferimento non deve ballare fra i deck: con due brani che suonano insieme (un mix) il livello di ognuno sale e scende a ogni battito.
// Si usa un livello mediato e si resta sul deck scelto finche' non cade o l'altro non e' nettamente piu' forte per 3 secondi di fila.
function hmPickRef() {
  const now = Date.now(), cand = [];
  for (let i = 0; i < activeDecks; i++) {
    const s = decks[i].snap; if (!s?.loaded) { HM.lv[i] = 0; continue; }
    const path = s.path || decks[i].trackPath;
    if (HM.path[i] !== path) { HM.path[i] = path; HM.t[i] = now; }
    HM.lv[i] = (HM.lv[i] || 0) * 0.85 + (s.playing ? (s.level || 0) : 0) * 0.15;
    const key = s.key_now || s.key_orig, bpm = s.bpm_now || s.bpm_orig;
    if (!key && !bpm) continue;
    cand.push({ i, key, bpm, path, aud: s.playing && HM.lv[i] > 0.02 });
  }
  if (!cand.length) { HM.cur = null; return null; }
  let cur = cand.find((c) => c.i === HM.cur);
  const loud = cand.filter((c) => c.aud).sort((a, b) => HM.lv[b.i] - HM.lv[a.i])[0];
  if (cur && cur.aud) {
    // un altro deck prende il posto solo se e' molto piu' forte e lo resta per 3 secondi
    if (loud && loud.i !== cur.i && HM.lv[loud.i] > 1.6 * HM.lv[cur.i]) { if (!HM.chg || HM.chg.i !== loud.i) HM.chg = { i: loud.i, t: now }; if (now - HM.chg.t >= 3000) { cur = loud; HM.chg = null; } }
    else HM.chg = null;
  } else {
    HM.chg = null;
    cur = loud || [...cand].sort((a, b) => HM.t[b.i] - HM.t[a.i])[0];   // nessuno si sente: l'ultimo caricato
  }
  HM.cur = cur.i;
  return cur;
}

function hmApply(force) {
  const btn = $("#hmBtn"), lab = $("#hmRef");
  if (btn) { btn.classList.toggle("on", HM.mode > 0); btn.title = HM_TIPS[HM.mode]; setText(btn.querySelector("b"), HM_MODES[HM.mode]); }
  const ref = HM.mode ? hmPickRef() : null;
  const sig = `${HM.mode}|${ref ? ref.i + "|" + ref.key + "|" + Math.round(ref.bpm || 0) + "|" + ref.path : ""}|${lib.rows.length}`;
  if (!force && sig === HM.sig) return;
  HM.sig = sig; HM.ref = ref;
  if (lab) { lab.hidden = !ref; if (ref) lab.textContent = `con deck ${ref.i + 1} · ${ref.key || "—"} · ${ref.bpm ? Math.round(ref.bpm) + " BPM" : "—"}`; }
  const rows = $$("#tracks tbody tr");
  const byId = new Map(lib.rows.map((t) => [t.id, t]));
  for (const tr of rows) {
    const t = byId.get(+tr.dataset.id), kc = tr.querySelector(".kc"), bc = tr.children[4];
    let lvl = null, bok = false, self = false;
    if (ref && t) { self = t.path === ref.path; if (!self) { lvl = hmRel(ref.key, t.key); bok = hmBpmOk(ref.bpm, t.bpm); } }
    kc?.classList.toggle("hk0", lvl === 0); kc?.classList.toggle("hk1", lvl === 1); kc?.classList.toggle("hk2", lvl === 2);
    bc?.classList.toggle("hb", bok);
    const match = lvl !== null && bok;
    tr.classList.toggle("hmatch", match);
    tr.classList.toggle("hm-hide", HM.mode === 2 && !!ref && !match && !self);
  }
}

// le righe si ricostruiscono a ogni ricerca o cambio cartella: si rimarcano subito dopo
if (typeof renderRows === "function") { const _rr = renderRows; renderRows = function () { _rr.apply(this, arguments); try { hmApply(true); } catch (e) { /* non blocca l'elenco */ } }; }

$("#hmBtn").onclick = () => { HM.mode = (HM.mode + 1) % 3; try { localStorage.setItem("spinlab.hm", String(HM.mode)); } catch (e) {} hmApply(true); };
setInterval(() => { try { hmApply(false); } catch (e) { /* un giro a vuoto */ } }, 500);
hmApply(true);
