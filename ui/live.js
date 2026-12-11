"use strict";
/* ============================================================ DIRETTA
   L'uscita master (e un'immagine fissa o uno sfondo scuro come video) va in diretta a un server RTMP o RTMPS: Mixcloud Live, YouTube, Twitch,
   Facebook o un server qualsiasi (anche locale, per provare senza account). Il lavoro lo fa il motore (stream.rs, con FFmpeg); qui ci sono le
   impostazioni (Impostazioni → DIRETTA, salvate su questo computer, chiave compresa) e l'indicatore LIVE accanto a REC. */

const LIVE_SERVICES = {
  mixcloud: ["Mixcloud Live", "rtmp://rtmp.mixcloud.com/broadcast", "Serve un abbonamento Mixcloud Pro. Crei la diretta su mixcloud.com/live/new e copi qui la chiave (si puo' riusare). Mixcloud ha le licenze per i mix dei DJ."],
  youtube: ["YouTube Live", "rtmp://a.rtmp.youtube.com/live2", "Dal pannello «Diretta» di YouTube Studio copia la chiave della diretta. Controlla le regole di YouTube sulla musica protetta: i set DJ possono essere silenziati."],
  twitch: ["Twitch", "rtmp://live.twitch.tv/app", "La chiave sta nel pannello creatori di Twitch. La musica commerciale e' a rischio: Twitch ha un Programma DJ con un catalogo di brani; verifica le condizioni."],
  facebook: ["Facebook Live", "rtmps://live-api-s.facebook.com:443/rtmp/", "Crea la diretta da «Produttore di dirette» e copia la chiave. Le dirette DJ possono essere silenziate o interrotte per i diritti musicali."],
  local: ["Server locale (prova)", "rtmp://127.0.0.1:1935/live", "Per provare senza nessun account: avvia un server RTMP sul computer (per esempio MediaMTX) e guarda la diretta con un lettore a questo indirizzo. Chiave a piacere."],
  custom: ["Altro server RTMP", "", "Un server RTMP o RTMPS qualsiasi: scrivi l'indirizzo e la chiave."],
};
const LIVE_STATE_TXT = { off: "Spenta", connecting: "Connessione in corso…", live: "In diretta", reconnecting: "Connessione persa: riprovo…", error: "Errore" };

const LIVE = { cfg: { service: "mixcloud", url: LIVE_SERVICES.mixcloud[1], key: "", audio: 192, video: "image", image: "" }, st: null, busy: false };
try { const j = JSON.parse(localStorage.getItem("spinlab.live") || "null"); if (j && LIVE_SERVICES[j.service]) Object.assign(LIVE.cfg, j); } catch (e) {}
const liveSave = () => { try { localStorage.setItem("spinlab.live", JSON.stringify(LIVE.cfg)); } catch (e) {} };
const liveOn = () => !!LIVE.st && ["connecting", "live", "reconnecting"].includes(LIVE.st.state);

