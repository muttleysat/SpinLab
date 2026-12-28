"""Prova dei colori dei pad del DDJ-FLX10: python pad_palette.py <giro 0..3>
Ogni giro accende i 32 pad (4 deck x 8) con i valori giro*32 .. giro*32+31: deck1 pad1..8 = i primi 8, deck2 i secondi 8, ecc.
SpinLab deve essere chiuso."""
import sys, time, rtmidi
r = int(sys.argv[1]) if len(sys.argv) > 1 else 0
out = rtmidi.MidiOut()
ports = out.get_ports()
i = next(k for k, n in enumerate(ports) if "FLX10" in n)
out.open_port(i)
CH = [0x97, 0x99, 0x9b, 0x9d]
for d in range(4):
    for p in range(8):
        out.send_message([CH[d], p, r * 32 + d * 8 + p])
print(f"giro {r}: valori {r*32}..{r*32+31}. Deck1 = {r*32}..{r*32+7}, deck2 = {r*32+8}.., deck3 = {r*32+16}.., deck4 = {r*32+24}.. (pad 1..8 da sinistra)")
time.sleep(float(sys.argv[2]) if len(sys.argv) > 2 else 30)
for d in range(4):
    for p in range(8):
        out.send_message([CH[d], p, 0])
