"use strict";
/* ============================================================ STRUMENTI VST3
   Un plugin VST3 (synth, sampler, drum machine) suona nel mixer e si comanda con le note. Qui: elenco dei plugin trovati, caricamento,
   finestra del plugin, volume, tastiera sul video. Il motore (vsthost.rs) tiene lo strumento nel suo canale; i dati arrivano nello stato. */

const INST = { list: [], cur: "", oct: 3, down: new Set(), dirs: [], last: null, midi: { port: "", ch: 0 }, ports: [] };
try { INST.list = JSON.parse(localStorage.getItem("spinlab.inst_list") || "[]"); INST.dirs = JSON.parse(localStorage.getItem("spinlab.inst_dirs") || "[]"); INST.last = localStorage.getItem("spinlab.inst_last"); } catch (e) { /* senza memoria locale si riparte da zero */ }
try { Object.assign(INST.midi, JSON.parse(localStorage.getItem("spinlab.inst_midi") || "{}")); } catch (e) { /* si riparte da nessuna porta */ }
const instSaveList = () => { try { localStorage.setItem("spinlab.inst_list", JSON.stringify(INST.list)); localStorage.setItem("spinlab.inst_dirs", JSON.stringify(INST.dirs)); } catch (e) { /* non e' grave */ } };
const instMsg = (t) => { const m = $("#instMsg"); if (m) m.textContent = t || ""; };
const instNote = (n) => ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"][n % 12] + (Math.floor(n / 12) - 2);

function instRenderList(keep) {
  const sel = $("#instSel"); const was = keep ?? sel.value;
  sel.innerHTML = INST.list.length ? INST.list.map((p, k) => `<option value="${k}" data-noi18n title="${esc(p.path)}">${esc(p.name)}${p.vendor ? " — " + esc(p.vendor) : ""}</option>`).join("") : `<option value="">Premi «Aggiorna elenco»</option>`;
  if (was && sel.querySelector(`option[value="${was}"]`)) sel.value = was;
}
function instRenderDirs() {
  $("#instDirs").innerHTML = INST.dirs.map((d, k) => `<div class="instdir"><span data-noi18n title="${esc(d)}">${esc(d)}</span><i data-k="${k}" title="Toglie questa cartella">✕</i></div>`).join("") || `<div class="hint">Nessuna cartella aggiunta.</div>`;
}
async function instScan() {
  const b = $("#instScan"); b.disabled = true; instMsg("Cerco gli strumenti… può servire un minuto (si carica ogni plugin per leggerne i dati).");
  try {
    INST.list = await inv("inst_scan", { extra: INST.dirs }); instSaveList(); instRenderList();
    instMsg(INST.list.length ? `Trovati ${INST.list.length} strumenti.` : "Nessuno strumento trovato: aggiungi la cartella dei tuoi plugin VST3.");
  } catch (e) { instMsg("Ricerca non riuscita: " + e); }
  b.disabled = false;
}
async function instLoad(path) {
  if (!path) return instMsg("Scegli uno strumento (o premi «Cerca»).");
  $("#instLoad").disabled = true; instMsg("Carico lo strumento… alcuni plugin ci mettono qualche secondo.");
  try {
    const name = await inv("inst_load", { path });
    INST.last = path; try { localStorage.setItem("spinlab.inst_last", path); } catch (e) { /* non e' grave */ }
    instMsg(`Caricato: ${name}. Suona con la tastiera qui sotto${INST.midiOn ? "" : " (scegli la tastiera MIDI qui sopra)"}.`);
  } catch (e) { instMsg("Non si carica: " + e); }
  $("#instLoad").disabled = false;
}

// tastiera sul video: due ottave da C(oct) in su
function instBuildKeys() {
  const k = $("#instKeys"), base = (INST.oct + 2) * 12; $("#instOct").textContent = instNote(base);
  const N = 37, isB = (i) => [1, 3, 6, 8, 10].includes(i % 12);
  let W = 0; for (let i = 0; i < N; i++) if (!isB(i)) W++;
  const ww = 100 / W; let w = 0, html = "";
  for (let i = 0; i < N; i++) {
    const n = base + i;
    if (isB(i)) html += `<button class="ik blk" data-n="${n}" title="${instNote(n)}" style="left:${(w * ww - ww * 0.3).toFixed(3)}%;width:${(ww * 0.6).toFixed(3)}%"></button>`;
    else { html += `<button class="ik wht" data-n="${n}" title="${instNote(n)}" style="left:${(w * ww).toFixed(3)}%;width:${ww.toFixed(3)}%"></button>`; w++; }
  }
  k.innerHTML = html;
}
const instOn = (n) => { if (INST.down.has(n)) return; INST.down.add(n); inv("inst_note", { note: n, vel: 100, on: true }).catch(() => {}); document.querySelector(`#instKeys [data-n="${n}"]`)?.classList.add("dn"); };
const instOff = (n) => { if (!INST.down.has(n)) return; INST.down.delete(n); inv("inst_note", { note: n, vel: 0, on: false }).catch(() => {}); document.querySelector(`#instKeys [data-n="${n}"]`)?.classList.remove("dn"); };

