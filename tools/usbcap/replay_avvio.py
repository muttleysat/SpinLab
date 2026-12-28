"""Riproduce sul DDJ-FLX10 l'avvio registrato di VirtualDJ: MIDI (SysEx, LED) + report HID dei display.
Uso: python replay_avvio.py <avvio.pkl> [secondi]   (VirtualDJ chiuso)
avvio.pkl: lista di (t, dev, ep, tr, info, fn, dati, ext) dei pacchetti non isocroni della cattura."""
import pickle, sys, time
import hid, rtmidi

pk = pickle.load(open(sys.argv[1], "rb"))
dur = float(sys.argv[2]) if len(sys.argv) > 2 else 30.0
T0 = 4.52   # inizio della sequenza di avvio nella cattura

ev = []   # (t, tipo, dati)
for t, dev, ep, tr, info, fn, data, ext in pk:
    if dev != 14 or not data or t < T0 or t > T0 + dur: continue
    if ep == 5:
        ev.append((t - T0, "hid", bytes(data)))
    elif ep == 3:
        cur = bytearray()
        for i in range(0, len(data) - 3, 4):
            cin = data[i] & 15; b = data[i + 1:i + 4]
            if cin == 4: cur += b
            elif cin in (5, 6, 7):
                cur += b[:{5: 1, 6: 2, 7: 3}[cin]]
                ev.append((t - T0, "midi", bytes(cur))); cur = bytearray()
            elif cin in (8, 9, 0xB, 0xC, 0xD, 0xE):
                n = 2 if cin in (0xC, 0xD) else 3
                ev.append((t - T0, "midi", bytes(b[:n - 0]) if False else bytes(data[i + 1:i + 1 + n])))
ev.sort(key=lambda e: e[0])
print(len(ev), "eventi,", sum(1 for e in ev if e[1] == "midi"), "MIDI")

mo = rtmidi.MidiOut()
port = [i for i, n in enumerate(mo.get_ports()) if "DDJ-FLX10" in n][0]
mo.open_port(port)
h = hid.device(); h.open(0x2B73, 0x0041)
print("aperto", h.get_product_string())
t0 = time.perf_counter()
for t, k, d in ev:
    dt = t - (time.perf_counter() - t0)
    if dt > 0: time.sleep(dt)
    if k == "hid":
        if h.write(b'\x00' + d) < 0: print("errore HID:", h.error()); break
    else:
        mo.send_message(list(d))
# mantiene vivo il collegamento: ultimo stato dei 4 deck a ~60 Hz + battito SysEx ogni 200 ms
last = {}
for t, k, d in ev:
    if k == "hid" and d[1] == 0x21: last[d[0]] = d
hb = bytes([0xF0, 0x00, 0x40, 0x05, 0x00, 0x00, 0x04, 0x01, 0x00, 0x50, 0x00, 0xF7])
hold = float(sys.argv[3]) if len(sys.argv) > 3 else 40.0
print("tengo il collegamento attivo per", hold, "s")
tend = time.perf_counter() + hold
n = 0
while time.perf_counter() < tend:
    for d in last.values(): h.write(b'\x00' + d)
    if n % 12 == 0: mo.send_message(list(hb))
    n += 1
    time.sleep(1 / 60)
print("finito")
h.close(); mo.close_port()
