"use strict";
/* ============================================================ SEQUENCER A STEP
   Scheda SEQ in alto: una griglia di righe (una per pad della batteria, 10 di base, fino a 16) e fino a 64 step. Il sequencer gira nel motore
   audio (seq.rs), campione per campione, e resta a tempo con il brano che suona; qui ci sono la griglia, i comandi e i pattern salvati.
   I pad sono quelli della scheda DRUMS: i campioni si caricano da li' (o dal tasto destro sul nome della riga). Il pattern attuale e gli
   8 slot (P1…P8) si salvano su questo computer. Inserimento solo con il mouse: clic su uno step lo accende, un altro clic lo spegne;
   trascinando si disegna o si cancella in blocco; rotella = velocita' dello step; tasto destro = accento. */

const SQ_KEYS = "ZXCVASDFQWER1234";
const SQ_MAXROWS = 16;
const SQ_STEPS = 64;
const SQ = { len: 16, div: 4, swing: 0, mode: 0, bpm: 120, rows: 10, slot: 0, mute: 0, solo: 0, vol: 1, rowvol: Array(16).fill(1), rowdiv: Array(16).fill(0), rowlen: Array(16).fill(0), rowcols: [], rowprev: [], fx: { kind: "echo", on: false, send: 0.5, wet: 0.5, p1: 0.5, p2: 0.5, p3: 0.5, div: 3 }, pat: null, bank: Array(8).fill(null), st: null, cols: [], prev: -1, view: false, paint: null };
SQ.pat = Array.from({ length: SQ_MAXROWS }, () => Array(SQ_STEPS).fill(0));

(() => {
  try {
    const j = JSON.parse(localStorage.getItem("spinlab.seq") || "null");
    if (j) {
      for (const k of ["len", "div", "swing", "mode", "bpm", "rows", "slot", "mute", "solo", "vol"]) if (j[k] !== undefined) SQ[k] = j[k];
      // il pattern e i pattern P1-P8 non si ripristinano: i campioni non restano caricati, si riparte da una sequenza vuota (le sequenze si salvano con SALVA)
      if (Array.isArray(j.rowvol)) SQ.rowvol = Array.from({ length: SQ_MAXROWS }, (_, k) => (typeof j.rowvol[k] === 'number' ? j.rowvol[k] : 1));
      for (const k of ["rowdiv", "rowlen"]) if (Array.isArray(j[k])) SQ[k] = Array.from({ length: SQ_MAXROWS }, (_, i) => +j[k][i] || 0);
      if (j.fx) Object.assign(SQ.fx, j.fx);
    }
  } catch (e) { /* si riparte da un pattern vuoto */ }
})();

const sqSave = () => {
  try { localStorage.setItem("spinlab.seq", JSON.stringify({ len: SQ.len, div: SQ.div, swing: SQ.swing, mode: SQ.mode, bpm: SQ.bpm, rows: SQ.rows, slot: SQ.slot, mute: SQ.mute, solo: SQ.solo, vol: SQ.vol, rowvol: SQ.rowvol, rowdiv: SQ.rowdiv, rowlen: SQ.rowlen, fx: SQ.fx, pat: SQ.pat, bank: SQ.bank })); } catch (e) {}
};
let sqTimer = 0;
// al motore va tutto insieme (e' piccolo): a ogni modifica, con una breve attesa se ne arrivano tante di fila (trascinando)
function sqPush() {
  clearTimeout(sqTimer);
  sqTimer = setTimeout(() => {
    inv("seq_set", { cfg: { len: SQ.len, div: SQ.div, swing: SQ.swing, mode: SQ.mode, free_bpm: SQ.bpm, vol: SQ.vol, row_vol: SQ.rowvol, row_div: SQ.rowdiv, row_len: SQ.rowlen, pat: SQ.pat.flat(), mute: SQ.mute, solo: SQ.solo } }).catch(() => {});
    sqFxPush();
    sqSave();
  }, 15);
}

function sqFxPush() {
  const f = SQ.fx;
  inv("seq_fx_set", { kind: f.kind, on: f.on, send: f.send, wet: f.wet, param: f.p1, param2: f.p2, param3: f.p3, div: f.div }).catch(() => {});
}