window.updateInst = (s) => {
  const name = s.inst_name || "";
  if (name !== INST.cur) { INST.cur = name; $("#instName").textContent = name || "Nessuno strumento"; }
  const vu = $("#instVu b"); if (vu) vu.style.width = Math.min(100, (s.inst_level || 0) * 100) + "%";
  if (s.inst_error && s.inst_error !== INST.err) { INST.err = s.inst_error; instMsg(s.inst_error); }
};

// MIDI: porta e canale della tastiera che suona lo strumento
const instMidiApply = () => { inv("inst_midi", { port: INST.midi.port, channel: INST.midi.ch }).catch(() => {}); try { localStorage.setItem("spinlab.inst_midi", JSON.stringify(INST.midi)); } catch (e) { /* non e' grave */ } };
async function instPorts() {
  let ports = []; try { ports = await inv("midi_ports"); } catch (e) { /* motore non pronto */ }
  const key = ports.join("|"); if (key === INST.portKey) return; INST.portKey = key; INST.ports = ports;
  const sel = $("#instPort"), cur = INST.midi.port;
  const opts = [["", "Nessuna"], ["*", "Tutte le porte"], ...ports.map((p) => [p, p])];
  if (cur && !opts.some((o) => o[0] === cur)) opts.push([cur, cur + " (scollegata)"]);
  sel.innerHTML = opts.map(([v, t]) => `<option value="${esc(v)}" data-noi18n>${esc(t)}</option>`).join(""); sel.value = cur;
}
function instMidiBind() {
  const ch = $("#instCh"); ch.innerHTML = `<option value="0">Tutti</option>` + Array.from({ length: 16 }, (_, i) => `<option value="${i + 1}" data-noi18n>${i + 1}</option>`).join(""); ch.value = String(INST.midi.ch);
  const sy = $("#instSync"); sy.checked = localStorage.getItem("spinlab.inst_sync") !== "0";
  const applySync = () => { inv("inst_sync", { on: sy.checked }).catch(() => {}); try { localStorage.setItem("spinlab.inst_sync", sy.checked ? "1" : "0"); } catch (e) { /* non e' grave */ } };
  sy.onchange = applySync; applySync();
  $("#instPort").onchange = (e) => { INST.midi.port = e.target.value; instMidiApply(); };
  ch.onchange = (e) => { INST.midi.ch = +e.target.value; instMidiApply(); };
  instPorts(); instMidiApply();
  setInterval(() => { if (INST.view) instPorts(); }, 3000);
  // spia e tasti: le note della tastiera scelta accendono la spia e il tasto sul video
  T.event.listen("midi-in", (e) => {
    const p = INST.midi.port; if (!p) return;
    for (const [port, st, d1, d2] of e.payload || []) {
      if (p !== "*" && port !== p) continue;
      if (INST.midi.ch && (st & 15) + 1 !== INST.midi.ch) continue;
      const k = st & 0xf0; if (k !== 0x90 && k !== 0x80) continue;
      const on = k === 0x90 && d2 > 0, key = document.querySelector(`#instKeys [data-n="${d1}"]`);
      if (key) key.classList.toggle("dn", on);
      if (on) { const led = $("#instMidiLed"); led.classList.add("on"); clearTimeout(INST.ledT); INST.ledT = setTimeout(() => led.classList.remove("on"), 120); }
    }
  });
}

