"use strict";
// barra errori: mostra a schermo gli errori JS e dei comandi invece di perderli nella console
function toast(msg) {
  let t = document.getElementById("toast");
  if (!t) { t = document.createElement("div"); t.id = "toast"; document.body.appendChild(t); }
  t.textContent = msg; t.style.display = "block"; clearTimeout(t._h); t._h = setTimeout(() => (t.style.display = "none"), 9000);
}
const logErr = (m) => { try { window.__TAURI__.core.invoke("log_js_error", { msg: String(m) }); } catch (_) {} };
window.addEventListener("error", (e) => logErr(`${e.message} @${(e.filename || "").split("/").pop()}:${e.lineno}`));
window.addEventListener("unhandledrejection", (e) => logErr("promise: " + (e.reason?.stack || e.reason?.message || e.reason)));
window.addEventListener("error", (e) => toast("Errore: " + e.message + " (" + (e.filename || "").split("/").pop() + ":" + e.lineno + ")"));
window.addEventListener("unhandledrejection", (e) => toast("Errore: " + (e.reason?.message || e.reason)));
const T = window.__TAURI__;

/* ============================================================ SPLASH: la schermata d'avvio resta finche' interfaccia, motore audio e libreria sono pronti */
const splash = { t0: performance.now(), ok: { ui: false, audio: false, lib: false }, shown: true };
(function buildSplashWaves() {
  // due forme d'onda ai lati del disco: alte vicino al disco, basse in lontananza; ogni barra pulsa con un ritardo diverso
  const mk = (id, left) => {
    const box = document.getElementById(id); if (!box) return;
    const n = 54; let html = "";
    for (let k = 0; k < n; k++) {
      const x = left ? 1 - k / n : k / n;                     // 0 = vicino al disco, 1 = lontano
      const env = Math.pow(1 - x, 1.25), r = 0.35 + 0.65 * Math.abs((Math.sin(k * 12.9898 + (left ? 1 : 7)) * 43758.5453) % 1);
      const hgt = Math.max(3, Math.round(env * r * 88)), delay = ((k * 0.137) % 1.3).toFixed(2);
      html += `<i style="height:${hgt}%;animation-delay:-${delay}s"></i>`;
    }
    box.innerHTML = html;
  };
  mk("spWaveL", true); mk("spWaveR", false);
})();
function splashStep(what) {
  if (!splash.shown) return;
  if (what) splash.ok[what] = true;
  const o = splash.ok, bar = document.getElementById("spBar"), txt = document.getElementById("spStatus");
  if (!bar) return;
  if (o.ui && o.audio && o.lib) { bar.style.width = "100%"; txt.textContent = "PRONTO"; return splashHide(); }
  bar.style.width = (o.ui ? 38 : 12) + (o.audio ? 32 : 0) + (o.lib ? 20 : 0) + "%";
  txt.textContent = !o.audio ? "AVVIO DEL MOTORE AUDIO…" : !o.lib ? "CARICAMENTO DELLA LIBRERIA…" : "PRONTO";
}
function splashHide() {
  if (!splash.shown) return;
  splash.shown = false;
  // almeno un attimo di visibilita': senza, su un PC veloce la schermata lampeggerebbe
  setTimeout(() => document.getElementById("splash")?.classList.add("done"), Math.max(0, 1400 - (performance.now() - splash.t0)));
}
setTimeout(splashHide, 12000); // rete di sicurezza: se qualcosa non risponde, l'app si mostra comunque

/* All'avvio l'interfaccia puo' partire prima che il backend abbia finito `setup` (audio e libreria, lenti su Android):
   in quel caso Tauri risponde "state not managed". Si riprova per qualche secondo invece di mostrare l'errore. */
const inv = async (c, a = {}) => {
  for (let i = 0; ; i++) {
    try { return await T.core.invoke(c, a); }
    catch (e) { if (i >= 100 || !/state not managed/.test(String(e))) throw e; await new Promise((r) => setTimeout(r, 100)); }
  }
};
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const COLORS = ["#00d6ff", "#ff3d9a", "#ffb020", "#44e07a"];
const RANGES = [4, 8, 16, 50, 100];
const fmtc = (s) => { s = Math.max(0, s || 0); const c = Math.floor(s * 100); return `${Math.floor(c / 6000)}:${String(Math.floor(c / 100) % 60).padStart(2, "0")}.${String(c % 100).padStart(2, "0")}`; };
const fmt = (s) => { s = Math.max(0, s || 0); return `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`; };
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const dc = (i, cmd, a = 0, b = 0) => inv("deck_cmd", { deck: i, cmd, a, b });
// Sound Color FX: lo stesso effetto su tutti i deck (la manopola FILTER di ogni canale lo governa)
window.setColorFx = (n) => {
  n = +n || 0;
  for (let i = 0; i < 4; i++) dc(i, "color_kind", n).catch(() => {});
  const s = document.getElementById("colorFx"); if (s) s.value = String(n);
};
document.addEventListener("DOMContentLoaded", () => { const s = document.getElementById("colorFx"); if (s) s.onchange = () => window.setColorFx(s.value); });

/* =================================================================== COMPONENTI */
const clamp01 = (x) => Math.min(1, Math.max(0, x));

/* menu del hot cue: nome, colore, cancella */
async function cueRename(i, slot) {
  const d = decks[i], cur = cueRec(d, slot)?.name || "";
  const v = await askText(`Nome del hot cue ${slot + 1}`, cur, { placeholder: "Drop, Voce, Break… (vuoto = nessun nome)", ok: "Salva" });
  if (v == null) return;
  d.cues = await inv("cue_meta", { deck: i, slot, name: v.trim(), color: null });
  renderPads(i);
}
async function cueColor(i, slot, color) { const d = decks[i]; d.cues = await inv("cue_meta", { deck: i, slot, name: null, color }); renderPads(i); }
function cuePickColor(i, slot, ev) {
  let inp = document.getElementById("phColorInput");
  if (!inp) { inp = document.createElement("input"); inp.type = "color"; inp.id = "phColorInput"; document.body.appendChild(inp); }
  const x = Math.min(innerWidth - 40, Math.max(0, ev?.clientX ?? innerWidth / 2)), y = Math.min(innerHeight - 40, Math.max(0, ev?.clientY ?? innerHeight / 2));
  inp.style.cssText = `position:fixed;left:${x}px;top:${y}px;width:22px;height:22px;opacity:.01;border:0;padding:0;z-index:9999`;
  inp.value = cueCol(decks[i], slot);
  inp.oninput = null;
  inp.onchange = () => { cueColor(i, slot, inp.value); inp.style.cssText = "display:none"; };
  try { inp.showPicker(); } catch (err) { inp.click(); }
}
function cueMenu(e, i, slot) {
  const d = decks[i], items = [[`Nome…`, () => cueRename(i, slot)]];
  CUE_COLORS.forEach(([n, c]) => items.push([`Colore: ${n}`, () => cueColor(i, slot, c)]));
  items.push(["Colore personalizzato…", () => cuePickColor(i, slot, e)]);
  if (cueRec(d, slot)?.color) items.push(["Torna al colore del tema", () => cueColor(i, slot, "")]);
  items.push("-", [`Elimina hot cue ${slot + 1}`, () => dc(i, "hotcue_clear", slot)]);
  menu(e, items);
}

/* adattamento alla finestra: la grafica e' disegnata per BASE_W x BASE_H e si scala in blocco per riempire la finestra,
   rimpicciolendosi se e' piu' piccola (o lo zoom di Windows e' alto) e ingrandendosi se e' piu' grande (schermo pieno, 1440p, 4K) */
const BASE_W = 1240, BASE_H = 940, MAX_K = 3, NEON_TOP = 32;
let uiK = 1;
/* interfaccia (docs/design/ux-mobile.md). Sul telefono si sceglie un'interfaccia per orientamento, col pulsante MODO o in
   Impostazioni > INTERFACCIA: in verticale A Stack (stack), C Focus (focus), D Mappa (spaces); in orizzontale B Cockpit (proto, coi piatti),
   B compatto (cockpit) o desktop. Ruotando il telefono si passa dall'una all'altra, e un modello orizzontale non finisce mai in verticale.
   I modelli per telefono sono alla misura reale dello schermo (scala 1, misure in dp) e si adattano; solo il desktop si scala in blocco.
   Sui tablet Android c'e' una sola scelta (auto = desktop). Su computer (Mac, Windows) sempre desktop: il pulsante MODO e la scheda
   INTERFACCIA sono nascosti e una scelta salvata non conta, altrimenti ci si resterebbe chiusi dentro.
   `?cockpit` / `?proto` / `?stack` / `?focus` / `?spaces` nell'indirizzo forzano la scelta per provarla da browser */
const UI_MOBILE = ["stack", "focus", "spaces"], UI_LAND = ["proto", "cockpit", "desktop"], UI_DEF = { v: "stack", h: "cockpit" };
const UI_ANDROID = /Android/i.test(navigator.userAgent);
const uiPhone = () => UI_ANDROID && Math.min(innerWidth, innerHeight) < 600;
const uiOrient = () => (innerHeight >= innerWidth ? "v" : "h");
const uiGet = (k) => { try { return localStorage.getItem(k) || ""; } catch (e) { return ""; } };
const uiPut = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };
let uiMode = uiGet("spinlab.ui") || "auto"; // computer e tablet
const uiPick = { v: uiGet("spinlab.ui.v"), h: uiGet("spinlab.ui.h") }; // telefono, per orientamento
// la scelta unica delle versioni precedenti vale per il suo orientamento
if (!uiPick.v && UI_MOBILE.includes(uiMode)) uiPick.v = uiMode;
if (!uiPick.h && (uiMode === "proto" || uiMode === "cockpit")) uiPick.h = uiMode;
function uiLayout() {
  const q = location.search.match(/[?&](proto|cockpit|stack|focus|spaces)\b/);
  if (q) return q[1];
  if (!UI_ANDROID) return "desktop";
  if (uiPhone()) { const o = uiOrient(), m = uiPick[o]; return (o === "v" ? UI_MOBILE : UI_LAND).includes(m) ? m : UI_DEF[o]; }
  return uiMode === "auto" ? "desktop" : uiMode;
}
// la scelta mostrata in impostazioni e nel menu: "auto" se sul telefono non e' stata scelta per l'orientamento attuale
const uiChoice = () => (uiPhone() ? uiPick[uiOrient()] || "auto" : uiMode);
function setUiMode(m) {
  if (uiPhone()) {
    if (m === "auto") { uiPick.v = uiPick.h = ""; uiPut("spinlab.ui.v", ""); uiPut("spinlab.ui.h", ""); }
    else { const o = UI_MOBILE.includes(m) ? "v" : "h"; uiPick[o] = m; uiPut("spinlab.ui." + o, m); }
  } else { uiMode = m; uiPut("spinlab.ui", m); }
  fitUI();
}
/* waveform verticali (solo desktop): fra i fader del volume, con le manopole di filtro/EQ/FX spostate nel deck al posto delle waveform orizzontali */
let vwOn = uiGet("spinlab.vwave") === "1", vwReady = false; // vwReady: fitUI parte prima che i deck siano costruiti
function setVWave(on) {
  document.body.classList.toggle("vwave", on);
  const b = $("#vwBtn"); if (b) { b.classList.toggle("on", vwOn); b.setAttribute("aria-pressed", String(vwOn)); }
  if (!vwReady) return;
  DK.forEach((D) => {
    if (!D?.kcol) return;
    if (on && D.kcol.parentNode !== D.vslot) D.vslot.appendChild(D.kcol);
    else if (!on && D.kcol.parentNode !== D.strip) D.strip.prepend(D.kcol);
  });
}
function fitUI() {
  const lay = uiLayout(), ck = lay === "cockpit" || lay === "proto", mob = UI_MOBILE.includes(lay);
  document.body.classList.toggle("cockpit", ck);
  document.body.classList.toggle("proto", lay === "proto");
  document.body.classList.toggle("mob", mob);
  UI_MOBILE.forEach((m) => document.body.classList.toggle("m-" + m, lay === m));
  setVWave(lay === "desktop" && vwOn);
  document.body.classList.toggle("vw-ok", lay === "desktop");
  // la skin Neon Sunset ha la barra in alto piu' alta (il tramonto): si scala sull'altezza in piu' invece di schiacciare i deck
  const baseH = BASE_H + (document.body.classList.contains("skin-neon") ? NEON_TOP : 0);
  uiK = ck || mob ? 1 : Math.min(MAX_K, innerHeight / baseH, innerWidth / BASE_W);
  // monitor ultrawide (32:9, 21:9 molto largo): deck e mixer a sinistra nelle proporzioni di sempre, libreria e pannelli a destra a tutta
  // altezza. Sui monitor tradizionali (fino a 2,4:1) non cambia nulla.
  const uw = lay === "desktop" && innerWidth / Math.max(1, innerHeight) >= 2.4;
  document.body.classList.toggle("ultrawide", uw);
  document.body.classList.toggle("view-lib", !uw && !!window.__wantLib);
  // in ultrawide gli stem sono sempre visibili accanto agli altri pannelli: se la scheda aperta era STEMS si mostra il SAMPLER
  if (uw && document.querySelector(".ptabs button.on")?.dataset.pn === "stems") { try { setPanel("sampler"); } catch (e) {} }
  document.documentElement.style.setProperty("--k", uiK.toFixed(4));
  const lbl = $("#uiBtnLbl"); if (lbl) lbl.textContent = UI_NAMES[lay];
  const ltr = $("#uiBtnLtr"); if (ltr) ltr.textContent = UI_LETTERS[lay];
  requestAnimationFrame(resizeCanvases);
}
const UI_NAMES = { desktop: "DESKTOP", cockpit: "COMPATTO", proto: "COCKPIT", stack: "STACK", focus: "FOCUS", spaces: "MAPPA" };
const UI_LETTERS = { desktop: "▭", cockpit: "B", proto: "B", stack: "A", focus: "C", spaces: "D" };
window.addEventListener("resize", fitUI);
/* su Android (finestre mobili di Samsung) l'evento resize non scatta sempre quando la finestra cambia misura: si osserva anche il documento */
try { new ResizeObserver(() => fitUI()).observe(document.documentElement); } catch (e) {}
try { window.visualViewport?.addEventListener("resize", fitUI); } catch (e) {}
fitUI();

/* manopola rotante: trascina in verticale (o con la rotella), doppio clic = valore iniziale */
function makeKnob(el, { value, def, onChange }) {
  let v = value;
  const draw = () => { el.style.setProperty("--a", (-135 + v * 270) + "deg"); el.style.setProperty("--p", v); };
  const set = (x, emit = true) => { v = clamp01(x); draw(); if (emit) onChange(v); };
  let st = null;
  el.addEventListener("pointerdown", (e) => { if (e.button !== 0) return; el.setPointerCapture(e.pointerId); st = { x: e.clientX, y: e.clientY, v, fine: false }; el.classList.add("drag"); });
  el.addEventListener("pointermove", (e) => {
    if (!st) return;
    /* Cockpit (tocco): spostandosi di lato mentre si trascina la regolazione diventa fine (1/4 della velocita'), senza salti */
    if (!st.fine && (document.body.classList.contains("cockpit") || document.body.classList.contains("mob")) && Math.abs(e.clientX - st.x) > 24) st = { x: e.clientX, y: e.clientY, v, fine: true };
    set(st.v + (st.y - e.clientY) / (e.shiftKey || st.fine ? 600 : 150));
  });
  ["pointerup", "pointercancel"].forEach((ev) => el.addEventListener(ev, () => { st = null; el.classList.remove("drag"); }));
  el.addEventListener("dblclick", () => set(def));
  el.addEventListener("wheel", (e) => { e.preventDefault(); set(v + (e.deltaY < 0 ? 0.03 : -0.03)); }, { passive: false });
  el._set = (x) => { if (!st) { v = clamp01(x); draw(); } };
  el._apply = (x) => set(x); // da un controller MIDI: muove la manopola e invia il valore
  set(value, false);
  return el;
}

/* fader a cursore: verticale (0 in basso, 1 in alto) o orizzontale (0 a sinistra, 1 a destra) */
function makeFader(el, { value = 0, def = null, onChange }) {
  const vertical = el.classList.contains("v");
  el.innerHTML = '<div class="ftrack"></div><div class="fticks"></div><div class="ffill"></div><div class="fcap"></div>';
  let v = value, drag = false;
  const draw = () => el.style.setProperty("--p", v);
  const from = (e) => {
    const r = el.getBoundingClientRect(), pad = 18 * uiK;
    return vertical ? 1 - clamp01((e.clientY - r.top - pad) / Math.max(1, r.height - 2 * pad)) : clamp01((e.clientX - r.left - pad) / Math.max(1, r.width - 2 * pad));
  };
  const set = (x) => { v = clamp01(x); draw(); onChange?.(v); };
  el.addEventListener("pointerdown", (e) => { if (e.button !== 0) return; el.setPointerCapture(e.pointerId); drag = true; set(from(e)); });
  el.addEventListener("pointermove", (e) => { if (drag) set(from(e)); });
  ["pointerup", "pointercancel"].forEach((ev) => el.addEventListener(ev, () => (drag = false)));
  el.addEventListener("dblclick", () => { if (def != null) set(def); });
  el.addEventListener("wheel", (e) => { e.preventDefault(); set(v + (e.deltaY < 0 ? 0.02 : -0.02)); }, { passive: false });
  el._set = (x) => { if (!drag) { v = clamp01(x); draw(); } };
  el._apply = (x) => set(x); // da un controller MIDI: muove il cursore e invia il valore
  el._dragging = () => drag;
  draw();
  return el;
}

const IC = {
  play: '<svg viewBox="0 0 24 24" width="26" height="26"><path d="M7 4.5v15l13-7.5z" fill="currentColor"/></svg>',
  pause: '<svg viewBox="0 0 24 24" width="24" height="24"><path d="M6.5 4h4v16h-4zM13.5 4h4v16h-4z" fill="currentColor"/></svg>',
  head: '<svg viewBox="0 0 24 24" width="20" height="20"><path d="M4 15v-3a8 8 0 0 1 16 0v3M4 15h3v5H5a1 1 0 0 1-1-1zM20 15h-3v5h2a1 1 0 0 0 1-1z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>',
  note: '<svg viewBox="0 0 24 24" width="22" height="22"><path d="M9 18V6l10-2v12" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="7" cy="18" r="2.5" fill="currentColor"/><circle cx="17" cy="16" r="2.5" fill="currentColor"/></svg>',
  mic: '<svg viewBox="0 0 24 24" width="18" height="18"><rect x="9" y="3" width="6" height="11" rx="3" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  drum: '<svg viewBox="0 0 24 24" width="18" height="18"><ellipse cx="12" cy="13" rx="8" ry="4" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M4 13v4c0 2 3.6 3.5 8 3.5s8-1.5 8-3.5v-4M7 4l5 6M17 4l-5 6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  bass: '<svg viewBox="0 0 24 24" width="18" height="18"><path d="M3 12h3l2-6 4 12 3-9 2 3h4" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  inst: '<svg viewBox="0 0 24 24" width="18" height="18"><rect x="3" y="6" width="18" height="12" rx="2" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M8 6v7M12 6v7M16 6v7" stroke="currentColor" stroke-width="1.8"/></svg>',
};
const PAL = [
  { c: "#18b6ff", lo: "#0a4dff", mid: "#18b6ff", hi: "#d2f4ff" },
  { c: "#ff7a1a", lo: "#ff3b1f", mid: "#ff8a1f", hi: "#ffe9d0" },
  { c: "#b06cff", lo: "#6a2cff", mid: "#a76bff", hi: "#eee2ff" },
  { c: "#35e08a", lo: "#12a85a", mid: "#35e08a", hi: "#d6ffe9" },
];
/* tema dei colori dell'interfaccia (Impostazioni → INTERFACCIA): un colore base da cui escono i quattro toni della guida
   (profondo, primario, acceso, chiaro). Vale per tutto: pannelli attivi, manopole, piatti, forme d'onda, hot cue. Si ricorda. */
const THEME_DEFAULT = "#b780ff";
/* skin dell'interfaccia (Impostazioni → INTERFACCIA): cambiano materiali, colori dei pannelli e disegno dei piatti; il colore del tema
   parte da quello della skin e si puo' poi cambiare con il selettore */