const sqSnap = () => ({ len: SQ.len, div: SQ.div, swing: SQ.swing, mute: SQ.mute, solo: SQ.solo, rowdiv: [...SQ.rowdiv], rowlen: [...SQ.rowlen], pat: SQ.pat.map((r) => [...r]) });
const sqLoad = (p) => {
  SQ.len = p?.len || 16; SQ.div = p?.div || 4; SQ.swing = p?.swing || 0; SQ.mute = p?.mute || 0; SQ.solo = p?.solo || 0;
  SQ.rowdiv = Array.from({ length: SQ_MAXROWS }, (_, r) => +p?.rowdiv?.[r] || 0); SQ.rowlen = Array.from({ length: SQ_MAXROWS }, (_, r) => +p?.rowlen?.[r] || 0);
  SQ.pat = Array.from({ length: SQ_MAXROWS }, (_, r) => Array.from({ length: SQ_STEPS }, (_, k) => +(p?.pat?.[r]?.[k]) || 0));
};

const sqLib = () => { try { const l = JSON.parse(localStorage.getItem("spinlab.seq_lib") || "[]"); return Array.isArray(l) ? l : []; } catch (e) { return []; } };
const sqLibSave = (l) => { try { localStorage.setItem("spinlab.seq_lib", JSON.stringify(l)); } catch (e) {} };

const sqRD = (r) => SQ.rowdiv[r] || SQ.div;
const sqRL = (r) => SQ.rowlen[r] || SQ.len;
const SQ_GRIDS = [[1, "1/4"], [2, "1/8"], [4, "1/16"], [8, "1/32"], [3, "1/8 terzine"], [6, "1/16 terzine"], [12, "1/32 terzine"]];
const SQ_LENS = [4, 6, 8, 12, 16, 24, 32, 48, 64];
const sqGridName = (d) => (SQ_GRIDS.find((g) => g[0] === d) || [0, "?"])[1];

// griglia e lunghezza propri di una riga (vuoto = quelli generali della barra)
function sqRowMenu(e, r) {
  const set = (k, v) => () => { SQ[k][r] = v; sqGrid(); sqPush(); };
  menu(e, [
    ["Griglia di questa riga: come le altre" + (SQ.rowdiv[r] ? "" : "  ✓"), set("rowdiv", 0)],
    ...SQ_GRIDS.map((g) => [`Griglia ${g[1]}` + (SQ.rowdiv[r] === g[0] ? "  ✓" : ""), set("rowdiv", g[0])]),
    "-",
    ["Lunghezza di questa riga: come le altre" + (SQ.rowlen[r] ? "" : "  ✓"), set("rowlen", 0)],
    ...SQ_LENS.map((n) => [`Lunghezza ${n} step` + (SQ.rowlen[r] === n ? "  ✓" : ""), set("rowlen", n)]),
  ]);
}

const sqEl = () => document.getElementById("seqv");

