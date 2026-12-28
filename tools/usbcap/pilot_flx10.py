"""Prova: mostra sul display del deck 1 del DDJ-FLX10 un titolo, una copertina e una waveform NOSTRI.
Parte dall'avvio registrato di VirtualDJ (stesso handshake, stesse posizioni di cue/beatgrid) e sostituisce
titolo (0x39), copertine JPEG (0x33 240x240, 0x2b 80x80) e waveform dettagliata (0x38).

Uso: python pilot_flx10.py <avvio.pkl> <audio> [copertina.png|jpg] [titolo] [secondi_di_mantenimento]
VirtualDJ chiuso. Servono: hidapi, python-rtmidi, numpy, pillow, ffmpeg nel PATH."""
import io, pickle, subprocess, sys, time
import numpy as np
from PIL import Image, ImageDraw
import hid, rtmidi

pkl, audio = sys.argv[1], sys.argv[2]
cover = sys.argv[3] if len(sys.argv) > 3 and sys.argv[3] != "-" else None
title = sys.argv[4] if len(sys.argv) > 4 else "SPINLAB"
hold = float(sys.argv[5]) if len(sys.argv) > 5 else 60.0
DECK = 0x10
T0, TLOAD = 4.52, 9.1

# ---------- waveform dall'audio: 3 bande a 75 Hz ----------
raw = subprocess.run(["ffmpeg", "-v", "error", "-i", audio, "-ac", "1", "-ar", "22050", "-f", "s16le", "-"],
                     capture_output=True, check=True).stdout
x = np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768
hop = 22050 // 75
nfr = len(x) // hop
fr = x[:nfr * hop].reshape(nfr, hop)
win = np.hanning(hop)
spec = np.abs(np.fft.rfft(fr * win, axis=1))
freqs = np.fft.rfftfreq(hop, 1 / 22050)
bands = []
for lo, hi in ((20, 200), (200, 2000), (2000, 10000)):
    m = (freqs >= lo) & (freqs < hi)
    bands.append(np.sqrt((spec[:, m] ** 2).mean(1)))