const SKINS = {
  club: { name: "Dark Club", desc: "Grafite, alluminio e luci viola", base: "#b780ff", tones: { deep: "#4a3a70", primary: "#7a52b8", bright: "#b780ff", hi: "#e6d9ff" }, sw: ["#0b0d12", "#1f2330", "#7a52b8", "#b780ff", "#e6d9ff"] },
  industrial: { name: "Industrial", desc: "Metallo scuro, griglie forate, luci ambra", base: "#ff8c00", tones: { deep: "#5a3200", primary: "#c46a00", bright: "#ff8c00", hi: "#ffc140" }, sw: ["#0b0d10", "#1b1f24", "#2a3037", "#444b53", "#ff8c00", "#ffc140"] },
  neon: { name: "Neon Sunset", desc: "Notte anni '80: neon rosa e ciano, tramonto e palme", base: "#ff2eb6", tones: { deep: "#4a0f40", primary: "#c41f8c", bright: "#ff2eb6", hi: "#ffd1f0" }, sw: ["#120a1f", "#ff2eb6", "#8a2be2", "#2ea6ff", "#00e1ff", "#ffcc00"] },
  retro: { name: "Retro Hardware", desc: "Alluminio spazzolato, tasti crema, accenti rossi", base: "#c82828", tones: { deep: "#4a0e0e", primary: "#9c1d1d", bright: "#d33131", hi: "#ede6d7" }, sw: ["#1a1a1a", "#3a3a3a", "#c4c4b9", "#ede6d7", "#c82828", "#ffb300"] },
};
let SKIN = { id: "club", ...SKINS.club };
try { const k = localStorage.getItem("spinlab.skin"); if (SKINS[k]) SKIN = { id: k, ...SKINS[k] }; } catch (e) {}
document.body.classList.add("skin-" + SKIN.id);
const hexRgb = (h) => [1, 3, 5].map((k) => parseInt(h.slice(k, k + 2), 16));
const mixHex = (a, b, t) => "#" + hexRgb(a).map((x, k) => Math.round(x + (hexRgb(b)[k] - x) * t).toString(16).padStart(2, "0")).join("");
// i quattro toni: per il viola quelli esatti della guida, per gli altri calcolati allo stesso modo dal colore base
function themeTones(b) {
  b = b.toLowerCase();
  if (b === SKIN.base) return { ...SKIN.tones };
  return { deep: mixHex(b, "#141821", 0.6), primary: mixHex(b, "#000000", 0.3), bright: b, hi: mixHex(b, "#ffffff", 0.72) };
}
const TH = { deep: "", primary: "", bright: "", hi: "", rgb: "", rgbHi: "", rgbPri: "" };
// colori predefiniti degli 8 hot cue: tutti diversi e ben accesi (rosso, arancio, giallo, verde, celeste, blu, viola, rosa); un colore scelto a mano ha la precedenza
// loop roll: 8 pad, lunghezze crescenti (battiti = base x moltiplicatore; con base 1/8: 1/8, 1/4, 1/2, 1, 2, 4, 8, 16)
// Beatgrid: i 5 pad del Pad FX dopo reverse usano questi pattern del motore (shuffle, stutter 1 battito, stutter 2 battiti, ping-pong, taglio)
const GRID_PADS = [5, 1, 2, 3, 4];
const ROLL_MUL = [1, 2, 4, 8, 16, 32, 64, 128];
const HC = ["#ff3b30", "#ff9500", "#ffe000", "#2ee86a", "#19d3ff", "#3b6bff", "#b24dff", "#ff3dc8"];
/* hot cue con nome e colore: d.cues = [{slot, t, name, color}] salvati per brano nella libreria; senza colore vale quello del tema */
const cueRec = (d, k) => d.cues?.find((c) => c.slot === k);
const cueCol = (d, k) => cueRec(d, k)?.color || HC[k % 8];
const CUE_COLORS = [["Rosso", "#ff3b4e"], ["Arancio", "#ff8a1f"], ["Giallo", "#ffd21f"], ["Verde", "#35e08a"], ["Ciano", "#18d6ff"], ["Blu", "#3b6bff"], ["Viola", "#b780ff"], ["Rosa", "#ff5fb4"], ["Bianco", "#f2f2f2"]];
function themeGet() {
  let c = SKIN.base;
  try { const k = localStorage.getItem("spinlab.theme"), v = localStorage.getItem("spinlab.theme.custom"); if (k === "custom" && /^#[0-9a-f]{6}$/i.test(v || "")) c = v.toLowerCase(); } catch (e) {}
  return { base: c };
}
/* con 4 deck ognuno ha un colore suo (deck 1 = colore del tema); con 2 deck tutto come prima */
const PAL_ORIG = [PAL[2], PAL[3]];
const DECK_COL4 = [{ c: "#ff8a2b", lo: "#ff3b1f", mid: "#ff8a2b", hi: "#ffe9d0" }, { c: "#35c8ff", lo: "#0a6bff", mid: "#35c8ff", hi: "#dcf6ff" }, { c: "#35e08a", lo: "#12a85a", mid: "#35e08a", hi: "#d6ffe9" }];
function applyDeckColors() {
  const four = document.body?.classList.contains("l4"), root = document.documentElement.style;
  if (four) { PAL[1] = DECK_COL4[0]; PAL[2] = DECK_COL4[1]; PAL[3] = DECK_COL4[2]; }
  else { PAL[1] = PAL[0]; PAL[2] = PAL_ORIG[0]; PAL[3] = PAL_ORIG[1]; }
  ["--d2", "--d3", "--d4"].forEach((k, n) => root.setProperty(k, four ? DECK_COL4[n].c : n === 0 ? TH.bright : PAL_ORIG[n - 1].c));
  try { decks.forEach((d) => { d.zt = null; d.over = null; d.tex = null; d.retro = null; }); if (DK[0]) { buildTargets(); setTarget(target); } } catch (e) {}
}
function applyTheme() {
  const t = themeTones(themeGet().base), root = document.documentElement.style;
  Object.assign(TH, t, { rgb: hexRgb(t.bright).join(","), rgbHi: hexRgb(t.hi).join(","), rgbPri: hexRgb(t.primary).join(",") });
  [["--sl-purple-deep", t.deep], ["--sl-purple-primary", t.primary], ["--sl-purple-bright", t.bright], ["--sl-purple-highlight", t.hi],
   ["--accent", t.bright], ["--d1", t.bright], ["--d2", t.bright]].forEach(([k, v]) => root.setProperty(k, v));
  PAL[0] = PAL[1] = SKIN.id === "retro" ? { c: t.bright, lo: "#8a8273", mid: "#d8d0bd", hi: "#ffffff" }
    : SKIN.id === "neon" ? { c: t.bright, lo: "#00e1ff", mid: t.bright, hi: "#ff6a00" } : { c: t.bright, lo: t.primary, mid: t.bright, hi: t.hi };
  try { applyDeckColors(); } catch (e) {}
  // al primo avvio deck e riferimenti non esistono ancora (sono dichiarati piu' sotto): si aggiornano solo ai cambi successivi
  try { decks.forEach((d) => { d.zt = null; d.over = null; }); if (DK[0]) { buildTargets(); setTarget(target); } } catch (e) {}
}
applyTheme();
function applySkin(id) {
  if (!SKINS[id]) id = "club";
  document.body.classList.remove("skin-" + SKIN.id);
  SKIN = { id, ...SKINS[id] };
  document.body.classList.add("skin-" + id);
  try { localStorage.setItem("spinlab.skin", id); localStorage.removeItem("spinlab.theme"); localStorage.removeItem("spinlab.theme.custom"); } catch (e) {}
  try { decks.forEach((d) => { d.tex = null; d.retro = null; }); } catch (e) {}
  applyTheme();
  fitUI();
  window.dispatchEvent(new Event("spinlab-skin"));
}
const REV_SEC = 1.8; // un giro del piatto (33 giri e 1/3 al minuto)
const camelotColor = (k) => { const n = parseInt(k, 10); return n ? `hsl(${((n - 1) * 30 + 190) % 360} 75% 64%)` : "inherit"; };
const mmss = (s) => { s = Math.max(0, Math.round(s || 0)); return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`; };

/* =================================================================== DECKS */
const decks = [0, 1, 2, 3].map(() => ({
  wave: null, beats: [], labels: [], downbeat: 0, dur: 0, snap: null, t: 0, over: null, zoom: 7, scrub: null, art: null, armT: 0, armR: 0.9,
  fx: { kind: "echo", on: false, wet: 0.5, param: 0.5, param2: 0.5, param3: 0.5, wfilt: 0.5, div: 3, feel: 0 }, hcPage: 0, pk: [0, 0], pkT: [0, 0], mode: "hc0", jumpSize: 4, rollBase: 0.125, brakeT: 1.5, meta: null, stTouch: 0, stGains: [1, 1, 1, 1], stMem: [1, 1, 1, 1], stText: "",
}));
let audioLatency = 0; // secondi di buffer del dispositivo: la grafica si ritarda di tanto per coincidere con il suono
/* correzione manuale della latenza (ms), per i dispositivi dove quella stimata dal buffer e' troppo bassa (Android) */
let visOffset = 0; try { visOffset = (+localStorage.getItem("spinlab.vis_offset_ms") || 0) / 1000; } catch (e) {}
let activeDecks = 4;   // i deck utilizzabili adesso: 2, oppure 4 con il layout a 4 deck (vedi applyLayers)
const DK = []; // riferimenti agli elementi di ogni deck e della sua striscia del mixer

function deckHTML(i) {
  return `<div class="deck${i % 2 ? " rev" : ""}" data-i="${i}">
  <div class="dhead">
    <div class="lay" data-side="${i % 2}" title="Livello: scegli quale deck mostrare in grande da questo lato. L'altro resta in funzione e compare nella striscia sotto">${[i % 2, i % 2 + 2].map((k) => `<button data-lay="${k}" data-noi18n>${k + 1}</button>`).join("")}</div>
    <div class="art" data-r="art">${i + 1}</div>
    <div class="meta"><div class="title" data-r="title">Trascina qui un brano o usa ${IC.note.replace(/width="22" height="22"/, 'width="13" height="13" style="display:inline;vertical-align:-2px"')}</div><div class="artist"><span data-r="artist" data-noi18n></span><span class="stm" data-r="stm"></span></div></div>
    <div class="dload"><button data-r="load" title="Carica sul deck il brano selezionato in libreria (senza selezione apre la scelta file)">LOAD</button><button data-r="eject" title="Svuota il deck">&#9167;</button></div>
    <div class="led" data-r="beat"></div>
    <div class="kv key"><small>KEY</small><span class="kst"><button data-r="ksm" title="Abbassa la tonalità di un semitono (tasto destro: torna all'originale)">&minus;</button><b data-r="key">--</b><button data-r="ksp" title="Alza la tonalità di un semitono (tasto destro: torna all'originale)">+</button></span><button class="kfit" data-r="kfit" data-noi18n hidden></button></div>
    <div class="kv"><small>BPM</small><b data-r="bpm">--</b></div>
    <div class="clock2"><b data-r="remain">-00:00</b><span data-r="time">00:00 / 00:00</span></div>
    <div class="mctl"><button data-r="msync" title="SYNC">SYNC</button></div>
  </div>
  <div class="wv"><canvas class="zoom"></canvas><div class="cdown" data-r="cdown" data-noi18n hidden></div><button class="cdbtn" data-r="cdbtn" title="Conto alla rovescia della prossima sezione (drop, chorus…) sulla forma d'onda: acceso o spento">DROP</button></div>
  <div class="wv"><canvas class="over"></canvas></div>
  <div class="vpv"><video muted playsinline preload="auto"></video></div>
  <div class="dmain">
    <div class="lcol">
      <div class="card"><div class="ch"><button class="modebtn" data-r="mode" title="Cambia la funzione dei 4 pad: hot cue, beatjump, loop roll, freno/reverse">HOT CUE 1–4 ⌄</button></div>
        <div class="hcgrid">${[0, 1, 2, 3, 4, 5, 6, 7].map((k) => `<button data-hot="${k}">${k + 1}</button>`).join("")}</div>
        <div class="secbar" data-r="secbar" hidden><button data-r="secedit" class="chip2" title="Vista di modifica: la forma d'onda si allarga per mostrare piu' sezioni">MODIFICA</button><button data-r="secadd" title="Aggiunge un marker (una nuova sezione) dove si trova la testina">+ MARKER</button><button data-r="secrst" title="Toglie le correzioni e torna alle sezioni dell'analisi automatica">RIPRISTINA</button></div>
        <div class="prow"><button data-r="pdn" title="Valore precedente">‹</button><span class="pv" data-r="pval"></span><button data-r="pup" title="Valore successivo">›</button><button class="chip2" data-r="qbtn" title="QUANTIZE: cue, loop e roll partono sulla griglia dei battiti">Q</button><button class="chip2" data-r="slipbtn" title="SLIP: durante roll, freno e reverse il brano continua in silenzio e al rilascio ti ritrovi dove sarebbe arrivato">SLIP</button></div></div>
      <div class="card loopc"><div class="ch"><span>LOOP</span></div>
        <div class="lr"><button data-loop="halve" title="Dimezza il loop">&lsaquo;</button><button class="lsz" data-r="lsz" title="Attiva o disattiva il loop">4</button><button data-loop="double" title="Raddoppia il loop">&rsaquo;</button></div>
        <div class="io"><button data-loop="in" title="Inizio del loop">IN</button><button data-loop="out" title="Fine del loop (lo attiva)">OUT</button></div></div>
      <div class="transport"><button class="rbtn cue" data-r="cue">CUE</button><button class="rbtn play" data-r="play">${IC.play}</button></div>
    </div>
    <div class="platter"><canvas class="plat"></canvas><div class="secpanel" data-r="secpanel" hidden></div>
      <button class="pbtn bl an" data-r="anchor" title="ANCHOR: sposta la griglia in modo che il battito più vicino cada esattamente sulla testina">&#9875;</button>
      <button class="pbtn bl" data-r="grid" title="Griglia: AUTO / FISSA / FLESS., dimezza, raddoppia, ripristina">GRID</button>
      <button class="pbtn qb" data-r="qpill" title="QUANTIZE: cue, loop, roll e hot cue si agganciano ai battiti della griglia">QUANT</button>
      <button class="pbtn br" data-r="pfl" title="Preascolto in cuffia (PFL)">${IC.head}</button></div>
    <div class="rcol">
      <button class="rbtn2" data-r="range" title="Intervallo del pitch: clic per cambiarlo (4, 8, 16, 50, 100%)">±8</button>
      <div class="pf"><div class="fader v noFill" data-r="tempo" title="Pitch · doppio clic per azzerare"></div></div>
      <div class="pval" data-r="tempoval">0.0%</div>
      <button class="rbtn2" data-r="tzero" title="Riporta il pitch a 0 in modo graduale (0,5% al secondo, senza scatti): un clic avvia, un altro clic lo ferma dove si trova. Muovere il pitch a mano lo interrompe">→0</button>
      <button class="rbtn2" data-r="sync" title="SYNC: tempo e fase seguono il deck guida. Resta acceso anche cambiando brano, finché non lo spegni (o muovi a mano il pitch di questo deck)">SYNC</button>
      <button class="rbtn2 rg" data-r="keybtn" title="Tonalità: key lock, Camelot, semitoni">KEY</button>
    </div>
  </div>
  <div class="vslot"></div>
</div>`;
}

function stripHTML(i) {
  return `<div class="strip" data-i="${i}">
  <div class="kcol">
    <div class="fxsel"><select data-r="fxkind" title="Effetto del deck ${i + 1}"><option value="echo">ECHO</option><option value="pingpong">P-PONG</option><option value="reverb">REVERB</option><option value="flanger">FLANG</option><option value="phaser">PHASE</option><option value="crush">CRUSH</option><option value="gater">GATER</option><option value="scatter">SCATTER</option><option value="noise">NOISE</option><option value="bjump">B.JUMP</option><option value="brake">BRAKE</option><option value="spin">SPINBK</option><option value="rev">REVERSE</option></select><button class="pwr" data-r="fxon" title="Accende l'effetto"><i></i></button></div>
    <div class="knobwrap"><div class="knob" data-k="trim" title="TRIM: guadagno del canale (da -12 a +12 dB) · doppio clic per azzerare"></div><span>TRIM</span></div>
    <div class="knobwrap"><div class="knob" data-k="filter" title="Filtro: a sinistra passa-basso, a destra passa-alto · doppio clic per azzerare"></div><span>FILTER</span></div>
    <div class="knobwrap"><div class="knob" data-k="2"></div><span>HI</span></div>
    <div class="knobwrap"><div class="knob" data-k="1"></div><span>MID</span></div>
    <div class="knobwrap"><div class="knob" data-k="0"></div><span>LOW</span></div>
  </div>
  <div class="mcol">
    <div class="mmeters"><div class="fwrap"><div class="meter vert" data-r="meterL" title="Livello sinistro del canale (dopo il fader)"><u></u></div><div class="meter vert" data-r="meterR" title="Livello destro del canale (dopo il fader)"><u></u></div><div class="fader v noFill big" data-r="vol" title="Volume del canale: i meter dietro il cursore mostrano il livello"></div></div></div>
    <button class="hpbtn" data-r="pfl2" title="Preascolto in cuffia (PFL)">${IC.head}</button>
    <button class="xfa" data-r="xfa" data-noi18n title="Assegnazione al crossfader: A (sinistra), B (destra) o THRU (sempre aperto). Clic per cambiare">A</button>
  </div>
</div>`;
}

/* 2 o 4 DECK (selettore in alto). Con 2 deck tutto e' come sempre. Con 4 deck ogni lato (sinistra = deck 1/3, destra = deck 2/4) ha i due deck
   impilati (testata con play / cue / sync / cuffie e forma d'onda con scrub) e sotto UN solo set di comandi (pad, loop, pitch...) che i pulsanti
   1|3 e 2|4 puntano su uno dei due. Gli stem tornano nel pannello STEMS. Nei modi senza questa funzione (cockpit, telefono, forme d'onda
   verticali o in parallelo, vista LIBRARY) restano i deck 1 e 2. */
const layer = [0, 0];
try { const q = JSON.parse(localStorage.getItem("spinlab.layer") || "[0,0]"); if (Array.isArray(q)) { layer[0] = q[0] ? 1 : 0; layer[1] = q[1] ? 1 : 0; } } catch (e) {}
let four = false; try { four = localStorage.getItem("spinlab.ndecks") === "4"; } catch (e) {}
const l4Mode = () => { const c = document.body.classList; return four && !(c.contains("cockpit") || c.contains("mob") || c.contains("vwave") || c.contains("ovw") || c.contains("view-lib")); };
function applyLayers() {
  if (!DK[3]) return;
  const on = l4Mode(), was = document.body.classList.contains("l4");
  activeDecks = on ? 4 : 2;
  for (let i = 0; i < 4; i++) {
    const act = on ? (i >> 1) === layer[i % 2] : i < 2, hid = !on && i >= 2, comp = on && !act;
    decks[i].lhid = hid;
    for (const el of [DK[i].el, DK[i].strip]) { el.classList.toggle("lhid", hid); el.classList.toggle("lcomp", comp); }
    DK[i].el.classList.toggle("act", on && act);
  }
  document.body.classList.toggle("d4", four); document.body.classList.toggle("l4", on);
  $$(".lay button").forEach((b) => b.classList.toggle("on", (+b.dataset.lay >> 1) === layer[+b.parentNode.dataset.side]));
  $$("#dsel button").forEach((b) => b.classList.toggle("on", +b.dataset.n === (four ? 4 : 2)));
  if (decks[target]?.lhid) setTarget(target % 2);
  if (was !== on) applyDeckColors();
  if (was !== on && window.nojogRefresh) window.nojogRefresh(); else if (on) placeDmain(); else homeDmain();
  requestAnimationFrame(resizeCanvases);
}
/* con 4 deck il set di comandi (.dmain) del deck puntato esce dalla sua scheda e va nel riquadro comune sotto i due deck del lato */
function homeDmain() {
  for (let i = 0; i < 4; i++) {
    const dm = DK[i]?.dmain, card = DK[i]?.el; if (!dm || !card) continue;
    if (dm.parentNode !== card) card.insertBefore(dm, card.querySelector(":scope > .vslot"));
    const tg = card.querySelector(":scope > .tgroup"); if (tg) dm.append(tg);
  }
}
function placeDmain() {
  if (!document.body.classList.contains("l4")) { homeDmain(); return; }
  homeDmain();
  [0, 1].forEach((side) => {
    const i = side + 2 * layer[side], ctl = $(`.dctl[data-side="${side}"]`); if (!ctl) return;
    ctl.dataset.i = i; ctl.classList.toggle("rev", i % 2 === 1); ctl.classList.toggle("sec-on", decks[i].mode === "sec"); ctl.append(DK[i].dmain);
  });
  // CUE / PLAY / ANCHOR / GRID / cuffia: il blocco vero (stessa grafica) sta sulla scheda di ogni deck
  for (let i = 0; i < 4; i++) { const tg = DK[i].dmain.querySelector(":scope > .tgroup"); if (tg) DK[i].el.append(tg); }
}
window.homeDmain = homeDmain; window.placeDmain = placeDmain;
function setLayer(side, l) {
  layer[side] = l ? 1 : 0;
  try { localStorage.setItem("spinlab.layer", JSON.stringify(layer)); } catch (e) {}
  applyLayers();
  setTarget(side + 2 * layer[side]);
}
function setFour(f) {
  four = !!f;
  try { localStorage.setItem("spinlab.ndecks", four ? "4" : "2"); } catch (e) {}
  applyLayers();
  if (four) setTarget(target % 2 + 2 * layer[target % 2]);
}
document.addEventListener("click", (e) => {
  const b = e.target.closest?.(".lay button"); if (b) { setLayer(+b.parentNode.dataset.side, +b.dataset.lay >> 1); return; }
  const n = e.target.closest?.("#dsel button"); if (n) { setFour(+n.dataset.n === 4); return; }
  const a = e.target.closest?.(".deck:not(.dctl) .art"); if (a && document.body.classList.contains("l4")) { const i = +a.closest(".deck").dataset.i; setLayer(i % 2, i >> 1); }
});
new MutationObserver(() => applyLayers()).observe(document.body, { attributes: true, attributeFilter: ["class"] });

function buildDecks() {
  $("#sideL").innerHTML = deckHTML(0) + deckHTML(2) + `<div class="deck dctl" data-i="0" data-side="0"><div class="lay" data-side="0"><span data-noi18n>COMANDI DECK</span><button data-lay="0" data-noi18n>1</button><button data-lay="2" data-noi18n>3</button></div></div>`;
  $("#sideR").innerHTML = deckHTML(1) + deckHTML(3) + `<div class="deck dctl rev" data-i="1" data-side="1"><div class="lay" data-side="1"><span data-noi18n>COMANDI DECK</span><button data-lay="1" data-noi18n>2</button><button data-lay="3" data-noi18n>4</button></div></div>`;
  $("#strips").innerHTML = [0, 1, 2, 3].map(stripHTML).join("")
    + `<div class="vwaves">${[0, 1, 2, 3].map((i) => `<div class="wv vwv" data-i="${i}"><canvas class="vzoom" data-i="${i}"></canvas></div>`).join("")}</div>`;
  [0, 1, 2, 3].forEach((i) => bindDeck(i));
  // crossfader
  const xf = $("#crossfader");
  makeFader(xf, { value: 0.5, def: 0.5, onChange: (v) => inv("mixer_cmd", { cmd: "crossfader", a: v }) });
  initDecks();
  applyLayers();
  vwReady = true; setVWave(document.body.classList.contains("vwave"));
}

function initDecks() {
  buildTargets();
  requestAnimationFrame(resizeCanvases);
}

/* i 4 pad di ogni deck: etichette e parametro della modalita' scelta */
function renderPads(i) {
  const d = decks[i], D = DK[i], f = d.frac || ((x) => String(x));
  const names = { hc0: "HOT CUE 1–8", hc1: "HOT CUE 1–8", jump: "BEAT JUMP", roll: "LOOP ROLL", brake: "PAD FX", sec: "ZOLTHAR" };
  const sec = d.mode === "sec", pages = Math.max(1, Math.ceil((d.phrases?.length || 0) / 8));
  if (sec) d.secPage = Math.min(Math.max(0, d.secPage || 0), pages - 1);
  const secs = [];
  D.r("secbar").hidden = true;
  D.modebtn.textContent = names[d.mode] + " ⌄";
  const hc = d.mode === "hc0" || d.mode === "hc1";
  const labels = sec ? [] : d.mode === "jump" ? ["◀◀", "◀", "▶", "▶▶"].map((x, k) => x) : d.mode === "roll" ? ROLL_MUL.map((m) => f(d.rollBase * m)) : d.mode === "brake" ? ["BRAKE", "SPIN", "REV", "SHUF", "STUT", "STUT 2", "PING", "GATE"] : [1, 2, 3, 4, 5, 6, 7, 8].map(String);
  D.hot[0].parentElement.hidden = sec;
  renderSecList(i);
  D.hot.forEach((b, k) => {
    if (sec) { b.hidden = true; return; }
    b.hidden = k >= labels.length; b.textContent = labels[k] ?? ""; b.classList.toggle("sm", !hc && d.mode !== "roll" && d.mode !== "jump" || d.mode === "brake");
    b.title = d.mode === "jump" ? `Salta di ${[-2, -1, 1, 2][k] * d.jumpSize} battiti` : d.mode === "roll" ? `Loop roll di ${labels[k]} battito: avvia il loop, gli altri pad lo accorciano, ripremi questo per spegnerlo` : d.mode === "brake" ? ["Freno: tieni premuto, il disco si ferma", "Spinback: il disco gira all'indietro e il brano riparte", "Reverse: tieni premuto per andare al contrario", "Beatgrid · shuffle: rimescola le fette di mezza battuta (premi di nuovo per spegnere)", "Beatgrid · stutter: ripete mezza battuta per volta (premi di nuovo per spegnere)", "Beatgrid · stutter lungo: ripete due battiti per volta", "Beatgrid · ping-pong: alterna le fette di mezza battuta", "Beatgrid · taglio: toglie una fetta su due"][k] : "Clic: imposta o salta al hot cue · Maiusc+clic o tasto destro: cancella";
  });
  D.qbtn.textContent = hc ? "QUANT" : "Q";
  D.pdn.hidden = D.pup.hidden = hc || sec; D.pval.hidden = hc || sec; D.slipbtn.hidden = hc || d.mode === "jump" || sec;
  D.pval.textContent = sec ? `${(d.secPage || 0) + 1}/${pages}` : d.mode === "jump" ? `±${f(d.jumpSize)}` : d.mode === "roll" ? `${f(d.rollBase)}` : d.mode === "brake" ? `${d.brakeT.toFixed(1)}s` : "";
  window.padTabsSync?.(i);
  D.pval.title = sec ? "Pagina delle sezioni (8 per pagina)" : d.mode === "jump" ? "Lunghezza del salto in battiti (i pad fanno ±1× e ±2×)" : d.mode === "roll" ? "Lunghezza del primo pad (gli altri sono 2×, 4×, 8×)" : "Durata di freno e spinback";
}
function closeRolls(i) { decks[i].rollK = -1; dc(i, "roll_off"); dc(i, "motion_off"); }

function bindDeck(i) {
  const el = $(`.deck[data-i="${i}"]`), st = $(`.strip[data-i="${i}"]`), d = decks[i];
  const r = (n) => $(`[data-r="${n}"]`, el) || (DK[i]?.dmain && $(`[data-r="${n}"]`, DK[i].dmain)), sr = (n) => $(`[data-r="${n}"]`, st);
  DK[i] = {
    el, strip: st, r, sr,
    kfit: r("kfit"), ksm: r("ksm"), ksp: r("ksp"), art: r("art"), title: r("title"), artist: r("artist"), stm: r("stm"), key: r("key"), bpm: r("bpm"), remain: r("remain"), time: r("time"), beat: r("beat"),
    cdown: r("cdown"), cdbtn: r("cdbtn"), play: r("play"), cue: r("cue"), sync: r("sync"), pfl: r("pfl"), pfl2: sr("pfl2"), range: r("range"), tempo: r("tempo"), tempoval: r("tempoval"),
    lsz: r("lsz"), hot: $$("[data-hot]", el), modebtn: r("mode"), pval: r("pval"), pdn: r("pdn"), pup: r("pup"), qbtn: r("qbtn"), qpill: r("qpill"), slipbtn: r("slipbtn"), prow: $(".prow", el), grid: r("grid"), anchor: r("anchor"), tzero: r("tzero"), meterL: sr("meterL"), meterR: sr("meterR"), eject: r("eject"), vol: sr("vol"), fxkind: sr("fxkind"), fxon: sr("fxon"),
    knobs: $$("[data-k]", st), plat: $("canvas.plat", el), vpv: $(".vpv", el), zoomCv: $("canvas.zoom", el), over: $("canvas.over", el),
    vzoom: $(`canvas.vzoom[data-i="${i}"]`), vslot: $(".vslot", el), kcol: $(".kcol", st),
    xfa: sr("xfa"), dmain: $(".dmain", el),
  };
  { DK[i].msync = $('[data-r="msync"]', el); DK[i].msync.onclick = () => dc(i, decks[i].snap?.sync ? "sync_off" : "sync");
    DK[i].xfa.onclick = () => dc(i, "xf_assign", ((decks[i].snap?.xf_assign ?? i % 2) + 1) % 3); }
  const D = DK[i];
  D.play.onclick = () => dc(i, "play");
  D.cue.addEventListener("pointerdown", () => { d.cueDown = true; dc(i, "cue_press"); });
  ["pointerup", "pointerleave"].forEach((ev) => D.cue.addEventListener(ev, () => { d.cueDown = false; dc(i, "cue_release"); }));
  // SYNC e' un interruttore per deck: puo' essere acceso su tutti i deck e resta acceso (anche cambiando brano) finche' non lo spegni
  D.sync.onclick = () => dc(i, d.snap?.sync ? "sync_off" : "sync");
  // rientro graduale del pitch verso 0: un clic avvia, un altro lo ferma dove si trova
  D.tzero.onclick = () => dc(i, "tempo_ramp", d.snap?.tempo_ramp ? 0 : 1);
  const pfl = () => dc(i, "pfl", d.snap?.pfl ? 0 : 1);
  D.pfl.onclick = pfl; D.pfl2.onclick = pfl;
  D.eject.onclick = () => ejectDeck(i);
  D.r("load").onclick = async () => {
    const sel = (lib.last != null && lib.sel.has(lib.last) && trackById(lib.last)) || lib.rows.find((t) => lib.sel.has(t.id));
    if (sel) loadTrack(i, sel.path); else { const p = await pickFile(); if (p) loadTrack(i, p); }
  };
  // pitch: in alto meno, in basso piu' veloce (come sui lettori CDJ); doppio clic = zero
  makeFader(D.tempo, { value: 0.5, def: 0.5, onChange: (v) => dc(i, "tempo", (1 - 2 * v) * (d.snap?.range_pct ?? 8)) });
  D.range.onclick = () => { const cur = Math.round(d.snap?.range_pct ?? 8), k = RANGES.indexOf(cur); dc(i, "range", RANGES[(k + 1) % RANGES.length]); };
  // mixer: volume, EQ, filtro, preascolto, FX
  makeFader(D.vol, { value: 0.85, def: 0.85, onChange: (v) => dc(i, "volume", v) });
  D.knobs.forEach((k) => {
    const id = k.dataset.k;
    makeKnob(k, { value: 0.5, def: 0.5, onChange: (v) => (id === "filter" ? dc(i, "filter", v) : id === "trim" ? dc(i, "trim", v) : dc(i, "eq", +id, v)) });
  });
  const sendFx = () => {
    const f = d.fx, mot = MOTFX.has(f.kind);
    if (d.fxMot && (!mot || d.fxMot !== f.kind)) { dc(i, "motion_off"); d.fxMot = null; if (mot) f.on = false; } // cambio effetto: rilascia il movimento in corso
    if (mot) {
      if (f.on && !d.fxMot) {
        const T = 0.3 + f.param * 3.7;
        if (f.kind === "brake") { dc(i, "brake_on", T); d.fxMot = "brake"; }
        else if (f.kind === "rev") { dc(i, "reverse_on"); d.fxMot = "rev"; }
        else if (f.kind === "spin") { dc(i, "spin_on", T); f.on = false; d.fxFlash = performance.now() + 400; }
        else { dc(i, "beatjump", (f.param2 < 0.5 ? -1 : 1) * JUMPSZ[Math.min(JUMPSZ.length - 1, Math.floor(f.param * JUMPSZ.length))]); f.on = false; d.fxFlash = performance.now() + 250; }
      } else if (!f.on && d.fxMot) { dc(i, "motion_off"); d.fxMot = null; }
    }
    // gli effetti sul brano non passano dal motore FX: li si lascia spenti
    const args = { kind: mot ? "echo" : f.kind, on: mot ? false : f.on, wet: f.wet, param: f.param, param2: f.param2, param3: f.param3, wfilt: f.wfilt, div: f.div, feel: f.feel };
    if (d.fxPart && !mot) {
      // effetto su una sola parte (voce / batteria / strumenti): il deck intero resta senza effetto, lo riceve la parte
      inv("fx_set", { deck: i, ...args, on: false });
      inv("fx_set", { deck: 5 + i, ...args });
      d.fxPartOn = true;
    } else {
      inv("fx_set", { deck: i, ...args });
      if (d.fxPartOn) { inv("fx_set", { deck: 5 + i, ...args, on: false }); d.fxPartOn = false; }
    }
    syncFxUi(i);
    if (d.fxFlash && mot) setTimeout(() => { d.fxFlash = 0; syncFxUi(i); }, 400);
  };
  d.sendFx = sendFx;
  D.fxkind.onchange = () => { d.fx.kind = D.fxkind.value; d.fx.param3 = d.fx.kind === "reverb" ? 0 : 0.5; sendFx(); };
  bindFxBtn(D.fxon, () => d);
  // i 4 pad cambiano funzione con il menu del riquadro: hot cue, beatjump, loop roll, freno / reverse
  D.setMode = (m) => { d.mode = m; closeRolls(i); if (m !== "sec") phEdit(i, false); renderPads(i); };
  D.modebtn.onclick = (e) => {
    e.stopPropagation();
    const set = (m) => () => D.setMode(m);
    menu(e, [["Hot cue 1–8", set("hc0")], ["Zolthar", set("sec")], "-", ["Beat jump", set("jump")], ["Loop roll", set("roll")], ["Pad FX (freno, reverse, beatgrid)", set("brake")]]);
  };
  const JUMPS = [0.25, 0.5, 1, 2, 4, 8, 16, 32], ROLLS = [1 / 16, 1 / 8, 1 / 4, 1 / 2], BRAKES = [0.3, 0.5, 1, 1.5, 2, 3, 4];
  const step = (arr, cur, dir) => arr[Math.min(arr.length - 1, Math.max(0, arr.findIndex((x) => Math.abs(x - cur) < 1e-9) + dir))];
  D.pdn.onclick = () => { if (d.mode === "sec") d.secPage = Math.max(0, (d.secPage || 0) - 1); else if (d.mode === "jump") d.jumpSize = step(JUMPS, d.jumpSize, -1); else if (d.mode === "roll") d.rollBase = step(ROLLS, d.rollBase, -1); else if (d.mode === "brake") d.brakeT = step(BRAKES, d.brakeT, -1); renderPads(i); };
  D.pup.onclick = () => { if (d.mode === "sec") d.secPage = (d.secPage || 0) + 1; else if (d.mode === "jump") d.jumpSize = step(JUMPS, d.jumpSize, 1); else if (d.mode === "roll") d.rollBase = step(ROLLS, d.rollBase, 1); else if (d.mode === "brake") d.brakeT = step(BRAKES, d.brakeT, 1); renderPads(i); };
  D.qbtn.onclick = () => dc(i, "quantize", d.snap?.quantize ? 0 : 1);
  D.qpill.onclick = () => dc(i, "quantize", d.snap?.quantize ? 0 : 1);
  D.slipbtn.onclick = () => dc(i, "slip", d.snap?.slip ? 0 : 1);
  const frac = (x) => (x >= 1 ? String(x) : "1/" + Math.round(1 / x));
  d.frac = frac;
  d.padAction = (k, down, e) => {
    const m = d.mode;
    if (m === "hc0" || m === "hc1") {
      const slot = k + (m === "hc1" ? 4 : 0);
      if (!down) return;
      if (e?.shiftKey) dc(i, "hotcue_clear", slot); else dc(i, "hotcue", slot);
    } else if (m === "sec") {
      // salta all'inizio della sezione (sono sempre su una battuta della griglia)
      if (down) d.secJump(k);
    } else if (m === "jump") {
      if (down) dc(i, "beatjump", [-2, -1, 1, 2][k] * d.jumpSize);
    } else if (m === "roll") {
      // il primo pad avvia il loop e lo tiene, gli altri lo accorciano o allungano, ripremere il pad attivo lo spegne
      if (!down) return;
      if (d.snap?.rolling && d.rollK === k) { d.rollK = -1; dc(i, "roll_off"); }
      else { d.rollK = k; dc(i, "roll_on", d.rollBase * ROLL_MUL[k]); }
    } else if (m === "brake") {
      if (k === 0) { if (down) dc(i, "brake_on", d.brakeT); else dc(i, "motion_off"); }
      else if (k === 1) { if (down) dc(i, "spin_on", d.brakeT); }
      else if (k === 2) { if (down) dc(i, "reverse_on"); else dc(i, "motion_off"); }
      else if (down) dc(i, "grid", d.snap?.grid === GRID_PADS[k - 3] ? -1 : GRID_PADS[k - 3]); // Beatgrid: stesso pad = spegne
    }
  };
  D.hot.forEach((b, k) => {
    let held = false;
    b.addEventListener("pointerdown", (e) => { if (e.button !== 0) return; held = true; b.setPointerCapture(e.pointerId); if (b.classList.contains("set")) { b.classList.remove("pulse"); void b.offsetWidth; b.classList.add("pulse"); } d.padAction(k, true, e); });
    const up = () => { if (held) { held = false; d.padAction(k, false); } };
    ["pointerup", "pointercancel"].forEach((ev) => b.addEventListener(ev, up));
    // col mouse il clic destro cancella subito; col tocco il tocco prolungato genera lo stesso evento, quindi si chiede conferma
    let touch = false;
    b.addEventListener("pointerdown", (e) => { touch = e.pointerType !== "mouse"; });
    b.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      if (d.mode === "sec") { const idx = (d.secPage || 0) * 8 + k; if (d.phrases?.[idx]) phMenu(e, i, idx, d.phrases[idx].start); return; }
      if (d.mode !== "hc0" && d.mode !== "hc1") return;
      const slot = k + (d.mode === "hc1" ? 4 : 0);
      if (d.snap?.hot_cues?.[slot] != null) cueMenu(e, i, slot);
    });
  });
  // salta all'inizio della k-esima sezione; secStep: alla successiva (1) o all'inizio di questa / alla precedente (-1)
  d.secJump = (k) => { const p = d.phrases?.[(d.secPage || 0) * 8 + k]; if (p) dc(i, "seek", p.start); };
  d.secStep = (dir) => {
    const ph = d.phrases || [], cur = currentPos(i);
    const t = dir > 0 ? ph.find((p) => p.start > cur + 0.3)?.start : [...ph].reverse().find((p) => p.start < cur - 1.5)?.start ?? 0;
    if (t != null) dc(i, "seek", t);
  };
  renderPads(i);
  bindPhrases(i);
  // loop
  D.lsz.onclick = () => dc(i, "loop_toggle");
  $$("[data-loop]", el).forEach((b) => (b.onclick = () => dc(i, "loop_" + b.dataset.loop)));
  // griglia e tonalita': finestrelle
  D.grid.onclick = (e) => { e.stopPropagation(); openPop(i, "grid", D.grid); };
  D.anchor.onclick = async (e) => { e.stopPropagation(); const g = await inv("grid_cmd", { deck: i, cmd: "anchor_here", a: 0 }); if (g) { decks[i].beats = g.beats; decks[i].labels = g.labels || []; decks[i].downbeat = g.downbeat; refreshPhrases(i); } };
  D.r("keybtn").onclick = (e) => { e.stopPropagation(); openPop(i, "key", D.r("keybtn")); };

  // scrubbing: tieni premuto il mouse sulla forma d'onda o sul piatto e trascina. Il deck viene "tenuto" (muto e fermo)
  // finche' non rilasci, poi riprende da dove l'hai portato.
  const scrubber = (cv, begin, move) => {
    let st = null, raf = 0, pending = null;
    const flush = () => { raf = 0; if (pending != null) { dc(i, "scrub", pending); pending = null; } };
    const go = (p) => { d.scrub = p; pending = p; if (!raf) raf = requestAnimationFrame(flush); };
    cv.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || !d.dur) return;
      const s0 = begin(e); if (!s0) return;
      cv.setPointerCapture(e.pointerId); st = s0;
      dc(i, "hold", 1); go(move(e, st));
    });
    cv.addEventListener("pointermove", (e) => { if (st) go(move(e, st)); });
    const end = () => {
      if (!st) return; st = null;
      if (pending != null) { dc(i, "seek", pending); pending = null; }
      dc(i, "hold", 0);
      setTimeout(() => (d.scrub = null), 120);
    };
    cv.addEventListener("pointerup", end); cv.addEventListener("pointercancel", end);
  };
  // forma d'onda: trascinando verso sinistra si avanza, come girare un piatto
  scrubber(D.zoomCv, (e) => ({ x: e.clientX, pos: currentPos(i) }), (e, s) => {
    const secsPerPx = d.zoom / D.zoomCv.getBoundingClientRect().width;
    return Math.min(d.dur, Math.max(0, s.pos - (e.clientX - s.x) * secsPerPx));
  });
  // panoramica: la posizione segue il puntatore
  scrubber(D.over, () => ({}), (e) => {
    const rc = D.over.getBoundingClientRect();
    const t = Math.min(d.dur, Math.max(0, ((e.clientX - rc.left) / rc.width) * d.dur));
    // con Alt si va all'inizio della sezione sotto il puntatore; altrimenti la posizione e' esattamente dove si clicca, in tutta l'altezza
    if (d.phrases?.length && e.altKey) {
      const ph = d.phrases.find((p) => t >= p.start && t < p.end);
      if (ph) return ph.start;
    }
    return t;
  });
  // piatto: la posizione segue l'angolo del puntatore (un giro = 1,8 s, come un 33 giri), anche all'indietro: scratch
  scrubber(D.plat, (e) => {
    // centro e raggio del piatto come disegnati (con il braccio il piatto puo' essere piu' piccolo e spostato a sinistra)
    const rc = D.plat.getBoundingClientRect(), cx = rc.left + rc.width * (d.platGeo?.cx ?? 0.5), cy = rc.top + rc.height / 2;
    const R = rc.width * (d.platGeo?.r ?? Math.min(rc.width, rc.height) * 0.47 / rc.width), dx = e.clientX - cx, dy = e.clientY - cy;
    if (Math.hypot(dx, dy) > R) return null;
    return { cx, cy, last: Math.atan2(dy, dx), pos: currentPos(i) };
  }, (e, s) => {
    const a = Math.atan2(e.clientY - s.cy, e.clientX - s.cx);
    let da = a - s.last; if (da > Math.PI) da -= 2 * Math.PI; if (da < -Math.PI) da += 2 * Math.PI;
    s.last = a;
    s.pos = Math.min(d.dur, Math.max(0, s.pos + (da / (2 * Math.PI)) * REV_SEC));
    return s.pos;
  });
  // schermo del video (layout video, senza piatto): trascinare in orizzontale e' lo scratch, come sul piatto (tutta la larghezza = 4 s; verso destra si avanza)
  scrubber(D.vpv, (e) => ({ x: e.clientX, pos: currentPos(i) }), (e, s) => {
    const w = Math.max(1, D.vpv.getBoundingClientRect().width);
    return Math.min(d.dur, Math.max(0, s.pos + (e.clientX - s.x) / w * 4));
  });
  // waveform verticale (vista scratch): il tempo scorre verso il basso, trascinare in giu' avanza
  scrubber(D.vzoom, (e) => ({ y: e.clientY, pos: currentPos(i) }), (e, s) => {
    const secsPerPx = d.zoom / D.vzoom.getBoundingClientRect().height;
    return Math.min(d.dur, Math.max(0, s.pos + (e.clientY - s.y) * secsPerPx));
  });
  for (const cv of [D.zoomCv, D.vzoom]) {
    cv.addEventListener("wheel", (e) => { e.preventDefault(); d.zoom = Math.min(d.secEdit ? 180 : 40, Math.max(1.5, d.zoom * (e.deltaY > 0 ? 1.15 : 1 / 1.15))); }, { passive: false });
    cv.addEventListener("dblclick", () => (d.zoom = d.secEdit ? 90 : 7));
  }
}

/* finestrelle del deck: griglia/quantize e tonalita' */
function openPop(i, kind, anchor) {
  closePops();
  const el = DK[i].el, d = decks[i];
  const pop = document.createElement("div");
  pop.className = "keypop"; pop.dataset.kind = kind;
  if (kind === "grid") {
    pop.innerHTML = `<small>GRIGLIA (salvata per questo brano)</small>
      <div class="row"><button data-grid="halve" title="Dimezza il BPM (un marker ogni due)">&frac12;</button><button data-grid="double" title="Raddoppia il BPM (aggiunge i marker intermedi)">&times;2</button>
      <button data-grid="reset" title="Ripristina la griglia calcolata dall'analisi (annulla ANCHOR, ½ e ×2)">&#8634;</button></div>
      <div class="row"><button data-gmode="0" title="AUTO: un solo tempo finché i battiti non si scostano di oltre 30 ms per almeno 32 battiti, poi un nuovo tratto">AUTO</button><button data-gmode="1" title="FISSA: un solo tempo e una sola fase per tutto il brano (brani a tempo costante)">FISSA</button><button data-gmode="2" title="FLESSIBILE: segue un batterista vero battuta per battuta">FLESS.</button></div>
      <div class="row">
      <button data-r="quant" title="Quantizza cue e loop sui battiti">QUANTIZE</button></div>`;
    const gridCmd = async (cmd, a) => { const g = await inv("grid_cmd", { deck: i, cmd, a }); if (!g) return; d.beats = g.beats; d.labels = g.labels || []; d.downbeat = g.downbeat; refreshPhrases(i); };
    $$("[data-grid]", pop).forEach((b) => (b.onclick = (e) => gridCmd(b.dataset.grid, (+b.dataset.a || 0) * (e.shiftKey ? 0.2 : 1))));
    $$("[data-gmode]", pop).forEach((b) => (b.onclick = () => gridCmd("mode", +b.dataset.gmode)));
    $('[data-r="quant"]', pop).onclick = () => dc(i, "quantize", d.snap?.quantize ? 0 : 1);
  } else {
    pop.innerHTML = `<small>TONALITÀ</small>
      <div class="row"><button data-r="keylock">KEY LOCK</button><button data-r="keyreset" title="Ripristina la tonalità originale">&#8634;</button></div>
      <div class="row"><button data-wheel="-1" title="Camelot −1">&#9664;</button><span class="k" data-r="keynow">--</span><button data-wheel="1" title="Camelot +1">&#9654;</button></div>
      <div class="row"><button data-semi="-1">−½</button><span class="k" data-r="shift" style="color:var(--dim)">0 st</span><button data-semi="1">+½</button></div>`;
    $('[data-r="keylock"]', pop).onclick = () => dc(i, "keylock", d.snap?.keylock ? 0 : 1);
    $('[data-r="keyreset"]', pop).onclick = () => dc(i, "key_reset");
    $$("[data-wheel]", pop).forEach((b) => (b.onclick = () => dc(i, "key_wheel", +b.dataset.wheel)));
    $$("[data-semi]", pop).forEach((b) => (b.onclick = () => dc(i, "key_semitone", +b.dataset.semi)));
  }
  el.appendChild(pop);
  const a = anchor.getBoundingClientRect(), e = el.getBoundingClientRect();
  const x = Math.min(Math.max(4, (a.left - e.left) / uiK), e.width / uiK - pop.offsetWidth - 4), y = Math.max(4, (a.top - e.top) / uiK - pop.offsetHeight - 6);
  pop.style.left = x + "px"; pop.style.top = y + "px";
  d.pop = pop;
}
/* ---- finestre di richiesta nello stile dell'interfaccia (al posto di prompt() e confirm() del browser, che mostrano l'indirizzo) */
function slDialog({ title, text = "", value = null, placeholder = "", ok = "OK", cancel = "Annulla", danger = false }) {
  return new Promise((resolve) => {
    const dlg = document.createElement("dialog");
    dlg.className = "sldlg";
    const esc2 = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
    dlg.innerHTML = `<h2>${esc2(title)}</h2>${text ? `<p>${esc2(text)}</p>` : ""}`
      + (value !== null ? `<input type="text" spellcheck="false" placeholder="${esc2(placeholder)}" value="${esc2(value)}">` : "")
      + `<div class="sldlg-btns"><button type="button" data-k="no">${esc2(cancel)}</button><button type="button" data-k="ok" class="${danger ? "danger" : "primary"}">${esc2(ok)}</button></div>`;
    document.body.appendChild(dlg);
    const inp = dlg.querySelector("input");
    let done = false;
    const close = (v) => { if (done) return; done = true; dlg.close(); dlg.remove(); resolve(v); };
    dlg.querySelector('[data-k="ok"]').onclick = () => close(inp ? inp.value : true);
    dlg.querySelector('[data-k="no"]').onclick = () => close(inp ? null : false);
    dlg.addEventListener("cancel", (e) => { e.preventDefault(); close(inp ? null : false); });
    dlg.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); close(inp ? inp.value : true); } e.stopPropagation(); });
    dlg.showModal();
    if (inp) { inp.focus(); inp.select(); } else dlg.querySelector('[data-k="ok"]').focus();
  });
}
/** testo dall'utente (null se annulla) */
const askText = (title, value = "", opts = {}) => slDialog({ title, value: value ?? "", ...opts });
/** conferma (true / false) */
const askConfirm = (title, text = "", opts = {}) => slDialog({ title, text, ...opts });
function closePops() { $$(".keypop").forEach((p) => p.remove()); }
document.addEventListener("pointerdown", (e) => { if (!e.target.closest(".keypop")) closePops(); }, true);

// posizione corrente interpolata fra due poll (secondi)
function currentPos(i) {
  const d = decks[i], s = d.snap; if (!s) return 0;
  if (d.scrub != null) return d.scrub;
  let pos = s.pos;
  if (s.playing && !s.held) pos += ((performance.now() - d.t) / 1000) * (1 + s.tempo_pct / 100);
  return pos;
}

/* copertine: incorporate nei file, ridotte e tenute in memoria */
const artCache = new Map();
function getArt(path, size) {
  const k = size + "|" + path;
  if (!artCache.has(k)) artCache.set(k, inv("track_art", { path, size }).catch(() => null));
  return artCache.get(k);
}
async function setDeckArt(i, path) {
  const d = decks[i], D = DK[i];
  d.art = null; D.art.style.backgroundImage = ""; D.art.textContent = i + 1;
  const url = await getArt(path, 256);
  if (!url || decks[i].artPath !== path) return;
  const img = new Image(); img.src = url;
  await img.decode().catch(() => {});
  d.art = img; D.art.style.backgroundImage = `url(${url})`; D.art.textContent = "";
}

/* svuota un deck (eject) */
async function ejectDeck(i) {
  const d = decks[i];
  await dc(i, "unload");
  d.wave = null; d.beats = []; d.labels = []; d.downbeat = 0; d.dur = 0; d.over = null; d.phrases = []; d.cues = []; d.cueSig = null; d.phSeq = (d.phSeq || 0) + 1; d.trackPath = null; d.stW = null; d.scrub = null; d.art = null; d.meta = null; d.title_ = ""; d.loading = null; d.stText = "";
  DK[i].art.style.backgroundImage = ""; DK[i].art.textContent = i + 1;
}

/* sfoglia la libreria con i tasti (e, piu' avanti, con i controller): seleziona il brano precedente o successivo */
function libMove(dir) {
  if (!lib.rows.length) return;
  const ids = lib.rows.map((t) => t.id);
  let k = lib.last != null ? ids.indexOf(lib.last) : -1;
  k = Math.min(ids.length - 1, Math.max(0, k < 0 ? 0 : k + dir));
  lib.sel = new Set([ids[k]]); lib.last = ids[k];
  $$("#tracks tbody tr").forEach((r) => r.classList.toggle("sel", lib.sel.has(+r.dataset.id)));
  $(`#tracks tbody tr[data-id="${ids[k]}"]`)?.scrollIntoView({ block: "nearest" });
  showInspector();
}

async function loadTrack(i, path) {
  const d = decks[i], D = DK[i];
  // il deck si svuota subito: niente brano vecchio (ne' audio) mentre il nuovo si carica
  await dc(i, "unload");
  d.wave = null; d.beats = []; d.labels = []; d.downbeat = 0; d.dur = 0; d.over = null; d.phrases = []; d.phSeq = (d.phSeq || 0) + 1; d.trackPath = null; d.stW = null; d.scrub = null; d.art = null; d.stTouch = 0; d.stGains = [1, 1, 1, 1]; d.stMem = [1, 1, 1, 1];
  d.meta = lib.rows.find((t) => t.path === path) || null;
  d.artPath = path;
  D.title.textContent = "Caricamento…"; D.artist.textContent = "";
  D.art.style.backgroundImage = ""; D.art.textContent = i + 1;
  d.loading = path;
  const my = (d.loadSeq = (d.loadSeq || 0) + 1);
  try {
    const t0 = performance.now();
    const info = await inv("load_track", { deck: i, path });
    if (my !== d.loadSeq) return; // un'altra richiesta e' arrivata dopo: vale quella
    d.wave = info.wave; d.beats = info.beats; d.labels = info.labels || []; d.downbeat = info.downbeat; d.dur = info.duration; d.over = null; d.scrub = null;
    D.tempo._set(0.5);
    d.cues = info.cues || []; d.cueSig = null;
    refreshPhrases(i);
    window.zmixPrep?.(i);
    d.trackPath = path; d.stW = null; d.stWNone = false; d.stWNext = 0; stemWaveSync(i);
    D.title.title = `Caricato in ${info.ms} ms (decodifica ${info.decode_ms} ms, analisi ${info.cached ? "dal database" : "calcolata ora"}, interfaccia ${Math.round(performance.now() - t0 - info.ms)} ms)`;
    if (info.ms + (performance.now() - t0 - info.ms) > 1500) toast(`Caricamento lento: ${D.title.title}`);
    d.title_ = d.meta?.title || info.name;
    D.title.textContent = d.title_; D.artist.textContent = d.meta?.artist || "";
    setDeckArt(i, path);
  } catch (e) {
    if (my !== d.loadSeq) return;
    D.title.textContent = "Errore: " + e;
  }
  d.loading = null;
}

async function pickFile(opts = {}) {
  const r = await T.dialog.open({
    multiple: false,
    filters: [{ name: "Audio", extensions: ["mp3", "wav", "flac", "ogg", "opus", "m4a", "aac", "aif", "aiff", "wma", "alac", "ape", "wv", "mp4", "mka", "webm", "caf"] }, { name: "Tutti i file", extensions: ["*"] }],
    ...opts,
  });
  return r;
}

/* ---- canvas */
function resizeCanvases() {
  // con #app scalato da --k i canvas appaiono uiK volte piu' grandi: la risoluzione interna segue, cosi' restano nitidi
  // su Android al massimo 2: a 3 (S26 Ultra) la differenza non si vede ma i pixel da ridisegnare a ogni frame sono 2,25 volte tanti
  const dpr = Math.min(window.devicePixelRatio || 1, /Android/i.test(navigator.userAgent) ? 2 : 99) * uiK;
  $$("canvas").forEach((c) => { const w = Math.round(c.clientWidth * dpr), h = Math.round(c.clientHeight * dpr); if (w && (c.width !== w || c.height !== h)) { c.width = w; c.height = h; } });
  decks.forEach((d) => (d.over = null));
}
window.addEventListener("resize", resizeCanvases);

// una colonna a 3 bande: bassi sotto, medi sopra, alti in cima (colori del deck)
function drawCol(g, x, mid, hl, hm, hh, dim, pal) {
  g.globalAlpha = dim;
  g.fillStyle = pal.lo; g.fillRect(x, mid - hl, 1, hl * 2);
  g.fillStyle = pal.mid; g.fillRect(x, mid - hm * 0.62, 1, hm * 1.24);
  g.fillStyle = pal.hi; g.fillRect(x, mid - hh * 0.36, 1, hh * 0.72);
}
function bandMax(arr, k0, k1) { let m = 0; for (let q = Math.max(0, k0); q <= k1 && q < arr.length; q++) if (arr[q] > m) m = arr[q]; return m; }

const ZT = 1024; // larghezza in pixel di una tessera della waveform di zoom
function zoomTile(i, n, H, pps, dim) {
  const d = decks[i], key = `${H}@${pps.toFixed(5)}`;
  if (!d.zt || d.zt.key !== key || d.zt.wave !== d.wave) d.zt = { key, wave: d.wave, tiles: new Map() };
  const tk = n * 2 + (dim ? 1 : 0);
  let cv = d.zt.tiles.get(tk);
  if (cv) return cv;
  cv = document.createElement("canvas"); cv.width = ZT; cv.height = H;
  const g = cv.getContext("2d"), rate = d.wave.rate, mid = H / 2, amp = mid * 0.96 / 255, pal = PAL[i];
  for (let x = 0; x < ZT; x++) {
    const t = (n * ZT + x) / pps, k0 = Math.floor(t * rate), k1 = Math.max(k0, Math.floor((t + 1 / pps) * rate));
    if (k1 < 0) continue;
    const hl = bandMax(d.wave.lo, k0, k1), hm = bandMax(d.wave.mid, k0, k1), hh = bandMax(d.wave.hi, k0, k1);
    if (hl + hm + hh === 0) continue;
    drawCol(g, x, mid, hl * amp, hm * amp, hh * amp, dim ? 0.55 : 1, pal);
  }
  const tiles = d.zt.tiles; tiles.set(tk, cv);
  if (tiles.size > 24) tiles.delete(tiles.keys().next().value);
  return cv;
}

function drawZoom(i, pos) {
  const c = DK[i].zoomCv; if (!c.width || c.offsetParent === null) return;
  const g = c.getContext("2d"), W = c.width, H = c.height, d = decks[i], pal = PAL[i];
  g.globalAlpha = 1; g.clearRect(0, 0, W, H);
  if (!d.wave) return;
  const win = d.zoom, t0 = pos - win / 2, pps = W / win;
  d.zt0 = t0; d.zpps = pps; d.zpos = pos;
  // la waveform e' fatta di tessere gia' disegnate che scorrono: ridisegnare ogni fotogramma le ~2000 colonne costava piu' di 8 ms
  // (e il disegno blocca il thread dell'interfaccia: fotogrammi lenti e stato dal motore in ritardo). La parte gia' suonata e' piu' scura.
  const stemsView = d.stW?.any;
  const px0 = t0 * pps, n0 = Math.floor(px0 / ZT), n1 = Math.floor((px0 + W - 1) / ZT), half = Math.round(W / 2);
  if (stemsView) drawStemLanes(g, d, t0, pps, W, H, W / Math.max(1, c.clientWidth));
  for (let n = n0; n <= n1 && !stemsView; n++) {
    if ((n + 1) * ZT <= 0) continue;
    const dx = Math.round(n * ZT - px0);
    // a sinistra del punto di ascolto (gia' suonato) la tessera scurita, a destra quella normale
    if (dx < half) { g.save(); g.beginPath(); g.rect(0, 0, half, H); g.clip(); g.drawImage(zoomTile(i, n, H, pps, true), dx, 0); g.restore(); }
    if (dx + ZT > half) { g.save(); g.beginPath(); g.rect(half, 0, W - half, H); g.clip(); g.drawImage(zoomTile(i, n, H, pps, false), dx, 0); g.restore(); }
  }
  g.globalAlpha = 1;
  // la forma d'onda prende il colore della sezione in cui si trova: il colore si applica solo dove la tessera ha disegnato qualcosa
  if (d.phrases?.length && !stemsView) {
    g.save(); g.globalCompositeOperation = "source-atop";
    for (const p of d.phrases) {
      const x0 = (p.start - t0) * pps, x1 = (p.end - t0) * pps;
      if (x1 < 0 || x0 > W) continue;
      g.globalAlpha = 0.58 + 0.025 * (p.energy || 5); g.fillStyle = phraseCol(p); g.fillRect(Math.max(0, x0), 0, Math.min(W, x1) - Math.max(0, x0), H);
    }
    g.restore();
  }
  // griglia: ogni linea e' un battito rilevato. Tempo forte (inizio battuta) piu' marcato.
  let lo = 0, hi = d.beats.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (d.beats[m] < t0) lo = m + 1; else hi = m; }
  g.font = `500 ${Math.round(H * 0.17)}px ${UI_FONT}`;
  // con la finestra larga (vista di modifica delle sezioni) niente battiti singoli e solo una battuta ogni 4 o 8: altrimenti e' una selva di linee
  const barStep = win > 60 ? 8 : win > 24 ? 4 : 1;
  for (let b = lo; b < d.beats.length && d.beats[b] <= t0 + win; b++) {
    const x = Math.round((d.beats[b] - t0) * pps), barNo = Math.floor((b - d.downbeat) / 4), bar = (((b - d.downbeat) % 4) + 4) % 4 === 0;
    if (win > 24 && (!bar || barNo % barStep !== 0)) continue;
    if (bar) { g.fillStyle = `rgba(${TH.rgbHi},.8)`; g.fillRect(x, 0, 2, H); }
    else { g.fillStyle = `rgba(${TH.rgb},.2)`; g.fillRect(x, 0, 1, H); g.fillStyle = `rgba(${TH.rgb},.6)`; g.fillRect(x, H * 0.76, 1, H * 0.24); }
    if (bar && win < 20) { g.fillStyle = "#fff"; g.fillText(String(Math.floor((b - d.downbeat) / 4) + 1), x + 4, H * 0.17); }
  }
  // etichette BPM dove il tempo cambia (un brano a tempo fisso non ne ha)
  if (d.labels && d.labels.length) {
    g.font = `700 ${Math.round(H * 0.16)}px ${UI_FONT}`;
    for (const [lt, lb] of d.labels) {
      const x = Math.round((lt - t0) * pps), txt = String(Math.round(lb)), w = g.measureText(txt).width + 10;
      if (x + w < 0 || x > W) continue;
      g.fillStyle = "rgba(255,255,255,.35)"; g.fillRect(x, 0, 1, H);
      g.fillStyle = "rgba(60,64,74,.92)"; g.fillRect(x, H * 0.62, w, H * 0.19);
      g.fillStyle = "#e8ecf4"; g.fillText(txt, x + 5, H * 0.62 + H * 0.15);
    }
  }
  drawPhraseTags(g, d, (t) => (t - t0) * pps, H, W, W / Math.max(1, c.clientWidth));
  drawPhraseMarkers(g, d, (t) => (t - t0) * pps, H * 0.4, H * 0.2, W, true, H, W / Math.max(1, c.clientWidth));
  const s = d.snap;
  const mark = (t, color, label) => {
    const x = (t - t0) * pps;
    if (x >= 0 && x < W) {
      g.fillStyle = color; g.fillRect(x, 0, 2, H); g.beginPath(); g.moveTo(x - 6, 0); g.lineTo(x + 8, 0); g.lineTo(x + 1, 10); g.fill();
      if (label) { g.font = `700 ${Math.round(H * 0.075)}px ${UI_FONT}`; g.textBaseline = "top"; const w = g.measureText(label).width + 8; g.fillStyle = "rgba(0,0,0,.6)"; g.fillRect(x + 4, 11, w, Math.round(H * 0.095)); g.fillStyle = color; g.fillText(label, x + 8, 13); }
    }
  };
  if (s) {
    mark(s.cue, "#ffb020"); s.hot_cues.forEach((t, k) => t != null && mark(t, cueCol(d, k), cueRec(d, k)?.name));
    if (s.loop_on || s.loop_out > s.loop_in) {
      const x0 = (s.loop_in - t0) * pps, x1 = (s.loop_out - t0) * pps;
      g.fillStyle = s.loop_on ? `rgba(${TH.rgb},.22)` : "rgba(255,255,255,.07)"; g.fillRect(x0, 0, x1 - x0, H);
      g.fillStyle = s.loop_on ? TH.bright : "#858d99"; g.fillRect(x0, 0, 2, H); g.fillRect(x1 - 2, 0, 2, H);
    }
  }
  g.fillStyle = "#fff"; g.shadowColor = "#fff"; g.shadowBlur = 8; g.fillRect(Math.round(W / 2) - 1, 0, 2, H); g.shadowBlur = 0;
}

/* waveform verticale: futuro in alto, il punto di ascolto a 3/4 dell'altezza, il gia' suonato (scurito) sotto. Righe ricalcolate a ogni
   fotogramma: sono poche centinaia, niente tessere come nella versione orizzontale */
function drawVert(i, pos) {
  const c = DK[i].vzoom; if (!c.width || c.offsetParent === null) return;
  const g = c.getContext("2d"), W = c.width, H = c.height, d = decks[i], pal = PAL[i];
  g.globalAlpha = 1; g.clearRect(0, 0, W, H);
  if (!d.wave) return;
  const win = d.zoom, pps = H / win, ph = Math.round(H * 0.75), mid = W / 2, amp = mid * 0.96 / 255, rate = d.wave.rate;
  const yOf = (t) => ph - (t - pos) * pps;
  for (let y = 0; y < H; y++) {
    const t = pos + (ph - y) / pps, k0 = Math.floor(t * rate), k1 = Math.max(k0, Math.floor((t + 1 / pps) * rate));
    if (k1 < 0) continue;
    const hl = bandMax(d.wave.lo, k0, k1), hm = bandMax(d.wave.mid, k0, k1), hh = bandMax(d.wave.hi, k0, k1);
    if (hl + hm + hh === 0) continue;
    g.globalAlpha = y > ph ? 0.55 : 1;
    g.fillStyle = pal.lo; g.fillRect(mid - hl * amp, y, hl * amp * 2, 1);
    g.fillStyle = pal.mid; g.fillRect(mid - hm * amp * 0.62, y, hm * amp * 1.24, 1);
    g.fillStyle = pal.hi; g.fillRect(mid - hh * amp * 0.36, y, hh * amp * 0.72, 1);
  }
  g.globalAlpha = 1;
  const t0 = pos - ph / pps, t1 = pos + (H - ph) / pps; // tempo in fondo e in cima
  let lo = 0, hi = d.beats.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (d.beats[m] < t0) lo = m + 1; else hi = m; }
  const th = Math.max(1, Math.round(H / 400));
  for (let b = lo; b < d.beats.length && d.beats[b] <= t1; b++) {
    const y = Math.round(yOf(d.beats[b])), bar = (((b - d.downbeat) % 4) + 4) % 4 === 0;
    g.fillStyle = bar ? "rgba(255,255,255,.9)" : "rgba(255,255,255,.25)"; g.fillRect(0, y, W, bar ? th * 2 : th);
  }
  const s = d.snap;
  const mark = (t, color) => { const y = yOf(t); if (y >= 0 && y < H) { g.fillStyle = color; g.fillRect(0, y - th, W, th * 2); g.beginPath(); g.moveTo(0, y - 7 * th); g.lineTo(0, y + 7 * th); g.lineTo(9 * th, y); g.fill(); } };
  if (s) {
    mark(s.cue, "#ffb020"); s.hot_cues.forEach((t, k) => t != null && mark(t, cueCol(d, k)));
    if (s.loop_on || s.loop_out > s.loop_in) {
      const y0 = yOf(s.loop_out), y1 = yOf(s.loop_in);
      g.fillStyle = s.loop_on ? "rgba(53,224,138,.22)" : "rgba(255,255,255,.07)"; g.fillRect(0, y0, W, y1 - y0);
      g.fillStyle = s.loop_on ? "#35e08a" : "#8a96b4"; g.fillRect(0, y0, W, th * 2); g.fillRect(0, y1 - th * 2, W, th * 2);
    }
  }
  g.fillStyle = "#fff"; g.shadowColor = "#fff"; g.shadowBlur = 8; g.fillRect(0, ph - th, W, th * 2); g.shadowBlur = 0;
}