function sqBuild() {
  const box = sqEl(); if (!box) return;
  const divs = [[1, "1/4"], [2, "1/8"], [4, "1/16"], [8, "1/32"], [3, "1/8 terzine"], [6, "1/16 terzine"], [12, "1/32 terzine"]];
  box.innerHTML = `
    <div class="sq-bar">
      <button id="sqPlay" class="sq-play" title="Avvia o ferma il sequencer. Con un brano che suona parte sull'inizio della prossima battuta">&#9654; AVVIA</button>
      <span class="sq-stat" id="sqStat">Fermo</span>
      <label>TEMPO<select id="sqMode" title="Da dove prende il tempo: AUTO segue il deck che guida, oppure un deck a scelta, oppure il tempo libero qui accanto"><option value="0">AUTO (guida)</option><option value="1">Deck 1</option><option value="2">Deck 2</option><option value="9">Libero</option></select></label>
      <label class="sq-bpm" title="Tempo libero: si usa quando non suona nessun brano (o in modo Libero)">BPM<input id="sqBpm" type="number" min="20" max="300" step="0.5"></label>
      <label>STEP<select id="sqLen"><option value="16">16</option><option value="32">32</option><option value="64">64</option></select></label>
      <label title="Quantizzazione: la durata di ogni step (da 1/4 a 1/32, anche in terzine)">GRIGLIA<select id="sqDiv">${divs.map(([v, t]) => `<option value="${v}">${t}</option>`).join("")}</select></label>
      <label title="Ritardo degli step dispari: 0 dritto, verso destra shuffle">SWING<input id="sqSwing" type="range" min="0" max="0.6" step="0.01"></label>
      <label title="Volume del sequencer (la batteria ha anche il suo, nella scheda DRUMS)">VOL<input id="sqVol" type="range" min="0" max="1" step="0.01"></label>
      <span class="sq-grow"></span>
      <div class="sq-slots" id="sqSlots" title="Pattern salvati. Clic: apre lo slot (il pattern attuale resta salvato nel suo). Tasto destro: copia qui il pattern attuale o svuota lo slot"></div>
      <button id="sqSaveSeq" title="Salva la sequenza attuale con un nome">SAVE</button>
      <button id="sqLoadSeq" title="Carica una sequenza salvata (o eliminala)">LOAD</button>
      <button id="sqClear" title="Svuota tutti gli step del pattern">CANCELLA</button>
      <button id="sqRowsDn" title="Una riga in meno">&minus; RIGA</button><button id="sqRowsUp" title="Una riga in piu' (fino a 16, una per pad della batteria)">+ RIGA</button>
    </div>
    <div class="sq-bar sq-fxbar">
      <span class="sq-fxt" title="Mandata effetti: il suono della batteria (pad e sequencer) va in parte a un effetto, il resto resta com'è">MANDATA FX</span>
      <select id="sqFxKind" title="Effetto della mandata">${Object.keys(SQ_FX).map((k) => `<option value="${k}">${SQ_FX[k][0]}</option>`).join("")}</select>
      <button id="sqFxOn" class="sq-fxon" title="Accende o spegne l'effetto della mandata">FX</button>
      <label title="Quanto suono va all'effetto">SEND<input id="sqFxSend" type="range" min="0" max="1" step="0.01"></label>
      <label id="sqFxL1">P1<input id="sqFxP1" type="range" min="0" max="1" step="0.01"></label>
      <label id="sqFxL2">P2<input id="sqFxP2" type="range" min="0" max="1" step="0.01"></label>
      <label id="sqFxL3">MIX<input id="sqFxP0" type="range" min="0" max="1" step="0.01"></label>
      <label id="sqFxL4" hidden>P3<input id="sqFxP3" type="range" min="0" max="1" step="0.01"></label>
      <label id="sqFxLT" title="Durata del passo degli effetti a tempo (in battiti)">TIME<select id="sqFxDiv"><option value="0">1/16</option><option value="1">1/8</option><option value="2">1/4</option><option value="3">1/2</option><option value="4">1</option><option value="5">2</option><option value="6">4</option></select></label>
    </div>
    <div class="sq-grid" id="sqGrid"></div>
    <div class="sq-hint">Clic su uno step per accenderlo o spegnerlo, trascina per disegnare o cancellare · rotella: velocità · tasto destro: accento · M / S: muto e solo · clic sul nome: ascolta il pad · «+» o trascina un file sulla riga: carica un campione (sostituisce quello che c'è).</div>`;
  $("#sqMode").value = String(SQ.mode); $("#sqBpm").value = String(SQ.bpm); $("#sqLen").value = String(SQ.len); $("#sqDiv").value = String(SQ.div); $("#sqSwing").value = String(SQ.swing); $("#sqVol").value = String(SQ.vol);
  $("#sqMode").onchange = (e) => { SQ.mode = +e.target.value; sqPush(); };
  $("#sqBpm").onchange = (e) => { SQ.bpm = Math.min(300, Math.max(20, +e.target.value || 120)); e.target.value = String(SQ.bpm); sqPush(); };
  $("#sqLen").onchange = (e) => { SQ.len = +e.target.value; sqGrid(); sqPush(); };
  $("#sqDiv").onchange = (e) => { SQ.div = +e.target.value; sqGrid(); sqPush(); };
  $("#sqSwing").oninput = (e) => { SQ.swing = +e.target.value; sqPush(); };
  $("#sqVol").oninput = (e) => { SQ.vol = +e.target.value; sqPush(); };
  $("#sqPlay").onclick = () => { const on = !(SQ.st?.running); inv("seq_run", { on }).catch((er) => toast(String(er))); if (SQ.st) SQ.st.running = on; sqStatus(); };
  $("#sqClear").onclick = async () => {
    if (!SQ.pat.some((r) => r.some((v) => v)) || await askConfirm("Svuotare il pattern?", "Tutti gli step del pattern attuale vengono cancellati.", { ok: "Svuota" })) { SQ.pat.forEach((r) => r.fill(0)); sqCells(); sqPush(); }
  };
  $("#sqSaveSeq").onclick = async () => {
    const n = (await askText("Salva la sequenza", "", { placeholder: "Nome della sequenza", ok: "Salva" }))?.trim(); if (!n) return;
    const lib = sqLib(), i = lib.findIndex((x) => x.name === n);
    if (i >= 0 && !(await askConfirm("Sostituire la sequenza?", `Esiste già «${n}»: viene sostituita.`, { ok: "Sostituisci" }))) return;
    const e = { name: n, snap: sqSnap() }; if (i >= 0) lib[i] = e; else lib.push(e);
    sqLibSave(lib); toast2(`Sequenza «${n}» salvata`);
  };
  $("#sqLoadSeq").onclick = (e) => {
    const lib = sqLib(); if (!lib.length) { toast2("Nessuna sequenza salvata"); return; }
    menu(e, [
      ...lib.map((x) => [`Apri: ${x.name}`, () => { SQ.bank[SQ.slot] = null; sqLoad(x.snap); $("#sqLen").value = String(SQ.len); $("#sqDiv").value = String(SQ.div); $("#sqSwing").value = String(SQ.swing); sqSlots(); sqGrid(); sqPush(); }]),
      ...lib.map((x) => [`Elimina: ${x.name}`, async () => { if (await askConfirm("Eliminare la sequenza?", `«${x.name}» viene cancellata dall'elenco.`, { ok: "Elimina", danger: true })) sqLibSave(sqLib().filter((y) => y.name !== x.name)); }]),
    ]);
  };
  $("#sqRowsUp").onclick = () => { if (SQ.rows < SQ_MAXROWS) { SQ.rows++; sqGrid(); sqSave(); } };
  $("#sqRowsDn").onclick = () => { if (SQ.rows > 4) { SQ.rows--; sqGrid(); sqSave(); } };
  sqFxInit();
  sqSlots(); sqGrid();
}

