/* ABLETON LINK: tempo e fase dei battiti condivisi con altri programmi e dispositivi sulla rete locale.
   Pulsante LINK in alto (accanto a VERT / PARALLEL) con un pannello: accensione, modo (SEGUI / GUIDA), partecipanti, tempo,
   indicatore dei battiti, allineamento e correzione di fase. Le impostazioni si ricordano fra un avvio e l'altro. */
(() => {
  const KEY = "spinlab.link";
  const cfg = (() => { try { return { on: false, mode: 0, offset: 0, ...(JSON.parse(localStorage.getItem(KEY)) || {}) }; } catch (e) { return { on: false, mode: 0, offset: 0 }; } })();
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch (e) { /* niente spazio: pazienza */ } };
  const send = () => { save(); return inv("link_set", { enabled: cfg.on, mode: cfg.mode, offsetMs: cfg.offset }).catch(() => {}); };
  let info = null, pop = null, timer = 0;

  const btn = document.createElement("button");
  btn.id = "linkBtn"; btn.className = "ico lnkbtn"; btn.setAttribute("aria-haspopup", "dialog");
  btn.innerHTML = `<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><circle cx="8" cy="12" r="3.4" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="16" cy="12" r="3.4" fill="none" stroke="currentColor" stroke-width="1.8"/></svg><b data-noi18n>LINK</b><em data-noi18n></em>`;
  btn.title = "Ableton Link: sincronizza tempo e battiti con altri programmi e dispositivi sulla stessa rete";
  const anchor = document.getElementById("ovBtn") || document.getElementById("vwBtn");
  if (!anchor) return;
  anchor.after(btn);

  function paintBtn() {
    btn.classList.toggle("on", !!info?.enabled);
    btn.querySelector("em").textContent = info?.enabled ? (info.peers ? String(info.peers) : "·") : "";
  }

  async function poll() {
    try { info = await inv("link_state"); } catch (e) { info = null; }
    if (info && !info.available) { btn.remove(); stop(); return; }
    paintBtn();
    if (pop) paintPop();
  }
  const run = () => { stop(); timer = setInterval(poll, pop ? 100 : 700); poll(); };
  const stop = () => { clearInterval(timer); timer = 0; };

  function paintPop() {
    if (!pop || !info) return;
    const q = (s) => pop.querySelector(s);
    q("[data-r=on]").checked = !!info.enabled;
    q("[data-r=peers]").textContent = !info.enabled ? "Spento" : info.peers ? `${info.peers} ${info.peers === 1 ? "altro partecipante" : "altri partecipanti"}` : "Nessun altro partecipante in rete";
    const tempo = q("[data-r=tempo]"); if (document.activeElement !== tempo) tempo.value = info.tempo ? info.tempo.toFixed(2) : "";
    q("[data-r=beats]").querySelectorAll("i").forEach((d, k) => d.classList.toggle("on", !!info.enabled && Math.floor(info.beat) === k));
    pop.querySelectorAll("[data-mode]").forEach((b) => b.classList.toggle("on", +b.dataset.mode === cfg.mode));
    q("[data-r=modehelp]").textContent = cfg.mode === 0
      ? "I deck con SYNC acceso seguono tempo e battiti di Link. Il tempo si cambia da qualsiasi partecipante, anche da qui."
      : "Il deck guida di SpinLab decide il tempo e lo passa a Link: gli altri lo seguono. I battiti si allineano con ALLINEA.";
    q("[data-r=align]").disabled = !info.enabled;
    pop.classList.toggle("off", !info.enabled);
  }

  function openPop() {
    if (pop) { closePop(); return; }
    pop = document.createElement("div");
    pop.id = "linkPop"; pop.setAttribute("role", "dialog");
    pop.innerHTML = `
      <div class="lkh"><span>ABLETON LINK</span><label class="lkon"><input type="checkbox" data-r="on"><i></i></label></div>
      <div class="lkpeers" data-r="peers"></div>
      <div class="lkbody">
        <div class="lkrow"><label>Tempo</label><input data-r="tempo" type="number" min="20" max="999" step="0.1"><span>BPM</span></div>
        <div class="lkbeats" data-r="beats" title="Battito corrente nella battuta di Link"><i></i><i></i><i></i><i></i></div>
        <div class="lkmodes"><button data-mode="0" title="I deck con SYNC seguono Link">SEGUI LINK</button><button data-mode="1" title="Il deck guida di SpinLab comanda il tempo di Link">GUIDA LINK</button></div>
        <div class="lkhelp" data-r="modehelp"></div>
        <div class="lkrow"><button data-r="align" title="Porta la battuta di Link in fase con quella del deck guida in riproduzione. Sposta la linea del tempo di tutti i partecipanti.">ALLINEA LINK AL DECK GUIDA</button></div>
        <div class="lkrow"><label title="Se i battiti degli altri risultano in anticipo o in ritardo, compensa la latenza dell'uscita audio">Correzione di fase</label><input data-r="offset" type="number" min="-500" max="500" step="1" value="${cfg.offset}"><span>ms</span></div>
      </div>`;
    document.body.appendChild(pop);
    const r = btn.getBoundingClientRect();
    pop.style.top = r.bottom + 8 + "px"; pop.style.left = Math.max(8, Math.min(innerWidth - 330, r.right - 320)) + "px";
    pop.addEventListener("pointerdown", (e) => e.stopPropagation());
    pop.addEventListener("keydown", (e) => e.stopPropagation());
    pop.querySelector("[data-r=on]").onchange = async (e) => { cfg.on = e.target.checked; await send(); poll(); };
    pop.querySelectorAll("[data-mode]").forEach((b) => (b.onclick = async () => { cfg.mode = +b.dataset.mode; await send(); paintPop(); }));
    pop.querySelector("[data-r=tempo]").onchange = (e) => { const v = +e.target.value; if (v >= 20 && v <= 999) inv("link_tempo", { bpm: v }).catch(() => {}); };
    pop.querySelector("[data-r=align]").onclick = async () => { const ok = await inv("link_align").catch(() => false); (ok ? toast2 : toast)(ok ? "Link allineato al deck guida" : "Serve un deck in riproduzione con la griglia"); };
    pop.querySelector("[data-r=offset]").onchange = async (e) => { cfg.offset = Math.max(-500, Math.min(500, +e.target.value || 0)); e.target.value = cfg.offset; await send(); };
    run(); paintPop();
    setTimeout(() => document.addEventListener("pointerdown", outside, true), 0);
  }
  function outside(e) { if (pop && !pop.contains(e.target) && !btn.contains(e.target)) closePop(); }
  function closePop() { document.removeEventListener("pointerdown", outside, true); pop?.remove(); pop = null; run(); }

  btn.onclick = (e) => { e.stopPropagation(); openPop(); };
  // all'avvio ripristina le ultime impostazioni (Link parte spento se non era acceso)
  if (cfg.on) send().then(run); else { send(); run(); }
})();
