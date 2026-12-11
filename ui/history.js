"use strict";
/* ============================================================ STORICO DELLA SERATA + TRACKLIST
   Un brano entra nello storico quando si e' sentito per almeno 20 secondi di fila su un deck (suona e il canale ha segnale): cosi'
   un caricamento, un cue o un'anteprima non contano. Ogni voce ha l'orario d'inizio. Le serate si dividono da sole dopo 6 ore di
   pausa, oppure col pulsante «Nuova serata». Si salvano nell'interfaccia (restano dopo la chiusura).
   Esportazione: copia, TXT e CSV. Gli orari relativi (00:00, 03:42...) partono dall'avvio della registrazione, se e' attiva, altrimenti
   dal primo brano: sono quelli che chiede Mixcloud per la tracklist. */

const HIS = { sessions: [], sel: null, w: [], AUDIBLE_MS: 20000, GAP_MS: 6 * 3600 * 1000, recWas: false, recStart: null };
try { HIS.sessions = JSON.parse(localStorage.getItem("spinlab.history") || "[]").filter((s) => s && Array.isArray(s.items)); } catch (e) { HIS.sessions = []; }
const hisSave = () => { try { localStorage.setItem("spinlab.history", JSON.stringify(HIS.sessions.slice(-100))); } catch (e) { /* spazio finito: non e' grave */ } };
const hisZ = (n) => String(n).padStart(2, "0");
const hisClock = (ms) => { const d = new Date(ms); return `${hisZ(d.getHours())}:${hisZ(d.getMinutes())}:${hisZ(d.getSeconds())}`; };
const hisDate = (ms) => { const d = new Date(ms); return `${hisZ(d.getDate())}/${hisZ(d.getMonth() + 1)}/${d.getFullYear()}`; };
const hisOff = (sec) => { sec = Math.max(0, Math.round(sec)); const h = Math.floor(sec / 3600); return (h ? h + ":" : "") + hisZ(Math.floor(sec / 60) % 60) + ":" + hisZ(sec % 60); };
const hisCur = () => HIS.sessions[HIS.sessions.length - 1] || null;

function hisNewSession(t) {
  const s = { id: t, start: t, rec: HIS.recStart, items: [] };
  HIS.sessions.push(s); HIS.sel = s.id; return s;
}
function hisLog(i, since) {
  const d = decks[i], s = d.snap || {};
  const path = s.path || d.trackPath; if (!path) return;
  let ses = hisCur();
  const last = ses?.items[ses.items.length - 1];
  if (!ses || (last && since - last.t > HIS.GAP_MS) || (!last && since - ses.start > HIS.GAP_MS)) ses = hisNewSession(since);
  // lo stesso brano di nuovo nei 5 minuti dopo (ricaricato, ripartito dal cue) non e' un brano nuovo
  if (last && last.path === path && since - last.t < 5 * 60 * 1000) return;
  ses.items.push({ t: since, deck: i, title: d.title_ || s.name || "", artist: d.meta?.artist || "", bpm: s.bpm_orig ? +(+s.bpm_orig).toFixed(1) : (d.meta?.bpm || 0), key: s.key_orig || d.meta?.key || "", path });
  if (HIS.recStart && !ses.rec) ses.rec = HIS.recStart;
  hisSave(); hisRender();
}

setInterval(() => {
  const now = Date.now();
  // inizio della registrazione: serve come zero della tracklist
  if (recOn && !HIS.recWas) { HIS.recStart = now; const c = hisCur(); if (c && now - (c.items.length ? c.items[c.items.length - 1].t : c.start) < HIS.GAP_MS && !c.rec) { c.rec = now; hisSave(); } }
  if (!recOn && HIS.recWas) HIS.recStart = null;
  HIS.recWas = recOn;
  for (let i = 0; i < activeDecks; i++) {
    const s = decks[i].snap, path = s?.loaded ? (s.path || decks[i].trackPath) : null;
    const w = HIS.w[i] || (HIS.w[i] = { path: null, since: 0, logged: false });
    if (w.path !== path) { w.path = path; w.since = 0; w.logged = false; }
    const audible = !!path && !!s.playing && (s.level || 0) > 0.02;
    if (!audible) { w.since = 0; continue; }
    if (!w.since) w.since = now;
    if (!w.logged && now - w.since >= HIS.AUDIBLE_MS) { w.logged = true; hisLog(i, w.since); }
  }
}, 1000);

