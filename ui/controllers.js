"use strict";
/* ============================================================ PROFILI DEI CONTROLLER
   La cartella controllers/ contiene un profilo (mappatura MIDI) per ogni controller noto: derivano dai mapping di Mixxx
   (GPL, convertiti con tools/mixxx2spinlab.py). Quando se ne collega uno, all'avvio o dopo, compare una finestra col nome,
   l'immagine e lo stato (collegato / non collegato), con il pulsante per applicare la mappatura.
   Immagine: se esiste controllers/img/<id>.webp|png|jpg si usa quella, altrimenti un disegno generico del tipo di controller. */

const CTL = { index: [], ports: new Set(), shown: null, hidden: new Set(JSON.parse(localStorage.getItem("spinlab.ctlhide") || "[]")), first: true };
const ctlNorm = (s) => (s || "").toLowerCase().replace(/midi(in|out)?\s*\d*/g, "").replace(/[^a-z0-9]+/g, "");

// il profilo che meglio corrisponde al nome di una porta MIDI (vince il nome piu' lungo, cosi' «DDJ-SB2» batte «DDJ-SB»)
function ctlFind(port) {
  const p = ctlNorm(port); let best = null, bl = 0;
  if (p.length < 3) return null;
  for (const e of CTL.index) for (const m of e.match) {
    const n = ctlNorm(m);
    if (n.length >= 4 && (p.includes(n) || (p.length >= 5 && n.includes(p))) && n.length > bl) { best = e; bl = n.length; }
  }
  return best;
}
const ctlPortOf = (e) => [...CTL.ports].find((p) => ctlFind(p)?.id === e.id);

/* ---------------------------------------------------------------- disegno generico */
function ctlSvg(l) {
  const dk = Math.max(1, Math.min(4, l.decks || 2)), jog = l.jog, W = 360, H = 170;
  const body = "#1a1a22", edge = "#3a384a", dim = "#2a2937", acc = "var(--accent)";
  let s = `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg"><rect x="4" y="4" width="${W - 8}" height="${H - 8}" rx="12" fill="${body}" stroke="${edge}" stroke-width="2"/>`;
  const side = dk >= 2 ? [[70], [W - 70]] : [[W / 2]];
  const mx = W / 2;
  // mixer al centro
  s += `<rect x="${mx - 36}" y="14" width="72" height="${H - 28}" rx="6" fill="${dim}"/>`;
  for (let k = 0; k < 4; k++) s += `<circle cx="${mx - 22 + (k % 2) * 44}" cy="${32 + Math.floor(k / 2) * 22}" r="7" fill="#0b0b10" stroke="${edge}"/>`;
  if (l.fader !== false) for (let k = 0; k < 2; k++) s += `<rect x="${mx - 24 + k * 38}" y="78" width="10" height="46" rx="3" fill="#0b0b10"/><rect x="${mx - 27 + k * 38}" y="${96 - k * 10}" width="16" height="8" rx="2" fill="${acc}"/>`;
  if (l.xfader !== false) s += `<rect x="${mx - 28}" y="${H - 34}" width="56" height="8" rx="3" fill="#0b0b10"/><rect x="${mx - 8}" y="${H - 37}" width="16" height="14" rx="2" fill="${acc}"/>`;
  // piatti o pad ai lati
  for (const [cx] of side) {
    if (jog) s += `<circle cx="${cx}" cy="64" r="44" fill="#0b0b10" stroke="${edge}" stroke-width="2"/><circle cx="${cx}" cy="64" r="30" fill="none" stroke="${dim}" stroke-width="2"/><circle cx="${cx}" cy="64" r="6" fill="${acc}"/>`;
    else for (let r = 0; r < 2; r++) for (let c = 0; c < 4; c++) s += `<rect x="${cx - 40 + c * 21}" y="${22 + r * 21}" width="17" height="17" rx="3" fill="${l.pads ? acc : dim}" opacity="${l.pads ? .75 : 1}"/>`;
    for (let c = 0; c < 4; c++) s += `<rect x="${cx - 40 + c * 21}" y="${jog ? 122 : 74}" width="17" height="17" rx="3" fill="${l.pads || jog ? acc : dim}" opacity=".6"/>`;
    s += `<rect x="${cx - 40}" y="${H - 28}" width="22" height="14" rx="4" fill="#0b0b10" stroke="${edge}"/><rect x="${cx - 12}" y="${H - 28}" width="22" height="14" rx="4" fill="#0b0b10" stroke="${edge}"/>`;
  }
  return s + `</svg>`;
}

/* ---------------------------------------------------------------- finestra «controller collegato» */
function ctlImg(box, e) {
  box.innerHTML = ctlSvg(e.layout || {});
  const urls = ["webp", "png", "jpg"].map((x) => `controllers/img/${e.id}.${x}`);
  const next = () => {
    const u = urls.shift(); if (!u) return;
    const im = new Image();
    im.onload = () => { box.innerHTML = ""; box.appendChild(im); };
    im.onerror = next; im.alt = e.name; im.src = u;
  };
  next();
}