function buildOver(i, W, H) {
  const d = decks[i], o = document.createElement("canvas"); o.width = W; o.height = H; const og = o.getContext("2d");
  if (!d.wave) return o;
  const n = d.wave.lo.length, mid = H / 2, amp = mid * 0.95 / 255;
  for (let x = 0; x < W; x++) {
    const k0 = Math.floor((x / W) * n), k1 = Math.max(k0, Math.floor(((x + 1) / W) * n) - 1);
    drawCol(og, x, mid, bandMax(d.wave.lo, k0, k1) * amp, bandMax(d.wave.mid, k0, k1) * amp, bandMax(d.wave.hi, k0, k1) * amp, 1, PAL[i]);
  }
  return o;
}

/* ---- forma d'onda degli stem: quattro corsie (voce, batteria, basso, strumenti) al posto delle tre bande. I picchi li calcola il motore (stems.rs)
   per ogni segmento separato; qui si richiedono a intervalli finche' sono tutti arrivati e si disegnano nella forma d'onda grande. */
const STEM_ALL = 4294967295;
async function stemWaveSync(i) {
  const d = decks[i];
  if (!d.dur || d.stWBusy) return;
  const w = d.stW && d.stW.path === d.trackPath ? d.stW : (d.stW = null);
  if (w?.complete) return;
  d.stWBusy = true;
  try {
    const r = await inv("stems_wave", { deck: i, known: w ? [...w.have] : [] });
    if (!r.available) { d.stWNone = true; d.stWNext = performance.now() + 4000; return; }   // niente stem: si riprova piu' tardi
    d.stWNone = false;
    const cur = d.stW && d.stW.path === d.trackPath ? d.stW : (d.stW = { path: d.trackPath, rate: r.rate, st: [0, 1, 2, 3].map(() => new Uint8Array(Math.ceil((d.dur + 1) * r.rate) + 8)), have: new Set(), cover: new Uint8Array(Math.ceil((d.dur + 1) * r.rate) + 8), complete: false, any: false });
    for (const c of r.chunks) {
      c.data.forEach((arr, s) => { const dst = cur.st[s]; for (let q = 0; q < arr.length && c.start + q < dst.length; q++) dst[c.start + q] = arr[q]; });
      cur.cover.fill(1, c.start, Math.min(cur.cover.length, c.start + (c.data[0]?.length || 0)));
      cur.have.add(c.j < 0 ? STEM_ALL : c.j); cur.any = true;
    }
    if (r.complete) cur.complete = true;
  } catch (e) { /* motore non pronto: si riprova */ } finally { d.stWBusy = false; }
}
// la waveform degli stem compare da sola: stem salvati, o separazione in corso (parte da sola se il PC regge il tempo reale)
setInterval(() => { for (let i = 0; i < activeDecks; i++) if (decks[i].dur && !(decks[i].stWNext > performance.now())) stemWaveSync(i); }, 1500);
// Forma d'onda normale (specchiata, a colonne) con i quattro stem sovrapposti: ogni colonna ha uno strato per stem, dal piu' alto (dietro) al piu'
// basso (davanti), nei colori del pannello STEMS. Segue i volumi del deck: uno stem muto sparisce, uno in solo resta da solo, e la forma
// si abbassa con il volume. Dove gli stem non sono ancora pronti le colonne sono grigie. La parte gia' suonata e' piu' scura.
function drawStemLanes(g, d, t0, pps, W, H, dpr) {
  const w = d.stW, mid = H / 2, amp = mid * 0.95 / 255, step = 2, half = W / 2, gains = d.stGains || [1, 1, 1, 1];
  const info = STEMS.map((st) => ({ si: st.k, col: st.c, name: st.n, g: Math.min(1, Math.max(0, gains[st.k] ?? 1)) }));
  const layers = [[], [], [], []];   // livello -> [{x, h, col, dim, grey}]
  for (let x = 0; x < W; x += step) {
    const i0 = Math.max(0, Math.floor((t0 + x / pps) * w.rate)), i1 = Math.min(w.st[0].length - 1, Math.max(i0, Math.floor((t0 + (x + step) / pps) * w.rate)));
    const dim = x + step / 2 < half;
    if (!w.complete && !w.cover[Math.min(w.cover.length - 1, i0)]) {
      const dw = d.wave, rr = dw.rate / w.rate, a0 = Math.floor(i0 * rr), a1 = Math.max(a0, Math.floor((i1 + 1) * rr) - 1);
      let v = 0; for (let q = a0; q <= a1 && q < dw.lo.length; q++) v = Math.max(v, dw.lo[q], dw.mid[q], dw.hi[q] * 0.8);
      if (v) layers[0].push({ x, h: v * amp, col: "#8d96ad", dim, grey: true });
      continue;
    }
    const vs = [];
    for (const f of info) {
      if (f.g <= 0.001) continue;
      const arr = w.st[f.si]; let v = 0; for (let q = i0; q <= i1; q++) if (arr[q] > v) v = arr[q];
      if (v) vs.push({ v: v * f.g, col: f.col });
    }
    vs.sort((a, b) => b.v - a.v);
    vs.forEach((e, L) => layers[L].push({ x, h: e.v * amp, col: e.col, dim }));
  }
  g.save();
  for (const lay of layers) {
    const groups = new Map();
    for (const e of lay) { const k = e.col + (e.dim ? "d" : "l") + (e.grey ? "g" : ""); (groups.get(k) || groups.set(k, []).get(k)).push(e); }
    for (const list of groups.values()) {
      g.fillStyle = list[0].col; g.globalAlpha = (list[0].grey ? 0.32 : 0.88) * (list[0].dim ? 0.55 : 1);
      g.beginPath(); for (const e of list) g.rect(e.x, mid - e.h, step, e.h * 2); g.fill();
    }
  }
  // legenda: i quattro stem, spenti quelli muti
  g.globalAlpha = 1; g.font = `700 ${Math.max(9, Math.round(H * 0.085))}px ${UI_FONT}`; g.textBaseline = "top";
  let lx = 8 * dpr;
  for (const f of info) {
    g.globalAlpha = f.g > 0.001 ? 0.95 : 0.3; g.fillStyle = f.col; g.beginPath(); g.arc(lx + 4 * dpr, 12 * dpr, 3.5 * dpr, 0, 6.2832); g.fill();
    g.fillStyle = "#fff"; g.fillText(f.name, lx + 11 * dpr, 6 * dpr); lx += 11 * dpr + g.measureText(f.name).width + 12 * dpr;
  }
  g.restore();
}
/* ---- struttura del brano: sezioni (intro, verse, chorus, drop...). Le calcola il motore (phrases.rs) dalla griglia e dalle bande della
   forma d'onda; l'utente le corregge: ogni sezione e' delimitata da un marker che si trascina con il mouse (sulla forma d'onda e sulla
   panoramica), si rinomina (doppio clic sulla fascia), se ne aggiungono con «Nuovo marker» e si tolgono. Le correzioni si salvano per
   brano nella libreria e l'analisi automatica non le tocca piu'. I pad della modalita' SEZIONI saltano all'inizio di ogni sezione. */
// carattere dei testi disegnati sulle forme d'onda (lo stesso dell'interfaccia: vedi style.css)
const UI_FONT = 'Rajdhani, "Segoe UI", system-ui, sans-serif';
try { ["500", "600", "700"].forEach((w) => document.fonts?.load(`${w} 14px Rajdhani`)); } catch (e) { /* se non carica restano i caratteri di sistema */ }
const PHRASE_KINDS = [["intro", "Intro"], ["verse", "Verse"], ["prechorus", "Pre-chorus"], ["chorus", "Chorus"], ["postchorus", "Post-chorus"], ["bridge", "Bridge"],
  ["build", "Build"], ["drop", "Drop"], ["groove", "Groove"], ["breakdown", "Breakdown"], ["break", "Break"], ["outro", "Outro"]];
const PHRASE_LABEL = Object.fromEntries(PHRASE_KINDS);
const PHRASE_COL = { intro: "#3ea6ff", verse: "#19c9a0", prechorus: "#ffb347", chorus: "#ff7a1a", postchorus: "#ff9a5a", bridge: "#a074ff", build: "#ffcc00",
  drop: "#ff2eb6", groove: "#2ed0ff", breakdown: "#8a2be2", break: "#6c5ce7", outro: "#7f8aa3", custom: "#c8d0e0" };
const PHRASE_ALIAS = { strofa: "verse", ritornello: "chorus", ponte: "bridge", pausa: "breakdown", finale: "outro", introduzione: "intro", salita: "build", precoro: "prechorus", coro: "chorus" };
// il tipo (e quindi il colore) che corrisponde a un nome scritto a mano: «Verse 2», «pre chorus», «Ritornello»... None se e' un nome libero
function phraseKindOf(text) {
  const t = String(text).trim().toLowerCase().replace(/[^a-z]/g, "").replace(/\d+$/, "");
  const k = PHRASE_KINDS.find(([key]) => key === t.replace(/\d+$/, ""));
  return k ? k[0] : PHRASE_ALIAS[t] || null;
}
const phraseText = (p) => String(PHRASE_LABEL[p.name] || p.name || PHRASE_LABEL[p.kind] || "");
const phraseName = (p) => String(PHRASE_LABEL[p.name] || p.name || PHRASE_LABEL[p.kind] || "").toUpperCase();
const phraseCol = (p) => (/^#[0-9a-f]{6}$/i.test(p.color || "") ? p.color : PHRASE_COL[p.kind] || PHRASE_COL.custom);
async function refreshPhrases(i) {
  const d = decks[i], seq = (d.phSeq = (d.phSeq || 0) + 1);
  try {
    const r = await inv("phrases_get", { deck: i });
    if (seq === d.phSeq) { d.phrases = r?.items || []; d.phUser = !!r?.user; }
  } catch (e) { if (seq === d.phSeq) { d.phrases = []; d.phUser = false; } }
  try { renderPads(i); } catch (e) { /* il deck non e' ancora costruito */ }
}
const phEnds = (d) => d.phrases.forEach((p, k) => { p.end = k + 1 < d.phrases.length ? d.phrases[k + 1].start : d.dur; });
async function phSave(i) {
  const d = decks[i]; phEnds(d); d.phUser = true;
  try { await inv("phrases_save", { deck: i, items: d.phrases.map((p) => ({ start: p.start, end: p.end, kind: p.kind, name: p.name, energy: p.energy || 5, color: p.color || null })) }); }
  catch (e) { toast("Non riesco a salvare le sezioni: " + e); }
  renderPads(i);
}
// il battito (o, di norma, la battuta) piu' vicino a `t`: i marker cadono sulla griglia; con Maiusc restano liberi sui battiti
function phSnap(d, t, free) {
  const b = d.beats;
  if (!b?.length) return Math.max(0, t);
  let best = null, bd = Infinity;
  for (let k = 0; k < b.length; k++) {
    if (!free && (((k - d.downbeat) % 4) + 4) % 4 !== 0) continue;
    const x = Math.abs(b[k] - t);
    if (x < bd) { bd = x; best = b[k]; } else if (b[k] > t) break;
  }
  return Math.max(0, best ?? t);
}
const phMinLen = (d) => (d.beats?.length > 1 ? Math.max(1, 4 * (d.beats[1] - d.beats[0])) : 2);
async function phRename(i, idx) {
  const p = decks[i].phrases[idx]; if (!p) return;
  const v = await askText("Nome della sezione", PHRASE_LABEL[p.name] || p.name, { placeholder: "Verse, Chorus, Drop, Ritornello…", ok: "Salva" });
  if (v == null || !v.trim()) return;
  const k = phraseKindOf(v);
  p.name = k || v.trim();
  if (k) { p.kind = k; p.color = null; } else if (!PHRASE_COL[p.kind]) p.kind = "custom";
  await phSave(i);
}
async function phSetKind(i, idx, kind) { const p = decks[i].phrases[idx]; if (!p) return; p.kind = kind; p.name = kind; p.color = null; await phSave(i); }
// colore a scelta della sezione: apre il selettore di colori del sistema accanto al punto cliccato (la finestra dei colori si apre vicino al
// campo: se il campo e' fuori schermo non si vede); mentre lo muovi la forma d'onda cambia subito, alla fine si salva
function phPickColor(i, idx, ev) {
  const p = decks[i].phrases[idx]; if (!p) return;
  let inp = document.getElementById("phColorInput");
  if (!inp) { inp = document.createElement("input"); inp.type = "color"; inp.id = "phColorInput"; document.body.appendChild(inp); }
  const x = Math.min(innerWidth - 40, Math.max(0, ev?.clientX ?? innerWidth / 2)), y = Math.min(innerHeight - 40, Math.max(0, ev?.clientY ?? innerHeight / 2));
  inp.style.cssText = `position:fixed;left:${x}px;top:${y}px;width:22px;height:22px;opacity:.01;border:0;padding:0;z-index:9999`;
  inp.value = phraseCol(p);
  inp.oninput = () => { p.color = inp.value; };
  inp.onchange = () => { p.color = inp.value; phSave(i); inp.style.cssText = "display:none"; };
  try { inp.showPicker(); } catch (err) { inp.click(); }
}
async function phAdd(i, t, free) {
  const d = decks[i]; if (!d.dur) return;
  t = phSnap(d, t, free);
  if (!d.phrases.length) d.phrases = [{ start: 0, end: d.dur, kind: "intro", name: "intro", energy: 5 }];
  if (t < 0.5 || t > d.dur - 0.5 || d.phrases.some((p) => Math.abs(p.start - t) < 0.5)) { toast("Qui c'e' gia' un marker"); return; }
  const k = d.phrases.findIndex((p) => t >= p.start && t < p.end), parent = d.phrases[k] || d.phrases[d.phrases.length - 1];
  d.phrases.splice(k + 1, 0, { start: t, end: parent.end, kind: "custom", name: "Sezione", energy: parent.energy || 5 });
  d.secPage = Math.floor((k + 1) / 8); // il nuovo marker puo' stare su un'altra pagina (8 per pagina): la si mostra
  await phSave(i);
  phRename(i, k + 1);
}
// porta l'inizio della sezione `idx` su `t` (agganciato alla griglia), senza scavalcare le sezioni vicine
async function phMoveStart(i, idx, t, free) {
  const d = decks[i], prev = d.phrases[idx - 1], next = d.phrases[idx + 1], min = phMinLen(d);
  if (!prev || !d.phrases[idx]) return;
  d.phrases[idx].start = Math.min((next ? next.start : d.dur) - min, Math.max(prev.start + min, phSnap(d, t, free)));
  phEnds(d); await phSave(i);
}
async function phRemove(i, idx) { const d = decks[i]; if (idx <= 0 || !d.phrases[idx]) return; d.phrases.splice(idx, 1); await phSave(i); }
async function phReset(i) {
  const d = decks[i];
  try { await inv("phrases_save", { deck: i, items: [] }); } catch (e) { /* niente da togliere */ }
  d.phUser = false; await refreshPhrases(i);
}
const phIndexAt = (d, t) => { const k = d.phrases.findIndex((p) => t >= p.start && t < p.end); return k < 0 ? d.phrases.length - 1 : k; };
// posizione sul canvas (pixel del canvas) dell'evento, e tempo corrispondente
function phPoint(i, cv, e) {
  const d = decks[i], rc = cv.getBoundingClientRect(), k = cv.width / Math.max(1, rc.width), x = (e.clientX - rc.left) * k, y = (e.clientY - rc.top) * k;
  const t = cv === DK[i].over ? (x / cv.width) * d.dur : (d.zt0 || 0) + x / (d.zpps || 1);
  return { x, y, k, t };
}
// indice della sezione il cui marker di inizio e' sotto il puntatore (7 pixel di tolleranza), o -1; sulla forma d'onda in tutta l'altezza,
// sulla panoramica nella meta' inferiore
function phBoundaryAt(i, cv, e) {
  const d = decks[i]; if (!d.phrases?.length || !d.dur) return -1;
  const { x, y, k } = phPoint(i, cv, e), over = cv === DK[i].over;
  if (over && y < cv.height * 0.5) return -1;
  for (let n = 1; n < d.phrases.length; n++) {
    const bx = over ? (d.phrases[n].start / d.dur) * cv.width : (d.phrases[n].start - d.zt0) * d.zpps;
    if (Math.abs(x - bx) <= 7 * k) return n;
  }
  return -1;
}
// sulla panoramica: la fascia delle sezioni (meta' inferiore); sulla forma d'onda grande: l'etichetta (bandierina) sotto il puntatore
function phStripIdx(i, cv, e) {
  const d = decks[i], { x, y, t } = phPoint(i, cv, e);
  if (cv === DK[i].over) return y >= cv.height * 0.5 && d.phrases?.length ? phIndexAt(d, t) : -1;
  const tag = (d.phTags || []).find((g) => x >= g.x0 && x <= g.x1 && y >= g.y0 && y <= g.y1);
  return tag ? tag.idx : -1;
}
// trascina il marker `idx`: segue il puntatore a ogni fotogramma (la forma d'onda scorre mentre il brano suona) e si aggancia alla griglia
function phStartDrag(i, cv, idx, e) {
  const d = decks[i]; cv.setPointerCapture(e.pointerId);
  d.phDrag = idx;
  let cx = e.clientX, free = e.shiftKey, raf = 0;
  const apply = () => {
    const prev = d.phrases[idx - 1], next = d.phrases[idx + 1], min = phMinLen(d); if (!prev) return;
    const t = phSnap(d, phPoint(i, cv, { clientX: cx, clientY: 0 }).t, free);
    d.phrases[idx].start = Math.min((next ? next.start : d.dur) - min, Math.max(prev.start + min, t)); phEnds(d);
  };
  const tick = () => { apply(); if (d.phDrag === idx) raf = requestAnimationFrame(tick); };
  const mv = (ev) => { cx = ev.clientX; free = ev.shiftKey; };
  const up = () => {
    cv.removeEventListener("pointermove", mv); cv.removeEventListener("pointerup", up); cv.removeEventListener("pointercancel", up);
    d.phDrag = null; cancelAnimationFrame(raf); apply(); phSave(i);
  };
  cv.addEventListener("pointermove", mv); cv.addEventListener("pointerup", up); cv.addEventListener("pointercancel", up);
  tick();
}
// menu di una sezione (tasto destro sulla fascia o su un pad); `t`: dove si e' cliccato, per «Nuovo marker qui»
function phMenu(e, i, idx, t) {
  const d = decks[i], p = d.phrases[idx], items = [];
  if (p) {
    items.push([`Rinomina «${phraseName(p)}»…`, () => phRename(i, idx)]);
    PHRASE_KINDS.forEach(([k, label]) => items.push([`Tipo: ${label}`, () => phSetKind(i, idx, k)]));
    items.push(["Colore…", () => phPickColor(i, idx, e)]);
    if (p.color) items.push(["Torna al colore del tipo", async () => { p.color = null; await phSave(i); }]);
    items.push("-");
  }
  items.push(["Nuovo marker qui", () => phAdd(i, t ?? decks[i].snap?.pos ?? 0, e.shiftKey)]);
  if (p && idx > 0) items.push(["Sposta l'inizio di questa sezione sulla testina", () => phMoveStart(i, idx, currentPos(i), e.shiftKey)]);
  if (p && idx > 0) items.push(["Elimina il marker d'inizio (unisci con la precedente)", () => phRemove(i, idx)]);
  if (d.phUser) { items.push("-"); items.push(["Ripristina le sezioni dell'analisi automatica", () => phReset(i)]); }
  menu(e, items);
}
// il box delle sezioni (modalita' SEZIONI): al posto del piatto compare una griglia di 4 x 2 riquadri colorati, uno per sezione, con il
// nome; la pagina («BANK A, B...») cambia le 8 sezioni mostrate. Clic = salta all'inizio, doppio clic = rinomina, tasto destro = menu.
const secTime = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;
const secBank = (n) => String.fromCharCode(65 + n);
function renderSecList(i) {
  const d = decks[i], D = DK[i], panel = D.r("secpanel"), on = d.mode === "sec";
  D.el.classList.toggle("sec-on", on); D.dmain.closest(".deck")?.classList.toggle("sec-on", on);
  panel.hidden = !on;
  if (!on) return;
  const n = (d.phrases || []).length, pages = Math.max(1, Math.ceil(n / 8));
  d.secPage = Math.min(Math.max(0, d.secPage || 0), pages - 1);
  const key = JSON.stringify([d.secPage, !!d.secEdit, !!d.phUser, (d.phrases || []).map((p) => [p.start, p.name, p.kind])]);
  if (panel._key === key) return;
  panel._key = key; panel._cur = undefined;
  const play = `<svg viewBox="0 0 24 24" width="13" height="13"><path d="M7 4.5v15l12-7.5z" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/></svg>`;
  let html = "";
  for (let q = 0; q < 8; q++) {
    const k = d.secPage * 8 + q, p = d.phrases?.[k];
    html += p
      ? `<div class="sectile" data-k="${k}" data-noi18n style="--hc:${phraseCol(p)}" title="${esc(phraseText(p))} · ${secTime(p.start)} · clic: vai all'inizio · tasto destro: rinomina, tipo, colore, marker"><span class="stn">${esc(phraseText(p))}</span><span class="stb">${play}</span></div>`
      : `<div class="sectile empty"><span class="stn">&nbsp;</span><span class="stb"></span></div>`;
  }
  html += `<div class="secfoot"><button data-sp="-1" ${d.secPage <= 0 ? "disabled" : ""}>&lsaquo;</button><span>BANK ${secBank(d.secPage)}</span><button data-sp="1" ${d.secPage >= pages - 1 ? "disabled" : ""}>&rsaquo;</button>`
    + `<i></i><button data-sa="add" title="Aggiunge un marker (una nuova sezione) dove si trova la testina">+ MARKER</button>`
    + `<button data-sa="wide" class="${d.secEdit ? "on" : ""}" title="Vista ampia: la forma d'onda mostra circa 90 secondi, per vedere piu' confini">VISTA AMPIA</button>`
    + `<button data-sa="reset" ${d.phUser ? "" : "disabled"} title="Toglie le correzioni e torna alle sezioni dell'analisi automatica">RIPRISTINA</button></div>`;
  panel.innerHTML = html;
}
// posizione in battiti (con la parte frazionaria) di un istante del brano, secondo la griglia
function beatF(d, t) {
  const b = d.beats; if (!b?.length) return null;
  let lo = 0, hi = b.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (b[m] <= t) lo = m + 1; else hi = m; }
  if (lo <= 0 || lo >= b.length) return null;
  return lo - 1 + (t - b[lo - 1]) / (b[lo] - b[lo - 1]);
}
// conto alla rovescia sulla forma d'onda: "DROP IN 2 bars" quando la prossima sezione e' a 8 battute o meno
const cdOn = () => { try { return localStorage.getItem("spinlab.dropcd") !== "0"; } catch (e) { return true; } };
function dropCountdown(i) {
  const d = decks[i], el = DK[i].cdown; if (!el) return;
  const btn = DK[i].cdbtn;
  if (btn && !btn._h) { btn._h = 1; btn.onclick = (e) => { e.stopPropagation(); try { localStorage.setItem("spinlab.dropcd", cdOn() ? "0" : "1"); } catch (er) {} }; }
  const on = cdOn();
  if (btn) btn.classList.toggle("on", on);
  let key = "";
  let info = null;
  if (on && d.phrases?.length > 1 && d.beats?.length && decks[i].snap?.loaded) {
    const pos = currentPos(i), k = d.phrases.findIndex((p) => p.start > pos + 0.05);
    if (k > 0) {
      const a = beatF(d, pos), b = beatF(d, d.phrases[k].start);
      if (a != null && b != null) { const left = (b - a) / 4; if (left > 0 && left <= 8) info = { p: d.phrases[k], n: Math.max(1, Math.ceil(left - 0.001)) }; }
    }
  }
  if (info) key = info.p.start + "|" + info.n + "|" + phraseName(info.p) + "|" + I18N.lang;
  if (el._key === key) return;
  el._key = key;
  if (!info) { el.hidden = true; return; }
  const en = I18N.lang === "en", n = info.n;
  el.style.setProperty("--hc", phraseCol(info.p));
  el.innerHTML = `<span class="cd-t">${esc(phraseName(info.p))} ${en ? "IN" : "TRA"}</span><b>${n}</b><span class="cd-u">${en ? (n === 1 ? "bar" : "bars") : (n === 1 ? "battuta" : "battute")}</span>`
    + `<div class="cd-s">${Array.from({ length: 8 }, (_, q) => `<i class="${q < 9 - n ? "on" : ""}"></i>`).join("")}</div>`;
  el.hidden = false;
}
/* ---- mix armonico: se due brani non vanno d'accordo ma sono vicini, suggerisce di quanti semitoni spostarne uno
   (compatibili: stesso numero Camelot, oppure ±1 con la stessa lettera). Si sposta al massimo di 2 semitoni. */
