/* Layout senza jogwheel: il piatto (e il braccio) spariscono e al loro posto stanno i pad, il loop, la trasporto e i
   tasti rotondi (ANCHOR, GRID, QUANT, PFL). Con la modalita' ZOLTHAR (sezioni del brano) i riquadri prendono il posto dei pad.
   Si accende e spegne dalle Impostazioni → Interfaccia; nessun elemento viene ricreato, i nodi si spostano e tornano al loro posto. */
(() => {
  const KEY = "spinlab.nojog";
  const isOn = () => { try { return localStorage.getItem(KEY) !== "0"; } catch (e) { return true; } };

  const TABS = [["hc", "HOT CUE", ["hc0", "hc1"]], ["sec", "ZOLTHAR", ["sec"]], ["jump", "BEAT JUMP", ["jump"]], ["roll", "LOOP ROLL", ["roll"]], ["brake", "FRENO / REV", ["brake"]]];
  function addTabs(deck, pad) {
    const i = +deck.dataset.i, ch = pad.querySelector(".ch");
    if (!ch || ch.querySelector(".padtabs")) return;
    const row = document.createElement("div"); row.className = "padtabs";
    TABS.forEach(([k, label, modes]) => {
      const b = document.createElement("button"); b.type = "button"; b.dataset.tab = k; b.textContent = label;
      b.onclick = () => DK[i].setMode(modes[0]);
      row.append(b);
    });
    ch.append(row);
  }
  window.padTabsSync = (i) => {
    const m = decks[i]?.mode;
    document.querySelectorAll(`.deck[data-i="${i}"] .padtabs button`).forEach((b) => {
      const t = TABS.find((x) => x[0] === b.dataset.tab);
      b.classList.toggle("on", !!t && t[2].includes(m));
    });
  };

  /* striscia degli stem del deck (volume, muto, solo): lavora sul suo deck, indipendentemente dal deck scelto nel pannello STEMS */
  function addStems(deck) {
    const i = +deck.dataset.i, box = document.createElement("div"); box.className = "stmini";
    box.innerHTML = STEMS.map((s) => `<div class="smcol" data-k="${s.k}"><div class="sml"><span class="smi">${s.ic}</span><span class="smn">${s.n}</span></div><div class="knob" data-f="${s.k}" title="Volume dello stem · doppio clic: pieno"></div><div class="smms"><button class="m" data-m="${s.k}" title="Muto">M</button><button class="s" data-s="${s.k}" title="Solo">S</button></div></div>`).join("");
    // preset ACAPELLA / INSTRUMENTAL / ALL per questo deck (come nel pannello STEMS, che qui lascia il posto agli FX)
    const pre = document.createElement("div"); pre.className = "smpre";
    pre.innerHTML = `<button data-pp="acap" title="Solo la voce">ACAPELLA</button><button data-pp="inst" title="Tutto tranne la voce">INSTRUMENTAL</button><button data-pp="all" title="Tutti gli stem">ALL</button>`;
    box.append(pre);
    pre.querySelectorAll("button").forEach((b) => (b.onclick = () => {
      const dd = decks[i]; if (!dd?.stGains) return;
      dd.stGains = [...PRESETS[b.dataset.pp]]; dd.stGains.forEach((g, k) => { if (g > 0) dd.stMem[k] = 1; });
      touchStems(i); syncStems();
    }));
    const d = () => decks[i];
    const toggle = (k) => { if (d().stGains[k] > 0.001) { d().stMem[k] = d().stGains[k]; d().stGains[k] = 0; } else d().stGains[k] = d().stMem[k] || 1; touchStems(i); syncStems(); };
    box.querySelectorAll(".knob").forEach((f) => makeKnob(f, { value: 1, def: 1, onChange: (v) => { const k = +f.dataset.f; d().stGains[k] = v; if (v > 0.001) d().stMem[k] = v; touchStems(i); } }));
    box.querySelectorAll(".sml").forEach((x) => { x.onclick = () => toggle(+x.closest(".smcol").dataset.k); x.title = "Clic: escludi o riammetti questo stem"; });
    box.querySelectorAll("[data-m]").forEach((b) => (b.onclick = () => toggle(+b.dataset.m)));
    box.querySelectorAll("[data-s]").forEach((b) => (b.onclick = () => {
      const k = +b.dataset.s, g = d().stGains, solo = g.every((x, j) => (j === k ? x > 0.001 : x <= 0.001));
      for (let j = 0; j < 4; j++) if (g[j] > 0.001) d().stMem[j] = g[j];
      d().stGains = solo ? d().stMem.map((x) => x || 1) : g.map((_, j) => (j === k ? d().stMem[j] || 1 : 0));
      touchStems(i); syncStems();
    }));
    return box;
  }
  function syncStems() {
    document.querySelectorAll(".stmini").forEach((box) => {
      const i = +box.closest(".deck").dataset.i, d = decks[i]; if (!d?.stGains) return;
      box.querySelectorAll(".smcol").forEach((col) => {
        const k = +col.dataset.k, g = d.stGains[k];
        col.style.setProperty("--sc", stemCol(k));
        if (col._g !== g) { col._g = g; col.querySelector(".knob")._set(g); }
        col.classList.toggle("off", g <= 0.001);
        col.querySelector(".m").classList.toggle("on", g <= 0.001);
        col.querySelector(".s").classList.toggle("on", g > 0.001 && d.stGains.every((x, j) => j === k || x <= 0.001));
      });
      box.querySelectorAll(".smpre button").forEach((b) => b.classList.toggle("on", PRESETS[b.dataset.pp].every((x, k) => Math.abs(x - d.stGains[k]) < 0.01)));
    });
  }
  setInterval(syncStems, 400);

  function dock(deck) {
    const plat = deck.querySelector(".platter"), lcol = deck.querySelector(".lcol");
    if (!plat || !lcol) return;
    let d = plat.querySelector(":scope > .pdock");
    if (d) return;
    d = document.createElement("div"); d.className = "pdock";
    const cards = [...lcol.querySelectorAll(":scope > .card")], transport = lcol.querySelector(":scope > .transport");
    const pad = cards[0], loop = cards[1], sec = plat.querySelector(":scope > .secpanel");
    // ricordo dove tornano
    const home = (el, parent, before) => { el._home = { parent, before }; };
    [...cards, transport].forEach((el) => el && home(el, lcol, el.nextSibling));
    if (sec) home(sec, plat, sec.nextSibling);
    const btns = [...plat.querySelectorAll(":scope > .pbtn")];
    btns.forEach((b) => home(b, plat, b.nextSibling));
    // pad con dentro il box di ZOLTHAR al posto dei 4/8 pad
    if (pad) { addTabs(deck, pad); d.append(pad); if (sec) pad.querySelector(".hcgrid")?.after(sec); }
    if (!four()) d.append(addStems(deck));
    if (loop) d.append(loop);
    // ANCHOR / GRID / cuffia in colonna, accanto a CUE sopra PLAY, a loro volta accanto a SYNC e KEY
    const tg = document.createElement("div"); tg.className = "tgroup";
    const col = document.createElement("div"); col.className = "tbtns";
    btns.forEach((b) => col.append(b));
    tg.append(col); if (transport) tg.append(transport);
    deck.querySelector(".dmain").append(tg);
    plat.append(d);
    window.padTabsSync(+deck.dataset.i); syncStems();
  }

  const four = () => document.body.classList.contains("l4");
  /* con 4 deck la striscia degli stem lascia il deck (resta nel pannello STEMS); con 2 deck torna dov'era */
  function stemsInDeck(deck) {
    const d = deck.querySelector(".platter > .pdock"); if (!d) return;
    const has = d.querySelector(":scope > .stmini");
    if (four() && has) has.remove();
    else if (!four() && !has) { const loop = d.querySelector(":scope > .loopc"); const box = addStems(deck); if (loop) d.insertBefore(box, loop); else d.append(box); syncStems(); }
  }

  function undock(deck) {
    const plat = deck.querySelector(".platter"), d = plat?.querySelector(":scope > .pdock");
    if (!d) return;
    [...d.querySelectorAll(".card, .secpanel, .pbtn"), ...deck.querySelectorAll(".dmain > .tgroup .transport")].reverse().forEach((el) => {
      const h = el._home; if (!h) return;
      if (h.before && h.before.parentNode === h.parent) h.parent.insertBefore(el, h.before); else h.parent.append(el);
    });
    d.remove(); deck.querySelector(".dmain > .tgroup")?.remove();
  }

  /* scheda FX: al posto di STEMS (che ora sta in ogni deck) la scheda del pannello ospita gli effetti, con i comandi distribuiti */
  function fxTab(on) {
    const tab = document.querySelector('.ptabs button[data-pn="stems"]'), pane = document.getElementById("pn-stems"), box = document.getElementById("fxbox");
    if (!tab || !pane || !box) return;
    if (on) {
      if (!box._home) { box._home = { parent: box.parentNode, before: box.nextSibling }; tab._txt = tab.textContent; }
      tab.textContent = "FX"; pane.append(box);
      // le 5 manopole in una sola riga (la scheda e' bassa): le due nuove passano nella prima riga
      const r1 = box.querySelector(".fxknobs:not(.fxknobs2)"), r2 = box.querySelector(".fxknobs2");
      if (r1 && r2) [...r2.children].forEach((k) => r1.append(k));
    } else if (box._home) {
      const r1 = box.querySelector(".fxknobs:not(.fxknobs2)"), r2 = box.querySelector(".fxknobs2");
      if (r1 && r2) [...r1.children].slice(3).forEach((k) => r2.append(k));
      tab.textContent = tab._txt || "STEMS";
      const h = box._home; if (h.before && h.before.parentNode === h.parent) h.parent.insertBefore(box, h.before); else h.parent.append(box);
      box._home = null;
    }
  }

  /* con 4 deck gli FX hanno la loro scheda (FX) e il sampler resta pulito */
  function fx4(on) {
    const box = document.getElementById("fxbox"), pane = document.getElementById("pn-fx"); if (!box || !pane) return;
    if (on) { if (box.parentNode !== pane) { fxTab(false); pane.append(box); } }
    else if (box.parentNode === pane) { const lib = document.getElementById("libInfo"); lib.parentNode.insertBefore(box, lib); }
  }

  function apply(on) {
    document.body.classList.toggle("nojog", on);
    fx4(four());
    fxTab(on && !four());
    document.querySelectorAll(".deck").forEach((deck) => { if (on) { dock(deck); stemsInDeck(deck); } else undock(deck); });
    requestAnimationFrame(() => { window.dispatchEvent(new Event("resize")); });
  }

  /* con 4 deck il set di comandi sta fuori dalla scheda del deck: lo si rimette a posto mentre si sposta il resto, poi lo si ripiazza */
  const run = (on) => { window.homeDmain?.(); apply(on); window.placeDmain?.(); };
  window.nojogRefresh = () => run(isOn());
  window.addEventListener("DOMContentLoaded", () => {
    const chk = document.getElementById("noJog");
    if (chk) { chk.checked = isOn(); chk.onchange = () => { try { localStorage.setItem(KEY, chk.checked ? "1" : "0"); } catch (e) {} run(chk.checked); }; }
    run(isOn());
  });
  if (document.readyState !== "loading") { const chk = document.getElementById("noJog"); if (chk) { chk.checked = isOn(); chk.onchange = () => { try { localStorage.setItem(KEY, chk.checked ? "1" : "0"); } catch (e) {} run(chk.checked); }; } run(isOn()); }
})();