function ctlCard(e, port) {
  let c = $("#ctlCard");
  if (!c) {
    c = document.createElement("dialog"); c.id = "ctlCard";
    c.innerHTML = `<div class="ctlimg"></div><h2 class="ctlname"></h2><div class="ctlst"><i></i><span></span></div><p class="hint ctlinfo"></p>
      <label class="ctlhide"><input type="checkbox"> Non mostrare più per questo controller</label>
      <div class="btns"><button class="ctlclose">Chiudi</button><button class="ctlapply primary">Applica la mappatura</button></div>`;
    document.body.appendChild(c);
    c.querySelector(".ctlclose").onclick = () => ctlClose();
    c.querySelector(".ctlapply").onclick = async () => { await ctlApply(CTL.shown.e.id, true); ctlRefresh(); };
    c.addEventListener("close", () => { CTL.shown = null; });
  }
  CTL.shown = { e, port };
  c.querySelector(".ctlname").textContent = e.name;
  ctlImg(c.querySelector(".ctlimg"), e);
  c.querySelector(".ctlhide input").checked = false;
  ctlRefresh();
  if (!c.open) c.show();
}

// aggiorna lo stato mostrato (collegato o no, mappatura attiva o da applicare)
function ctlRefresh() {
  const c = $("#ctlCard"); if (!c || !CTL.shown) return;
  const e = CTL.shown.e, port = ctlPortOf(e), on = !!port, active = MM.profile === e.id;
  c.querySelector(".ctlst").className = "ctlst " + (on ? "on" : "off");
  c.querySelector(".ctlst span").textContent = on ? `Collegato · ${port}` : "Non collegato";
  c.querySelector(".ctlinfo").textContent = active ? `La mappatura di questo controller è attiva (${e.n} assegnazioni). Puoi correggerla nelle impostazioni, sezione MIDI.` : `Mappatura pronta: ${e.n} assegnazioni (play, cue, hot cue, loop, volume, EQ, filtro, crossfader, pitch, jog, libreria…). Quello che non è assegnato si completa con il Learn.`;
  const ap = c.querySelector(".ctlapply"); ap.hidden = active; ap.disabled = !on;
}

function ctlClose() {
  const c = $("#ctlCard"); if (!c) return;
  if (c.querySelector(".ctlhide input").checked && CTL.shown) { CTL.hidden.add(CTL.shown.e.id); localStorage.setItem("spinlab.ctlhide", JSON.stringify([...CTL.hidden])); }
  c.close();
}

/* ---------------------------------------------------------------- applica un profilo */
async function ctlApply(id, ask) {
  const e = CTL.index.find((x) => x.id === id); if (!e) return false;
  if (ask && MM.bindings.length && MM.profile !== id && !(await askConfirm("Sostituire la mappatura MIDI attuale?", `Le ${MM.bindings.length} assegnazioni di adesso verranno sostituite con quelle di «${e.name}». Esporta la mappatura prima, se vuoi conservarla.`, { ok: "Sostituisci", danger: true }))) return false;
  try {
    const t = await (await fetch(`controllers/${id}.json`)).text();
    loadMapText(t);
    MM.profile = id; MM.learn = null; MM.pend = null; MM.bindings.forEach((b) => (b._led = undefined));
    saveMap(); renderMap();
    const p = ctlPortOf(e);
    if (p && MM.out === undefined) {
      // l'uscita dei LED e' quella dello STESSO controller (con piu' dispositivi MIDI collegati la prima della lista puo' essere un'altra)
      try {
        const o = await inv("midi_out_info"), n = (s) => s.toLowerCase().replace(/midi(in|out)\d*\s*/g, "").replace(/[()]/g, "").trim();
        const g = o.ports.find((x) => n(x) === n(p)) || o.ports.find((x) => ctlFind(x)?.id === e.id);
        if (g) { MM.out = g; await inv("midi_out_select", { name: g }).catch(() => {}); saveMap(); }
      } catch (err) { /* porte non leggibili */ }
      refreshMidiPane();
    }
    toast2(`Mappatura «${e.name}» applicata`);
    ctlList();
    return true;
  } catch (err) { toast("Profilo non caricato: " + err.message); return false; }
}

/* ---------------------------------------------------------------- rilevamento dei controller */
async function ctlPoll() {
  let ports = [];
  try { ports = await inv("midi_ports"); } catch (e) { return; }
  const now = new Set(ports), fresh = ports.filter((p) => !CTL.ports.has(p));
  CTL.ports = now;
  if (CTL.shown) ctlRefresh();
  for (const p of fresh) {
    const e = ctlFind(p);
    if (!e || CTL.hidden.has(e.id) || CTL.shown) continue;
    ctlCard(e, p);
    break;
  }
}

/* ---------------------------------------------------------------- elenco nelle impostazioni MIDI */
function ctlList() {
  const sel = $("#ctlSel"); if (!sel) return;
  const cur = MM.profile, port = [...CTL.ports].map(ctlFind).find(Boolean);
  sel.innerHTML = `<option value="">— scegli un controller (${CTL.index.length}) —</option>` + CTL.index.map((e) => `<option value="${e.id}" ${e.id === (cur || port?.id) ? "selected" : ""}>${esc(e.name)}${e.id === cur ? " ✓" : ""}</option>`).join("");
  $("#ctlCur").textContent = cur ? `Attivo: ${CTL.index.find((e) => e.id === cur)?.name || cur}` : port ? `Rilevato: ${port.name}` : "";
}

(async () => {
  try { CTL.index = await (await fetch("controllers/index.json")).json(); } catch (e) { return; }
  ctlList();
  // profilo aggiornato dopo l'ultima volta che e' stato applicato: si ricarica da solo (l'uscita MIDI si riabbina al controller)
  setTimeout(() => {
    const e = CTL.index.find((x) => x.id === MM.profile);
    if (e && (e.rev || 0) > (MM.rev || 0)) ctlApply(e.id, false);
  }, 2500);
  $("#ctlApply")?.addEventListener("click", () => { const id = $("#ctlSel").value; if (id) ctlApply(id, true); });
  ctlPoll(); setInterval(ctlPoll, 2500);
})();