/* ---------------------------------------------------------------- esportazione */
function hisBase(ses) { return ses.rec || (ses.items[0]?.t ?? ses.start); }
const hisName = (t) => (t.artist ? t.artist + " - " : "") + (t.title || "Senza titolo");
function hisTxt(ses, detailed) {
  const base = hisBase(ses);
  const head = `Tracklist · SpinLab · ${hisDate(ses.start)}\n`;
  return head + ses.items.map((t, k) => detailed
    ? `${hisOff((t.t - base) / 1000)}  [${hisClock(t.t)}]  ${hisName(t)}${t.key || t.bpm ? `  (${[t.key, t.bpm ? Math.round(t.bpm) + " BPM" : ""].filter(Boolean).join(", ")})` : ""}  · deck ${t.deck + 1}`
    : `${hisOff((t.t - base) / 1000)} ${hisName(t)}`).join("\n") + "\n";
}
function hisCsv(ses) {
  const base = hisBase(ses), q = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const rows = [["N", "Orario", "Tempo dall'inizio", "Deck", "Artista", "Titolo", "BPM", "Tonalita", "File"]];
  ses.items.forEach((t, k) => rows.push([k + 1, hisClock(t.t), hisOff((t.t - base) / 1000), t.deck + 1, t.artist, t.title, t.bpm || "", t.key, t.path]));
  return "﻿" + rows.map((r) => r.map(q).join(";")).join("\r\n") + "\r\n";
}
async function hisSaveFile(ses, ext) {
  const name = `Tracklist ${ses.start ? new Date(ses.start).toISOString().slice(0, 10) : ""}.${ext}`;
  const f = await T.dialog.save({ defaultPath: name, filters: [{ name: ext.toUpperCase(), extensions: [ext] }] });
  if (!f) return;
  try { await inv("write_text_file", { path: f, text: ext === "csv" ? hisCsv(ses) : hisTxt(ses, true) }); toast2(`Salvato: ${f}`); }
  catch (e) { toast("Non salvato: " + e); }
}

/* ---------------------------------------------------------------- pannello */
function hisRender() {
  const box = $("#hisList"); if (!box) return;
  const sel = $("#hisSes");
  const ses = HIS.sessions.find((s) => s.id === HIS.sel) || hisCur();
  if (ses) HIS.sel = ses.id;
  sel.innerHTML = HIS.sessions.slice().reverse().map((s) => `<option value="${s.id}" ${ses && s.id === ses.id ? "selected" : ""}>${hisDate(s.start)} · ${hisClock(s.start).slice(0, 5)} · ${s.items.length} brani</option>`).join("") || `<option>nessuna serata</option>`;
  const has = !!ses?.items.length;
  ["hisCopy", "hisTxt", "hisCsv"].forEach((id) => ($("#" + id).disabled = !has));
  $("#hisDel").disabled = !ses;
  if (!ses || !ses.items.length) { box.innerHTML = `<p class="hint">Qui compaiono i brani che suoni: un brano entra nello storico dopo 20 secondi che si sente su un deck. Ogni voce ha l'orario e il tempo dall'inizio della registrazione (o dal primo brano), pronti per la tracklist di Mixcloud.</p>`; return; }
  const base = hisBase(ses);
  box.innerHTML = ses.items.map((t, k) => `<div class="hisrow" data-k="${k}"><span class="hn">${k + 1}</span><span class="ho" title="Orario ${hisClock(t.t)}">${hisOff((t.t - base) / 1000)}</span>`
    + `<span class="hd" style="--c:${PAL[t.deck % 4].c}">${t.deck + 1}</span><span class="ht" data-noi18n title="${esc(hisName(t))}"><b>${esc(t.title || "Senza titolo")}</b><i>${esc(t.artist)}</i></span>`
    + `<span class="hm">${t.key ? `<em style="color:${camelotColor(t.key)}">${esc(t.key)}</em>` : ""}${t.bpm ? `<u>${Math.round(t.bpm)}</u>` : ""}</span><button class="hx" title="Toglie questo brano dallo storico">✕</button></div>`).join("");
  box.scrollTop = box.scrollHeight;
}

function hisBind() {
  $("#hisSes").onchange = (e) => { HIS.sel = +e.target.value; hisRender(); };
  $("#hisCopy").onclick = async () => {
    const ses = HIS.sessions.find((s) => s.id === HIS.sel); if (!ses) return;
    try { await navigator.clipboard.writeText(hisTxt(ses, false)); toast2("Tracklist copiata"); } catch (e) { toast("Non copiata: " + e); }
  };
  $("#hisTxt").onclick = () => { const s = HIS.sessions.find((x) => x.id === HIS.sel); if (s) hisSaveFile(s, "txt"); };
  $("#hisCsv").onclick = () => { const s = HIS.sessions.find((x) => x.id === HIS.sel); if (s) hisSaveFile(s, "csv"); };
  $("#hisNew").onclick = () => { const c = hisCur(); if (c && !c.items.length) { HIS.sel = c.id; hisRender(); return; } hisNewSession(Date.now()); hisSave(); hisRender(); };
  $("#hisDel").onclick = async () => {
    const s = HIS.sessions.find((x) => x.id === HIS.sel); if (!s) return;
    if (!(await askConfirm("Cancellare questa serata dallo storico?", `${hisDate(s.start)}: ${s.items.length} brani. I brani restano nella libreria.`, { ok: "Cancella", danger: true }))) return;
    HIS.sessions = HIS.sessions.filter((x) => x !== s); HIS.sel = null; hisSave(); hisRender();
  };
  $("#hisList").addEventListener("click", (e) => {
    const b = e.target.closest(".hx"); if (!b) return;
    const s = HIS.sessions.find((x) => x.id === HIS.sel); if (!s) return;
    s.items.splice(+b.closest(".hisrow").dataset.k, 1); hisSave(); hisRender();
  });
}
hisBind(); hisRender();