// nome dei comandi per ogni effetto (stessa tabella del pannello FX): [nome, comando 1, comando 2, mix, a tempo?, comando 3]
const SQ_FX = {
  echo: ["ECHO", "TONE", "FEEDBACK", "MIX", true], pingpong: ["PING-PONG", "TONE", "FEEDBACK", "MIX", true], reverb: ["REVERB", "SIZE", "DAMP", "MIX", false, "PRE-DELAY"],
  flanger: ["FLANGER", "RATE", "FEEDBACK", "MIX", false, "DEPTH"], phaser: ["PHASER", "DEPTH", "FEEDBACK", "MIX", true, "RANGE"], crush: ["BITCRUSH", "BITS", "RATE", "MIX", false],
  gater: ["GATER", "DEPTH", "LENGTH", "MIX", true], scatter: ["SCATTER", "AMOUNT", "PATTERN", "MIX", true], noise: ["NOISE SWEEP", "CUTOFF", "RESO", "LEVEL", false],
};
function sqFxInit() {
  const f = SQ.fx;
  if (!SQ_FX[f.kind]) f.kind = "echo";
  const sync = () => {
    const m = SQ_FX[f.kind];
    $("#sqFxKind").value = f.kind; $("#sqFxSend").value = String(f.send); $("#sqFxP1").value = String(f.p1); $("#sqFxP2").value = String(f.p2); $("#sqFxP0").value = String(f.wet); $("#sqFxP3").value = String(f.p3);
    $("#sqFxL1").firstChild.textContent = m[1]; $("#sqFxL2").firstChild.textContent = m[2]; $("#sqFxL3").firstChild.textContent = m[3];
    $("#sqFxL4").hidden = !m[5]; if (m[5]) $("#sqFxL4").firstChild.textContent = m[5];
    $("#sqFxLT").hidden = !m[4]; $("#sqFxDiv").value = String(f.div);
    $("#sqFxOn").classList.toggle("on", f.on);
    $(".sq-fxbar").classList.toggle("off", !f.on);
  };
  $("#sqFxKind").onchange = (e) => { f.kind = e.target.value; sync(); sqPush(); };
  $("#sqFxOn").onclick = () => { f.on = !f.on; sync(); sqPush(); };
  $("#sqFxSend").oninput = (e) => { f.send = +e.target.value; sqPush(); };
  $("#sqFxP1").oninput = (e) => { f.p1 = +e.target.value; sqPush(); };
  $("#sqFxP2").oninput = (e) => { f.p2 = +e.target.value; sqPush(); };
  $("#sqFxP0").oninput = (e) => { f.wet = +e.target.value; sqPush(); };
  $("#sqFxP3").oninput = (e) => { f.p3 = +e.target.value; sqPush(); };
  $("#sqFxDiv").onchange = (e) => { f.div = +e.target.value; sqPush(); };
  sync();
}