B = np.stack(bands, 1)
B = np.sqrt(B / (np.percentile(B, 99.5, axis=0) + 1e-9)).clip(0, 1)
N = 34904                       # numero di campioni del template: allunga/accorcia l'audio su questa lunghezza
src = np.linspace(0, nfr - 1, N // 2)
half = np.stack([np.interp(src, np.arange(nfr), B[:, c]) for c in range(3)], 1) * 250
wf = np.zeros((N, 3), np.uint8)
for k in range(N):
    wf[k, 0] = half[min((k + 1) // 2, len(half) - 1), 0]
    wf[k, 1] = half[min(k // 2, len(half) - 1), 1]
    wf[k, 2] = half[min(k // 2, len(half) - 1), 2]
wf_stream = N.to_bytes(3, "little") + wf.tobytes()

# ---------- copertine ----------
if cover:
    img = Image.open(cover).convert("RGB")
else:
    img = Image.new("RGB", (240, 240))
    d = ImageDraw.Draw(img)
    for y in range(240): d.line([(0, y), (240, y)], fill=(20 + y // 3, 40, 160 - y // 3))
    d.ellipse([40, 40, 200, 200], outline=(255, 255, 255), width=6)
    d.text((72, 112), "SpinLab", fill=(255, 255, 255))
side = min(img.size)
img = img.crop(((img.width - side) // 2, (img.height - side) // 2, (img.width + side) // 2, (img.height + side) // 2))
def jpeg(n):
    b = io.BytesIO(); img.resize((n, n), Image.LANCZOS).save(b, "JPEG", quality=85, progressive=False, subsampling=0)
    return b.getvalue()
j240, j80 = jpeg(240), jpeg(80)
cov240 = len(j240).to_bytes(3, "little") + j240
cov80 = len(j80).to_bytes(2, "little") + j80

# ---------- pacchetti ----------
pk = pickle.load(open(pkl, "rb"))
def chunks(typ, data, deck=DECK):
    n = (len(data) + 121) // 122
    return [bytes([deck, typ, i & 255, i >> 8, n & 255, n >> 8]) + data[(i - 1) * 122:i * 122].ljust(122, b"\0") for i in range(1, n + 1)]

orig = [(t, bytes(d)) for t, dev, ep, tr, info, fn, d, ext in pk if dev == 14 and ep == 5 and d]
text_orig = b"".join(d[6:] for t, d in orig if d[0] == DECK and d[1] == 0x39 and t >= TLOAD)
def tm(ms): return bytes([ms // 60000, ms // 1000 % 60, ms % 1000 & 255, (ms % 1000) >> 8])
CUES = [(20000, 0x2a, "Intro"), (60000, 0x25, "Drop"), (90000, 0x01, "Break"), (150000, 0x20, "Outro")]
text_new = bytes([0]) + b"HOTCUES".ljust(31, b"\0")
for ms, col, name in CUES: text_new += bytes([col]) + name.encode().ljust(31, b"\0")
text_new = text_new.ljust(len(text_orig), b"\0")
cue_orig = b"".join(d[6:] for t, d in orig if d[0] == DECK and d[1] == 0x30 and t >= TLOAD)
cue_new = cue_orig[:4] + b"".join(bytes([1, col]) + tm(ms) for ms, col, name in CUES)
repl = {0x33: chunks(0x33, cov240), 0x2b: chunks(0x2b, cov80), 0x38: chunks(0x38, wf_stream) + chunks(0x38, wf_stream),
        0x39: chunks(0x39, text_new), 0x30: chunks(0x30, cue_new)}
EMPTY = {(dk, k): chunks(k, c, dk) for dk in (0x20, 0x30, 0x40) for k, c in ((0x33, cov240), (0x2b, cov80))}
times = {k: [t for t, d in orig if d[0] == DECK and d[1] == k and t >= TLOAD] for k in repl}
ev = []
for t, d in orig:
    if t < T0: continue
    if d[0] == DECK and d[1] in repl and t >= TLOAD: continue
    if (d[0], d[1]) in EMPTY: continue
    ev.append((t - T0, "hid", d))
for (dk, k), pl in EMPTY.items():
    ts = [t for t, d in orig if d[0] == dk and d[1] == k]
    for i, p in enumerate(pl):
        ev.append(((ts[i] if i < len(ts) else ts[-1] + 0.002 * (i - len(ts) + 1)) - T0, "hid", p))
for k, pl in repl.items():
    ts = times[k]; step = (ts[-1] - ts[0]) / max(len(ts) - 1, 1)
    for i, p in enumerate(pl):
        t = ts[i] if i < len(ts) else ts[-1] + (i - len(ts) + 1) * step
        ev.append((t - T0, "hid", p))
for t, dev, ep, tr, info, fn, data, ext in pk:
    if dev != 14 or not data or t < T0 or ep != 3: continue
    cur = bytearray()
    for i in range(0, len(data) - 3, 4):
        cin = data[i] & 15; b = data[i + 1:i + 4]
        if cin == 4: cur += b
        elif cin in (5, 6, 7):
            cur += b[:{5: 1, 6: 2, 7: 3}[cin]]; ev.append((t - T0, "midi", bytes(cur))); cur = bytearray()
        elif cin in (8, 9, 0xB, 0xC, 0xD, 0xE):
            ev.append((t - T0, "midi", bytes(data[i + 1:i + 1 + (2 if cin in (0xC, 0xD) else 3)])))
ev.sort(key=lambda e: e[0])
end = max(t for t, k, d in ev if k == "hid" and d[0] == DECK and d[1] in repl) + 1
ev = [e for e in ev if e[0] <= end + 2]
print(len(ev), "eventi; copertina", len(j240), "byte; waveform", N, "campioni; titolo:", title)

mo = rtmidi.MidiOut(); mo.open_port([i for i, n in enumerate(mo.get_ports()) if "DDJ-FLX10" in n][0])
h = hid.device(); h.open(0x2B73, 0x0041)
t0 = time.perf_counter()
for t, k, d in ev:
    dt = t - (time.perf_counter() - t0)
    if dt > 0: time.sleep(dt)
    if k == "hid": h.write(b"\x00" + d)
    else: mo.send_message(list(d))
last = {}
for t, k, d in ev:
    if k == "hid" and d[1] == 0x21: last[d[0]] = d
hb = [0xF0, 0x00, 0x40, 0x05, 0x00, 0x00, 0x04, 0x01, 0x00, 0x50, 0x00, 0xF7]
print("caricato; tengo attivo per", hold, "s")
tend = time.perf_counter() + hold; n = 0
while time.perf_counter() < tend:
    for d in last.values(): h.write(b"\x00" + d)
    if n % 12 == 0: mo.send_message(hb)
    n += 1; time.sleep(1 / 60)
h.close(); mo.close_port()
print("finito")
