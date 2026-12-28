"""Riproduce sul DDJ-FLX10 i pacchetti HID dei display registrati con USBPcap (prova del protocollo).
Uso: python replay_flx10.py <file.pkl> [secondi]   (VirtualDJ e altri programmi che usano il controller vanno chiusi)
Il .pkl e' una lista di (tempo, pacchetto da 128 byte) prodotta dagli script di analisi."""
import pickle, sys, time
import hid

pk = pickle.load(open(sys.argv[1], "rb"))
dur = float(sys.argv[2]) if len(sys.argv) > 2 else 12.0
h = hid.device()
h.open(0x2B73, 0x0041)
print("aperto:", h.get_product_string())
t0 = time.perf_counter()
n = 0
for t, d in pk:
    if t > dur: break
    dt = t - (time.perf_counter() - t0)
    if dt > 0: time.sleep(dt)
    r = h.write(bytes(d))
    n += 1
    if r < 0:
        print("errore scrittura:", h.error()); break
print("inviati", n, "pacchetti")
h.close()