function sqSlots() {
  const box = $("#sqSlots"); if (!box) return;
  box.innerHTML = SQ.bank.map((b, k) => `<button data-s="${k}" class="${k === SQ.slot ? "on" : ""} ${b || k === SQ.slot ? "has" : ""}">P${k + 1}</button>`).join("");
  box.querySelectorAll("button").forEach((b) => {
    const k = +b.dataset.s;
    b.onclick = () => {
      if (k === SQ.slot) return;
      SQ.bank[SQ.slot] = sqSnap(); SQ.slot = k; sqLoad(SQ.bank[k]);
      $("#sqLen").value = String(SQ.len); $("#sqDiv").value = String(SQ.div); $("#sqSwing").value = String(SQ.swing);
      sqSlots(); sqGrid(); sqPush();
    };
    b.oncontextmenu = (e) => {
      e.preventDefault();
      menu(e, [
        [`Copia qui il pattern attuale (P${k + 1})`, () => { SQ.bank[k] = sqSnap(); sqSlots(); sqSave(); toast2(`Pattern copiato in P${k + 1}`); }],
        [`Svuota P${k + 1}`, () => { SQ.bank[k] = null; if (k === SQ.slot) { sqLoad(null); $("#sqLen").value = "16"; $("#sqDiv").value = "4"; $("#sqSwing").value = "0"; sqGrid(); sqPush(); } sqSlots(); sqSave(); }],
      ]);
    };
  });
}

const sqRowName = (r) => (drumState[r]?.loaded ? drumState[r].name : "vuoto");

function sqGrid() {
  const g = $("#sqGrid"); if (!g) return;
  const n = SQ.rows;
  let h = "";
  for (let r = 0; r < n; r++) {
    h += `<div class="sq-row" data-r="${r}"><div class="sq-h"><span class="sq-k">${SQ_KEYS[r]}</span><span class="sq-n" data-r="${r}" data-noi18n>${esc(sqRowName(r))}</span>`
      + `<input class="sq-v" type="range" min="0" max="1" step="0.01" value="${SQ.rowvol[r]}" data-v="${r}" title="Volume di questa riga"><button class="sq-g${SQ.rowdiv[r] || SQ.rowlen[r] ? " on" : ""}" data-g="${r}" title="Griglia e lunghezza di questa riga: ${sqGridName(sqRD(r))}, ${sqRL(r)} step (clic per cambiarle solo qui)">${sqGridName(sqRD(r))}</button><button class="sq-l" data-l="${r}" title="Carica un campione su questa riga (sostituisce quello che c'è). Si può anche trascinare un file sulla riga">+</button><button class="sq-m" data-m="${r}" title="Muto">M</button><button class="sq-s" data-s="${r}" title="Solo">S</button></div><div class="sq-cells" style="--n:${sqRL(r)}">`;
    const len = sqRL(r), div = sqRD(r);
    for (let k = 0; k < len; k++) h += `<i class="sq-c${k % div === 0 ? " b" : ""}${k % (div * 4) === 0 ? " bar" : ""}" data-k="${k}"></i>`;
    h += "</div></div>";
  }
  g.innerHTML = h;
  SQ.rowcols = Array.from({ length: n }, (_, r) => Array.from(g.querySelectorAll(`.sq-row[data-r="${r}"] .sq-c`)));
  SQ.rowprev = Array(n).fill(-1);
  sqCells(); sqMS();
  g.querySelectorAll(".sq-n").forEach((e) => {
    const r = +e.dataset.r;
    e.onclick = () => inv("drum_cmd", { pad: r, cmd: "trigger", a: 1 }).catch(() => {});
    e.oncontextmenu = (ev) => { ev.preventDefault(); menu(ev, [["Carica un campione…", () => loadDrum(r)]]); };
  });
  g.querySelectorAll("[data-g]").forEach((b) => (b.onclick = (ev) => sqRowMenu(ev, +b.dataset.g)));
  g.querySelectorAll("[data-v]").forEach((b) => (b.oninput = () => { SQ.rowvol[+b.dataset.v] = +b.value; sqPush(); }));
  g.querySelectorAll("[data-l]").forEach((b) => (b.onclick = () => loadDrum(+b.dataset.l)));
  g.querySelectorAll("[data-m]").forEach((b) => (b.onclick = () => { SQ.mute ^= 1 << +b.dataset.m; sqMS(); sqPush(); }));
  g.querySelectorAll("[data-s]").forEach((b) => (b.onclick = () => { SQ.solo ^= 1 << +b.dataset.s; sqMS(); sqPush(); }));
}