const camParse = (c) => { const m = /^(\d{1,2})([AB])$/.exec(c || ""); return m ? { n: +m[1], l: m[2] } : null; };
const camOk = (a, b) => a.n === b.n || (a.l === b.l && (Math.abs(a.n - b.n) === 1 || Math.abs(a.n - b.n) === 11));
const camShift = (k, st) => ({ n: (((k.n - 1 + 7 * st) % 12) + 12) % 12 + 1, l: k.l });
function keyFit() {
  const en = I18N.lang === "en";
  const info = decks.map((d) => (d.snap?.loaded ? { k: camParse(d.snap.key_now), playing: !!d.snap.playing } : null));
  decks.forEach((d, i) => {
    const el = DK[i]?.kfit; if (!el) return;
    let sug = null;
    const me = info[i];
    if (me?.k) {
      // il riferimento: il primo altro deck che suona
      const j = info.findIndex((o, x) => x !== i && o?.k && o.playing);
      const wants = j >= 0 && (!me.playing || (info[j].playing && i > j));
      if (wants && !camOk(me.k, info[j].k)) {
        for (const st of [1, -1, 2, -2]) {
          const nk = camShift(me.k, st);
          if (camOk(nk, info[j].k)) { sug = { st, nk: nk.n + nk.l, ref: j, rk: info[j].k.n + info[j].k.l }; break; }
        }
      }
    }
    const key = sug ? `${sug.st}|${sug.nk}|${sug.ref}|${I18N.lang}` : "";
    if (el._key === key) return;
    el._key = key;
    if (!sug) { el.hidden = true; return; }
    el.hidden = false;
    el.textContent = (sug.st > 0 ? "+" : "\u2212") + Math.abs(sug.st) + " st";
    el.title = en ? `To mix in key with deck ${sug.ref + 1} (${sug.rk}): shift this track by ${sug.st > 0 ? "+" : ""}${sug.st} semitone${Math.abs(sug.st) > 1 ? "s" : ""} → ${sug.nk}. Click to apply` : `Per mixare in armonia con il deck ${sug.ref + 1} (${sug.rk}): sposta questo brano di ${sug.st > 0 ? "+" : ""}${sug.st} semitono${Math.abs(sug.st) > 1 ? "i" : ""} → ${sug.nk}. Clic per applicare`;
    el.onclick = (e) => { e.stopPropagation(); dc(i, "key_semitone", sug.st); };
  });
}
// la sezione in cui si trova il brano e' evidenziata
function secHighlight(i) {
  const d = decks[i], panel = DK[i].r("secpanel"); if (panel.hidden || !d.phrases?.length) return;
  const k = phIndexAt(d, currentPos(i));
  if (panel._cur === k) return;
  // la pagina dei riquadri segue la sezione in cui si trova il brano (8 per pagina)
  // (solo quando cambia la sezione: renderSecList azzera panel._cur, e senza questo filtro ogni cambio pagina a mano verrebbe annullato)
  if (k >= 0 && d._secFollow !== k) { d._secFollow = k; if (Math.floor(k / 8) !== (d.secPage || 0)) { d.secPage = Math.floor(k / 8); renderSecList(i); } }
  panel._cur = k;
  panel.querySelectorAll(".sectile[data-k]").forEach((t) => t.classList.toggle("act", +t.dataset.k === k));
}
// vista di modifica: la forma d'onda mostra circa 90 secondi, cosi' si vedono i confini fra le sezioni; spenta torna lo zoom di prima
function phEdit(i, on) {
  const d = decks[i];
  if (on === !!d.secEdit) return;
  d.secEdit = on;
  if (on) { d.zoomBefore = d.zoom; d.zoom = Math.min(120, Math.max(d.zoom, 90)); } else if (d.zoomBefore) { d.zoom = d.zoomBefore; d.zoomBefore = null; }
  renderPads(i);
}
// collega i comandi con il mouse a un deck: marker trascinabili, clic sulla fascia, doppio clic = rinomina, tasto destro = menu
function bindPhrases(i) {
  const D = DK[i], d = decks[i];
  let click = null;
  for (const cv of [D.zoomCv, D.over]) {
    // in fase di cattura: prima dello scrub e del salto della panoramica
    cv.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || !d.phrases?.length) return;
      const idx = phBoundaryAt(i, cv, e);
      if (idx > 0) { e.stopImmediatePropagation(); e.preventDefault(); phStartDrag(i, cv, idx, e); }
      else if (cv === D.zoomCv) { const k = phStripIdx(i, cv, e); if (k >= 0) { e.stopImmediatePropagation(); click = { x: e.clientX, y: e.clientY, sec: d.phrases[k] }; } }
    }, true);
    // il doppio clic su un'etichetta (o sulla fascia della panoramica) non fa niente di piu' del clic (non rinomina: si rinomina dal menu col
    // tasto destro); non deve nemmeno azzerare lo zoom come altrove sulla forma d'onda
    cv.addEventListener("dblclick", (e) => { if (phStripIdx(i, cv, e) >= 0) e.stopImmediatePropagation(); }, true);
    cv.addEventListener("contextmenu", (e) => {
      if (!d.dur) return;
      e.preventDefault();
      const { t } = phPoint(i, cv, e);
      phMenu(e, i, d.phrases?.length ? phIndexAt(d, t) : -1, t);
    });
  }
  // un clic (senza trascinare) sulla fascia della forma d'onda porta all'inizio di quella sezione
  D.zoomCv.addEventListener("pointerup", (e) => {
    if (click && Math.hypot(e.clientX - click.x, e.clientY - click.y) < 5 && click.sec) dc(i, "seek", click.sec.start);
    click = null;
  });
  const panel = D.r("secpanel");
  panel.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    const sp = e.target.closest("[data-sp]");
    if (sp) { d.secPage = Math.max(0, (d.secPage || 0) + +sp.dataset.sp); renderSecList(i); return; }
    const sa = e.target.closest("[data-sa]");
    if (sa && !sa.disabled) { if (sa.dataset.sa === "add") phAdd(i, currentPos(i), false); else if (sa.dataset.sa === "wide") phEdit(i, !d.secEdit); else phReset(i); return; }
    const r = e.target.closest(".sectile[data-k]"); if (r) dc(i, "seek", d.phrases[+r.dataset.k].start);
  });
  panel.addEventListener("contextmenu", (e) => { const r = e.target.closest(".sectile[data-k]"); e.preventDefault(); if (!r) return; const k = +r.dataset.k; phMenu(e, i, k, d.phrases[k]?.start); });
  const bar = D.r("secbar");
  D.r("secedit").onclick = () => phEdit(i, !d.secEdit);
  D.r("secadd").onclick = () => phAdd(i, currentPos(i), false);
  D.r("secrst").onclick = () => phReset(i);
  bar.hidden = d.mode !== "sec";
}
// velo del colore di ogni sezione sull'altezza `y`..`y + h` (la forma d'onda prende il colore della parte in cui si trova)
function tintPhrases(g, d, x, y, h, W, alpha) {
  if (!d.phrases?.length) return;
  g.save();
  for (const p of d.phrases) {
    const x0 = x(p.start), x1 = x(p.end);
    if (x1 < 0 || x0 > W) continue;
    const a = Math.max(0, x0), b = Math.min(W, x1), c = phraseCol(p);
    const gr = g.createLinearGradient(0, y, 0, y + h);
    gr.addColorStop(0, c + "00"); gr.addColorStop(1, c);
    g.globalAlpha = alpha * (0.6 + 0.04 * (p.energy || 5)); g.fillStyle = gr; g.fillRect(a, y, Math.max(1, b - a), h);
  }
  g.restore();
}
function drawPhraseStrip(g, d, x, y, h, W, labels, dpr) {
  if (!d.phrases?.length) return;
  g.save();
  g.font = `700 ${Math.max(10, Math.round(h * 0.66))}px ${UI_FONT}`; g.textBaseline = "middle";
  for (const p of d.phrases) {
    const x0 = x(p.start), x1 = x(p.end);
    if (x1 < 0 || x0 > W) continue;
    const a = Math.max(0, x0), b = Math.min(W, x1), col = phraseCol(p);
    g.globalAlpha = 0.34 + 0.05 * (p.energy || 5); g.fillStyle = col; g.fillRect(a, y, Math.max(1, b - a - 1), h);
    g.globalAlpha = 0.95; g.fillRect(a, y, Math.max(1, b - a - 1), Math.max(1.5 * dpr, h * 0.14));
    if (labels && b - a > 40 * dpr) { g.fillStyle = "#fff"; g.shadowColor = "#000"; g.shadowBlur = 3; g.fillText(phraseName(p), a + 12 * dpr, y + h * 0.58); g.shadowBlur = 0; }
  }
  g.restore();
}
// etichette delle sezioni sulla forma d'onda grande: una bandierina con il nome in basso, che resta a sinistra mentre la sezione scorre
function drawPhraseTags(g, d, x, H, W, dpr) {
  d.phTags = [];
  if (!d.phrases?.length) return;
  g.save();
  const fs = Math.max(10, Math.round(H * 0.11)), th = Math.round(fs * 1.5), y = H - th - 4 * dpr;
  g.font = `700 ${Math.round(fs * 1.08)}px ${UI_FONT}`; g.textBaseline = "middle";
  d.phrases.forEach((p, idx) => {
    const x0 = x(p.start), x1 = x(p.end);
    if (x1 < 0 || x0 > W) return;
    const txt = phraseName(p), w = g.measureText(txt).width + 14 * dpr, left = Math.max(x0 + 14 * dpr, 6 * dpr), a = Math.min(left, x1 - w - 4 * dpr);
    if (a + w < 0 || x1 - x0 < w * 0.6) return;
    const xx = Math.max(6 * dpr, Math.min(a, W - w));
    g.globalAlpha = 0.95; g.fillStyle = "rgba(10,8,16,.78)"; g.beginPath(); g.roundRect(xx, y, w, th, th / 2); g.fill();
    g.strokeStyle = phraseCol(p); g.lineWidth = 1.5 * dpr; g.stroke();
    g.fillStyle = "#fff"; g.fillText(txt, xx + 7 * dpr, y + th / 2 + dpr);
    d.phTags.push({ idx, x0: xx, x1: xx + w, y0: y, y1: y + th });
  });
  g.restore();
}
// marker di inizio di ogni sezione (tranne la prima): linea e maniglia da afferrare; `full` = linea su tutta l'altezza (forma d'onda)
function drawPhraseMarkers(g, d, x, y, h, W, full, H, dpr) {
  if (!d.phrases?.length) return;
  g.save();
  d.phrases.forEach((p, n) => {
    if (n === 0) return;
    const px = x(p.start); if (px < -8 || px > W + 8) return;
    const drag = d.phDrag === n, col = drag ? "#ffffff" : phraseCol(p);
    g.globalAlpha = drag ? 1 : 0.85; g.fillStyle = "#fff";
    g.fillRect(px - dpr, full ? 0 : y, 2 * dpr, full ? H : h);
    g.shadowColor = col; g.shadowBlur = drag ? 10 * dpr : 4 * dpr; g.fillStyle = col;
    // maniglia: piccolo rombo all'inizio della fascia
    const r = (drag ? 7 : 6) * dpr, cy = y + h * 0.5;
    g.beginPath(); g.moveTo(px, cy - r); g.lineTo(px + r, cy); g.lineTo(px, cy + r); g.lineTo(px - r, cy); g.closePath(); g.fill();
    g.shadowBlur = 0; g.strokeStyle = "#000"; g.globalAlpha = 0.6; g.lineWidth = dpr; g.stroke();
  });
  g.restore();
}
function drawOver(i, pos) {
  const c = DK[i].over; if (!c.width || c.offsetParent === null) return;
  const d = decks[i], W = c.width, H = c.height, g = c.getContext("2d");
  if (!d.over || d.over.width !== W || d.over.height !== H) d.over = buildOver(i, W, H);
  g.globalAlpha = 1; g.clearRect(0, 0, W, H); g.globalAlpha = 0.8; g.drawImage(d.over, 0, 0); g.globalAlpha = 1;
  if (!d.dur) return;
  const px = (pos / d.dur) * W;
  g.fillStyle = "rgba(0,0,0,.45)"; g.fillRect(0, 0, px, H);
  d.snap?.hot_cues.forEach((t, k) => { if (t != null) { g.fillStyle = cueCol(d, k); g.fillRect((t / d.dur) * W, 0, 2, H); } });
  // anche la panoramica prende il colore di ogni sezione (solo dove c'e' la forma d'onda)
  if (d.phrases?.length) {
    g.save(); g.globalCompositeOperation = "source-atop";
    for (const p of d.phrases) { g.globalAlpha = 0.6 + 0.025 * (p.energy || 5); g.fillStyle = phraseCol(p); g.fillRect((p.start / d.dur) * W, 0, ((p.end - p.start) / d.dur) * W + 1, H); }
    g.restore();
  }
  drawPhraseStrip(g, d, (t) => (t / d.dur) * W, H * 0.5, H * 0.5, W, H >= 22, W / Math.max(1, c.clientWidth));
  drawPhraseMarkers(g, d, (t) => (t / d.dur) * W, H * 0.5, H * 0.5, W, false, H, W / Math.max(1, c.clientWidth));
  // finestra della forma d'onda ingrandita
  const wx = ((pos - d.zoom / 2) / d.dur) * W, ww = (d.zoom / d.dur) * W;
  g.fillStyle = `rgba(${TH.rgbPri},.28)`; g.fillRect(wx, 0, Math.max(4, ww), H); g.strokeStyle = `rgba(${TH.rgbHi},.85)`; g.lineWidth = Math.max(1, W / 700); g.strokeRect(wx, 1, Math.max(4, ww), H - 2);
  g.fillStyle = "#fff"; g.fillRect(px - 1, 0, 2, H);
}

/* piatto con vinile: gira con la posizione del brano (quindi segue pitch e scratch). Il disco e' disegnato una volta sola
   (solchi, spazi fra i brani, micrograffi, polvere) e poi ruotato; i riflessi di luce restano fermi, come nella realta'.
   Braccio in stile Technics SL-1200: perno cardanico, tubo a S, testina con cartuccia, contrappeso. */
function vinylTexture(rv, dpr) {
  // disco nero lucido (guida 4.1): fondo quasi nero, solchi fitti e tenui, qualche riflesso sottile; ruota con il piatto
  const S = Math.ceil(rv * 2) + 2, c = document.createElement("canvas");
  c.width = c.height = S;
  const g = c.getContext("2d"), cx = S / 2, cy = S / 2, TAU = Math.PI * 2;
  let seed = 987654321; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  const gr = g.createRadialGradient(cx, cy, rv * 0.3, cx, cy, rv);
  gr.addColorStop(0, "#15171c"); gr.addColorStop(0.6, "#0c0d11"); gr.addColorStop(1, "#060709");
  g.fillStyle = gr; g.beginPath(); g.arc(cx, cy, rv, 0, TAU); g.fill();
  g.lineWidth = Math.max(0.6, dpr * 0.55);
  for (let r = rv * 0.43; r < rv * 0.975; r += 1.25 * dpr) {
    g.strokeStyle = `rgba(255,255,255,${(0.018 + rnd() * 0.04).toFixed(3)})`;
    g.beginPath(); g.arc(cx, cy, r, 0, TAU); g.stroke();
  }
  // due solchi di separazione fra i brani
  for (const f of [0.62, 0.8]) { g.strokeStyle = "rgba(0,0,0,.7)"; g.lineWidth = 2 * dpr; g.beginPath(); g.arc(cx, cy, rv * f, 0, TAU); g.stroke();
    g.strokeStyle = "rgba(255,255,255,.07)"; g.lineWidth = 0.8 * dpr; g.beginPath(); g.arc(cx, cy, rv * f + 1.4 * dpr, 0, TAU); g.stroke(); }
  // micrograffi: fanno vedere il disco girare
  for (let k = 0; k < 40; k++) {
    const r = rv * (0.45 + rnd() * 0.5), a0 = rnd() * TAU, len = 0.03 + rnd() * 0.25;
    g.strokeStyle = `rgba(255,255,255,${(0.03 + rnd() * 0.07).toFixed(3)})`; g.lineWidth = dpr * (0.5 + rnd() * 0.5);
    g.beginPath(); g.arc(cx, cy, r, a0, a0 + len); g.stroke();
  }
  return c;
}

function drawTonearm(g, dpr, rv, cx, cy, tx, ty) {
  const TAU = Math.PI * 2, u = rv / 200; // unita': 1/200 del raggio del disco
  const px = cx + rv * 1.03, py = cy - rv * 0.78;
  // direzione perno -> puntina e testina con il suo angolo di offset
  const dPT = Math.hypot(tx - px, ty - py) || 1, ux = (tx - px) / dPT, uy = (ty - py) / dPT;
  const hs = 40 * u, off = 0.32, co = Math.cos(off), so = Math.sin(off);
  const hdx = ux * co - uy * so, hdy = ux * so + uy * co; // asse della testina
  const hx = tx - hdx * hs, hy = ty - hdy * hs;           // attacco testina / tubo
  const dx = hx - px, dy = hy - py, L = Math.hypot(dx, dy) || 1, nx = -dy / L, ny = dx / L;
  const c1 = [px + dx * 0.3 + nx * L * 0.09, py + dy * 0.3 + ny * L * 0.09], c2 = [px + dx * 0.72 - nx * L * 0.07, py + dy * 0.72 - ny * L * 0.07];
  const tube = () => { g.beginPath(); g.moveTo(px, py); g.bezierCurveTo(c1[0], c1[1], c2[0], c2[1], hx, hy); };
  const wt = Math.max(3 * dpr, 6.5 * u);
  g.save(); g.lineCap = "round"; g.lineJoin = "round";
  // ombra sul disco
  g.save(); g.translate(7 * dpr, 10 * dpr); g.strokeStyle = "rgba(0,0,0,.38)"; g.lineWidth = wt + 2 * dpr; tube(); g.stroke();
  g.lineWidth = 15 * u; g.beginPath(); g.moveTo(hx, hy); g.lineTo(tx, ty); g.stroke(); g.restore();
  // contrappeso: asta posteriore e cilindro con le tacche
  const bx = -dx / L, by = -dy / L, ba = Math.atan2(by, bx);
  g.strokeStyle = "#3c4351"; g.lineWidth = wt * 0.7; g.beginPath(); g.moveTo(px, py); g.lineTo(px + bx * 30 * u, py + by * 30 * u); g.stroke();
  g.save(); g.translate(px + bx * 47 * u, py + by * 47 * u); g.rotate(ba);
  const cw = 34 * u, ch = 27 * u;
  const cg = g.createLinearGradient(0, -ch / 2, 0, ch / 2); cg.addColorStop(0, "#2a303b"); cg.addColorStop(0.35, "#8993a7"); cg.addColorStop(0.6, "#4a5263"); cg.addColorStop(1, "#1f242d");
  g.fillStyle = cg; g.beginPath(); g.roundRect(-cw / 2, -ch / 2, cw, ch, 5 * u); g.fill();
  g.strokeStyle = "rgba(0,0,0,.55)"; g.lineWidth = Math.max(1, dpr);
  for (let k = -2; k <= 2; k++) { g.beginPath(); g.moveTo(k * cw * 0.17, -ch / 2); g.lineTo(k * cw * 0.17, ch / 2); g.stroke(); }
  g.restore();
  // tubo a S: contorno, alluminio, riflesso
  g.strokeStyle = "#232833"; g.lineWidth = wt + 2.4 * dpr; tube(); g.stroke();
  g.strokeStyle = "#c3cad8"; g.lineWidth = wt; tube(); g.stroke();
  g.strokeStyle = "rgba(255,255,255,.75)"; g.lineWidth = Math.max(1, wt * 0.28); g.save(); g.translate(-wt * 0.2, -wt * 0.22); tube(); g.stroke(); g.restore();
  g.strokeStyle = "rgba(60,68,85,.55)"; g.lineWidth = Math.max(1, wt * 0.22); g.save(); g.translate(wt * 0.28, wt * 0.3); tube(); g.stroke(); g.restore();
  // attacco con ghiera zigrinata
  g.save(); g.translate(hx, hy); g.rotate(Math.atan2(hdy, hdx));
  g.fillStyle = "#2c313c"; g.beginPath(); g.roundRect(-4 * u, -wt * 0.95, 11 * u, wt * 1.9, 2 * u); g.fill();
  g.strokeStyle = "rgba(255,255,255,.18)"; g.lineWidth = Math.max(1, dpr * 0.8);
  for (let k = 0; k < 3; k++) { g.beginPath(); g.moveTo(-1 * u + k * 3 * u, -wt * 0.9); g.lineTo(-1 * u + k * 3 * u, wt * 0.9); g.stroke(); }
  // testina nera con la linguetta (finger lift) e la cartuccia
  const hw = 15 * u;
  const hg = g.createLinearGradient(0, -hw / 2, 0, hw / 2); hg.addColorStop(0, "#3b414d"); hg.addColorStop(0.5, "#1a1d24"); hg.addColorStop(1, "#0d0f14");
  g.fillStyle = hg; g.beginPath(); g.roundRect(6 * u, -hw / 2, hs - 6 * u, hw, 3 * u); g.fill();
  g.strokeStyle = "rgba(200,210,230,.38)"; g.lineWidth = Math.max(1, dpr); g.stroke();
  g.strokeStyle = "#8d96a8"; g.lineWidth = Math.max(1.4, 2.2 * u); g.beginPath(); g.moveTo(9 * u, -hw / 2); g.quadraticCurveTo(2 * u, -hw * 1.15, -3 * u, -hw * 1.45); g.stroke();
  g.fillStyle = "#e9e6df"; g.beginPath(); g.roundRect(hs * 0.42, -hw * 0.42, hs * 0.5, hw * 0.84, 2 * u); g.fill();
  g.fillStyle = "#d8283a"; g.fillRect(hs * 0.42, -hw * 0.42, hs * 0.07, hw * 0.84);
  g.fillStyle = "#1b1e26"; g.beginPath(); g.moveTo(hs * 0.9, -hw * 0.22); g.lineTo(hs + 2 * u, 0); g.lineTo(hs * 0.9, hw * 0.22); g.fill();
  g.fillStyle = "#e9eef9"; g.beginPath(); g.arc(hs + 1.5 * u, 0, Math.max(1, 1.4 * u), 0, TAU); g.fill();
  g.restore();
  // perno cardanico: base scura, anello e cupola metallica
  const rb = 24 * u;
  const bg = g.createRadialGradient(px - rb * 0.3, py - rb * 0.3, 1, px, py, rb); bg.addColorStop(0, "#4a5262"); bg.addColorStop(1, "#171b23");
  g.fillStyle = bg; g.beginPath(); g.arc(px, py, rb, 0, TAU); g.fill();
  g.strokeStyle = "#0b0d12"; g.lineWidth = 2 * dpr; g.beginPath(); g.arc(px, py, rb, 0, TAU); g.stroke();
  const ig = g.createRadialGradient(px - 5 * u, py - 5 * u, 1, px, py, 15 * u); ig.addColorStop(0, "#f3f6fb"); ig.addColorStop(0.55, "#9aa4b8"); ig.addColorStop(1, "#4d5668");
  g.fillStyle = ig; g.beginPath(); g.arc(px, py, 15 * u, 0, TAU); g.fill();
  g.strokeStyle = "rgba(0,0,0,.45)"; g.lineWidth = dpr; g.beginPath(); g.arc(px, py, 15 * u, 0, TAU); g.stroke();
  g.fillStyle = "#2a303c"; g.beginPath(); g.arc(px, py, 4.5 * u, 0, TAU); g.fill();
  g.restore();
}

function drawPlatter(i, pos) {
  // anche se largo 0 (piatto non ancora misurato, modello C): il rapporto fra pixel e misura esploderebbe e il disegno lancerebbe un errore
  const cv = DK[i].plat; if (!cv.width || !cv.clientWidth || cv.offsetParent === null) return;
  const g = cv.getContext("2d"), W = cv.width, H = cv.height, d = decks[i], s = d.snap;
  const dpr = W / Math.max(1, cv.clientWidth);
  g.clearRect(0, 0, W, H);
  let R = Math.min(W, H) * 0.47, cx = W / 2;
  const cy = H / 2, TAU = Math.PI * 2;
  // Dark Club: il braccio ha il perno fuori dal piatto, a destra (fino a circa 1,32 raggi dal centro). Se lo spazio e' quasi quadrato
  // il braccio usciva dal bordo e veniva tagliato: il piatto si rimpicciolisce un poco e si sposta a sinistra quanto basta
  if (SKIN.id === "club" && cx + 1.32 * R > W - 2 * dpr) {
    R = Math.min(R, (W - 4 * dpr) / 2.35);
    cx = Math.min(W / 2, W - 1.32 * R - 2 * dpr);
  }
  d.platGeo = { cx: cx / W, r: R / W };
  const ang = (pos / REV_SEC) * TAU, loaded = !!s?.loaded && d.dur > 0;
  const rim = R * 0.955, rv = R * 0.8;                  // bordo cromato fra rim e rv, disco dentro rv

  // ---- stato dell'illuminazione (guida 4.3): senza brano basso e fermo; in pausa medio e fermo; in play la luce corre con il disco
  // (l'angolo viene dalla posizione: velocita' e verso reali); scratch: intensita' secondo la velocita' reale; CUE tenuto in play: ambra
  const now = performance.now(), dtA = Math.max(1, now - (d.glT || now - 16)) / 1000;
  const vel = Math.abs(ang - (d.glA ?? ang)) / dtA; d.glA = ang; d.glT = now;
  d.glV = (d.glV || 0) * 0.8 + Math.min(4, vel / (TAU / REV_SEC)) * 0.2;
  const scr = d.scrub != null || !!s?.held, cueOn = !!d.cueDown && !!s?.playing;
  const amp = !loaded ? 0.4 : scr ? Math.min(1.3, 0.75 + d.glV * 0.3) : s?.playing ? 1 : 0.65;
  if (SKIN.id !== "club") { drawSkinPlatter(g, d, s, R, cx, cy, dpr, ang, loaded, amp, cueOn, scr); return; }
  const C = cueOn ? { deep: "#5a3a00", main: "#ffb300", hi: "#ffe6a8" } : { deep: TH.deep, main: TH.bright, hi: mixHex(TH.hi, "#ffffff", 0.3) };

  // ---- alone esterno: luce morbida + filo luminoso; due archi piu' chiari che girano con il disco
  g.save();
  g.globalAlpha = Math.min(1, amp);
  g.shadowColor = C.main; g.shadowBlur = 34 * dpr * Math.min(1.2, amp);
  g.strokeStyle = C.main; g.lineWidth = 6 * dpr; g.beginPath(); g.arc(cx, cy, R * 0.975, 0, TAU); g.stroke(); g.stroke();
  g.shadowBlur = 14 * dpr;
  if (g.createConicGradient) {
    const cg = g.createConicGradient(ang, cx, cy);
    [[0, C.hi], [0.06, C.main], [0.2, C.deep], [0.3, C.deep], [0.44, C.main], [0.5, C.hi], [0.56, C.main], [0.7, C.deep], [0.8, C.deep], [0.94, C.main], [1, C.hi]].forEach(([q, col]) => cg.addColorStop(q, col));
    g.strokeStyle = cg;
  } else g.strokeStyle = C.main;
  g.lineWidth = 3.5 * dpr; g.beginPath(); g.arc(cx, cy, R * 0.975, 0, TAU); g.stroke();
  g.restore();

  // ---- luce sotto il bordo: si vede attraverso i fori
  g.save();
  const ug = g.createRadialGradient(cx, cy, rv, cx, cy, rim);
  ug.addColorStop(0, C.deep); ug.addColorStop(0.5, C.main); ug.addColorStop(1, C.deep);
  g.globalAlpha = 0.35 + Math.min(0.65, amp * 0.6);
  g.fillStyle = ug; g.beginPath(); g.arc(cx, cy, rim, 0, TAU); g.arc(cx, cy, rv, 0, TAU, true); g.fill();
  g.restore();

  // ---- bordo in alluminio spazzolato: riflessi fissi (la luce non gira con il piatto), fori tondi che girano
  if (!d.ring || d.ring.key !== Math.round(R)) d.ring = { key: Math.round(R), cv: ringTexture(R, rim, rv, dpr) };
  g.drawImage(d.ring.cv, cx - d.ring.cv.width / 2, cy - d.ring.cv.height / 2);
  const holes = 30, hr = (rim - rv) * 0.33, mid = (rim + rv) / 2;
  g.save(); g.translate(cx, cy); g.rotate(ang);
  for (let k = 0; k < holes; k++) {
    const a = (k / holes) * TAU, hx = Math.cos(a) * mid, hy = Math.sin(a) * mid;
    const ox = -Math.cos(a) * hr * 0.25, oy = -Math.sin(a) * hr * 0.25;     // il fondo luminoso e' spostato verso il centro: parete esterna in ombra
    g.fillStyle = "#040406"; g.beginPath(); g.ellipse(hx, hy, hr * 0.82, hr * 1.25, a, 0, TAU); g.fill();
    const hg = g.createRadialGradient(hx + ox, hy + oy, 0, hx + ox, hy + oy, hr * 0.9);
    hg.addColorStop(0, `rgba(${cueOn ? "255,200,90" : hexRgb(mixHex(TH.bright, TH.hi, 0.4)).join(",")},${(0.35 + Math.min(0.6, amp * 0.55)).toFixed(2)})`); hg.addColorStop(0.55, `rgba(${cueOn ? "180,110,0" : TH.rgbPri},${(0.25 + amp * 0.3).toFixed(2)})`); hg.addColorStop(1, "rgba(4,4,6,0)");
    g.fillStyle = hg; g.beginPath(); g.ellipse(hx, hy, hr * 0.82, hr * 1.25, a, 0, TAU); g.fill();
    // labbro del foro: ombra sul lato in alto a sinistra, luce sul lato opposto (luce fissa dall'alto a sinistra)
    const la = Math.atan2(-1, -1) - ang - a;
    g.lineWidth = 1.6 * dpr; g.strokeStyle = "rgba(0,0,0,.75)"; g.beginPath(); g.ellipse(hx, hy, hr * 0.82, hr * 1.25, a, la - 1.2, la + 1.2); g.stroke();
    g.lineWidth = 1.1 * dpr; g.strokeStyle = "rgba(255,255,255,.55)"; g.beginPath(); g.ellipse(hx, hy, hr * 0.82, hr * 1.25, a, la + Math.PI - 1.1, la + Math.PI + 1.1); g.stroke();
  }
  g.restore();

  // ---- disco (texture che ruota), riflessi fissi a ventaglio
  const vr = rv - 2.5 * dpr;
  if (!d.tex || d.tex.key !== Math.round(vr)) d.tex = { key: Math.round(vr), cv: vinylTexture(vr, dpr) };
  g.save(); g.translate(cx, cy); g.rotate(ang); g.drawImage(d.tex.cv, -d.tex.cv.width / 2, -d.tex.cv.height / 2); g.restore();
  { const sg = g.createRadialGradient(cx, cy, rv - 9 * dpr, cx, cy, rv);   // il bordo rialzato fa ombra sul disco
    sg.addColorStop(0, "rgba(0,0,0,0)"); sg.addColorStop(1, "rgba(0,0,0,.85)");
    g.fillStyle = sg; g.beginPath(); g.arc(cx, cy, rv, 0, TAU); g.arc(cx, cy, rv - 9 * dpr, 0, TAU, true); g.fill(); }
  g.strokeStyle = "#000"; g.lineWidth = 2 * dpr; g.beginPath(); g.arc(cx, cy, rv - 0.8 * dpr, 0, TAU); g.stroke();
  const rl = vr * 0.4;
  if (g.createConicGradient) {
    const sh = g.createConicGradient(-0.75, cx, cy);
    [[0, 0], [0.04, 0], [0.09, 0.22], [0.14, 0.05], [0.2, 0], [0.5, 0], [0.54, 0], [0.59, 0.16], [0.64, 0.03], [0.7, 0], [1, 0]].forEach(([p, a]) => sh.addColorStop(p, `rgba(235,235,250,${a})`));
    g.save(); g.beginPath(); g.arc(cx, cy, vr, 0, TAU); g.arc(cx, cy, rl, 0, TAU, true); g.clip();
    g.fillStyle = sh; g.fillRect(cx - vr, cy - vr, vr * 2, vr * 2); g.restore();
  }

  // ---- etichetta nera con anelli e mozzo cromato (girano con il disco)
  g.save(); g.translate(cx, cy); g.rotate(ang);
  const lg = g.createRadialGradient(-rl * 0.25, -rl * 0.3, 0, 0, 0, rl); lg.addColorStop(0, "#1c1e24"); lg.addColorStop(1, "#08090c");
  g.fillStyle = lg; g.beginPath(); g.arc(0, 0, rl, 0, TAU); g.fill();
  g.strokeStyle = "rgba(201,206,216,.18)"; g.lineWidth = 1.2 * dpr; g.beginPath(); g.arc(0, 0, rl * 0.93, 0, TAU); g.stroke();
  g.strokeStyle = "rgba(201,206,216,.10)"; g.lineWidth = 1 * dpr; g.beginPath(); g.arc(0, 0, rl * 0.72, 0, TAU); g.stroke();
  g.fillStyle = "rgba(255,255,255,.45)"; g.beginPath(); g.arc(0, -rl * 0.83, 1.4 * dpr, 0, TAU); g.fill();
  g.restore();
  // mozzo: disco metallico, anello scuro, perno
  const hub = rl * 0.62;
  const mg = g.createLinearGradient(cx - hub, cy - hub, cx + hub, cy + hub);
  [[0, "#454b56"], [0.25, "#f1f3f6"], [0.5, "#858d99"], [0.75, "#c9ced8"], [1, "#454b56"]].forEach(([p, col]) => mg.addColorStop(p, col));
  g.fillStyle = mg; g.beginPath(); g.arc(cx, cy, hub, 0, TAU); g.fill();
  g.fillStyle = "#0b0c10"; g.beginPath(); g.arc(cx, cy, hub * 0.74, 0, TAU); g.fill();
  g.strokeStyle = "rgba(201,206,216,.55)"; g.lineWidth = 1.5 * dpr; g.beginPath(); g.arc(cx, cy, hub * 0.5, 0, TAU); g.stroke();
  const sp = g.createRadialGradient(cx - hub * 0.08, cy - hub * 0.08, 0.5, cx, cy, hub * 0.28);
  sp.addColorStop(0, "#ffffff"); sp.addColorStop(0.55, "#c9ced8"); sp.addColorStop(1, "#454b56");
  g.fillStyle = sp; g.beginPath(); g.arc(cx, cy, hub * 0.26, 0, TAU); g.fill();
  g.fillStyle = "#0b0c10"; g.beginPath(); g.arc(cx, cy, hub * 0.09, 0, TAU); g.fill();
  // braccio: appoggia sul disco quando c'e' un brano e scende verso il centro mentre il brano avanza; a riposo sta sul suo supporto
  const ar = R * 1.08;                                   // misura del braccio: perno fuori dal piatto, in alto a destra
  // il braccio ha lunghezza fissa e ruota attorno al perno (come un braccio vero): a riposo e' quasi verticale accanto al piatto,
  // sul disco la puntina parte dai solchi esterni e avanza verso il centro mentre il brano procede
  const px = cx + ar * 1.03, py = cy - ar * 0.78, phi = 0.8;
  const outx = cx + Math.cos(phi) * vr * 0.95, outy = cy + Math.sin(phi) * vr * 0.95;
  const L = Math.hypot(outx - px, outy - py), thOut = Math.atan2(outy - py, outx - px);
  if (!d.armGeo || d.armGeo.k !== Math.round(R)) {           // angolo per cui la puntina arriva a meta' disco (fine dei solchi)
    let th = thOut;
    for (let k = 0; k < 400; k++) { const t2 = thOut + k * 0.002, x = px + Math.cos(t2) * L - cx, y = py + Math.sin(t2) * L - cy; th = t2; if (Math.hypot(x, y) <= vr * 0.5) break; }
    d.armGeo = { k: Math.round(R), thIn: th };
  }
  d.armT += ((loaded ? 1 : 0) - d.armT) * 0.1;
  const prog = loaded ? Math.min(1, pos / d.dur) : 0;
  const thPlay = thOut + (d.armGeo.thIn - thOut) * prog, thRest = Math.PI / 2 - 0.04;
  const th = thRest + (thPlay - thRest) * d.armT;
  const tx = px + Math.cos(th) * L, ty = py + Math.sin(th) * L;
  // supporto del braccio, sotto la testina a riposo
  const rx = px + Math.cos(thRest) * L, ry = py + Math.sin(thRest) * L;
  g.fillStyle = "#1f2330"; g.beginPath(); g.roundRect(rx - 9 * dpr, ry - 4 * dpr, 20 * dpr, 12 * dpr, 4 * dpr); g.fill();
  drawTonearm(g, dpr, ar, cx, cy, tx, ty);
}