function instBind() {
  instRenderList(); instRenderDirs(); instBuildKeys();
  $("#instScan").onclick = instScan;
  $("#instLoad").onclick = () => instLoad(INST.list[+$("#instSel").value]?.path);
  $("#instOff").onclick = async () => { await inv("inst_unload"); instMsg("Strumento tolto."); };
  $("#instEd").onclick = async () => {
    try { await inv("inst_editor_open"); }
    catch (e) {
      const m = String(e);
      if (!m.includes("non si apre piu")) return instMsg("Finestra non aperta: " + m);
      // la finestra di questo plugin aveva fatto cadere SpinLab: si puo' riprovare, a proprio rischio
      if (!(await askConfirm("Riprovare ad aprire la finestra?", "L'ultima volta la finestra di questo plugin ha fatto chiudere SpinLab. Può succedere di nuovo: salva prima quello che ti serve.", { ok: "Riprova", danger: true }))) return instMsg(m);
      await inv("inst_editor_allow");
      try { await inv("inst_editor_open"); instMsg(""); } catch (e2) { instMsg("Finestra non aperta: " + e2); }
    }
  };
  $("#instVol").oninput = (e) => inv("inst_vol", { v: +e.target.value }).catch(() => {});
  $("#instPanic").onclick = () => { INST.down.clear(); document.querySelectorAll("#instKeys .dn").forEach((x) => x.classList.remove("dn")); inv("inst_panic").catch(() => {}); };
  $("#instOctDn").onclick = () => { INST.oct = Math.max(-1, INST.oct - 1); instBuildKeys(); };
  $("#instOctUp").onclick = () => { INST.oct = Math.min(7, INST.oct + 1); instBuildKeys(); };
  $("#instAddDir").onclick = async () => { const f = await T.dialog.open({ directory: true, multiple: false, title: "Cartella dei plugin VST3" }); if (f && !INST.dirs.includes(f)) { INST.dirs.push(f); instSaveList(); instRenderDirs(); } };
  $("#instDirs").addEventListener("click", (e) => { const x = e.target.closest("i[data-k]"); if (!x) return; INST.dirs.splice(+x.dataset.k, 1); instSaveList(); instRenderDirs(); });
  const keys = $("#instKeys");
  keys.addEventListener("pointerdown", (e) => { const b = e.target.closest(".ik"); if (!b) return; keys.setPointerCapture(e.pointerId); INST.drag = +b.dataset.n; instOn(INST.drag); });
  keys.addEventListener("pointermove", (e) => {
    if (INST.drag == null) return;
    const b = document.elementFromPoint(e.clientX, e.clientY)?.closest(".ik"); if (!b) return;
    const n = +b.dataset.n; if (n !== INST.drag) { instOff(INST.drag); INST.drag = n; instOn(n); }
  });
  const up = () => { if (INST.drag != null) { instOff(INST.drag); INST.drag = null; } };
  keys.addEventListener("pointerup", up); keys.addEventListener("pointercancel", up);
}
T.event.listen("inst-scan", (e) => { const [d, t, n] = e.payload || []; if (t) instMsg(`Cerco gli strumenti… ${d} / ${t} · ${n}`); });

// vista SYNTH: prende il posto della libreria (come SEQ)
function synthView(on) {
  INST.view = on;
  document.body.classList.toggle("view-synth", on);
  const b = document.querySelector('#nav [data-nav="synth"]'); if (b) b.classList.toggle("on", on);
  if (on) {
    if (typeof SQ !== "undefined" && SQ.view && typeof seqView === "function") seqView(false);
    document.querySelectorAll('#nav [data-nav="lib"], #nav [data-nav="mixer"], #nav [data-nav="seq"]').forEach((x) => x.classList.remove("on"));
    requestAnimationFrame(() => window.dispatchEvent(new Event("resize")));
  } else {
    const m = document.querySelector(`#nav [data-nav="${window.__wantLib ? "lib" : "mixer"}"]`); if (m && !document.body.classList.contains("view-seq")) m.classList.add("on");
  }
}
(function synthNav() {
  const nav = document.getElementById("nav"); if (!nav) return;
  nav.querySelectorAll('[data-nav="lib"], [data-nav="mixer"]').forEach((b) => b.addEventListener("click", () => { if (INST.view) { INST.view = false; document.body.classList.remove("view-synth"); nav.querySelector('[data-nav="synth"]')?.classList.remove("on"); } }));
  nav.querySelector('[data-nav="seq"]')?.addEventListener("click", () => { if (INST.view) { INST.view = false; document.body.classList.remove("view-synth"); nav.querySelector('[data-nav="synth"]')?.classList.remove("on"); } });
  nav.querySelector('[data-nav="synth"]').onclick = () => synthView(!INST.view);
})();
instBind(); instMidiBind();
// l'elenco resta quello dell'ultima ricerca: se la memoria del browser e' vuota lo rilegge dal motore (senza cercare di nuovo)
if (!INST.list.length) inv("inst_cached").then((l) => { if (l?.length) { INST.list = l; instSaveList(); instRenderList(); } }).catch(() => {});