function sqMS() {
  $$("#sqGrid .sq-row").forEach((row) => {
    const r = +row.dataset.r;
    row.classList.toggle("mut", !!(SQ.mute >> r & 1)); row.classList.toggle("sol", !!(SQ.solo >> r & 1));
    $("[data-m]", row).classList.toggle("on", !!(SQ.mute >> r & 1)); $("[data-s]", row).classList.toggle("on", !!(SQ.solo >> r & 1));
  });
}

function sqCell(c) {
  const r = +c.closest(".sq-row").dataset.r, k = +c.dataset.k, raw = SQ.pat[r][k], v = raw & 127;
  c.classList.toggle("on", v > 0); c.style.setProperty("--v", (v / 127).toFixed(2));
  c.classList.toggle("acc", v >= 125);
  c.classList.toggle("rev", v > 0 && !!(raw & 128));
}
function sqCells() { $$("#sqGrid .sq-c").forEach(sqCell); }

// disegno col mouse: il primo clic decide se si accende (step vuoto) o si spegne (step acceso), poi vale per tutti quelli sfiorati
function sqSet(c, v) {
  const r = +c.closest(".sq-row").dataset.r, k = +c.dataset.k;
  if (SQ.pat[r][k] === v) return;
  SQ.pat[r][k] = v; sqCell(c); sqPush();
  if (v > 0 && SQ.st && !SQ.st.running) { /* un colpo di prova non serve: i campioni si sentono dal nome della riga */ }
}
document.addEventListener("pointerdown", (e) => {
  const c = e.target.closest?.("#sqGrid .sq-c"); if (!c || e.button !== 0) return;
  e.preventDefault();
  const r = +c.closest(".sq-row").dataset.r, k = +c.dataset.k;
  if (e.altKey && (SQ.pat[r][k] & 127)) { sqSet(c, SQ.pat[r][k] ^ 128); return; } // Alt + clic: reverse acceso/spento sullo step
  SQ.paint = SQ.pat[r][k] > 0 ? 0 : 100;
  sqSet(c, SQ.paint);
});
document.addEventListener("pointermove", (e) => {
  if (SQ.paint === null || !(e.buttons & 1)) { SQ.paint = null; return; }
  const c = document.elementFromPoint(e.clientX, e.clientY)?.closest?.("#sqGrid .sq-c"); if (c) sqSet(c, SQ.paint);
});
document.addEventListener("pointerup", () => { SQ.paint = null; });
document.addEventListener("contextmenu", (e) => {
  const c = e.target.closest?.("#sqGrid .sq-c"); if (!c) return;
  e.preventDefault();
  const r = +c.closest(".sq-row").dataset.r, k = +c.dataset.k, raw = SQ.pat[r][k];
  const flag = raw & 128, set = (vel, rv) => sqSet(c, (vel > 0 ? vel : 100) | (rv ? 128 : 0));
  menu(e, [
    ["Accento (velocità massima)", () => set(127, flag)],
    ["Normale", () => set(100, flag)],
    ["Leggero", () => set(60, flag)],
    "-",
    [flag && raw & 127 ? "Reverse: spegni (suona in avanti)" : "Reverse: suona questo step al contrario", () => set(raw & 127, !flag)],
    ["Spegni lo step", () => sqSet(c, 0)],
  ]);
});
document.addEventListener("wheel", (e) => {
  const c = e.target.closest?.("#sqGrid .sq-c"); if (!c) return;
  const r = +c.closest(".sq-row").dataset.r, k = +c.dataset.k, raw = SQ.pat[r][k], v = raw & 127; if (!v) return;
  e.preventDefault();
  sqSet(c, Math.min(127, Math.max(10, v + (e.deltaY < 0 ? 12 : -12))) | (raw & 128));
}, { passive: false });