/* piatti delle skin INDUSTRIAL e RETRO HARDWARE: immagine del piatto (assets/skins), bordo fermo e disco che gira, luci disegnate qui */
const SKIN_IMG = {};
function skinImg(name) {
  if (!SKIN_IMG[name]) { const im = new Image(); im.src = `assets/skins/${name}.png`; SKIN_IMG[name] = im; }
  return SKIN_IMG[name].complete && SKIN_IMG[name].naturalWidth ? SKIN_IMG[name] : null;
}
function drawSkinPlatter(g, d, s, R, cx, cy, dpr, ang, loaded, amp, cueOn, scr) {
  if (SKIN.id === "neon") return drawNeonPlatter(g, d, s, R, cx, cy, dpr, ang, loaded, amp, cueOn, scr);
  const TAU = Math.PI * 2, playing = !!s?.playing, ind = SKIN.id === "industrial";
  const img = skinImg(ind ? "ind_jog" : "retro_jog");
  const ir = R * (ind ? 0.95 : 0.97), hubR = ir * (ind ? 0.27 : 0.2), inner = ir * (ind ? 0.8 : 0.86);   // immagine, mozzo che gira, piatto dentro il bordo
  const col = cueOn ? "#ffb300" : TH.bright, hi = cueOn ? "#ffe2a0" : TH.hi;
  // ombra sotto il piatto
  g.save(); g.shadowColor = "rgba(0,0,0,.7)"; g.shadowBlur = 18 * dpr; g.shadowOffsetY = 6 * dpr;
  g.fillStyle = "#000"; g.beginPath(); g.arc(cx, cy, ir * 0.99, 0, TAU); g.fill(); g.restore();
  if (ind) {
    // anello luminoso ambra attorno al bordo: in play un tratto piu' acceso corre con il disco, in pausa e' fermo a meta', senza brano tenue
    g.save(); g.globalAlpha = !loaded ? 0.35 : Math.min(1, amp);
    g.shadowColor = col; g.shadowBlur = 26 * dpr * Math.min(1.2, amp); g.lineWidth = 5 * dpr;
    if (g.createConicGradient) {
      const cg = g.createConicGradient(ang - Math.PI / 2, cx, cy);
      const lo = mixHex(col, "#000000", 0.55);
      (playing || scr ? [[0, hi], [0.08, col], [0.35, lo], [0.65, lo], [0.9, col], [1, hi]] : [[0, col], [1, col]]).forEach(([p, c]) => cg.addColorStop(p, c));
      g.strokeStyle = cg;
    } else g.strokeStyle = col;
    g.beginPath(); g.arc(cx, cy, R * 0.975, 0, TAU); g.stroke(); g.restore();
  }
  if (!img) { g.fillStyle = "#111"; g.beginPath(); g.arc(cx, cy, ir, 0, TAU); g.fill(); return; }
  // piatto motorizzato (come un CDJ con piatto a motore): girano alla velocita' reale l'anello esterno con le feritoie e le viti, il mozzo
  // e il segno di rotazione; il disco in metallo spazzolato al centro tiene i riflessi fermi, come sotto una luce vera
  g.drawImage(img, cx - ir, cy - ir, ir * 2, ir * 2);
  const spin = (clipFn) => { g.save(); g.beginPath(); clipFn(); g.clip(); g.translate(cx, cy); g.rotate(ang); g.drawImage(img, -ir, -ir, ir * 2, ir * 2); g.restore(); };
  spin(() => { g.arc(cx, cy, ir, 0, TAU); g.arc(cx, cy, inner, 0, TAU, true); });
  spin(() => g.arc(cx, cy, hubR, 0, TAU));
  // riflesso fisso sull'anello: la luce non gira con il piatto
  if (g.createConicGradient) {
    const rf = g.createConicGradient(-0.9, cx, cy);
    [[0, 0], [0.06, .16], [0.13, 0], [0.5, 0], [0.56, .12], [0.63, 0], [1, 0]].forEach(([p, a]) => rf.addColorStop(p, `rgba(255,255,255,${a})`));
    g.save(); g.fillStyle = rf; g.beginPath(); g.arc(cx, cy, ir, 0, TAU); g.arc(cx, cy, inner, 0, TAU, true); g.fill(); g.restore();
  }
  // segno di rotazione sul disco (come il punto bianco dei piatti veri)
  g.save(); g.translate(cx, cy); g.rotate(ang);
  g.fillStyle = ind ? hi : "rgba(25,25,25,.75)"; g.globalAlpha = loaded ? 0.9 : 0.4;
  g.fillRect(-1.5 * dpr, -inner * 0.96, 3 * dpr, inner * 0.12); g.restore();
  if (!ind) {
    // RETRO: anello rosso attorno al cappuccio centrale, acceso in play e sotto CUE
    const cr = hubR * 1.02;
    g.save(); g.globalAlpha = !loaded ? 0.35 : playing || cueOn ? 1 : 0.6;
    g.shadowColor = col; g.shadowBlur = (playing || cueOn ? 14 : 4) * dpr; g.strokeStyle = col; g.lineWidth = 3 * dpr;
    g.beginPath(); g.arc(cx, cy, cr, 0, TAU); g.stroke(); g.restore();
    if (scr) { g.save(); g.strokeStyle = hi; g.globalAlpha = Math.min(0.8, 0.3 + d.glV * 0.3); g.lineWidth = 2 * dpr; g.beginPath(); g.arc(cx, cy, ir - 1.5 * dpr, 0, TAU); g.stroke(); g.restore(); }
  }
}

/* NEON SUNSET: piatto del pacchetto grafico (assets/skins/neon_jog.png). Il piatto (anello con le feritoie, mozzo) gira con il brano
   ma si disegna in toni di grigio; la luce neon e' uno strato a parte che non gira con il disco: le sfumature rosa -> viola -> blu ->
   ciano scorrono lungo l'anello per conto loro (piu' veloci in play, lente in pausa, ferme senza brano) e un riflesso chiaro le
   percorre; l'alone esterno segue gli stessi colori. Sotto CUE la luce diventa ambra, nello scratch si accende di piu'. */
// colori che scorrono nel tubo (il giro si ripete due volte lungo l'anello: si vedono piu' bande insieme)
const NEON_LIGHT = ["#ff2eb6", "#ff6a00", "#ff2eb6", "#c42fe0", "#8a2be2", "#2ea6ff", "#00e1ff", "#2ea6ff", "#8a2be2", "#ff2eb6"];
const NEON_CUE = ["#ffcc00", "#ff9a00", "#ffcc00", "#ffe680", "#ffcc00", "#ff9a00", "#ffcc00", "#ffe680", "#ffcc00"];
let NEON_GRAY = null;
// versione in grigio dell'immagine del piatto (una volta sola): i colori li mette la luce
function neonGray(img) {
  if (NEON_GRAY && NEON_GRAY.img === img) return NEON_GRAY.cv;
  const c = document.createElement("canvas"); c.width = img.naturalWidth; c.height = img.naturalHeight;
  const x = c.getContext("2d"); x.drawImage(img, 0, 0);
  try {
    const d = x.getImageData(0, 0, c.width, c.height), q = d.data;
    for (let k = 0; k < q.length; k += 4) { const l = Math.max(q[k], q[k + 1], q[k + 2]); q[k] = q[k + 1] = q[k + 2] = l; }
    x.putImageData(d, 0, 0);
  } catch (e) { return img; }
  NEON_GRAY = { img, cv: c };
  return c;
}
function drawNeonPlatter(g, d, s, R, cx, cy, dpr, ang, loaded, amp, cueOn, scr) {
  const TAU = Math.PI * 2, playing = !!s?.playing, img = skinImg("neon_jog");
  const ir = R * 0.99, ringIn = ir * 0.8, hubR = ir * 0.2;
  // fascia colorata: solo la parte esterna dell'anello (con le feritoie); fra questa e il disco resta una cornice di metallo scuro
  const bandOut = ir * 0.965, bandIn = ir * 0.845;
  const glow = !loaded ? 0.7 : scr ? Math.min(1.3, 0.85 + d.glV * 0.3) : playing ? 1 : 0.8;
  // fase della luce: avanza da sola (giri al secondo), indipendente dalla rotazione del disco
  const now = performance.now(), dt = Math.min(0.1, (now - (d.nlT || now)) / 1000); d.nlT = now;
  // il flusso scorre sempre (piu' veloce in play, lento in pausa e senza brano); una seconda corrente va al contrario e piu' piano
  const speed = scr ? 0.45 : playing ? 0.16 : loaded ? 0.07 : 0.05;
  d.nlPh = ((d.nlPh || 0) + dt * speed) % 1;
  d.nlPh2 = ((d.nlPh2 || 0) - dt * speed * 0.55 + 1) % 1;
  const ph = d.nlPh * TAU, ph2 = d.nlPh2 * TAU, cols = cueOn ? NEON_CUE : NEON_LIGHT;
  const light = (a0, reps = 2) => {
    if (!g.createConicGradient) return cols[0];
    const cg = g.createConicGradient(a0, cx, cy), n = cols.length - 1;
    for (let r = 0; r < reps; r++) cols.forEach((c, k) => cg.addColorStop(Math.min(1, (r + k / n) / reps), c));
    return cg;
  };
  const breath = playing ? 0.9 + 0.1 * Math.sin(now / 1000 * TAU * 0.5) : 1;
  // alone esterno nei colori della luce (piu' passate sempre piu' larghe e tenui)
  g.save(); g.strokeStyle = light(ph);
  [[8, 0.1], [5, 0.2], [2, 0.6]].forEach(([w, a]) => { g.globalAlpha = a * Math.min(1, glow) * breath; g.lineWidth = w * dpr; g.beginPath(); g.arc(cx, cy, bandOut, 0, TAU); g.stroke(); });
  g.strokeStyle = light(ph2 + 1.3, 3); g.globalAlpha = 0.25 * Math.min(1, glow); g.lineWidth = 5 * dpr; g.beginPath(); g.arc(cx, cy, bandOut, 0, TAU); g.stroke();
  g.restore();
  if (!img) { g.fillStyle = "#0b0810"; g.beginPath(); g.arc(cx, cy, ir, 0, TAU); g.fill(); return; }
  const gray = neonGray(img);
  // tutto il piatto gira con il brano (anello, disco spazzolato con i suoi riflessi, mozzo): la rotazione si vede anche sul disco
  const ring = () => { g.beginPath(); g.arc(cx, cy, ir, 0, TAU); g.arc(cx, cy, ringIn, 0, TAU, true); };
  g.save(); g.beginPath(); g.arc(cx, cy, ir, 0, TAU); g.clip(); g.translate(cx, cy); g.rotate(ang); g.drawImage(gray, -ir, -ir, ir * 2, ir * 2); g.restore();
  // luce ambientale fissa sul disco (il metallo resta illuminato dall'alto) e riflessi del neon che scorrono sul bordo del disco
  g.save(); g.beginPath(); g.arc(cx, cy, ringIn, 0, TAU); g.arc(cx, cy, hubR * 1.15, 0, TAU, true); g.clip();
  if (g.createConicGradient) {
    const amb = g.createConicGradient(-Math.PI / 2, cx, cy);
    [[0, .10], [0.12, .02], [0.38, .0], [0.5, .06], [0.62, .0], [0.88, .02], [1, .10]].forEach(([q, al]) => amb.addColorStop(q, `rgba(255,255,255,${al})`));
    g.globalCompositeOperation = "screen"; g.fillStyle = amb; g.fillRect(cx - ir, cy - ir, ir * 2, ir * 2);
  }
  // riflessi del neon: piu' forti vicino all'anello, sfumano verso il centro (tre fasce)
  g.globalCompositeOperation = "screen"; g.fillStyle = light(ph);
  [[1, 0.9, 0.3], [0.9, 0.8, 0.16], [0.8, 0.7, 0.07]].forEach(([o, i2, al]) => {
    g.globalAlpha = al * Math.min(1, glow); g.beginPath(); g.arc(cx, cy, ringIn * o, 0, TAU); g.arc(cx, cy, ringIn * i2, 0, TAU, true); g.fill();
  });
  g.globalAlpha = 1;
  g.restore();
  // cornice di metallo scuro fra la fascia di luce e il disco, e fuori dalla fascia
  g.save(); ring(); g.clip(); g.fillStyle = "rgba(14,10,20,.88)";
  g.beginPath(); g.arc(cx, cy, bandIn, 0, TAU); g.arc(cx, cy, ringIn, 0, TAU, true); g.fill();
  g.beginPath(); g.arc(cx, cy, ir, 0, TAU); g.arc(cx, cy, bandOut, 0, TAU, true); g.fill(); g.restore();
  // la luce colora la fascia
  g.save(); g.beginPath(); g.arc(cx, cy, bandOut, 0, TAU); g.arc(cx, cy, bandIn, 0, TAU, true); g.clip();
  // moltiplicando, il tubo chiaro prende esattamente il colore della luce e feritoie e metallo scuro restano scuri; poi un velo
  // dello stesso colore in "screen" fa da bagliore
  g.globalCompositeOperation = "multiply"; g.fillStyle = light(ph); g.fillRect(cx - ir, cy - ir, ir * 2, ir * 2);
  g.globalCompositeOperation = "screen"; g.globalAlpha = 0.22 * Math.min(1, glow); g.fillRect(cx - ir, cy - ir, ir * 2, ir * 2);
  // seconda corrente: stessi colori, altra velocita' e verso; mescolata sul colore del tubo da' il movimento fluido
  g.globalCompositeOperation = "color"; g.globalAlpha = 0.45; g.fillStyle = light(ph2 + 1.3, 3); g.fillRect(cx - ir, cy - ir, ir * 2, ir * 2);
  g.globalAlpha = 1;
  // riflesso che percorre l'anello, in senso opposto alla sfumatura
  if (g.createConicGradient && loaded) {
    const sw = g.createConicGradient(-ph * 1.7, cx, cy);
    [[0, "rgba(255,255,255,0)"], [0.04, "rgba(255,255,255,.55)"], [0.09, "rgba(255,255,255,0)"], [0.5, "rgba(255,255,255,0)"], [0.54, "rgba(255,255,255,.3)"], [0.58, "rgba(255,255,255,0)"], [1, "rgba(255,255,255,0)"]]
      .forEach(([q, c]) => sw.addColorStop(q, c));
    g.globalCompositeOperation = "soft-light"; g.globalAlpha = Math.min(1, glow); g.fillStyle = sw; g.fillRect(cx - ir, cy - ir, ir * 2, ir * 2);
  }
  // in pausa e senza brano la luce e' piu' bassa
  if (glow < 1) { g.globalCompositeOperation = "source-over"; g.globalAlpha = 1; g.fillStyle = `rgba(8,4,14,${(1 - Math.min(1, glow)) * 0.6})`; g.fillRect(cx - ir, cy - ir, ir * 2, ir * 2); }
  g.restore();
  // un tocco di colore sul bordo del disco (riflesso della luce sul metallo)
  g.save(); g.globalAlpha = 0.35 * Math.min(1, glow); g.strokeStyle = light(ph); g.lineWidth = 2 * dpr;
  g.beginPath(); g.arc(cx, cy, bandIn, 0, TAU); g.stroke(); g.restore();
  // segno di rotazione sul disco
  g.save(); g.translate(cx, cy); g.rotate(ang); g.globalAlpha = loaded ? 0.95 : 0.35;
  g.shadowColor = cueOn ? "#ffcc00" : "#ff2eb6"; g.shadowBlur = 8 * dpr; g.fillStyle = "#ffffff";
  g.fillRect(-1.5 * dpr, -ringIn * 0.97, 3 * dpr, ringIn * 0.13); g.restore();
}

/* bordo in alluminio spazzolato (fisso): anello con riflessi angolari, bisello interno ed esterno */
function ringTexture(R, rim, rv, dpr) {
  const S = Math.ceil(rim * 2) + 4, c = document.createElement("canvas");
  c.width = c.height = S;
  const g = c.getContext("2d"), cx = S / 2, cy = S / 2, TAU = Math.PI * 2;
  if (g.createConicGradient) {
    const mg = g.createConicGradient(-0.5, cx, cy);
    [[0, "#c9ced8"], [0.08, "#f1f3f6"], [0.16, "#858d99"], [0.28, "#454b56"], [0.4, "#858d99"], [0.5, "#c9ced8"], [0.58, "#f1f3f6"], [0.66, "#858d99"], [0.78, "#454b56"], [0.9, "#858d99"], [1, "#c9ced8"]].forEach(([p, col]) => mg.addColorStop(p, col));
    g.fillStyle = mg;
  } else g.fillStyle = "#858d99";
  g.beginPath(); g.arc(cx, cy, rim, 0, TAU); g.arc(cx, cy, rv, 0, TAU, true); g.fill();
  // profilo bombato (3D): scuro sul bordo interno, riflesso pieno a un terzo, poi di nuovo scuro verso l'esterno
  const pg = g.createRadialGradient(cx, cy, rv, cx, cy, rim);
  [[0, "rgba(0,0,0,.7)"], [0.12, "rgba(0,0,0,.25)"], [0.32, "rgba(255,255,255,.28)"], [0.45, "rgba(255,255,255,.05)"], [0.7, "rgba(0,0,0,.12)"], [0.9, "rgba(0,0,0,.45)"], [1, "rgba(0,0,0,.75)"]].forEach(([p, col]) => pg.addColorStop(p, col));
  g.fillStyle = pg; g.beginPath(); g.arc(cx, cy, rim, 0, TAU); g.arc(cx, cy, rv, 0, TAU, true); g.fill();
  // spazzolatura: cerchi sottilissimi chiari e scuri
  let seed = 12345; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  g.lineWidth = 0.6 * dpr;
  for (let r = rv + 1; r < rim - 1; r += 0.9 * dpr) { g.strokeStyle = rnd() < 0.5 ? `rgba(255,255,255,${(rnd() * 0.12).toFixed(3)})` : `rgba(0,0,0,${(rnd() * 0.12).toFixed(3)})`; g.beginPath(); g.arc(cx, cy, r, 0, TAU); g.stroke(); }
  // bisello: bordo esterno chiaro, interno scuro
  g.lineWidth = 1.6 * dpr; g.strokeStyle = "rgba(255,255,255,.55)"; g.beginPath(); g.arc(cx, cy, rim - 0.8 * dpr, 0, TAU); g.stroke();
  g.strokeStyle = "rgba(0,0,0,.6)"; g.lineWidth = 1.5 * dpr; g.beginPath(); g.arc(cx, cy, rim - 2.4 * dpr, 0, TAU); g.stroke();
  g.strokeStyle = "rgba(255,255,255,.4)"; g.lineWidth = 1.2 * dpr; g.beginPath(); g.arc(cx, cy, rv + 0.8 * dpr, 0, TAU); g.stroke();
  return c;
}

/* barra spaziatrice: play/stop del deck sotto il mouse, altrimenti dell'ultimo deck usato */
let focusDeck = 0;
document.addEventListener("pointerdown", (e) => { const dk = e.target.closest?.(".deck,.strip"); if (dk) { focusDeck = +dk.dataset.i; if (focusDeck < activeDecks) setTarget(focusDeck); } }, true);
document.addEventListener("keydown", (e) => {
  if (e.code !== "Space" || e.repeat || e.ctrlKey || e.altKey || e.metaKey) return;
  if (e.target.matches?.("input:not([type=range]),textarea,select") || $("#audioDlg").open) return;
  e.preventDefault();
  if (document.activeElement?.tagName === "BUTTON") document.activeElement.blur();
  const hov = document.querySelector(".deck:hover");
  const i = hov ? +hov.dataset.i : focusDeck;
  if (i < activeDecks && decks[i].snap?.loaded) dc(i, "play");
});

/* ---- aggiornamento stato */
let stateOff = null;
async function poll() {
  try {
    const tq = performance.now();
    const s = await inv("get_state");
    window.__lastXf = s.crossfader;      // posizione del crossfader: la usa anche la miscela video (video.js)
    perfPush(perf.ipc, performance.now() - tq);
    if (!splash.ok.audio) splashStep("audio");
    const now = performance.now();
    // istante dello stato nell'orologio dell'interfaccia: tempo del motore + scarto minimo visto (il campione con la risposta piu'
    // veloce); cosi' il ritardo variabile della risposta non sposta la posizione. Lo scarto risale piano per seguire la deriva degli orologi.
    if (s.t_ms != null) {
      const off = now - s.t_ms;
      stateOff = stateOff == null || off < stateOff ? off : stateOff + 0.02;
    }
    const tsnap = s.t_ms != null && stateOff != null ? s.t_ms + stateOff : now;
    s.decks.slice(0, 4).forEach((ds, i) => { decks[i].snap = ds; decks[i].t = tsnap; updateDeckUI(i, ds); });
    setMeter($("#masterMeter"), s.master_level);
    $("#autoGain").classList.toggle("on", !!s.auto_gain);
    window.__padPfl = !!s.pad_pfl; $("#padCue").classList.toggle("on", !!s.pad_pfl);
    const cpu = Math.min(100, Math.round((s.cpu ?? 0) * 100));
    $("#cpuBar").style.setProperty("--v", cpu + "%");
    const cp = $("#cpuPct"); setText(cp, cpu + "%"); cp.className = cpu >= 90 ? "hot" : cpu >= 70 ? "warm" : "";
    updateStemsUI();
    updatePads(s.pads, s.pad_sync); updateDrums(s); updateRec(s); window.updateInst?.(s);
  } catch (e) { /* motore non pronto */ }
  setTimeout(poll, 33);
}

function setMeter(el, lv) { [...el.children].forEach((c, k) => c.style.setProperty("--v", Math.min(100, (lv[k] ?? lv[0]) * 100) + "%")); }

const setText = (el, t) => { if (el.textContent !== t) el.textContent = t; };
// sotto il battito: 1/n solo se 1/b e' (quasi) intero, altrimenti il decimale (0,75 non e' 1/1)
const loopLabel = (b) => (b >= 1 || Math.abs(1 / b - Math.round(1 / b)) > 0.02 ? String(Math.round(b * 100) / 100).replace(/\.0+$/, "") : "1/" + Math.round(1 / b));

function updateDeckUI(i, s) {
  const D = DK[i], d = decks[i];
  if (s.loaded && !d.loading) { setText(D.title, d.title_ || s.name); setText(D.artist, d.meta?.artist || ""); }
  else if (!s.loaded && !d.loading) { setText(D.title, "Trascina qui un brano o usa ♫"); setText(D.artist, ""); }
  setText(D.bpm, s.bpm_now ? s.bpm_now.toFixed(1) : "--");
  setText(D.key, s.key_now || "--");
  keyFit();
  if (!D.ksm._h) {
    D.ksm._h = 1;
    D.ksm.onclick = () => dc(i, "key_semitone", -1); D.ksp.onclick = () => dc(i, "key_semitone", 1);
    D.ksm.oncontextmenu = D.ksp.oncontextmenu = (e) => { e.preventDefault(); dc(i, "key_reset"); };
  }
  { const sh = s.key_shift || 0; D.ksm.classList.toggle("on", sh < 0); D.ksp.classList.toggle("on", sh > 0); D.ksm.disabled = D.ksp.disabled = !s.loaded; }
  D.key.title = s.key_orig ? `Originale ${s.key_orig} (${s.key_orig_name}) → ora ${s.key_now} (${s.key_now_name})` : "";
  setText(D.remain, "-" + mmss(s.duration - s.pos));
  // negli ultimi 20 secondi il conto alla rovescia lampeggia in rosso: il brano sta per finire
  D.remain.classList.toggle("ending", !!s.loaded && s.duration > 0 && s.duration - s.pos <= 20 && s.duration - s.pos > 0);
  setText(D.time, `${mmss(s.pos)} / ${mmss(s.duration)}`);
  if (D._playing !== s.playing) { D._playing = s.playing; D.play.innerHTML = s.playing ? IC.pause : IC.play; }
  D.play.classList.toggle("on", s.playing);
  D.sync.classList.toggle("on", !!s.sync);
  D.tzero.classList.toggle("on", !!s.tempo_ramp);
  D.tzero.disabled = !s.tempo_ramp && Math.abs(s.tempo_pct) < 0.05;     // niente da riportare: il pitch e' gia' a 0
  D.pfl.classList.toggle("on", !!s.pfl); D.pfl2.classList.toggle("on", !!s.pfl);
  $(`#hpBtns button[data-pfl="${i}"]`)?.classList.toggle("on", !!s.pfl);
  { const xa = s.xf_assign ?? i % 2, tx = xa === 0 ? "A" : xa === 1 ? "B" : "T"; setText(D.xfa, tx); D.xfa.dataset.a = tx; }
  D.msync.classList.toggle("on", !!s.sync);
  setText(D.range, "±" + Math.round(s.range_pct));
  setText(D.tempoval, (s.tempo_pct >= 0 ? "+" : "") + s.tempo_pct.toFixed(1) + "%");
  D.tempo._set(0.5 - (s.tempo_pct / s.range_pct) / 2);
  setText(D.lsz, loopLabel(s.loop_beats)); D.lsz.classList.toggle("on", !!s.loop_on);
  D.grid.classList.toggle("on", s.grid_fixed || !s.quantize);
  const hcm = d.mode === "hc0" || d.mode === "hc1";
  D.hot.forEach((b, k) => {
    if (d.mode === "sec") return;
    if (hcm) {
      const slot = k + (d.mode === "hc1" ? 4 : 0), t = s.hot_cues[slot], rec = t != null ? cueRec(d, slot) : null;
      b.classList.toggle("set", t != null); b.classList.remove("act"); b.classList.toggle("cn", !!rec?.name);
      setText(b, rec?.name || String(slot + 1));
      if (rec?.color) { if (b.dataset.cc !== rec.color) { b.dataset.cc = rec.color; b.style.setProperty("--hc", rec.color); } } else if (b.dataset.cc) { delete b.dataset.cc; b.style.removeProperty("--hc"); }
      b.title = t != null ? `Hot cue ${slot + 1}${rec?.name ? " «" + rec.name + "»" : ""} a ${fmtc(t)} · tasto destro: nome, colore, cancella · Maiusc+clic: cancella` : "Clic: imposta qui un hot cue";
    }
    else { b.classList.remove("set", "cn"); if (b.dataset.cc) { delete b.dataset.cc; b.style.removeProperty("--hc"); } b.classList.toggle("act", (d.mode === "roll" && s.rolling && d.rollK === k) || (d.mode === "brake" && ((k === 0 && s.motion === 1) || (k === 1 && s.motion === 2) || (k === 2 && s.motion === 3) || (k >= 3 && s.grid === GRID_PADS[k - 3])))); }
  });
  // salvataggio dei hot cue nella libreria quando cambiano (anche da pad MIDI o da altri comandi)
  if (s.loaded && d.trackPath && d.trackPath === s.path) {
    const sig = JSON.stringify(s.hot_cues);
    if (d.cueSig == null) d.cueSig = sig;
    else if (sig !== d.cueSig) { d.cueSig = sig; inv("cues_sync", { deck: i }).then((r) => { d.cues = r || []; }).catch(() => {}); }
  }
  if (d.mode === "sec") secHighlight(i);
  dropCountdown(i);
  D.qbtn.classList.toggle("on", !!s.quantize); D.qpill.classList.toggle("on", !!s.quantize); D.slipbtn.classList.toggle("on", !!s.slip);
  D.play.classList.toggle("armed", !!s.armed);
  // meter stereo del canale: scala in dB (da -54 a 0) con indicatore del picco che resta un attimo
  [[D.meterL, s.level_l, 0], [D.meterR, s.level_r, 1]].forEach(([el, lv, k]) => {
    const v = Math.max(0, Math.min(1, (20 * Math.log10(Math.max(lv || 0, 1e-4)) + 54) / 54));
    const now = performance.now();
    if (v >= d.pk[k]) { d.pk[k] = v; d.pkT[k] = now + 900; } else if (now > d.pkT[k]) d.pk[k] = Math.max(v, d.pk[k] - 0.02);
    el.style.setProperty("--v", (v * 100).toFixed(1) + "%"); el.style.setProperty("--pk", (d.pk[k] * 100).toFixed(1) + "%");
  });
  D.beat.classList.toggle("on", s.playing && s.beat_phase < 0.18);
  // pop-up aperti: aggiorna lo stato
  if (d.pop && d.pop.isConnected) {
    const p = d.pop, q = (n) => $(`[data-r="${n}"]`, p);
    if (q("quant")) { $$("[data-gmode]", p).forEach((b) => b.classList.toggle("on", +b.dataset.gmode === (s.grid_mode || 0))); q("quant").classList.toggle("on", s.quantize); }
    if (q("keylock")) { q("keylock").classList.toggle("on", s.keylock); q("keynow").textContent = s.key_orig ? `${s.key_orig} → ${s.key_now}` : "--"; q("shift").textContent = (s.key_shift > 0 ? "+" : "") + s.key_shift + " st"; }
  }
  // stem (stato dell'ultimo brano caricato)
  // Z-MIX: gli stem li muove il crossfader e le manopole mostrano i volumi che il motore sta applicando
  d.stZ = !!s.z_on;
  if (s.z_on && s.z_gain) d.stGains = [...s.z_gain];
  else if (performance.now() - d.stTouch > 700 && s.stem_gains) { d.stGains = [...s.stem_gains]; s.stem_gains.forEach((g, k) => { if (g > 0.001) d.stMem[k] = g; }); }
  setText(D.stm, d.stText);
}

// su Android al massimo 60 disegni al secondo: lo schermo a 120 Hz raddoppierebbe il lavoro della grafica senza vantaggi visibili
const FRAME_MIN_MS = /Android/i.test(navigator.userAgent) ? 12 : 0;
let lastFrame = 0;
// Posizione per il disegno (forme d'onda e piatti). La stima da currentPos() riparte a ogni stato ricevuto dal motore, e sia il
// ritardo della risposta sia i blocchi dell'audio (con un buffer ASIO da 1024 campioni il motore avanza a scatti di 21 ms) la fanno
// oscillare avanti e indietro. Prima la posizione disegnata veniva tirata verso la stima e riallineata di colpo oltre 80 ms: i piatti
// frenavano, tornavano indietro e scattavano (misurato su un video: da 7 gradi per fotogramma a 1, poi -3, poi +12).
// Ora avanza sempre in avanti alla velocita' del brano e corregge lo scarto cambiando un poco la velocita' (al massimo il 10%, come il
// sync fra deck); si rimette subito a posto solo per un salto vero (loop, salto di battuta, hot cue, piu' di 250 ms) o fuori dal play.
function smoothPos(i) {
  const d = decks[i], s = d.snap, est = currentPos(i), now = performance.now();
  if (!s || d.scrub != null || !s.playing || s.held || d.vp == null || Math.abs(est - d.vp) > 0.25) { d.vp = est; d.vt = now; return est; }
  const dt = Math.min(0.1, (now - d.vt) / 1000); d.vt = now;
  const err = est - d.vp, k = Math.min(1.1, Math.max(0.9, 1 + err * 2));
  d.vp += dt * (1 + s.tempo_pct / 100) * k;
  return d.vp;
}
// misure per la diagnostica (Ctrl+Maiusc+D): intervallo fra i fotogrammi, tempo di disegno e andata e ritorno con il motore
const perf = { fr: [], draw: [], ipc: [], zoom: 0, over: 0, plat: 0, n: 0, lib: 0, libRows: 0 };
const perfPush = (a, v, max = 240) => { a.push(v); if (a.length > max) a.shift(); };
function frame(t) {
  if (t - lastFrame < FRAME_MIN_MS) { requestAnimationFrame(frame); return; }
  if (lastFrame) perfPush(perf.fr, t - lastFrame);
  lastFrame = t;
  const t0 = performance.now();
  for (let i = 0; i < activeDecks; i++) {
    if (decks[i].lhid) continue;
    const s = decks[i].snap;
    const pos = smoothPos(i) - (decks[i].scrub == null && s?.playing ? (audioLatency + visOffset) * (1 + s.tempo_pct / 100) : 0);
    const a = performance.now(); drawZoom(i, pos); drawVert(i, pos); const b = performance.now(); drawOver(i, pos); const c = performance.now(); drawPlatter(i, pos); const d = performance.now();
    perf.zoom += b - a; perf.over += c - b; perf.plat += d - c;
  }
  perfPush(perf.draw, performance.now() - t0); perf.n++;
  requestAnimationFrame(frame);
}
{
  let hud = null;
  const pct = (a, q) => { if (!a.length) return 0; const v = [...a].sort((x, y) => x - y); return v[Math.min(v.length - 1, Math.floor(q * v.length))]; };
  const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
  setInterval(() => {
    if (!hud) return;
    const f = perf.fr, n = Math.max(1, perf.n);
    const slow = f.filter((v) => v > 25).length;
    hud.textContent = `fotogrammi: ${(1000 / Math.max(1, avg(f))).toFixed(0)} al s · intervallo 95%: ${pct(f, 0.95).toFixed(1)} ms · massimo ${Math.max(0, ...f).toFixed(0)} ms · lenti (>25 ms): ${slow}/${f.length}
`
      + `disegno: ${avg(perf.draw).toFixed(1)} ms in media (massimo ${Math.max(0, ...perf.draw).toFixed(0)}) · zoom ${(perf.zoom / n).toFixed(1)} · panoramica ${(perf.over / n).toFixed(1)} · piatto ${(perf.plat / n).toFixed(1)}
`
      + `stato dal motore: ${avg(perf.ipc).toFixed(1)} ms in media · 95% ${pct(perf.ipc, 0.95).toFixed(1)} · massimo ${Math.max(0, ...perf.ipc).toFixed(0)} ms · variazione ${(pct(perf.ipc, 0.95) - pct(perf.ipc, 0.05)).toFixed(1)} ms`
      + `\nultima ricostruzione della lista: ${perf.lib.toFixed(0)} ms (${perf.libRows} righe)`;
    perf.zoom = perf.over = perf.plat = 0; perf.n = 0;
  }, 1000);
  const toggleHud = () => {
    if (hud) { hud.remove(); hud = null; return; }
    hud = document.createElement("pre");
    hud.style.cssText = "position:fixed;left:8px;bottom:8px;z-index:9999;margin:0;padding:8px 10px;background:#000c;color:#7df0b6;font:11px/1.45 Consolas,monospace;border:1px solid #1a82b8;border-radius:6px;pointer-events:none;white-space:pre";
    document.body.appendChild(hud);
  };
  // Ctrl+Maiusc+D, oppure F9, oppure un clic sul numero della CPU in alto (la scorciatoia puo' essere intercettata da altri programmi)
  window.addEventListener("keydown", (e) => {
    if (!((e.ctrlKey && e.shiftKey && (e.key === "D" || e.key === "d")) || e.key === "F9")) return;
    e.preventDefault();
    toggleHud();
  }, true);
  document.addEventListener("DOMContentLoaded", () => { const c = $("#cpuPct"); if (c) { c.style.cursor = "pointer"; c.title = "Diagnostica prestazioni (come Ctrl+Maiusc+D o F9)"; c.addEventListener("click", toggleHud); } });
  if (document.readyState !== "loading") { const c = $("#cpuPct"); if (c) { c.style.cursor = "pointer"; c.title = "Diagnostica prestazioni (come Ctrl+Maiusc+D o F9)"; c.addEventListener("click", toggleHud); } }
}

/* ==================================================== BARRA SUPERIORE E MIXER */
{
  let on = true; try { on = localStorage.getItem("spinlab.auto_stem") !== "0"; } catch (e) {}
  const b = $("#autoStem"); b.classList.toggle("on", on); inv("stems_auto", { on });
  b.onclick = () => { on = !on; b.classList.toggle("on", on); inv("stems_auto", { on }); try { localStorage.setItem("spinlab.auto_stem", on ? "1" : "0"); } catch (e) {} };
}
$("#autoGain").onclick = () => inv("mixer_cmd", { cmd: "auto_gain", a: $("#autoGain").classList.contains("on") ? 0 : 1 });
// cuffie: pulsanti PFL per deck, CUE MIX fra i due lati e volume (ricordati fra una sessione e l'altra)
$$("#hpBtns button").forEach((b) => (b.onclick = () => { const i = +b.dataset.pfl; dc(i, "pfl", decks[i].snap?.pfl ? 0 : 1); }));
const knobInit = (id, cmd, def) => {
  let v = def; try { v = +(localStorage.getItem("spinlab." + cmd) ?? def); } catch (e) {}
  makeKnob($(id), { value: v, def, onChange: (x) => { inv("mixer_cmd", { cmd, a: x }); try { localStorage.setItem("spinlab." + cmd, x); } catch (e) {} } });
  inv("mixer_cmd", { cmd, a: v });
};
knobInit("#cueMix", "cue_mix", 0.5); knobInit("#hpVol", "hp_vol", 0.8); knobInit("#masterKnob", "master", 0.8);
$("#samplerVol").oninput = (e) => inv("mixer_cmd", { cmd: "sampler_vol", a: +e.target.value });
setInterval(() => { const t = new Date(); $("#clock").textContent = `${String(t.getHours()).padStart(2, "0")}:${String(t.getMinutes()).padStart(2, "0")}`; }, 1000);
$("#clock").textContent = (() => { const t = new Date(); return `${String(t.getHours()).padStart(2, "0")}:${String(t.getMinutes()).padStart(2, "0")}`; })();