function liveFill() {
  const c = LIVE.cfg;
  $("#liveSvc").innerHTML = Object.entries(LIVE_SERVICES).map(([k, v]) => `<option value="${k}" ${k === c.service ? "selected" : ""}>${v[0]}</option>`).join("");
  $("#liveUrl").value = c.url; $("#liveKey").value = c.key; $("#liveAudio").value = String(c.audio); $("#liveVideo").value = c.video; $("#liveImg").value = c.image || "";
  $("#liveHint").textContent = LIVE_SERVICES[c.service][2];
  $("#liveImgRow").hidden = c.video === "none";
}
function liveRender() {
  const s = LIVE.st || { state: "off" }, on = liveOn(), ind = $("#liveInd");
  ind.className = on ? (s.state === "live" ? "on" : "wait") : s.state === "error" ? "err" : "idle";
  $("#liveTime").textContent = on ? mmss(s.secs || 0) : "";
  ind.title = on ? `${LIVE_STATE_TXT[s.state]} · clic per fermare la diretta` : "Diretta: clic per avviarla con le ultime impostazioni (si scelgono in Impostazioni → DIRETTA)";
  $("#liveStart").hidden = on; $("#liveStop").hidden = !on;
  ["liveSvc", "liveUrl", "liveKey", "liveAudio", "liveVideo", "liveImg", "liveImgPick"].forEach((id) => ($("#" + id).disabled = on));
  const bits = [LIVE_STATE_TXT[s.state] || s.state];
  if (on) bits.push(mmss(s.secs || 0));
  if (s.state === "live") bits.push(`${Math.round(s.kbps)} kbps`, `velocità ${s.speed.toFixed(2)}×`);
  if (s.retries) bits.push(`tentativi ${s.retries}`);
  if (s.dropped) bits.push(`audio scartato: ${s.dropped} blocchi`);
  const st = $("#liveStat"); st.textContent = "";
  bits.forEach((b, i) => { if (i) st.append(" · "); const sp = document.createElement("span"); sp.textContent = b; st.append(sp); });
  $("#liveStat").className = "livestat " + (s.state === "live" ? "ok" : s.state === "error" ? "bad" : on ? "wait" : "");
  $("#liveErr").textContent = s.error ? s.error : ""; $("#liveErr").hidden = !s.error;
}
async function livePoll() {
  try { LIVE.st = await inv("live_status"); } catch (e) { /* motore non pronto */ }
  liveRender();
}
async function liveStart() {
  const c = LIVE.cfg;
  if (!c.url.trim()) { toast("Scrivi l'indirizzo del server"); openSettingsTab("live"); return; }
  if (!c.key.trim() && c.service !== "local") { toast("Manca la chiave della diretta"); openSettingsTab("live"); return; }
  if (LIVE.busy) return; LIVE.busy = true;
  try {
    await inv("live_start", { cfg: { url: c.url.trim(), key: c.key.trim(), audio_kbps: +c.audio, video: c.video, image: c.video === "none" ? "" : c.image.trim(), video_kbps: 600 } });
    toast2("Diretta avviata: la connessione al server puo' richiedere qualche secondo");
  } catch (e) { toast(String(e)); }
  LIVE.busy = false; livePoll();
}
async function liveStop() {
  if (LIVE.busy) return; LIVE.busy = true;
  try { await inv("live_stop"); toast2("Diretta terminata"); } catch (e) { toast(String(e)); }
  LIVE.busy = false; LIVE.st = null; livePoll();
}
const openSettingsTab = (t) => { try { openAudioSettings(t); } catch (e) { /* le impostazioni non sono ancora pronte */ } };

function liveInit() {
  if (!$("#liveSvc")) return;
  liveFill();
  $("#liveSvc").onchange = () => { const k = $("#liveSvc").value; LIVE.cfg.service = k; if (LIVE_SERVICES[k][1]) LIVE.cfg.url = LIVE_SERVICES[k][1]; liveSave(); liveFill(); };
  $("#liveUrl").onchange = () => { LIVE.cfg.url = $("#liveUrl").value.trim(); if (LIVE.cfg.url !== LIVE_SERVICES[LIVE.cfg.service][1]) LIVE.cfg.service = Object.keys(LIVE_SERVICES).find((k) => LIVE_SERVICES[k][1] === LIVE.cfg.url) || "custom"; liveSave(); liveFill(); };
  $("#liveKey").onchange = () => { LIVE.cfg.key = $("#liveKey").value.trim(); liveSave(); };
  $("#liveKeyShow").onchange = () => { $("#liveKey").type = $("#liveKeyShow").checked ? "text" : "password"; };
  $("#liveAudio").onchange = () => { LIVE.cfg.audio = +$("#liveAudio").value; liveSave(); };
  $("#liveVideo").onchange = () => { LIVE.cfg.video = $("#liveVideo").value; liveSave(); liveFill(); };
  $("#liveImg").onchange = () => { LIVE.cfg.image = $("#liveImg").value.trim(); liveSave(); };
  $("#liveImgPick").onclick = async () => {
    try {
      const r = await T.dialog.open({ multiple: false, filters: [{ name: "Immagini", extensions: ["png", "jpg", "jpeg", "bmp"] }] });
      if (r) { LIVE.cfg.image = Array.isArray(r) ? r[0] : r; $("#liveImg").value = LIVE.cfg.image; liveSave(); }
    } catch (e) { toast(String(e)); }
  };
  $("#liveStart").onclick = liveStart;
  $("#liveStop").onclick = liveStop;
  $("#liveInd").onclick = async () => {
    if (liveOn()) { if (await askConfirm("Fermare la diretta?", "Chi ti sta ascoltando perde il collegamento.", { ok: "Ferma" })) liveStop(); }
    else liveStart();
  };
  livePoll();
  setInterval(() => { if (liveOn() || !$("#audioDlg").hidden || document.getElementById("audioDlg")?.open) livePoll(); }, 1000);
}
liveInit();