function sqStatus() {
  const s = SQ.st, b = $("#sqPlay"), t = $("#sqStat"); if (!b || !t) return;
  const run = !!s?.running;
  b.innerHTML = run ? "&#9632; FERMA" : "&#9654; AVVIA"; b.classList.toggle("on", run);
  t.textContent = !run ? "Fermo" : s.armed ? "Aspetta l'inizio della battuta…" : s.following ? `A tempo con il brano · ${s.bpm.toFixed(1)} BPM` : `Tempo libero · ${s.bpm.toFixed(1)} BPM`;
}

// chiamata a ogni stato del motore (da updateDrums)
window.seqTick = (s) => {
  if (!s.seq) return;
  SQ.st = s.seq;
  const ind = document.getElementById("seqInd");
  if (ind) {
    const run = s.seq.running, wait = run && s.seq.armed;
    ind.className = run ? (wait ? "wait" : "on") : "idle";
    ind.title = run ? (wait ? "Sequencer in attesa dell'inizio della battuta · clic per fermarlo" : "Sequencer in funzione · clic per fermarlo") : "Sequencer fermo · clic per avviarlo (il pattern si prepara dalla scheda SEQ)";
  }
  if (!SQ.view) return;
  sqStatus();
  const live = s.seq.running && !s.seq.armed;
  SQ.rowcols.forEach((cells, r) => {
    const step = live ? (s.seq.row_step?.[r] ?? -1) : -1;
    if (step !== SQ.rowprev[r]) {
      cells[SQ.rowprev[r]]?.classList.remove("ph");
      cells[step]?.classList.add("ph");
      SQ.rowprev[r] = step;
    }
  });
  // i nomi dei pad cambiano quando si carica un campione
  $$("#sqGrid .sq-n").forEach((e) => { const n = sqRowName(+e.dataset.r); if (e.textContent !== n) e.textContent = n; });
};

function seqView(on) {
  SQ.view = on;
  document.body.classList.toggle("view-seq", on);
  const b = document.querySelector('#nav [data-nav="seq"]'); if (b) b.classList.toggle("on", on);
  if (on) {
    document.querySelectorAll('#nav [data-nav="lib"], #nav [data-nav="mixer"]').forEach((x) => x.classList.remove("on"));
    if (!$("#sqGrid")) sqBuild();
    sqGrid(); requestAnimationFrame(() => window.dispatchEvent(new Event("resize")));
  } else {
    const m = document.querySelector(`#nav [data-nav="${window.__wantLib ? "lib" : "mixer"}"]`); if (m) m.classList.add("on");
  }
}

(function sqInit() {
  const nav = document.getElementById("nav"); if (!nav || !sqEl()) return;
  nav.querySelectorAll('[data-nav="lib"], [data-nav="mixer"]').forEach((b) => b.addEventListener("click", () => { if (SQ.view) { SQ.view = false; document.body.classList.remove("view-seq"); const sb = nav.querySelector('[data-nav="seq"]'); if (sb) sb.classList.remove("on"); } }));
  nav.querySelector('[data-nav="seq"]').onclick = () => seqView(!SQ.view);
  const ind = document.getElementById("seqInd");
  if (ind) ind.onclick = () => { const on = !(SQ.st?.running); inv("seq_run", { on }).catch((er) => toast(String(er))); if (SQ.st) SQ.st.running = on; };
  sqBuild();
  sqPush(); // il motore riparte con il pattern salvato
})();