/* navigazione */
$$("#nav button").forEach((b) => (b.onclick = () => {
  const n = b.dataset.nav;
  if (n === "lib" || n === "mixer") {
    window.__wantLib = n === "lib";
    // con il layout ultrawide la libreria e' sempre aperta accanto ai deck: la vista LIBRARY non serve
    document.body.classList.toggle("view-lib", n === "lib" && !document.body.classList.contains("ultrawide"));
    $$("#nav button").forEach((x) => x.classList.toggle("on", x === b || (x.dataset.nav !== "lib" && x.dataset.nav !== "mixer" && false)));
    requestAnimationFrame(resizeCanvases);
  } else if (n === "rec") { if (recOn || (window.VideoRec && VideoRec.active())) stopRecording(); else openRecDialog(); }
  else if (n === "settings") openAudioSettings();
}));

/* ---- registrazione dell'uscita master (WAV o MP3), con il file scelto prima di partire */
let recOn = false;
const recExt = () => { const v = $("#recFmt").value; return v === "mp4" ? "mp4" : v.startsWith("mp3") ? "mp3" : "wav"; };
const recVidShow = () => { const on = $("#recFmt").value === "mp4"; $("#recVid").hidden = !on; $("#recVidHint").hidden = !on; };
function openRecDialog() {
  let fmt = "wav16", dir = ""; try { fmt = localStorage.getItem("spinlab.rec_fmt") || fmt; dir = localStorage.getItem("spinlab.rec_dir") || ""; } catch (e) {}
  $("#recFmt").value = fmt; $("#recPath").value = ""; $("#recErr").textContent = ""; $("#recGo").disabled = true;
  try { $("#recVq").value = localStorage.getItem("spinlab.rec_vq") || "profile"; } catch (e) {}
  recVidShow();
  $("#recDlg").dataset.dir = dir;
  $("#recDlg").showModal();
}
$("#recFmt").onchange = () => {
  const p = $("#recPath"); if (p.value) p.value = p.value.replace(/\.(wav|mp3|mp4)$/i, "." + recExt());
  recVidShow();
  try { localStorage.setItem("spinlab.rec_fmt", $("#recFmt").value); } catch (e) {}
};
$("#recPick").onclick = async () => {
  const d = new Date(), z = (n) => String(n).padStart(2, "0"), ext = recExt();
  const name = `SpinLab ${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())} ${z(d.getHours())}.${z(d.getMinutes())}.${ext}`;
  const dir = $("#recDlg").dataset.dir;
  const f = await T.dialog.save({ defaultPath: dir ? dir.replace(/[\\/]$/, "") + "\\" + name : name, filters: [{ name: ext === "mp3" ? "MP3" : ext === "mp4" ? "MP4 (video)" : "WAV", extensions: [ext] }] });
  if (!f) return;
  const p = /\.(wav|mp3|mp4)$/i.test(f) ? f.replace(/\.(wav|mp3|mp4)$/i, "." + ext) : f + "." + ext;
  $("#recPath").value = p; $("#recGo").disabled = false;
  try { localStorage.setItem("spinlab.rec_dir", p.replace(/[\\/][^\\/]*$/, "")); } catch (e) {}
};
$("#recCancel").onclick = () => $("#recDlg").close();
// Pulsante ● in alto: dopo la prima registrazione avvia subito con le impostazioni scelte (formato, qualita', cartella) e un nome automatico.
// Se qualcosa manca o la partenza fallisce, si apre la finestra RECORD con il messaggio.
async function quickRecord() {
  let fmt = null, dir = null, vq = "profile", ready = false;
  try { fmt = localStorage.getItem("spinlab.rec_fmt"); dir = localStorage.getItem("spinlab.rec_dir"); vq = localStorage.getItem("spinlab.rec_vq") || "profile"; ready = localStorage.getItem("spinlab.rec_ready") === "1"; } catch (e) {}
  if (!ready || !fmt || !dir) return openRecDialog();
  const d = new Date(), z = (n) => String(n).padStart(2, "0"), ext = fmt === "mp4" ? "mp4" : fmt.startsWith("mp3") ? "mp3" : "wav";
  const path = `${dir.replace(/[\\/]$/, "")}${dir.includes("\\") ? "\\" : "/"}SpinLab ${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())} ${z(d.getHours())}.${z(d.getMinutes())}.${z(d.getSeconds())}.${ext}`;
  try {
    if (fmt === "mp4") { toast2("Avvio della registrazione con video…"); await VideoRec.start(path, vq); }
    else await inv("rec_start", { path, format: fmt });
    toast2("Registrazione avviata: " + path);
  } catch (e) {
    openRecDialog();
    $("#recErr").textContent = String((e && e.message) || e);
  }
}

$("#recGo").onclick = async () => {
  const go = $("#recGo"); go.disabled = true;
  try {
    if ($("#recFmt").value === "mp4") {
      try { localStorage.setItem("spinlab.rec_vq", $("#recVq").value); } catch (e) {}
      $("#recErr").textContent = "Avvio dell'uscita video…";
      await VideoRec.start($("#recPath").value, $("#recVq").value);
    } else await inv("rec_start", { path: $("#recPath").value, format: $("#recFmt").value });
    try { localStorage.setItem("spinlab.rec_fmt", $("#recFmt").value); localStorage.setItem("spinlab.rec_ready", "1"); } catch (e) {}   // da ora RECORD parte subito
    $("#recDlg").close();
  } catch (e) { $("#recErr").textContent = String(e && e.message || e); }
  go.disabled = !$("#recPath").value;
};
async function stopRecording() {
  try {
    if (window.VideoRec && VideoRec.active()) {
      toast2("Salvataggio del video in corso… può servire qualche secondo");
      const m = await VideoRec.stop();
      toast2(`Registrazione salvata: ${m.path} (${mmss(m.secs)}, ${(m.bytes / 1048576).toFixed(1)} MB)` + (m.dropped + m.skipped ? ` — attenzione: ${m.dropped + m.skipped} fotogrammi persi, il computer non teneva il ritmo` : ""));
      return;
    }
    const r = await inv("rec_stop");
    try { localStorage.setItem("spinlab.last_rec", r.path); } catch (e) { /* non e' grave */ }
    toast2(`Registrazione salvata: ${r.path} (${mmss(r.secs)}, ${(r.bytes / 1048576).toFixed(1)} MB)` + (r.dropped ? ` — attenzione: ${r.dropped} blocchi persi, il disco era troppo lento` : ""));
  } catch (e) { toast(String(e && e.message || e)); }
}
$("#recInd").onclick = () => ((recOn || (window.VideoRec && VideoRec.active())) ? stopRecording() : quickRecord());
function toast2(msg) { // messaggio di conferma (non e' un errore)
  let t = document.getElementById("toast2");
  if (!t) { t = document.createElement("div"); t.id = "toast2"; document.body.appendChild(t); }
  t.textContent = msg; t.style.display = "block"; clearTimeout(t._h); t._h = setTimeout(() => (t.style.display = "none"), 12000);
}
function updateRec(s) {
  recOn = !!s.rec_on;
  const ind = $("#recInd"); ind.classList.toggle("idle", !recOn);
  if (recOn) { const t = Math.floor(s.rec_secs), h = Math.floor(t / 3600); setText($("#recTime"), (h ? h + ":" : "") + String(Math.floor(t / 60) % 60).padStart(2, "0") + ":" + String(t % 60).padStart(2, "0")); }
  const nb = $('#nav button[data-nav="rec"]'); nb.classList.toggle("recording", recOn); setText(nb, recOn ? "■ STOP REC" : "RECORD");
}

/* ---- pannello destro: stem, sampler, FX del deck selezionato */
let target = 0;
function buildTargets() {
  $("#tgt").innerHTML = [0, 1, 2, 3].map((k) => `<button data-t="${k}" style="--c:${PAL[k].c}">${k + 1}</button>`).join("");
  $$("#tgt button").forEach((b) => (b.onclick = () => setTarget(+b.dataset.t)));
  if (target >= activeDecks) target = 0;
  setTarget(target);
}
function setTarget(i) {
  target = i;
  $$("#tgt button").forEach((b) => b.classList.toggle("on", +b.dataset.t === i));
  $("#rpanel").style.setProperty("--c", PAL[i].c);
  syncFxUi(i); updateStemsUI(true); updatePads(padState, padSyncOn);
  $("#stemStatus").textContent = decks[i].stText || "";
}
function setPanel(name) {
  $$(".ptabs button").forEach((b) => b.classList.toggle("on", b.dataset.pn === name));
  $$(".pn").forEach((p) => p.classList.toggle("on", p.id === "pn-" + name));
  $("#rpanel").classList.toggle("full", name === "drums" || name === "automix" || name === "history"); // i pad della batteria e la coda dell'automix usano tutto lo spazio: via FX e selettore deck
  requestAnimationFrame(resizeCanvases);
}
$$(".ptabs button").forEach((b) => (b.onclick = () => setPanel(b.dataset.pn)));

/* FX: i comandi del pannello agiscono sul deck selezionato e restano allineati alla striscia del mixer */
// nome dei tre comandi e se TIME/FEEL contano, per ogni effetto
const FXMAP = {
  echo: ["TONE", "FEEDBACK", "MIX", true], pingpong: ["TONE", "FEEDBACK", "MIX", true], reverb: ["SIZE", "DAMP", "MIX", false, "PRE-DELAY"], flanger: ["RATE", "FEEDBACK", "MIX", false, "DEPTH"],
  bjump: ["SIZE", "DIR ◀ ▶", "", false], brake: ["TIME", "", "", false], spin: ["TIME", "", "", false], rev: ["", "", "", false],
  phaser: ["DEPTH", "FEEDBACK", "MIX", true, "RANGE"], crush: ["BITS", "RATE", "MIX", false], gater: ["DEPTH", "LENGTH", "MIX", true], scatter: ["AMOUNT", "PATTERN", "MIX", true], noise: ["CUTOFF", "RESO", "LEVEL", false],
};
// effetti sul brano (agiscono sul disco, non sul segnale): beat jump, freno, spinback, reverse
const MOTFX = new Set(["bjump", "brake", "spin", "rev"]), JUMPSZ = [1, 2, 4, 8, 16, 32];
// clic = acceso/spento; per freno e reverse, tenendo premuto l'effetto dura quanto la pressione
function bindFxBtn(btn, getD) {
  let t0 = 0;
  btn.onpointerdown = (e) => {
    e.preventDefault();
    const d = getD(); t0 = performance.now();
    d.fx.on = !d.fx.on; d.sendFx();
  };
  btn.onpointerup = btn.onpointerleave = () => {
    const d = getD();
    if (t0 && performance.now() - t0 > 350 && d.fxMot && d.fx.on) { d.fx.on = false; d.sendFx(); }
    t0 = 0;
  };
}
function syncFxUi(i) {
  const f = decks[i].fx, D = DK[i], lit = f.on || performance.now() < (decks[i].fxFlash || 0);
  if (D) { D.fxkind.value = f.kind; D.fxon.classList.toggle("on", lit); }
  if (i === target) {
    const m = FXMAP[f.kind] || FXMAP.echo;
    $("#fxKind").value = f.kind; $("#fxOn").classList.toggle("on", lit);
    $("#fxDepth")._set(f.param); $("#fxFb")._set(f.param2); $("#fxMix")._set(f.wet); $("#fxP3")._set(f.param3); $("#fxWf")._set(f.wfilt);
    $("#fxL4").textContent = m[4] || "—"; $("#fxP3").parentElement.classList.toggle("dim", !m[4]);
    $("#fxWf").parentElement.classList.toggle("dim", MOTFX.has(f.kind));
    $("#fxL1").textContent = m[0]; $("#fxL2").textContent = m[1] || "—"; $("#fxL3").textContent = m[2];
    $("#fxFb").parentElement.classList.toggle("dim", !m[1]);
    $("#fxDepth").parentElement.classList.toggle("dim", !m[0]);
    $("#fxMix").parentElement.classList.toggle("dim", !m[2]);
    $("#fxTime").classList.toggle("off", !m[3]);
    $("#fxDiv").value = String(f.div); $("#fxFeel").value = String(f.feel);
  }
}
$("#fxDiv").onchange = (e) => { decks[target].fx.div = +e.target.value; decks[target].sendFx(); };
$("#fxFeel").onchange = (e) => { decks[target].fx.feel = +e.target.value; decks[target].sendFx(); };
// il pre-delay del reverb parte da zero, gli altri terzi parametri da meta' (suono di prima)
const FX3DEF = { reverb: 0 };
$("#fxKind").onchange = (e) => { const f = decks[target].fx; f.kind = e.target.value; f.param3 = FX3DEF[f.kind] ?? 0.5; decks[target].sendFx(); };
bindFxBtn($("#fxOn"), () => decks[target]);
makeKnob($("#fxDepth"), { value: 0.5, def: 0.5, onChange: (v) => { decks[target].fx.param = v; decks[target].sendFx(); } });
makeKnob($("#fxFb"), { value: 0.5, def: 0.5, onChange: (v) => { decks[target].fx.param2 = v; decks[target].sendFx(); } });
makeKnob($("#fxMix"), { value: 0.5, def: 0.5, onChange: (v) => { decks[target].fx.wet = v; decks[target].sendFx(); } });
makeKnob($("#fxP3"), { value: 0.5, def: 0.5, onChange: (v) => { decks[target].fx.param3 = v; decks[target].sendFx(); } });
makeKnob($("#fxWf"), { value: 0.5, def: 0.5, onChange: (v) => { decks[target].fx.wfilt = v; decks[target].sendFx(); } });

/* ---- stem: un fader per stem (con muto e solo) sul deck selezionato. La separazione parte in anticipo; il cambio e' immediato */
/* colori degli stem: una palette (a scelta in Impostazioni → Interfaccia) per [indice dello stem nel motore: 3 voce, 0 batteria, 1 basso, 2 altro].
   Gli stessi colori stanno nella forma d'onda (strati sovrapposti) e nel pannello STEMS (icona, nome, anello della manopola, tasti M e S) */
const STEM_PALETTES = {
  soft: { name: "Pastello", c: { 3: "#c3a6f2", 0: "#7fc4e6", 1: "#ee8f95", 2: "#efc98a" } },
  sunset: { name: "Tramonto", c: { 3: "#ff8fc0", 0: "#ffb48e", 1: "#8b7bff", 2: "#62cfc4" } },
  ocean: { name: "Oceano", c: { 3: "#a9d6ff", 0: "#58b4d9", 1: "#4f7fe0", 2: "#7fe0c4" } },
  earth: { name: "Terra", c: { 3: "#e6b9a6", 0: "#d8b567", 1: "#a8735a", 2: "#86ad92" } },
  vivid: { name: "Vivace (originale)", c: { 3: "#b06cff", 0: "#18b6ff", 1: "#ff3b4e", 2: "#ff9a1a" } },
};
let STEM_PAL = "soft";
try { const k = localStorage.getItem("spinlab.stemPal"); if (STEM_PALETTES[k]) STEM_PAL = k; } catch (e) {}
const stemCol = (k) => STEM_PALETTES[STEM_PAL].c[k];
const STEMS = [{ n: "VOCALS", k: 3, ic: IC.mic }, { n: "DRUMS", k: 0, ic: IC.drum }, { n: "BASS", k: 1, ic: IC.bass }, { n: "INSTR", k: 2, ic: IC.inst }].map((x) => ({ ...x, get c() { return stemCol(this.k); } }));
const applyStemColors = () => $$("#stemCols .stcol").forEach((col) => col.style.setProperty("--sc", stemCol(+col.dataset.k)));
let stemTimer = 0;
function sendStems(i) {
  clearTimeout(stemTimer);
  stemTimer = setTimeout(async () => {
    const d = decks[i]; if (!d.snap?.path) return;
    try { await inv("deck_stems", { deck: i, gains: d.stGains }); } catch (e) { toast(String(e)); }
  }, 50);
}
function touchStems(i) {
  if (decks[i].stZ) { if (!touchStems._w || performance.now() - touchStems._w > 4000) { touchStems._w = performance.now(); toast2("Z-Mix sta muovendo gli stem di questo deck: spegni Z-MIX per regolarli a mano"); } return; }
  decks[i].stTouch = performance.now(); updateStemsUI(true); sendStems(i); }
$("#stemCols").innerHTML = STEMS.map((s) => `<div class="stcol" data-k="${s.k}"><div class="sic">${s.ic}</div><div class="sn">${s.n}</div><div class="knob" data-f="${s.k}" title="Volume dello stem · doppio clic: pieno"></div><div class="ms"><button class="m" data-m="${s.k}" title="Muto">M</button><button class="s" data-s="${s.k}" title="Solo">S</button></div></div>`).join("");
$$("#stemCols .knob").forEach((f) => makeKnob(f, { value: 1, def: 1, onChange: (v) => { const d = decks[target], k = +f.dataset.f; d.stGains[k] = v; if (v > 0.001) d.stMem[k] = v; touchStems(target); } }));
const toggleStem = (k) => { const d = decks[target]; if (d.stGains[k] > 0.001) { d.stMem[k] = d.stGains[k]; d.stGains[k] = 0; } else d.stGains[k] = d.stMem[k] || 1; touchStems(target); };
$$("#stemCols [data-m]").forEach((b) => (b.onclick = () => toggleStem(+b.dataset.m)));
// anche un clic sull'icona (o sul nome) dello stem lo esclude o lo riammette
$$("#stemCols .stcol").forEach((col) => $$(".sic,.sn", col).forEach((x) => { x.onclick = () => toggleStem(+col.dataset.k); x.title = "Clic: escludi o riammetti questo stem"; }));
$$("#stemCols [data-s]").forEach((b) => (b.onclick = () => {
  const d = decks[target], k = +b.dataset.s, solo = d.stGains.every((g, j) => (j === k ? g > 0.001 : g <= 0.001));
  for (let j = 0; j < 4; j++) { if (d.stGains[j] > 0.001) d.stMem[j] = d.stGains[j]; }
  if (solo) d.stGains = d.stMem.map((g) => g || 1); else d.stGains = d.stGains.map((_, j) => (j === k ? d.stMem[j] || 1 : 0));
  touchStems(target);
}));
applyStemColors();
{
  const sel = $("#stemPal");
  if (sel) {
    sel.innerHTML = Object.entries(STEM_PALETTES).map(([k, v]) => `<option value="${k}" ${k === STEM_PAL ? "selected" : ""}>${v.name}</option>`).join("");
    sel.onchange = () => { STEM_PAL = sel.value; try { localStorage.setItem("spinlab.stemPal", STEM_PAL); } catch (e) {} applyStemColors(); };
  }
}
const PRESETS = { acap: [0, 0, 0, 1], inst: [1, 1, 1, 0], all: [1, 1, 1, 1] };
$$("[data-preset]").forEach((b) => (b.onclick = () => { const d = decks[target]; d.stGains = [...PRESETS[b.dataset.preset]]; d.stGains.forEach((g, k) => { if (g > 0) d.stMem[k] = 1; }); touchStems(target); }));
function updateStemsUI(force) {
  const d = decks[target];
  $$("#stemCols .stcol").forEach((col) => {
    const k = +col.dataset.k, g = d.stGains[k];
    $(".knob", col)._set(g);
    col.classList.toggle("off", g <= 0.001);
    $(".m", col).classList.toggle("on", g <= 0.001);
    $(".s", col).classList.toggle("on", g > 0.001 && d.stGains.every((x, j) => j === k || x <= 0.001));
  });
  $$("[data-preset]").forEach((b) => b.classList.toggle("on", PRESETS[b.dataset.preset].every((x, k) => Math.abs(x - d.stGains[k]) < 0.01)));
}
T.event.listen("stems-progress", (e) => {
  const [path, pct, gpu] = e.payload;
  decks.forEach((d, i) => {
    if (d.snap?.path === path) { d.stText = pct >= 100 ? "" : `stem ${pct}% ${gpu ? "GPU" : "CPU"}`; if (i === target) $("#stemStatus").textContent = d.stText; }
  });
  showStemBar(path, pct);
});
/* barra di avanzamento della separazione, sotto le playlist */
function showStemBar(path, pct) {
  const bar = $("#stemBar");
  if (pct >= 100) { if (bar.dataset.path === path) bar.hidden = true; return; }
  const row = lib.rows.find((t) => t.path === path);
  bar.dataset.path = path;
  $(".sbn", bar).textContent = `Stem: ${row?.title || path.split("\\").pop()}`;
  $(".sbp", bar).textContent = `${pct}%`;
  bar.style.setProperty("--v", `${pct}%`);
  bar.hidden = false;
}
T.event.listen("stems-ready", (e) => {
  const [path, ok] = e.payload;
  showStemBar(path, 100);
  decks.forEach((d, i) => { if (d.snap?.path === path) { d.stText = ok ? "" : "errore stem"; if (i === target) $("#stemStatus").textContent = d.stText; } });
});
T.event.listen("stems-error", (e) => toast("Stem: " + e.payload[1]));


/* ================================================================ LIBRERIA */
const lib = { rows: [], sel: new Set(), last: null, playlist: null, smart: null, smarts: [], folder: null, sort: "", desc: false, pls: [] };
let libToken = 0;
const anaPct = new Map(); // percorso -> avanzamento analisi (0..99) dei brani in analisi
let searchTimer;

const sortKey = { title: "title", artist: "artist", bpm: "bpm", key: "key", genre: "genre", duration: "duration", rating: "rating", tags: "tags" };
async function refreshLib() {
  const q = $("#search").value.trim(), tok = ++libToken;
  let rows = [];
  if (lib.smart !== null) {
    const sm = lib.smarts.find((s) => s.id === lib.smart);
    rows = sm ? await inv("smart_search", { filter: sm.filter, query: q, sort: lib.sort, desc: lib.desc }) : [];
  } else if (lib.playlist !== null) rows = await inv("lib_search", { query: q, playlist: lib.playlist, sort: lib.sort, desc: lib.desc });
  else if (lib.folder) {
    rows = await inv("fs_tracks", { path: lib.folder });
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    if (words.length) rows = rows.filter((t) => { const h = [t.title, t.artist, t.album, t.genre, t.tags, t.comment, t.key, Math.trunc(t.bpm)].join(" ").toLowerCase(); return words.every((w) => h.includes(w)); });
    const k = sortKey[lib.sort];
    if (k) rows.sort((a, b) => { const x = a[k], y = b[k], c = typeof x === "number" ? x - y : String(x).localeCompare(String(y), undefined, { sensitivity: "base" }); return lib.desc ? -c : c; });
  }
  if (tok !== libToken) return; // nel frattempo e' stata scelta un'altra cartella o playlist
  lib.rows = rows;
  lib.sel = new Set([...lib.sel].filter((id) => rows.some((t) => t.id === id)));
  renderRows();
  $("#resCount").textContent = `${rows.length} brani`;
  $("#empty").style.display = rows.length ? "none" : "block";
  $("#empty").textContent = q ? "Nessun risultato."
    : lib.smart !== null ? "Nessun brano della libreria risponde a questi filtri (la libreria contiene i brani delle playlist e delle cartelle aperte)."
    : lib.playlist !== null ? "Playlist vuota: trascina qui i brani (o intere cartelle) dall'esplora risorse."
    : lib.folder ? "Nessun brano audio in questa cartella." : "Scegli una cartella dall'esplora risorse a sinistra per vedere i suoi brani.";
}

function stars(n) { return `<span class="stars">${[1, 2, 3, 4, 5].map((k) => `<i data-star="${k}" class="${k <= n ? "on" : ""}">★</i>`).join("")}</span>`; }

function renderRows() {
  const tR0 = performance.now();
  const tb = $("#tracks tbody");
  tb.innerHTML = lib.rows.map((t) => `<tr data-id="${t.id}" class="${lib.sel.has(t.id) ? "sel" : ""}${anaPct.has(t.path) ? " ana" : ""}${t.missing ? " miss" : ""}" style="--p:${anaPct.get(t.path) ?? 0}%"${t.missing ? ` title="Il file non si trova più al percorso salvato: usa Manutenzione libreria per ricollegarlo"` : ""}>
    <td class="num"><button class="pv" data-pv title="Anteprima in cuffia (Maiusc+clic: parte da metà brano). Con l'anteprima attiva, clic o trascinamento sulla riga per spostarsi nel brano">▶</button></td>
    <td class="cv"><span class="cover" data-art="${esc(t.path)}"></span></td>
    <td data-noi18n title="${esc(t.title)}">${t.missing ? "⚠ " : ""}${esc(t.title)}</td><td data-noi18n>${esc(t.artist)}</td>
    <td class="${t.analyzed && !anaPct.has(t.path) ? "" : "na"}" title="${t.analyzed ? "Analizzato" : "Non ancora analizzato: viene analizzato quando lo metti in una playlist"}">${anaPct.has(t.path) ? anaPct.get(t.path) + "%" : t.bpm ? Math.round(t.bpm) : ""}</td>
    <td class="kc"${t.key ? ` style="color:${camelotColor(t.key)}"` : ""}>${esc(t.key)}</td><td>${esc(t.genre)}</td>
    <td>${fmt(t.duration)}</td>
    <td class="ld">${[0, 1, 2, 3].map((d) => `<button data-d="${d}">${d + 1}</button>`).join("")}</td>
    <td class="rt">${stars(t.rating)}</td></tr>`).join("");
  markPreview();
  $$(".cover[data-art]", tb).forEach((el) => coverObs.observe(el));
  perf.lib = performance.now() - tR0; perf.libRows = lib.rows.length;
}
// copertine scaricate dal web: si rinfrescano righe, deck e scheda info del brano
T.event.listen("cover-done", (e) => {
  const path = e.payload;
  for (const k of [...artCache.keys()]) if (k.endsWith("|" + path)) artCache.delete(k);
  $$(".cover[data-art]").forEach((el) => { if (el.dataset.art === path) { el.style.backgroundImage = ""; getArt(path, 64).then((u) => { if (u) el.style.backgroundImage = `url(${u})`; }); } });
  decks.forEach((d, i) => { if (d.artPath === path) setDeckArt(i, path); });
  if ($("#libInfo")?.dataset.path === path) showTrackInfo();
});
/* scelta a mano della copertina: candidate di iTunes e Deezer per il brano, un clic per usarne una */
async function coverPicker(id) {
  const t = trackById(id); if (!t) return;
  const dlg = document.createElement("dialog"); dlg.id = "covDlg";
  dlg.innerHTML = `<h2>COPERTINA</h2><div class="cvsub" data-noi18n>${esc(t.artist || "")} — ${esc(t.title || "")}</div><div class="cvgrid"><div class="cvmsg">Cerco le copertine…</div></div><div class="cvfoot"><button data-k="x">Chiudi</button></div>`;
  document.body.appendChild(dlg);
  dlg.querySelector('[data-k="x"]').onclick = () => { dlg.close(); dlg.remove(); };
  dlg.addEventListener("cancel", () => dlg.remove());
  dlg.showModal();
  const grid = dlg.querySelector(".cvgrid");
  let list = [];
  try { list = await inv("cover_candidates", { id }); } catch (e) { list = []; }
  if (!dlg.isConnected) return;
  if (!list.length) { grid.innerHTML = `<div class="cvmsg">Nessuna copertina trovata online per questo brano.</div>`; return; }
  grid.innerHTML = list.map((c, k) => `<button class="cvitem" data-k="${k}" title="${esc(c.label)}"><img src="${c.thumb}" alt=""><span data-noi18n>${esc(c.label)}</span></button>`).join("");
  grid.onclick = async (e) => {
    const b = e.target.closest(".cvitem"); if (!b) return;
    grid.classList.add("busy");
    try { await inv("cover_set", { id, url: list[+b.dataset.k].full }); dlg.close(); dlg.remove(); toast2("Copertina aggiornata"); }
    catch (er) { grid.classList.remove("busy"); toast(String(er)); }
  };
}
T.event.listen("cover-progress", (e) => {
  const [done, total, found] = e.payload;
  if (done >= total) toast2(`Copertine: ${found} trovate su ${total} brani`);
});
// copertine delle righe: si caricano solo quando la riga e' visibile
const coverObs = new IntersectionObserver((ents) => ents.forEach((en) => {
  if (!en.isIntersecting) return;
  const el = en.target; coverObs.unobserve(el);
  getArt(el.dataset.art, 64).then((u) => { if (u) el.style.backgroundImage = `url(${u})`; });
}), { root: $(".tablewrap") });

async function refreshPlaylists() {
  lib.pls = await inv("playlists");
  try { lib.smarts = await inv("smart_list"); } catch (e) { lib.smarts = []; }
  $("#plList").innerHTML = lib.pls.map((p) => `<div class="plitem ${lib.playlist === p.id ? "on" : ""}" data-pl="${p.id}"><span>${esc(p.name)}</span><em>${p.count}</em></div>`).join("")
    + lib.smarts.map((s) => `<div class="plitem smitem ${lib.smart === s.id ? "on" : ""}" data-sm="${s.id}" title="Playlist intelligente: si aggiorna da sola · tasto destro: modifica filtri, rinomina, elimina"><span>✦ ${esc(s.name)}</span><em>${s.count}</em></div>`).join("");
}

function setPlaceholder() {
  $("#search").placeholder = lib.smart !== null ? `Cerca in «${lib.smarts.find((p) => p.id === lib.smart)?.name ?? ""}»…` : lib.playlist !== null ? `Cerca in «${lib.pls.find((p) => p.id === lib.playlist)?.name ?? ""}»…` : "Cerca nella cartella: titolo, artista, tag, chiave, BPM…";
}
function selectSmart(id) {
  lib.smart = id; lib.playlist = null; lib.sel.clear(); lib.sort = ""; lib.desc = false;
  $$("#tree .tn.on").forEach((n) => n.classList.remove("on"));
  setPlaceholder();
  window.onLibSel?.();
  refreshPlaylists().then(refreshLib); showInspector();
}
function selectPlaylist(id) {
  lib.smart = null; lib.playlist = id; lib.sel.clear(); lib.sort = ""; lib.desc = false;
  $$("#tree .tn.on").forEach((n) => n.classList.remove("on"));
  setPlaceholder();
  window.onLibSel?.();
  if (id !== null) inv("analyze_playlist", { id });
  refreshPlaylists(); refreshLib(); showInspector();
}
function selectFolder(path) {
  lib.smart = null; lib.playlist = null; lib.folder = path; lib.sel.clear(); lib.sort = ""; lib.desc = false;
  try { localStorage.setItem("spinlab.folder", path); } catch (e) {}
  setPlaceholder();
  window.onLibSel?.();
  $$("#tree .tn").forEach((n) => n.classList.toggle("on", n.dataset.path === path));
  refreshPlaylists(); refreshLib(); showInspector();
}

/* ---- esplora risorse ad albero: unita' e cartelle del computer */
const tree = { roots: [], kids: new Map(), open: new Set() };
async function loadKids(path) { if (!tree.kids.has(path)) tree.kids.set(path, await inv("fs_list", { path })); return tree.kids.get(path); }
function treeHTML(nodes, depth) {
  return nodes.map((n) => {
    const kids = tree.kids.get(n.path), open = tree.open.has(n.path);
    const arrow = kids && kids.length === 0 ? "" : open ? "▼" : "▶";
    return `<div class="tn ${lib.playlist === null && lib.folder === n.path ? "on" : ""}" data-path="${esc(n.path)}" style="padding-left:${4 + depth * 14}px"><span class="ar">${arrow}</span><span class="ic">${depth === 0 && /^Unit/.test(n.name) ? "💽" : "📁"}</span><span class="nm" title="${esc(n.path)}">${esc(n.name)}</span></div>` +
      (open && kids ? treeHTML(kids, depth + 1) : "");
  }).join("");
}
function renderTree() { $("#tree").innerHTML = treeHTML(tree.roots, 0); }
async function toggleNode(path, force) {
  if (tree.open.has(path) && !force) tree.open.delete(path);
  else { tree.open.add(path); await loadKids(path); }
  renderTree();
}
$("#tree").addEventListener("click", async (e) => {
  const n = e.target.closest(".tn"); if (!n) return;
  const path = n.dataset.path;
  if (e.target.classList.contains("ar")) return toggleNode(path);
  selectFolder(path);
  if (!tree.open.has(path)) await toggleNode(path, true);
  window.onLibPick?.((tree.kids.get(path) || []).length > 0);   // telefono: senza sottocartelle si passa ai brani
});
/* Aggiorna tutto cio' che si vede nella libreria: le cartelle (l'albero tiene una copia dei figli che altrimenti non cambia mai),
   le playlist e l'elenco dei brani, riletto dal disco. Si usa col gesto «tira verso il basso» sul telefono. */
async function refreshAll() {
  tree.kids.clear();
  for (const p of [...tree.open]) { try { await loadKids(p); } catch (e) { tree.open.delete(p); } }
  renderTree();
  await Promise.all([refreshPlaylists(), refreshLib()]);
}
async function initTree() {
  tree.roots = await inv("fs_roots");
  renderTree();
  let last = null; try { last = localStorage.getItem("spinlab.folder"); } catch (e) {}
  if (last) {
    // riapre il percorso fino all'ultima cartella usata
    const root = tree.roots.filter((r) => last.toLowerCase().startsWith(r.path.toLowerCase())).sort((a, b) => b.path.length - a.path.length)[0];
    if (root) {
      const parts = last.slice(root.path.length).split(/[\\/]/).filter(Boolean);
      let cur = root.path; tree.open.add(cur); await loadKids(cur);
      for (const p of parts) { cur = (/[\\/]$/.test(cur) ? cur : cur + "\\") + p; tree.open.add(cur); await loadKids(cur); }
      renderTree(); selectFolder(last);
    }
  }
}

$("#search").addEventListener("input", () => { clearTimeout(searchTimer); searchTimer = setTimeout(refreshLib, 120); });
$("#side").addEventListener("click", (e) => {
  const it = e.target.closest(".plitem");
  if (it?.dataset.sm) { selectSmart(+it.dataset.sm); window.onLibPick?.(false); }
  else if (it) { selectPlaylist(+it.dataset.pl); window.onLibPick?.(false); }
});
$("#side").addEventListener("contextmenu", (e) => {
  const it = e.target.closest(".plitem"); if (!it) return;
  if (it.dataset.sm) {
    e.preventDefault(); const sid = +it.dataset.sm, sm = lib.smarts.find((s) => s.id === sid); if (!sm) return;
    menu(e, [["Modifica i filtri…", () => smartEdit(sm)],
      ["Rinomina…", async () => { const n = (await askText("Rinomina playlist intelligente", sm.name, { ok: "Rinomina" }))?.trim(); if (n) { await inv("smart_save", { id: sid, name: n, filter: sm.filter }); refreshPlaylists(); } }],
      ["Duplica", async () => { await inv("smart_save", { id: null, name: sm.name + " (copia)", filter: sm.filter }); refreshPlaylists(); }],
      ["Elimina playlist intelligente", async () => { if (await askConfirm("Eliminare la playlist intelligente?", "Si cancellano solo i filtri: i brani restano nella libreria.", { ok: "Elimina", danger: true })) { await inv("smart_delete", { id: sid }); if (lib.smart === sid) { lib.smart = null; lib.rows = []; renderRows(); $("#resCount").textContent = "0 brani"; } refreshPlaylists(); } }]]);
    return;
  }
  e.preventDefault(); const id = +it.dataset.pl;
  menu(e, [["Analizza tutti i brani", () => inv("analyze_playlist", { id })], ["Crea stem di tutta la playlist", () => inv("stems_queue_playlist", { id })], ["Rinomina…", async () => { const n = (await askText("Rinomina playlist", lib.pls.find((p) => p.id === id).name, { ok: "Rinomina" }))?.trim(); if (n) { await inv("playlist_rename", { id, name: n }); refreshPlaylists(); } }],
    ["Elimina playlist", async () => { if (await askConfirm("Eliminare la playlist?", "I file restano sul disco.", { ok: "Elimina", danger: true })) { await inv("playlist_delete", { id }); if (lib.playlist === id) { selectPlaylist(null); if (lib.folder) selectFolder(lib.folder); } else refreshPlaylists(); } }]]);
});
/* playlist intelligenti: finestra dei filtri con anteprima del numero di brani */
const SM_EMPTY = { text: "", genre: "", tags: "", bpm_min: 0, bpm_max: 0, keys: "", key_compat: false, rating_min: 0, added_days: 0, year_min: 0, year_max: 0 };
function smartEdit(sm) {
  const f = { ...SM_EMPTY, ...(sm?.filter || {}) };
  const dlg = document.createElement("dialog"); dlg.id = "smDlg";
  const num = (v) => (v ? v : "");
  dlg.innerHTML = `<h2>${sm ? "MODIFICA PLAYLIST INTELLIGENTE" : "NUOVA PLAYLIST INTELLIGENTE"}</h2>
    <label>Nome<input name="name" data-noi18n value="${esc(sm?.name || "")}" placeholder="Es. House 120-126 in chiave"></label>
    <div class="smgrid">
      <label>Parole (titolo, artista, album, commento)<input name="text" data-noi18n value="${esc(f.text)}"></label>
      <label>Genere (anche più d'uno, separati da virgola)<input name="genre" data-noi18n value="${esc(f.genre)}" placeholder="House, Techno"></label>
      <label>BPM da<input name="bpm_min" type="number" min="0" max="300" value="${num(f.bpm_min)}"></label>
      <label>BPM fino a<input name="bpm_max" type="number" min="0" max="300" value="${num(f.bpm_max)}"></label>
      <label>Tonalità (Camelot, es. 8A 9A)<input name="keys" data-noi18n value="${esc(f.keys)}" placeholder="8A 9A"></label>
      <label class="smchk"><input name="key_compat" type="checkbox" ${f.key_compat ? "checked" : ""}><span>anche le tonalità compatibili (±1 e la relativa)</span></label>
      <label>Valutazione minima<select name="rating_min">${[0, 1, 2, 3, 4, 5].map((n) => `<option value="${n}" ${f.rating_min === n ? "selected" : ""}>${n ? "★".repeat(n) + " e più" : "qualsiasi"}</option>`).join("")}</select></label>
      <label>Aggiunti<select name="added_days">${[[0, "sempre"], [7, "ultimi 7 giorni"], [30, "ultimi 30 giorni"], [90, "ultimi 3 mesi"], [365, "ultimo anno"]].map(([n, t]) => `<option value="${n}" ${f.added_days === n ? "selected" : ""}>${t}</option>`).join("")}</select></label>
      <label>Anno da<input name="year_min" type="number" min="0" max="2100" value="${num(f.year_min)}"></label>
      <label>Anno fino a<input name="year_max" type="number" min="0" max="2100" value="${num(f.year_max)}"></label>
      <label>Tag<input name="tags" data-noi18n value="${esc(f.tags)}"></label>
    </div>
    <div class="smcount" id="smCount">…</div>
    <div class="smfoot"><button data-k="no">Annulla</button><button data-k="ok" class="primary">Salva</button></div>`;
  document.body.appendChild(dlg);
  const val = () => {
    const g = (n) => dlg.querySelector(`[name=${n}]`);
    const n = (k) => Math.max(0, +g(k).value || 0);
    return { text: g("text").value.trim(), genre: g("genre").value.trim(), tags: g("tags").value.trim(), bpm_min: n("bpm_min"), bpm_max: n("bpm_max"), keys: g("keys").value.trim(), key_compat: g("key_compat").checked, rating_min: n("rating_min"), added_days: n("added_days"), year_min: n("year_min"), year_max: n("year_max") };
  };
  let tmr = 0;
  const count = () => { clearTimeout(tmr); tmr = setTimeout(async () => { try { const c = await inv("smart_count", { filter: val() }); const el = dlg.querySelector("#smCount"); if (el) el.textContent = `${c} brani rispondono ai filtri`; } catch (e) {} }, 150); };
  dlg.addEventListener("input", count); dlg.addEventListener("change", count); count();
  const close = () => { dlg.close(); dlg.remove(); };
  dlg.querySelector('[data-k="no"]').onclick = close;
  dlg.addEventListener("cancel", (e) => { e.preventDefault(); close(); });
  dlg.addEventListener("keydown", (e) => e.stopPropagation());
  dlg.querySelector('[data-k="ok"]').onclick = async () => {
    const name = dlg.querySelector("[name=name]").value.trim();
    if (!name) { dlg.querySelector("[name=name]").focus(); return; }
    try {
      const id = await inv("smart_save", { id: sm?.id ?? null, name, filter: val() });
      close(); await refreshPlaylists(); selectSmart(id);
    } catch (er) { toast(String(er)); }
  };
  dlg.showModal(); dlg.querySelector("[name=name]").focus();
}
$("#newSmart").onclick = () => smartEdit(null);
$("#newPl").onclick = async () => { const n = await askText("Nuova playlist", "", { placeholder: "Nome della playlist", ok: "Crea" }); if (n?.trim()) { const id = await inv("playlist_create", { name: n.trim() }); await refreshPlaylists(); selectPlaylist(id); } };

/* avanzamento dell'analisi del singolo brano: barra trasparente sulla riga e percentuale nella colonna BPM */
let anaRefresh = 0, libRefreshAt = 0;
// battiti affinati con la rete neurale a brano gia' caricato: la griglia del deck si aggiorna da sola
T.event.listen("grid-refined", (e) => {
  const [deck, , beats, labels, downbeat] = e.payload, d = decks[deck];
  if (!d || d.wave == null) return;
  d.beats = beats; d.labels = labels || []; d.downbeat = downbeat;
  refreshPhrases(deck);
});
T.event.listen("analysis-track", (e) => {
  const [path, pct] = e.payload;
  const row = lib.rows.find((t) => t.path === path);
  if (pct >= 100) anaPct.delete(path); else anaPct.set(path, pct);
  if (row) {
    const tr = $(`#tracks tbody tr[data-id="${row.id}"]`);
    if (tr) {
      tr.classList.toggle("ana", pct < 100); tr.style.setProperty("--p", pct + "%");
      const td = tr.children[4]; if (pct < 100) { td.textContent = pct + "%"; td.className = "na"; }
    }
  }
  decks.forEach((d, i) => { if (d.loading === path && pct < 100) $(`.deck[data-i="${i}"] .title`).textContent = `Analisi in corso… ${pct}%`; });
  // la tabella si ricostruisce da zero (centinaia di righe): durante l'analisi in coda, un'analisi ogni pochi secondi, la lista non va
  // rifatta a ogni brano (scatti nella waveform). Al massimo una volta ogni 30 s; l'ultima volta, a coda finita (analysis-progress).
  if (pct >= 100) {
    clearTimeout(anaRefresh);
    anaRefresh = setTimeout(() => { libRefreshAt = performance.now(); refreshLib(); }, Math.max(250, 30000 - (performance.now() - libRefreshAt)));
  }
});

/* stato dell'analisi in background dei brani delle playlist */
T.event.listen("analysis-progress", (e) => {
  const [done, total] = e.payload;
  $("#scanStatus").textContent = total ? `Analisi brani… ${done}/${total}` : "";
  if (!total) { clearTimeout(anaRefresh); libRefreshAt = performance.now(); refreshLib(); }   // coda finita: aggiorna la lista una volta
});

$$("#tracks th[data-s]").forEach((th) => (th.onclick = () => {
  const s = th.dataset.s; lib.desc = lib.sort === s ? !lib.desc : false; lib.sort = s; refreshLib();
}));

/* ---- anteprima in cuffia: un solo brano alla volta, sull'uscita scelta in Impostazioni audio */
const pv = { path: null, playing: false, pos: 0, dur: 0 };
function markPreview() {
  $$("#tracks tbody tr").forEach((tr) => {
    const t = trackById(+tr.dataset.id), on = !!t && pv.playing && t.path === pv.path;
    tr.classList.toggle("pvon", on);
    tr.style.setProperty("--pp", on && pv.dur ? (pv.pos / pv.dur) * 100 + "%" : "0%");
    const b = $(".pv", tr); if (b) b.textContent = on ? "■" : "▶";
  });
}
async function togglePreview(t, half) {
  if (!t) return;
  if (pv.playing && pv.path === t.path) { await inv("preview_stop"); pv.playing = false; markPreview(); return; }
  pv.path = t.path; pv.playing = true; pv.pos = 0; pv.dur = t.duration; markPreview();
  try { await inv("preview_play", { path: t.path, start: half ? 0.5 : 0 }); }
  catch (e) { pv.playing = false; markPreview(); toast(String(e)); }
}
/* scrub dell'anteprima: clic o trascinamento sulla riga in anteprima porta l'ascolto in quel punto del brano */
let pvSeek = null, pvSeekRaf = 0;
const pvFrac = (e) => { const r = pvSeek.getBoundingClientRect(); return Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)); };
const pvApply = (e) => {
  const f = pvFrac(e); pv.pos = f * pv.dur; markPreview();
  if (!pvSeekRaf) pvSeekRaf = requestAnimationFrame(() => { pvSeekRaf = 0; inv("preview_seek", { frac: pv.pos / (pv.dur || 1) }); });
};
$("#tracks tbody").addEventListener("pointerdown", (e) => {
  const tr = e.target.closest("tr");
  if (!tr || e.button !== 0 || !tr.classList.contains("pvon") || e.target.closest("button,.stars,.chip")) return;
  pvSeek = tr; pvApply(e);
});
document.addEventListener("pointermove", (e) => { if (pvSeek) pvApply(e); });
document.addEventListener("pointerup", () => { pvSeek = null; });

setInterval(async () => {
  if (!pv.playing || pvSeek) return;
  try { const s = await inv("preview_state"); Object.assign(pv, { path: s.path || pv.path, playing: s.playing, pos: s.pos, dur: s.duration || pv.dur }); markPreview(); } catch (e) {}
}, 250);

/* selezione, caricamento, tag */
const trackById = (id) => lib.rows.find((t) => t.id === id);
$("#tracks tbody").addEventListener("click", (e) => {
  const tr = e.target.closest("tr"); if (!tr) return;
  const id = +tr.dataset.id;
  if (e.target.closest("[data-pv]")) { togglePreview(trackById(id), e.shiftKey); return; }
  if (e.target.dataset.chip) { $("#search").value = e.target.dataset.chip; refreshLib(); return; }
  if (e.target.dataset.d !== undefined) { const t = trackById(id); loadTrack(+e.target.dataset.d, t.path); return; }
  if (e.target.dataset.star) { const t = trackById(id); const n = +e.target.dataset.star === t.rating ? 0 : +e.target.dataset.star; inv("lib_update_tags", { id, update: { rating: n } }).then(refreshLib); return; }
  if (e.ctrlKey) lib.sel.has(id) ? lib.sel.delete(id) : lib.sel.add(id);
  else if (e.shiftKey && lib.last != null) {
    const ids = lib.rows.map((t) => t.id), a = ids.indexOf(lib.last), b = ids.indexOf(id);
    lib.sel = new Set(ids.slice(Math.min(a, b), Math.max(a, b) + 1));
  } else lib.sel = new Set([id]);
  lib.last = id; $$("#tracks tbody tr").forEach((r) => r.classList.toggle("sel", lib.sel.has(+r.dataset.id))); showInspector();
});
$("#tracks tbody").addEventListener("dblclick", (e) => {
  const tr = e.target.closest("tr"); if (!tr || e.target.closest(".ld,.stars,.chip,.pv")) return;
  const t = trackById(+tr.dataset.id); const free = [...Array(activeDecks).keys()].find((k) => !decks[k].snap?.loaded && !decks[k].snap?.playing) ?? 0;
  loadTrack(free, t.path);
});
$("#tracks tbody").addEventListener("contextmenu", async (e) => {
  const tr = e.target.closest("tr"); if (!tr) return; e.preventDefault();
  const id = +tr.dataset.id; if (!lib.sel.has(id)) { lib.sel = new Set([id]); renderRows(); showInspector(); }
  const ids = [...lib.sel];
  const items = [...Array(activeDecks).keys()].map((d) => [`Carica sul deck ${d + 1}`, () => loadTrack(d, trackById(id).path)]);
  items.push("-");
  lib.pls.forEach((p) => items.push([`Aggiungi a «${p.name}»`, async () => { await inv("playlist_add", { id: p.id, tracks: ids }); refreshPlaylists(); }]));
  items.push(["Nuova playlist con selezione…", async () => { const n = await askText("Nuova playlist con la selezione", "", { placeholder: "Nome della playlist", ok: "Crea" }); if (n?.trim()) { const pid = await inv("playlist_create", { name: n.trim() }); await inv("playlist_add", { id: pid, tracks: ids }); refreshPlaylists(); } }]);
  items.push("-");
  // riquadro TAG & INFO a destra della libreria: titolo, artista, album, genere, tag, valutazione e commento del brano
  items.push(["Modifica tag e informazioni…", () => { showInspector(); $("#inspector").hidden = false; $("#insp [name=title]")?.focus(); }]);
  if (ids.some((k) => trackById(k)?.missing)) items.push(["Ricollega i file mancanti…", () => maintOpen("miss")]);
  items.push(["Analizza (bpm, chiave, beatgrid)", () => inv("analyze_tracks", { ids })]);
  // una sola copertina: la cerca anche se il brano ne ha gia' una; piu' brani: solo quelli che ne sono privi
  items.push([ids.length > 1 ? "Cerca le copertine online (solo i brani senza)" : "Cerca la copertina online", () => {
    inv("cover_fetch", { ids, onlyMissing: ids.length > 1 }).then(() => toast2(ids.length > 1 ? "Ricerca delle copertine avviata…" : "Cerco la copertina…")).catch((er) => toast(String(er)));
  }]);
  if (ids.length === 1) items.push(["Scegli tra altre copertine…", () => coverPicker(ids[0])]);
  items.push(["Rimuovi la copertina scaricata", async () => {
    const n = await inv("cover_remove", { ids });
    toast2(n ? `Copertine scaricate rimosse: ${n}` : "Nessuna copertina scaricata da rimuovere");
  }]);
  items.push(["Crea stem (salvati nella cartella «stems»)", () => inv("stems_queue", { ids, front: false })]);
  // l'eliminazione compare solo se almeno un brano selezionato ha gli stem pronti
  const have = await inv("stems_have", { paths: ids.map((k) => trackById(k)?.path).filter(Boolean) }).catch(() => []);
  if (have.some(Boolean)) items.push(["Elimina gli stem preparati", () => inv("stems_delete", { ids })]);
  // dentro una playlist la rimozione sta in cima, sempre raggiungibile anche con molte playlist nel menu
  if (lib.playlist !== null) items.unshift(["Rimuovi dalla playlist", () => removeFromPlaylist(ids)], "-");
  menu(e, items);
});

async function removeFromPlaylist(ids) {
  if (lib.playlist === null || !ids.length) return;
  await inv("playlist_remove", { id: lib.playlist, tracks: ids }); lib.sel.clear(); refreshPlaylists(); refreshLib(); showInspector();
}
document.addEventListener("keydown", (e) => {
  if (e.key !== "Delete" || e.target.matches("input,textarea,select")) return;
  removeFromPlaylist([...lib.sel]);
});

/* manutenzione della libreria: file mancanti (ricollega da una cartella) e doppioni (unisci). I file sul disco non si cancellano mai. */
function maintOpen(tab = "miss") {
  if (document.getElementById("mtDlg")) return;
  const dlg = document.createElement("dialog"); dlg.id = "mtDlg";
  dlg.innerHTML = `<h2>MANUTENZIONE LIBRERIA</h2>
    <div class="mttabs"><button data-t="miss">FILE MANCANTI</button><button data-t="dup">DOPPIONI</button></div>
    <div class="mtnote">Riguarda i brani della libreria (quelli nelle playlist e nelle cartelle aperte). I file sul disco non vengono mai cancellati.</div>
    <div id="mtBody" class="mtbody"></div>
    <div class="mtfoot"><button data-k="x">Chiudi</button></div>`;
  document.body.appendChild(dlg);
  const body = dlg.querySelector("#mtBody");
  const close = () => { dlg.close(); dlg.remove(); refreshPlaylists(); refreshLib(); };
  dlg.querySelector('[data-k="x"]').onclick = close;
  dlg.addEventListener("cancel", (e) => { e.preventDefault(); close(); });
  dlg.addEventListener("keydown", (e) => e.stopPropagation());
  const setTab = (t) => { $$(".mttabs button", dlg).forEach((b) => b.classList.toggle("on", b.dataset.t === t)); (t === "dup" ? maintDup : maintMissing)(body); };
  $$(".mttabs button", dlg).forEach((b) => (b.onclick = () => setTab(b.dataset.t)));
  dlg.showModal(); setTab(tab);
}
async function maintMissing(body) {
  body.innerHTML = `<div class="mtmsg">Controllo i file…</div>`;
  let list = []; try { list = await inv("lib_missing"); } catch (e) { list = []; }
  if (!body.isConnected) return;
  if (!list.length) { body.innerHTML = `<div class="mtmsg">Tutti i file della libreria sono al loro posto ✓</div>`; return; }
  const sel = new Set(list.map((t) => t.id));
  body.innerHTML = `<div class="mtmsg">${list.length} brani non si trovano più al percorso salvato (file spostati o rinominati, disco scollegato).</div>
    <div class="mtlist">${list.map((t) => `<label class="mtrow"><input type="checkbox" data-id="${t.id}" checked><span class="mtt" data-noi18n>${esc(t.artist ? t.artist + " — " : "")}${esc(t.title)}</span><span class="mtp" data-noi18n title="${esc(t.path)}">${esc(t.path)}</span></label>`).join("")}</div>
    <div class="mtact"><button data-a="relink" class="primary">Ricollega da una cartella…</button><button data-a="forget">Togli dalla libreria</button></div><div id="mtOut"></div>`;
  body.onchange = (e) => { const c = e.target.closest("[data-id]"); if (c) c.checked ? sel.add(+c.dataset.id) : sel.delete(+c.dataset.id); };
  body.onclick = async (e) => {
    const a = e.target.closest("[data-a]")?.dataset.a; if (!a) return;
    const ids = [...sel]; if (!ids.length) { toast("Seleziona almeno un brano"); return; }
    if (a === "forget") {
      if (!(await askConfirm("Togliere dalla libreria?", `${ids.length} brani escono dalla libreria e dalle playlist. I file sul disco non si toccano.`, { ok: "Togli", danger: true }))) return;
      await inv("lib_forget", { ids }); maintMissing(body); return;
    }
    if (a === "relink") {
      const folder = await T.dialog.open({ directory: true, multiple: false, title: "Cartella dove cercare i file" });
      if (!folder) return;
      const out = body.querySelector("#mtOut"); out.innerHTML = `<div class="mtmsg">Cerco nella cartella…</div>`;
      let r; try { r = await inv("lib_relink_scan", { folder, ids }); } catch (er) { out.innerHTML = `<div class="mtmsg">${esc(String(er))}</div>`; return; }
      if (!r.found.length) { out.innerHTML = `<div class="mtmsg">Nessun file trovato in questa cartella (${r.left} brani senza file).</div>`; return; }
      out.innerHTML = `<div class="mtmsg">Trovati ${r.found.length} file su ${ids.length}${r.left ? ` (${r.left} non trovati)` : ""}. Anteprima:</div>
        <div class="mtlist small">${r.found.map((m) => `<div class="mtrow2" data-noi18n><b>${esc(m.title)}</b><span title="${esc(m.new)}">→ ${esc(m.new)}</span></div>`).join("")}</div>
        <div class="mtact"><button data-a="apply" class="primary">Applica ${r.found.length} ricollegamenti</button></div>`;
      out.querySelector('[data-a="apply"]').onclick = async () => {
        const n = await inv("lib_relink_apply", { pairs: r.found.map((m) => [m.id, m.new]) });
        toast2(`Ricollegati ${n} brani`); maintMissing(body);
      };
    }
  };
}
async function maintDup(body) {
  body.innerHTML = `<div class="mtmsg">Cerco i doppioni…</div>`;
  let groups = []; try { groups = await inv("lib_duplicates"); } catch (e) { groups = []; }
  if (!body.isConnected) return;
  if (!groups.length) { body.innerHTML = `<div class="mtmsg">Nessun doppione trovato ✓</div>`; return; }
  // il brano da tenere di default: file presente, gia' analizzato, valutazione piu' alta, file piu' grande
  const best = (g) => [...g].sort((a, b) => (a.missing - b.missing) || (b.analyzed - a.analyzed) || (b.rating - a.rating) || (b.size - a.size))[0].id;
  const keep = groups.map(best);
  const mb = (n) => (n ? (n / 1048576).toFixed(1) + " MB" : "—");
  body.innerHTML = `<div class="mtmsg">${groups.length} gruppi di brani doppi (stesso titolo e artista, durata simile). Scegli quale tenere: gli altri escono dalla libreria e le loro playlist passano al brano tenuto.</div>
    <div class="mtlist">${groups.map((g, gi) => `<div class="mtgrp">${g.map((t) => `<label class="mtrow ${t.missing ? "miss" : ""}"><input type="radio" name="g${gi}" data-g="${gi}" data-id="${t.id}" ${keep[gi] === t.id ? "checked" : ""}><span class="mtt" data-noi18n>${esc(t.artist ? t.artist + " — " : "")}${esc(t.title)}${t.album ? " · " + esc(t.album) : ""}</span><span class="mti" data-noi18n>${fmt(t.duration)} · ${mb(t.size)} · ${t.playlists} pl${t.analyzed ? " · ✓" : ""}${t.missing ? " · ⚠ file mancante" : ""}</span><span class="mtp" data-noi18n title="${esc(t.path)}">${esc(t.path)}</span></label>`).join("")}</div>`).join("")}</div>
    <div class="mtact"><button data-a="merge" class="primary">Unisci i doppioni</button></div>`;
  body.onchange = (e) => { const r = e.target.closest("[data-g]"); if (r) keep[+r.dataset.g] = +r.dataset.id; };
  body.onclick = async (e) => {
    if (!e.target.closest('[data-a="merge"]')) return;
    const n = groups.reduce((s, g) => s + g.length - 1, 0);
    if (!(await askConfirm("Unire i doppioni?", `${n} voci escono dalla libreria; le loro playlist passano al brano tenuto in ogni gruppo. I file sul disco non si toccano.`, { ok: "Unisci", danger: true }))) return;
    let tot = 0;
    for (let gi = 0; gi < groups.length; gi++) tot += await inv("lib_merge", { keep: keep[gi], remove: groups[gi].map((t) => t.id).filter((id) => id !== keep[gi]) });
    toast2(`Doppioni uniti: ${tot} voci tolte`); maintDup(body);
  };
}
$("#maintBtn").onclick = () => maintOpen("miss");

// Ctrl+A (Cmd+A su Mac) seleziona tutti i brani visibili nella libreria
document.addEventListener("keydown", (e) => {
  if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== "a" || e.target.matches("input,textarea,select,[contenteditable]") || document.querySelector("dialog[open]")) return;
  e.preventDefault();
  const hidden = new Set($$("#tracks tbody tr.hm-hide").map((r) => +r.dataset.id));
  lib.sel = new Set(lib.rows.map((t) => t.id).filter((id) => !hidden.has(id)));
  if (lib.last == null || !lib.sel.has(lib.last)) lib.last = [...lib.sel][0] ?? null;
  $$("#tracks tbody tr").forEach((r) => r.classList.toggle("sel", lib.sel.has(+r.dataset.id))); showInspector();
});
// niente menu del browser (Indietro, Aggiorna, Stampa, Esamina...) fuori dai campi di testo
document.addEventListener("contextmenu", (e) => { if (!e.target.closest("input,textarea,[contenteditable]")) e.preventDefault(); });

/* riquadro del brano selezionato (vista LIBRARY, sotto le sezioni del pannello di destra) */
function showTrackInfo() {
  const box = $("#libInfo"); if (!box) return;
  const t = lib.sel.size === 1 ? trackById([...lib.sel][0]) : null;
  if (!t) { box.innerHTML = `<div class="li-empty">${lib.sel.size > 1 ? `${lib.sel.size} brani selezionati` : "Seleziona un brano nella libreria"}</div>`; box.dataset.path = ""; return; }
  const row = (k, v) => (v || v === 0 ? `<dt>${k}</dt><dd>${v}</dd>` : "");
  const file = (t.path || "").split(/[\\/]/).pop(), ext = (file.match(/\.([^.]+)$/) || [])[1];
  box.dataset.path = t.path;
  box.innerHTML = `<div class="li-head"><span class="li-cov"></span><div class="li-tt" data-noi18n><b>${esc(t.title || file)}</b><span>${esc(t.artist || "")}</span></div></div>
    <dl>${row("BPM", t.bpm ? (+t.bpm).toFixed(1) : "")}${row("Tonalità", t.key ? `<span style="color:${camelotColor(t.key)}">${esc(t.key)}</span>` : "")}${row("Durata", t.duration ? fmt(t.duration) : "")}
    ${row("Album", esc(t.album || ""))}${row("Genere", esc(t.genre || ""))}${row("Tag", esc(t.tags || ""))}${row("Valutazione", t.rating ? stars(t.rating) : "")}
    ${row("Analisi", t.analyzed ? "fatta" : "non ancora")}${row("Formato", ext ? esc(ext.toUpperCase()) : "")}${row("Commento", esc(t.comment || ""))}</dl>
    <div class="li-path" data-noi18n title="${esc(t.path)}">${esc(t.path)}</div>`;
  getArt(t.path, 160).then((a) => { if (a && box.dataset.path === t.path) { const c = $(".li-cov", box); if (c) c.style.backgroundImage = `url(${a})`; } });
}
function showInspector() {
  showTrackInfo();
  const form = $("#insp"), ts = [...lib.sel].map(trackById).filter(Boolean), n = ts.length, multi = n > 1;
  form.hidden = !n; form.classList.toggle("multi", multi);
  // con piu' brani: titolo e artista non si toccano, si modificano solo i campi comuni (album, genere, tag, valutazione, commento)
  $("#insp-empty").hidden = n === 1;
  $("#insp-empty").textContent = multi ? `${n} brani selezionati: si modificano solo i campi comuni, titolo e artista restano com'e'` : "Seleziona un brano";
  if (!n) return;
  form.dataset.ids = ts.map((t) => t.id).join(",");
  ["title", "artist", "album", "genre", "tags", "comment"].forEach((k) => {
    const el = form.elements[k]; if (el.dataset.ph === undefined) el.dataset.ph = el.placeholder || "";
    const same = ts.every((t) => (t[k] || "") === (ts[0][k] || ""));
    el.value = same ? ts[0][k] || "" : "";
    el.placeholder = multi && !same ? "— valori diversi —" : el.dataset.ph;
  });
  $("#stars").innerHTML = stars(ts.every((t) => t.rating === ts[0].rating) ? ts[0].rating : 0);
}
const inspIds = () => ($("#insp").dataset.ids || "").split(",").filter(Boolean).map(Number);
$("#insp").addEventListener("change", async (e) => {
  const ids = inspIds(), k = e.target.name; if (!k || !ids.length) return;
  if (ids.length > 1 && (k === "title" || k === "artist")) return;
  await Promise.all(ids.map((id) => inv("lib_update_tags", { id, update: { [k]: e.target.value } })));
  refreshLib();
});
$("#brUp").onclick = () => libMove(-1);
$("#brDown").onclick = () => libMove(1);
// frecce su/giu' sfogliano la libreria; Invio carica il brano selezionato sul deck in uso
document.addEventListener("keydown", (e) => {
  if (e.ctrlKey || e.altKey || e.metaKey || e.target.matches("input,textarea,select") || $("#audioDlg").open || $("#recDlg").open) return;
  if (e.key === "ArrowDown") { e.preventDefault(); libMove(1); }
  else if (e.key === "ArrowUp") { e.preventDefault(); libMove(-1); }
  else if (e.key === "Enter") {
    const sel = lib.rows.find((t) => lib.sel.has(t.id));
    if (sel && focusDeck < activeDecks) { e.preventDefault(); loadTrack(focusDeck, sel.path); }
  }
});
$("#inspBtn").onclick = () => { $("#inspector").hidden = !$("#inspector").hidden; };
$("#inspClose").onclick = () => ($("#inspector").hidden = true);
$("#stars").addEventListener("click", async (e) => {
  if (!e.target.dataset.star) return; const ids = inspIds(), t = trackById(ids[0]); if (!t) return;
  const same = ids.every((id) => trackById(id)?.rating === t.rating);
  const n = same && +e.target.dataset.star === t.rating ? 0 : +e.target.dataset.star;
  await Promise.all(ids.map((id) => inv("lib_update_tags", { id, update: { rating: n } }))); await refreshLib(); showInspector();
});

/* menu contestuale */
function menu(e, items) {
  const m = $("#ctx");
  m.innerHTML = items.map((it, k) => (it === "-" ? "<hr>" : `<div data-k="${k}">${esc(it[0])}</div>`)).join("");
  m.hidden = false; m.style.left = Math.min(e.clientX, innerWidth - 220) + "px"; m.style.top = Math.max(6, Math.min(e.clientY, innerHeight - m.offsetHeight - 6)) + "px";
  m.onclick = (ev) => { const k = ev.target.dataset.k; if (k !== undefined) items[k][1](); m.hidden = true; };
}
document.addEventListener("pointerdown", (e) => { if (!e.target.closest("#ctx")) $("#ctx").hidden = true; });

/* ---- drag & drop con il puntatore (funziona anche con il drop dei file di sistema attivo) */
let drag = null;
/* niente drag nativo di WebKit (immagini/canvas/testo): il trascinamento e' gestito qui con i pointer event */
document.addEventListener("dragstart", (e) => e.preventDefault());
/* durante il trascinamento WebKit selezionerebbe il testo come una pagina web: bloccato alla fonte */
document.addEventListener("selectstart", (e) => { if (drag?.on) e.preventDefault(); });
$("#tracks tbody").addEventListener("pointerdown", (e) => {
  const tr = e.target.closest("tr"); if (!tr || e.button !== 0 || e.target.closest("button,.stars,.chip")) return;
  if (tr.classList.contains("pvon")) return; // sulla riga in anteprima il trascinamento fa lo scrub, non sposta il brano
  drag = { id: +tr.dataset.id, x: e.clientX, y: e.clientY, on: false };
});
$("#tree").addEventListener("pointerdown", (e) => {
  const n = e.target.closest(".tn"); if (!n || e.button !== 0 || e.target.classList.contains("ar")) return;
  drag = { folder: n.dataset.path, label: n.querySelector(".nm").textContent, x: e.clientX, y: e.clientY, on: false };
});
document.addEventListener("pointermove", (e) => {
  if (!drag) return;
  // tocco dalla cima dell'elenco verso il basso: e' il gesto per aggiornare la lista, non un trascinamento
  if (!drag.on && e.pointerType === "touch" && window.__ptrArm && e.clientY > drag.y) { drag = null; return; }
  if (!drag.on && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 6) {
    drag.on = true;
    getSelection()?.removeAllRanges(); // azzera l'eventuale selezione partita col trascinamento
    const g = $("#ghost"); g.hidden = false;
    if (drag.folder) g.textContent = "📁 " + drag.label;
    else {
      if (!lib.sel.has(drag.id)) { lib.sel = new Set([drag.id]); renderRows(); }
      drag.ids = lib.rows.filter((t) => lib.sel.has(t.id)).map((t) => t.id);
      g.textContent = drag.ids.length > 1 ? `${drag.ids.length} brani` : trackById(drag.id).title;
    }
  }
  if (!drag.on) return;
  const g = $("#ghost"); g.style.left = e.clientX + 12 + "px"; g.style.top = e.clientY + 8 + "px";
  $$(".drop,.dropbefore").forEach((x) => x.classList.remove("drop", "dropbefore"));
  const el = document.elementFromPoint(e.clientX, e.clientY);
  if (!drag.folder) el?.closest(".deck")?.classList.add("drop");
  if (!drag.folder) el?.closest(".pad")?.classList.add("drop");
  if (!drag.folder) el?.closest(".dpad")?.classList.add("drop");
  const pl = el?.closest(".plitem"); pl?.classList.add("drop");
  if (!drag.folder) el?.closest(".amq[data-k]")?.classList.add("dropbefore");
  if (!drag.folder && lib.playlist !== null && !lib.sort) el?.closest("#tracks tbody tr")?.classList.add("dropbefore");
});
document.addEventListener("pointerup", async (e) => {
  if (!drag) return; const d = drag; drag = null;
  $("#ghost").hidden = true; $$(".drop,.dropbefore").forEach((x) => x.classList.remove("drop", "dropbefore"));
  if (!d.on) return;
  const el = document.elementFromPoint(e.clientX, e.clientY);
  const deck = el?.closest(".deck"), pl = el?.closest(".plitem"), row = el?.closest("#tracks tbody tr"), padEl = el?.closest(".pad"), dpEl = el?.closest(".dpad");
  if (d.folder) {
    if (!pl) return;
    $("#scanStatus").textContent = "Ricerca dei brani nella cartella…";
    try { const n = await inv("playlist_add_folder", { id: +pl.dataset.pl, folder: d.folder }); $("#scanStatus").textContent = `Aggiunti ${n} brani: analisi in corso`; } catch (err) { toast(String(err)); }
    refreshPlaylists(); if (lib.playlist === +pl.dataset.pl) refreshLib();
    return;
  }
  const amEl = el?.closest("#pn-automix");
  if (amEl) { const q = el.closest(".amq[data-k]"); amAddTracks(d.ids, q ? +q.dataset.k : null); }
  else if (dpEl) loadDrum(+dpEl.dataset.k, trackById(d.id).path);
  else if (padEl) loadPad(+padEl.dataset.p, trackById(d.id).path);
  else if (deck) loadTrack(+deck.dataset.i, trackById(d.id).path);
  else if (pl) { await inv("playlist_add", { id: +pl.dataset.pl, tracks: d.ids }); refreshPlaylists(); }
  else if (row && lib.playlist !== null && !lib.sort) {
    const to = lib.rows.findIndex((t) => t.id === +row.dataset.id);
    for (const id of d.ids.slice().reverse()) await inv("playlist_move", { id: lib.playlist, track: id, to });
    refreshLib();
  } else if (el?.closest("#browser") && lib.playlist !== null && !row) { /* niente */ }
});

/* drop di file dal sistema operativo sui deck / sulla libreria */
T.event.listen("tauri://drag-drop", async (e) => {
  const { paths, position } = e.payload, dpr = window.devicePixelRatio || 1;
  // la posizione arriva in pixel fisici su Windows (si divide per la densita' dello schermo) e gia' in pixel logici su macOS
  const k = /Mac/i.test(navigator.platform || navigator.userAgent) ? 1 : dpr;
  const el = document.elementFromPoint(position.x / k, position.y / k);
  // batteria e campionatore: il primo file va sul pad su cui cade, gli altri (o tutti, se cadono fra i pad) nei pad vuoti che
  // seguono, nell'ordine in cui si vedono. Un rilascio nel pannello non finisce mai nella playlist.
  const fill = async (els, at, loaded, load) => {
    const start = Math.max(0, els.indexOf(at));
    const slots = [...els.slice(start), ...els.slice(0, start)].filter((p, n) => (n === 0 && at) || !loaded(p));
    if (!slots.length) { toast("Nessun pad libero: trascina il campione su un pad per sostituirlo."); return; }
    for (let n = 0; n < Math.min(paths.length, slots.length); n++) await load(slots[n], paths[n]);
    if (paths.length > slots.length) toast(`Caricati ${slots.length} campioni su ${paths.length}: non ci sono altri pad liberi.`);
  };
  // sequencer: il file cade su una riga e sostituisce il campione di quel pad; con piu' file si riempiono le righe che seguono (sostituendo)
  const sqRow = el?.closest(".sq-row");
  if (paths.length && sqRow) {
    const r0 = +sqRow.dataset.r, rows = $$("#sqGrid .sq-row").length;
    for (let n = 0; n < paths.length && r0 + n < rows; n++) await loadDrum(r0 + n, paths[n]);
    if (r0 + paths.length > rows) toast(`Caricati ${rows - r0} campioni su ${paths.length}: le righe finiscono qui (aggiungine con + RIGA).`);
    return;
  }
  if (paths.length && el?.closest("#seqv")) { toast("Trascina il campione su una riga del sequencer."); return; }
  if (paths.length && el?.closest("#pn-drums")) {
    await fill($$(".dpad"), el.closest(".dpad"), (p) => drumState[+p.dataset.k]?.loaded, (p, f) => loadDrum(+p.dataset.k, f));
    return;
  }
  if (paths.length && el?.closest("#pn-sampler")) {
    await fill($$(".pad"), el.closest(".pad"), (p) => padState[padIdx(+p.dataset.p)]?.loaded, (p, f) => loadPad(+p.dataset.p, f));
    return;
  }
  const deck = el?.closest(".deck");
  if (deck && paths.length) { loadTrack(+deck.dataset.i, paths[0]); return; }
  // sulle playlist: aggiunge file e cartelle (sottocartelle comprese); altrimenti alla playlist aperta
  const plEl = el?.closest(".plitem"), pid = plEl ? +plEl.dataset.pl : lib.playlist;
  if (pid === null || pid === undefined) { toast("Trascina i file su una playlist, oppure aprine una."); return; }
  const ids = await inv("lib_add_files", { paths });
  await inv("playlist_add", { id: pid, tracks: ids });
  refreshPlaylists(); if (lib.playlist === pid) refreshLib();
});

/* ============================================================ CAMPIONATORE */
function buildPads() {
  $("#pads").innerHTML = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => `<div class="pad" data-p="${k}"><span class="lp"></span><span class="pb"></span><div>Pad ${k + 1}<small>vuoto</small></div></div>`).join("");
  $$(".pad").forEach((p) => {
    const k = +p.dataset.p;
    p.addEventListener("pointerdown", async (e) => {
      if (e.button !== 0) return;
      const g = padIdx(k);
      if (e.target.closest(".lp")) { inv("pad_cmd", { pad: g, cmd: "loop", a: padState[g]?.looped ? 0 : 1 }); return; }
      if (!p.classList.contains("loaded")) return loadPad(k);
      // clic: parte; un altro clic lo ferma (in modo sync parte sul prossimo battito)
      inv("pad_cmd", { pad: g, cmd: "trigger", a: 0 });
    });
    p.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      const g = padIdx(k), s = padState[g];
      menu(e, [["Carica un altro suono…", () => loadPad(k)], [s?.looped ? "Loop: spegni (suona una volta)" : "Loop: accendi (ripete)", () => inv("pad_cmd", { pad: g, cmd: "loop", a: s?.looped ? 0 : 1 })], ["Stop", () => inv("pad_cmd", { pad: g, cmd: "stop", a: 0 })], "-",
        [`BPM del campione${s?.bpm ? ` (${s.bpm.toFixed(1)})` : ""}…`, async () => { const v = await askText("BPM del campione", s?.bpm ? s.bpm.toFixed(1) : "0", { text: "0 = nessuno: partirà sul battito ma senza adeguare il tempo." }); if (v !== null) inv("pad_cmd", { pad: g, cmd: "bpm", a: parseFloat(v.replace(",", ".")) || 0 }); }],
        ["BPM ÷2", () => inv("pad_cmd", { pad: g, cmd: "bpm_half", a: 0 })], ["BPM ×2", () => inv("pad_cmd", { pad: g, cmd: "bpm_double", a: 0 })]]);
    });
  });
  $("#padCue").onclick = () => inv("mixer_cmd", { cmd: "pad_pfl", a: window.__padPfl ? 0 : 1 });
  $("#padSync").onclick = () => inv("mixer_cmd", { cmd: "pad_sync", a: $("#padSync").classList.contains("on") ? 0 : 1 });
}
/* ogni deck ha il suo banco di 8 pad (in sync segue il suo brano): la griglia mostra quello del deck selezionato nel pannello */
var PADS_PER_DECK = 8;
const padIdx = (k) => target * PADS_PER_DECK + k;
var padState = [], padSyncOn = false; // var: setTarget puo' chiamare updatePads prima che il codice arrivi qui
async function loadPad(k, path) {
  const f = path || (await pickFile());
  if (!f) return;
  const el = $(`.pad[data-p="${k}"]`); el?.classList.add("busy");
  try { await inv("pad_load", { pad: padIdx(k), path: f }); } catch (e) { toast(String(e)); }
  el?.classList.remove("busy");
}
function updatePads(ps, sync) {
  ps = ps || []; padState = ps; padSyncOn = !!sync;
  $("#padSync").classList.toggle("on", padSyncOn);
  // sul selettore del deck un punto indica i banchi che stanno suonando (anche quando la griglia mostra un altro deck)
  $$("#tgt button").forEach((b) => b.classList.toggle("padsOn", ps.slice(+b.dataset.t * PADS_PER_DECK, (+b.dataset.t + 1) * PADS_PER_DECK).some((s) => s?.playing || s?.armed)));
  $$(".pad").forEach((p, k) => {
    const s = ps[padIdx(k)]; if (!s) return;
    p.classList.toggle("loaded", s.loaded); p.classList.toggle("playing", s.playing); p.classList.toggle("armed", s.armed);
    const label = s.loaded ? `<span class="nm" title="${esc(s.name)}">${esc(s.name)}</span><small>${s.armed ? "in attesa del battito…" : "pad " + (k + 1)}</small>` : `Pad ${k + 1}<small>vuoto — clic o trascina un file</small>`;
    const box = $("div", p); if (box._h !== label) { box._h = label; box.innerHTML = label; }
    $(".pb", p).textContent = s.loaded && s.bpm ? Math.round(s.bpm) + " BPM" : "";
    const lp = $(".lp", p); lp.textContent = s.loaded ? (s.looped ? "∞" : "1×") : ""; lp.title = s.looped ? "Loop: ripete all'infinito finché non lo fermi con un altro clic (clic qui per suonarlo una volta sola)" : "Suona una volta sola (clic qui per metterlo in loop)";
  });
}
/* ============================================================ BATTERIA */
const DKEYS = ["z", "x", "c", "v", "a", "s", "d", "f", "q", "w", "e", "r", "1", "2", "3", "4"]; // pad 0..15, in basso a sinistra il primo (come su un controller)
const ROWC = ["#ff3b4e", "#ffb020", "#35e08a", "#18b6ff"];
// un colore per ogni pad della batteria (le due pagine da 8: la seconda con tinte piu' chiare); lo usano anche i LED del controller
const DRUMC = ["#ff3b30", "#ff9500", "#ffe000", "#2ee86a", "#19d3ff", "#3b6bff", "#b24dff", "#ff3dc8", "#ff6a5c", "#ffc04d", "#d4f53c", "#00d9a5", "#5ee0ff", "#7f9bff", "#d68cff", "#ff7ad9"];
const drumState = []; let prevLearn = null;
function buildDrums() {
  const order = [12, 13, 14, 15, 8, 9, 10, 11, 4, 5, 6, 7, 0, 1, 2, 3];
  $("#drumPads").innerHTML = order.map((k) => `<div class="dpad" data-k="${k}" style="--c:${DRUMC[k]}"><span class="dk">${DKEYS[k].toUpperCase()}</span><span class="dn"></span><div class="dl">vuoto</div></div>`).join("");
  $$(".dpad").forEach((p) => {
    const k = +p.dataset.k; let down = false;
    p.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      selectDrum(k);
      if (!p.classList.contains("loaded")) return loadDrum(k);
      down = true; p.setPointerCapture(e.pointerId); p.classList.add("hit");
      inv("drum_cmd", { pad: k, cmd: "trigger", a: e.shiftKey ? 0.5 : 0.95 });
    });
    const up = () => { if (!down) return; down = false; p.classList.remove("hit"); inv("drum_cmd", { pad: k, cmd: "release", a: 0 }); };
    ["pointerup", "pointercancel"].forEach((ev) => p.addEventListener(ev, up));
    p.addEventListener("contextmenu", (e) => {
      e.preventDefault(); const s = drumState[k]; selectDrum(k);
      const ask = async (txt, cur, cmd, scale = 1) => { const v = await askText(txt, cur); if (v !== null && v.trim() !== "") inv("drum_cmd", { pad: k, cmd, a: (parseFloat(v.replace(",", ".")) || 0) * scale }); };
      menu(e, [["Carica un campione…", () => loadDrum(k)], [s?.reverse ? "◀ Reverse: torna al verso normale" : "◀ Reverse: suona al contrario", () => inv("drum_cmd", { pad: k, cmd: "reverse", a: s?.reverse ? 0 : 1 })],
        ["MIDI learn: poi colpisci un pad del controller", () => inv("drum_cmd", { pad: k, cmd: "learn", a: 1 })], "-",
        [s?.gate ? "Modo: suona per intero (spegni gate)" : "Modo: gate (suona finché tieni premuto)", () => inv("drum_cmd", { pad: k, cmd: "gate", a: s?.gate ? 0 : 1 })],
        [`Aftertouch: ${["spento", "volume", "intonazione", "volume + intonazione"][s?.at_mode ?? 1]} (clic per cambiare)`, () => inv("drum_cmd", { pad: k, cmd: "aftertouch", a: ((s?.at_mode ?? 1) + 1) % 4 })],
        [`Gruppo choke (${s?.group || "nessuno"})…`, () => ask("Gruppo choke 1-8: i pad dello stesso gruppo si zittiscono a vicenda (hi-hat chiuso/aperto). 0 = nessuno", String(s?.group ?? 0), "group")],
        [`Nota MIDI (${s?.note === 255 ? "nessuna" : s?.note})…`, () => ask("Numero della nota MIDI (0-127)", String(s?.note ?? 36), "note")], "-",
        ["Svuota il pad", () => inv("drum_cmd", { pad: k, cmd: "clear", a: 0 })]]);
    });
  });
  $("#drumVol").oninput = (e) => inv("mixer_cmd", { cmd: "drum_vol", a: +e.target.value });
  // striscia del pad scelto: la manopola va da 0 a 1 e si converte nel valore del suono (i tempi su scala logaritmica)
  $$("#drumEdit [data-de]").forEach((el) => {
    const id = el.dataset.de, m = DE[id];
    makeKnob(el, { value: m.to(m.def), def: m.to(m.def), onChange: (v) => {
      const x = m.from(v);
      setText($(`#drumEdit [data-dv="${id}"]`), m.show(x));
      inv("drum_cmd", { pad: drumSel, cmd: id === "release" ? "release_time" : id, a: x });
    } });
  });
  selectDrum(0);
}
/* manopole della striscia: valore iniziale, conversione da e verso la posizione 0..1 della manopola, testo mostrato */
const msTxt = (x) => (x < 1 ? Math.round(x * 1000) + " ms" : x.toFixed(2).replace(".", ",") + " s");
const logK = (lo, hi) => ({ from: (v) => lo * Math.pow(hi / lo, v), to: (x) => Math.log(Math.max(x, lo) / lo) / Math.log(hi / lo) });
const DE = {
  attack: { def: 0.001, ...logK(0.001, 2), show: msTxt },
  // in fondo a sinistra nessun decadimento, poi da 10 ms a 4 s
  decay: { def: 0, from: (v) => (v < 0.02 ? 0 : 0.01 * Math.pow(400, (v - 0.02) / 0.98)), to: (x) => (x <= 0 ? 0 : 0.02 + 0.98 * Math.log(Math.max(x, 0.01) / 0.01) / Math.log(400)), show: (x) => (x <= 0 ? "—" : msTxt(x)) },
  sustain: { def: 1, from: (v) => v, to: (x) => x, show: (x) => Math.round(x * 100) + "%" },
  release: { def: 0.004, ...logK(0.004, 4), show: msTxt },
  gain: { def: 1, from: (v) => v * 1.5, to: (x) => x / 1.5, show: (x) => Math.round(x * 100) + "%" },
  tune: { def: 0, from: (v) => Math.round((v * 24 - 12) * 2) / 2, to: (x) => (x + 12) / 24, show: (x) => (x > 0 ? "+" : "") + String(x).replace(".", ",") + " st" },
};
let drumSel = 0;
/* pad scelto per la striscia: l'ultimo cliccato (anche col tasto destro) o suonato dalla tastiera */
function selectDrum(k) {
  drumSel = k;
  $$(".dpad").forEach((p) => p.classList.toggle("sel", +p.dataset.k === k));
  showDrumEdit();
}
function showDrumEdit() {
  const s = drumState[drumSel];
  const head = `PAD ${DKEYS[drumSel].toUpperCase()} · ${s?.loaded ? esc(s.name) : "vuoto"}`;
  const h = $("#deName"); if (h._h !== head) { h._h = head; h.innerHTML = head; }
  setText($("#deInfo"), s?.reverse ? "◀ al contrario" : s?.gate ? "gate: il rilascio parte quando lasci il pad" : "");
  $("#drumEdit").classList.toggle("off", !s?.loaded);
  if (!s?.adsr) return;
  const vals = { attack: s.adsr[0], decay: s.adsr[1], sustain: s.adsr[2], release: s.adsr[3], gain: s.gain, tune: s.tune };
  $$("#drumEdit [data-de]").forEach((el) => { const id = el.dataset.de; el._set?.(DE[id].to(vals[id])); setText($(`#drumEdit [data-dv="${id}"]`), DE[id].show(vals[id])); });
}
async function loadDrum(k, path) {
  const f = path || (await pickFile());
  if (!f) return;
  try { await inv("drum_load", { pad: k, path: f }); } catch (e) { toast(String(e)); }
}
function updateDrums(s) {
  window.seqTick?.(s);
  window.zmixTick?.(s);
  if (!s.drums) return;
  $$(".dpad").forEach((p) => {
    const k = +p.dataset.k, d = s.drums[k]; drumState[k] = d;
    p.classList.toggle("loaded", d.loaded); p.classList.toggle("playing", d.playing); p.classList.toggle("learn", s.learn === k); p.classList.toggle("rev", !!d.reverse);
    const label = s.learn === k ? "colpisci un pad del controller…" : d.loaded ? esc(d.name) : "vuoto";
    const box = $(".dl", p); if (box._h !== label) { box._h = label; box.innerHTML = label; }
    setText($(".dn", p), d.note === 255 ? "—" : String(d.note));
    p.style.setProperty("--at", d.at.toFixed(2));
  });
  showDrumEdit();
  if (s.learn === null && prevLearn !== null) inv("drum_save");
  prevLearn = s.learn;
  if (s.last_note >= 0 && s.note_seq !== updateDrums.seq) { updateDrums.seq = s.note_seq; $("#midiStat").title = `Ultima nota MIDI ricevuta: ${s.last_note}`; setText($("#midiStat"), midiNames + " · nota " + s.last_note); }
}
let midiNames = "MIDI: —";
async function pollMidi() {
  try { const p = await inv("midi_ports"); midiNames = p.length ? "MIDI: " + p.join(", ") : "nessun controller MIDI"; const m = $("#midiStat"); m.classList.toggle("ok", p.length > 0); if (updateDrums.seq === undefined) m.textContent = midiNames; } catch (e) {}
  setTimeout(pollMidi, 2000);
}
document.addEventListener("keydown", (e) => {
  if (e.repeat || e.ctrlKey || e.altKey || e.metaKey || e.target.matches("input,textarea,select") || !$("#pn-drums").classList.contains("on")) return;
  const k = DKEYS.indexOf(e.key.toLowerCase()); if (k < 0) return;
  e.preventDefault(); $(`.dpad[data-k="${k}"]`)?.classList.add("hit"); selectDrum(k);
  inv("drum_cmd", { pad: k, cmd: "trigger", a: e.shiftKey ? 0.5 : 0.95 });
});
document.addEventListener("keyup", (e) => {
  const k = DKEYS.indexOf(e.key.toLowerCase()); if (k < 0 || !$("#pn-drums").classList.contains("on")) return;
  $(`.dpad[data-k="${k}"]`)?.classList.remove("hit"); inv("drum_cmd", { pad: k, cmd: "release", a: 0 });
});

const PAD_KEYS = ["1", "2", "3", "4", "5", "6", "7", "8"];
document.addEventListener("keydown", (e) => {
  if (e.target.matches("input,textarea,select") || e.repeat || !$("#pn-sampler").classList.contains("on")) return;
  const k = PAD_KEYS.indexOf(e.key); if (k >= 0) inv("pad_cmd", { pad: padIdx(k), cmd: "trigger", a: 0 });
});

/* ======================================================= IMPOSTAZIONI AUDIO */
const BUFFERS = [64, 128, 256, 512, 1024, 2048];
async function openAudioSettings(tab) {
  const dlg = $("#audioDlg"), list = await inv("audio_info", { driver: null });
  fillAudio(list, true);
  showAudioStatus(list.current);
  setSettingsTab(typeof tab === "string" ? tab : "audio");
  dlg.showModal();
}
function setSettingsTab(t) {
  $$(".stabs button").forEach((b) => b.classList.toggle("on", b.dataset.sp === t));
  $$(".spane").forEach((p) => (p.hidden = p.id !== "sp-" + t));
  $("#aApply").hidden = t !== "audio";
  if (t === "stem") refreshStemPane();
  if (t === "video" && window.VideoPerf) VideoPerf.mount($("#vpMount"));
  if (t === "midi") refreshMidiPane();
  if (t === "ui") $("#uiMode").value = uiChoice();
}
$("#uiMode").onchange = () => setUiMode($("#uiMode").value);
if (!UI_ANDROID) $("#uiBtn").hidden = $("#uiModeBox").hidden = true; // le viste per telefono esistono solo su Android (la scheda resta per il tema dei colori)
// pulsante MODO nella barra: cambio dell'interfaccia senza passare dalle impostazioni (come nei prototipi di Claude Design).
// Sul telefono elenca solo i modelli dell'orientamento attuale; l'altro gruppo si raggiunge ruotando il telefono
const UI_CHOICES = [["auto", "Automatica", "verticale A, orizzontale B"], ["stack", "A · Stack verticale", "una mano"], ["proto", "B · Cockpit orizzontale", "due pollici"],
  ["cockpit", "B · Cockpit compatto", "senza piatti"], ["focus", "C · Focus + Platter", "esecuzione dal vivo"], ["spaces", "D · Mappa degli spazi", "amministrazione"], ["desktop", "Desktop", "tutto insieme"]];
$("#vwBtn").onclick = () => { vwOn = !vwOn; uiPut("spinlab.vwave", vwOn ? "1" : "0"); fitUI(); };
$("#uiBtn").onclick = (e) => {
  const cur = uiChoice(), v = uiOrient() === "v", phone = uiPhone();
  const list = phone ? UI_CHOICES.filter(([m]) => m === "auto" || (v ? UI_MOBILE : UI_LAND).includes(m)) : UI_CHOICES;
  const items = list.map(([m, t, sub]) => [`${m === cur ? "✓ " : ""}${t} — ${sub}`, () => setUiMode(m)]);
  if (phone) items.push("-", [v ? "Ruota il telefono per B e desktop" : "Ruota il telefono per A, C e D", () => {}]);
  menu(e, items);
};
$$(".stabs button").forEach((b) => (b.onclick = () => setSettingsTab(b.dataset.sp)));

/* scheda STEM: modalita' (automatica / tempo reale / solo preparati) e misura della velocita' del PC */
function showStemCfg(c) {
  $("#stMode").value = c.mode;
  const sp = c.speed > 0 ? `${c.speed.toFixed(1)}×` : "non ancora misurata";
  const how = c.realtime ? `<b>Tempo reale attivo</b>: gli stem si separano mentre il brano suona.` : `<span class="warn"><b>Solo stem preparati</b></span>: su questo PC il tempo reale non regge, prepara gli stem prima (clic destro sul brano → Crea stem). I brani già preparati si caricano subito.`;
  $("#stInfo").innerHTML = `Velocità di separazione: <b>${sp}</b> (secondi di musica al secondo; per il tempo reale servono almeno ${c.min_speed.toFixed(1)}×, perché due deck separano insieme).<br>${how}`;
}
async function refreshStemPane() { try { showStemCfg(await inv("stems_cfg")); } catch (e) {} }
$("#stMode").onchange = async () => showStemCfg(await inv("stems_cfg_set", { mode: $("#stMode").value }));
$("#stBench").onclick = async () => {
  const b = $("#stBench"); b.disabled = true; b.textContent = "Misuro…";
  try { showStemCfg(await inv("stems_bench_cmd")); } catch (e) { toast("Misura non riuscita: " + e); }
  b.disabled = false; b.textContent = "Misura la velocità di questo PC";
};
// riempie driver, dispositivi, frequenze e buffer; `own`: usa le impostazioni in uso, altrimenti quelle di un altro driver appena scelto
function fillAudio(list, own) {
  const cur = list.current;
  $("#aDrv").innerHTML = list.hosts.map((h) => `<option value="${h.toLowerCase()}" ${h === list.driver ? "selected" : ""}>${h === "WASAPI" ? "Windows (WASAPI)" : h === "ASIO" ? "ASIO (driver della scheda)" : h}</option>`).join("");
  const dev = own ? cur.device || list.default_device : list.default_device;
  $("#aDev").innerHTML = list.devices.map((n) => `<option value="${esc(n)}" ${n === dev ? "selected" : ""}>${n === "default" ? "Predefinita del sistema" : esc(n)}</option>`).join("");
  $("#aRate").innerHTML = `<option value="0">Automatica (${cur.sample_rate} Hz)</option>` + list.rates.map((r) => `<option value="${r}" ${own && r === cur.sample_rate && savedAudio.sample_rate ? "selected" : ""}>${r} Hz</option>`).join("");
  $("#pDev").innerHTML = `<option value="">Predefinita di Windows</option><option value="@main" ${list.preview_device === "@main" ? "selected" : ""}>Stesso dispositivo dell'uscita principale · canali 3-4 (cuffie del controller)</option>` + (list.preview_devices || list.devices).map((n) => `<option ${n === list.preview_device ? "selected" : ""}>${esc(n)}</option>`).join("");
  $("#aBuf").innerHTML = `<option value="0">Automatico</option>` + BUFFERS.map((b) => `<option value="${b}" ${own && b === cur.buffer ? "selected" : ""}>${b} frame (${(b / cur.sample_rate * 1000).toFixed(1)} ms)</option>`).join("");
}
$("#aDrv").onchange = async () => { const l = await inv("audio_info", { driver: $("#aDrv").value }); fillAudio(l, false); };
let savedAudio = {};
function showAudioStatus(i, msg) {
  $("#aStatus").innerHTML = `Uscita attiva: <b>${esc(i.driver || "")} · ${esc(i.device)}</b> a <b>${i.sample_rate} Hz</b>, buffer ${i.buffer || "auto"}${i.actual_buffer ? ` (${i.actual_buffer} frame reali)` : ""}, latenza stimata <b>${i.latency_ms.toFixed(1)} ms</b>. Blocchi audio elaborati: ${i.rendered}${i.missed ? ` (saltati ${i.missed})` : ""}.` + (i.note ? `<br>${esc(i.note)}` : "") + (msg ? `<br>${esc(msg)}` : "") + (i.error ? `<br><span class="warn">${esc(i.error)}</span>` : "");
}
{
  const r = $("#aVis"), v = $("#aVisVal");
  r.value = Math.round(visOffset * 1000); v.textContent = `${r.value} ms`;
  r.oninput = () => {
    visOffset = r.value / 1000; v.textContent = `${r.value} ms`;
    try { localStorage.setItem("spinlab.vis_offset_ms", r.value); } catch (e) {}
  };
}
$("#audioBtn").onclick = openAudioSettings;
// guida: il manuale (guida.html, generato da docs/MANUALE.md) in una finestra; i link «data-help» aprono la sezione giusta
function openHelp(section) {
  const f = $("#helpFrame"), url = (I18N.lang === "en" ? "guida.en.html" : "guida.html") + (section ? "#" + section : "");
  // la guida va ricaricata se e' quella dell'altra lingua (cambio di lingua con la guida gia' aperta una volta)
  if (!(f.getAttribute("src") || "").startsWith(url.split("#")[0])) f.src = url; else if (section) f.contentWindow.location.hash = section;
  if (!$("#helpDlg").open) $("#helpDlg").showModal();
}
$("#helpBtn").onclick = () => openHelp();
$("#helpClose").onclick = () => $("#helpDlg").close();
// informazioni e crediti (con il logo e la dicitura di Steinberg per ASIO)
const openAbout = async () => { try { $("#aboutVer").textContent = await T.app.getVersion(); } catch (e) { /* resta la versione scritta nella pagina */ } $("#aboutDlg").showModal(); };
$("#aboutBtn").onclick = openAbout; $("#aboutBtn2").onclick = openAbout;

// link esterni (donazioni, sito, crediti): nel browser di sistema, non dentro il programma
document.addEventListener("click", (e) => {
  const a = e.target.closest?.("a[data-ext]");
  if (!a) return;
  e.preventDefault();
  const open = T.opener?.openUrl;
  if (open) open(a.href).catch((err) => toast("Impossibile aprire il link: " + err)); else window.open(a.href, "_blank");
});
$("#aboutClose").onclick = () => $("#aboutDlg").close();
document.addEventListener("click", (e) => { const a = e.target.closest?.("[data-help]"); if (a) { e.preventDefault(); openHelp(a.dataset.help); } });
$("#helpDlg").addEventListener("click", (e) => { if (e.target === $("#helpDlg")) $("#helpDlg").close(); });
$("#aClose").onclick = () => $("#audioDlg").close();
$("#aApply").onclick = async () => {
  const btn = $("#aApply"); btn.disabled = true; btn.textContent = "Applico…";
  const settings = { driver: $("#aDrv").value || null, device: $("#aDev").value || null, sample_rate: +$("#aRate").value || null, buffer: +$("#aBuf").value || null, preview_device: $("#pDev").value || null };
  try {
    const info = await inv("audio_set", { settings });
    const l = await inv("audio_info", { driver: null });
    savedAudio = settings; audioLatency = l.current.latency_ms / 1000;
    fillAudio(l, true); // mostra cio' che e' davvero attivo (se l'ASIO non e' partito si e' tornati a WASAPI)
    const wrong = settings.device && !info.error && l.current.device !== settings.device ? `Attenzione: hai scelto «${settings.device}» ma l'uscita attiva è «${l.current.device}».` : "";
    showAudioStatus(l.current, info.error ? "" : wrong || "Impostazioni applicate e salvate.");
    if (info.error) toast(info.error);
  } catch (e) { $("#aStatus").innerHTML = `<span class="warn">Errore: ${esc(e)}</span>`; }
  btn.disabled = false; btn.textContent = "Applica";
};
async function refreshLatency() { try { const c = await inv("audio_current"); audioLatency = c.latency_ms / 1000; } catch (e) {} }

/* ============================================================ LIBRERIA: COLONNE REGOLABILI
   Due maniglie sui bordi dell'elenco dei brani: trascinandole si allarga o si stringe la colonna di sinistra (cartelle e playlist) o il
   pannello di destra, e l'elenco prende lo spazio che resta (almeno 360 px). Le misure si ricordano; doppio clic: misura iniziale.
   Nei layout compatti e su telefono non ci sono; in ultrawide solo quella di sinistra (l'elenco arriva al bordo della finestra). */
(() => {
  const KEY = "spinlab.libcols", MIN_MID = 360, LIM = { L: [140, 460], R: [320, 620] };
  let cols = {};
  try { cols = JSON.parse(localStorage.getItem(KEY) || "{}") || {}; } catch (e) {}
  const apply = () => ["L", "R"].forEach((s) => (cols[s] ? document.documentElement.style.setProperty("--col" + s, cols[s] + "px") : document.documentElement.style.removeProperty("--col" + s)));
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(cols)); } catch (e) {} };
  const app = $("#app"), side = $("#side"), br = $("#browser"), rp = $("#rpanel");
  const handle = (s) => {
    const h = document.createElement("div");
    h.className = "colsplit"; h.dataset.s = s; h.hidden = true;
    h.title = "Trascina per allargare o stringere · doppio clic: misura iniziale";
    app.appendChild(h);
    return h;
  };
  const hL = handle("L"), hR = handle("R");
  // le maniglie stanno nello spazio fra due pannelli, alla loro altezza (coordinate di #app, che e' scalato di uiK)
  const place = () => {
    const free = !document.body.matches(".cockpit, .mob"), a = app.getBoundingClientRect(), b = br.getBoundingClientRect();
    const put = (h, show, x1, x2) => {
      h.hidden = !show;
      if (!show) return;
      h.style.left = (((x1 + x2) / 2 - a.left) / uiK - 5) + "px";
      h.style.top = (b.top - a.top) / uiK + "px";
      h.style.height = b.height / uiK + "px";
    };
    const sr = side.getBoundingClientRect(), rr = rp.getBoundingClientRect();
    put(hL, free && sr.width > 0 && b.width > 0 && sr.right <= b.left + 1, sr.right, b.left);
    put(hR, free && !document.body.classList.contains("ultrawide") && rr.width > 0 && b.width > 0 && b.right <= rr.left + 1, b.right, rr.left);
  };
  [[hL, "L", side], [hR, "R", rp]].forEach(([h, s, el]) => {
    h.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      e.preventDefault(); h.setPointerCapture(e.pointerId); h.classList.add("on");
      const x0 = e.clientX, w0 = el.getBoundingClientRect().width / uiK, mid0 = br.getBoundingClientRect().width / uiK, [lo, hi] = LIM[s];
      let raf = 0;
      const move = (ev) => {
        const d = (ev.clientX - x0) / uiK * (s === "L" ? 1 : -1);
        let w = Math.max(lo, Math.min(hi, w0 + d));
        // l'elenco dei brani non scende sotto MIN_MID (se era gia' piu' stretto, la colonna puo' solo stringersi)
        const room = w0 + mid0 - MIN_MID;
        if (w > room) w = Math.max(Math.min(w0, w), room);
        cols[s] = Math.round(w); apply(); place();
        if (!raf) raf = requestAnimationFrame(() => { raf = 0; resizeCanvases(); });
      };
      const up = () => { h.removeEventListener("pointermove", move); h.classList.remove("on"); save(); resizeCanvases(); };
      h.addEventListener("pointermove", move);
      h.addEventListener("pointerup", up, { once: true });
      h.addEventListener("pointercancel", up, { once: true });
    });
    h.addEventListener("dblclick", () => { delete cols[s]; apply(); save(); place(); resizeCanvases(); });
  });
  apply();
  const ro = new ResizeObserver(() => place());
  [side, br, rp, app].forEach((el) => ro.observe(el));
  window.addEventListener("resize", place);
})();

/* ================================================================== START */
buildDecks(); buildPads(); buildDrums(); pollMidi(); decks.forEach((d) => d.sendFx()); resizeCanvases();
splashStep("ui");
refreshPlaylists().then(refreshLib).catch(() => {}).finally(() => splashStep("lib"));
poll(); requestAnimationFrame(frame);
refreshLatency(); setTimeout(refreshLatency, 1500);
inv("startup_files").then((fs) => fs.slice(0, 2).forEach((f, i) => loadTrack(i, f)));
initTree();

/* Impostazioni → INTERFACCIA: colore del tema scelto con tinta (barra) e saturazione/luminosita' (quadrato), come in Photoshop;
   sotto, l'anteprima e' una copia rimpicciolita della vera interfaccia (stesso DOM, stessi colori, forme d'onda e piatti copiati dal vivo) */
(() => {
  const sv = $("#thSV"), hue = $("#thHue"), hex = $("#thHex"), now = $("#thNow"), shot = $("#thShot");
  if (!sv) return;
  const hsv2hex = (h, s2, v) => { const f = (n) => { const k = (n + h / 60) % 6; return v - v * s2 * Math.max(0, Math.min(k, 4 - k, 1)); }; return "#" + [f(5), f(3), f(1)].map((x) => Math.round(x * 255).toString(16).padStart(2, "0")).join(""); };
  const hex2hsv = (c) => { const [r, g, b2] = hexRgb(c).map((x) => x / 255), mx = Math.max(r, g, b2), mn = Math.min(r, g, b2), d = mx - mn;
    let h = 0; if (d) h = mx === r ? ((g - b2) / d) % 6 : mx === g ? (b2 - r) / d + 2 : (r - g) / d + 4; return [(h * 60 + 360) % 360, mx ? d / mx : 0, mx]; };
  let [H, S, V] = hex2hsv(themeGet().base), raf = 0;
  const paint = () => {
    sv.style.setProperty("--h", H); hue.style.setProperty("--x", H / 360);
    sv.style.setProperty("--sx", S); sv.style.setProperty("--sy", 1 - V);
    const c = hsv2hex(H, S, V); now.style.background = c; if (document.activeElement !== hex) hex.value = c;
  };
  const commit = () => { raf = 0; const c = hsv2hex(H, S, V); try { localStorage.setItem("spinlab.theme", "custom"); localStorage.setItem("spinlab.theme.custom", c); } catch (e) {} applyTheme(); };
  const set = () => { paint(); if (!raf) raf = requestAnimationFrame(commit); };
  const drag = (el, fn) => {
    const go = (e) => { const r = el.getBoundingClientRect(); fn(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))); set(); };
    el.addEventListener("pointerdown", (e) => { el.setPointerCapture(e.pointerId); go(e); el.onpointermove = go; });
    el.addEventListener("pointerup", () => (el.onpointermove = null));
  };
  drag(hue, (x) => { H = x * 359.9; });
  drag(sv, (x, y) => { S = x; V = 1 - y; });
  hex.addEventListener("change", () => { const v = hex.value.trim(); if (/^#?[0-9a-f]{6}$/i.test(v)) { [H, S, V] = hex2hsv(v[0] === "#" ? v : "#" + v); set(); } else paint(); });
  $("#thReset").onclick = () => { try { localStorage.removeItem("spinlab.theme"); localStorage.removeItem("spinlab.theme.custom"); } catch (e) {} [H, S, V] = hex2hsv(SKIN.base); paint(); applyTheme(); };
  window.addEventListener("spinlab-skin", () => { [H, S, V] = hex2hsv(themeGet().base); paint(); });
  const sk = $("#skinSel");
  if (sk) {
    sk.innerHTML = Object.entries(SKINS).map(([k, v]) => `<button class="skincard" data-skin="${k}"><b>${v.name}</b><small>${v.desc}</small><span>${v.sw.map((c) => `<i style="background:${c}"></i>`).join("")}</span></button>`).join("");
    const mark = () => $$(".skincard", sk).forEach((b) => b.classList.toggle("on", b.dataset.skin === SKIN.id));
    $$(".skincard", sk).forEach((b) => (b.onclick = () => { applySkin(b.dataset.skin); mark(); }));
    mark();
  }
  paint();

  // anteprima: copia della vera interfaccia, aggiornata mentre la scheda e' aperta (le copie non hanno comandi e non caricano video)
  let copy = null, copyAt = 0;
  const appEl = document.getElementById("app");
  const tick = () => {
    const vis = $("#audioDlg").open && !$("#sp-ui").hidden;
    if (!vis) { if (copy) { copy.remove(); copy = null; } return; }
    const W = appEl.offsetWidth, Hh = appEl.offsetHeight, k = shot.clientWidth / Math.max(1, W);
    shot.style.height = Math.round(Hh * k) + "px";
    if (!copy || performance.now() - copyAt > 2000) {
      const c = appEl.cloneNode(true);
      c.querySelectorAll("video").forEach((v) => { v.removeAttribute("src"); v.remove(); });
      c.classList.add("thcopy"); c.inert = true;
      Object.assign(c.style, { position: "absolute", left: "0", top: "0", width: W + "px", height: Hh + "px", transform: `scale(${k})`, transformOrigin: "0 0", pointerEvents: "none" });
      if (copy) copy.replaceWith(c); else shot.appendChild(c);
      copy = c; copyAt = performance.now();
    }
    const src = appEl.querySelectorAll("canvas"), dst = copy.querySelectorAll("canvas");
    src.forEach((cv, i) => { const d = dst[i]; if (!d || !cv.width || !cv.height) return; if (d.width !== cv.width || d.height !== cv.height) { d.width = cv.width; d.height = cv.height; } try { d.getContext("2d").drawImage(cv, 0, 0); } catch (e) {} });
  };
  setInterval(tick, 200);
})();

/* lingua dell'interfaccia (Impostazioni → INTERFACCIA): automatica, italiano o inglese, cambio immediato (vedi i18n.js) */
{
  const sel = $("#uiLang");
  if (sel) { sel.value = I18N.chosen(); sel.onchange = () => I18N.set(sel.value); }
}

/* copertine mancanti scaricate da sole all'aggiunta a una playlist (opzione in Impostazioni → Interfaccia, accesa di base) */
(() => {
  const KEY = "spinlab.coverAuto", on = () => { try { return localStorage.getItem(KEY) !== "0"; } catch (e) { return true; } };
  const send = () => inv("cover_auto_set", { on: on() }).catch(() => {});
  send();
  const chk = document.getElementById("coverAuto");
  if (chk) { chk.checked = on(); chk.onchange = () => { try { localStorage.setItem(KEY, chk.checked ? "1" : "0"); } catch (e) {} send(); }; }
})();

/* ---- Z-MIX: il crossfader muove gli stem dei due lati (A esce, B entra). Spento e' un crossfader normale. */
(() => {
  const btn = document.getElementById("zmixBtn"); if (!btn) return;
  let on = false; try { on = localStorage.getItem("spinlab.zmix") === "1"; } catch (e) {}
  const warned = new Set();
  window.zmixPrep = async (i) => {
    if (!on) return;
    try {
      const ok = await inv("zmix_prepare", { deck: i });
      const key = i + "|" + decks[i].trackPath;
      if (!ok && decks[i].trackPath && !warned.has(key)) { warned.add(key); toast(`Z-Mix: il deck ${i + 1} non ha gli stem e questo PC non riesce a separarli in tempo reale (clic destro sul brano → Crea stem): per ora usa il crossfader normale`); }
    } catch (e) { /* nessun brano */ }
  };
  btn.onclick = () => {
    on = !on;
    try { localStorage.setItem("spinlab.zmix", on ? "1" : "0"); } catch (e) {}
    btn.classList.toggle("on", on);
    inv("zmix_set", { on }).catch(() => {});
    if (on) decks.forEach((d, i) => { if (d.trackPath) window.zmixPrep(i); });
  };
  const STYLES = ["Classica", "Bass swap", "Batteria prima", "Voce libera", "Taglio sulla frase"];
  let style = 0; try { style = Math.min(4, Math.max(0, +localStorage.getItem("spinlab.zmixstyle") || 0)); } catch (e) {}
  const sty = document.getElementById("zmixSty");
  const applyStyle = () => { inv("zmix_style", { style }).catch(() => {}); if (sty) sty.title = "Stile della transizione di Z-MIX: " + STYLES[style]; };
  if (sty) sty.onclick = (e) => {
    e.stopPropagation();
    const r = sty.getBoundingClientRect();
    menu({ clientX: r.left, clientY: r.top - 130 }, STYLES.map((s, k) => [(k === style ? "✓ " : "") + s, () => { style = k; try { localStorage.setItem("spinlab.zmixstyle", String(k)); } catch (er) {} applyStyle(); toast2("Z-Mix: " + s); }]));
  };
  applyStyle();
  btn.classList.toggle("on", on);
  inv("zmix_set", { on }).catch(() => {});
  window.zmixTick = (s) => { if (s.zmix !== undefined && s.zmix !== on) { /* lo stato del motore e' quello dell'interfaccia */ inv("zmix_set", { on }).catch(() => {}); } };
})();

