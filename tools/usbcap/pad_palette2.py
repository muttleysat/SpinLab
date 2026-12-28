"""python pad_palette2.py <r 0..7> [secondi]: i pad del deck 1 e deck 2 con i valori r*16 .. r*16+15 (deck1 = primi 8, deck2 = secondi 8)."""
import sys, time, rtmidi
r = int(sys.argv[1]); sec = float(sys.argv[2]) if len(sys.argv) > 2 else 240
out = rtmidi.MidiOut(); ports = out.get_ports()
out.open_port(next(k for k, n in enumerate(ports) if "FLX10" in n))
CH = [0x97, 0x99]
for d in range(2):
    for p in range(8):
        out.send_message([CH[d], p, r * 16 + d * 8 + p])
time.sleep(sec)
for d in range(2):
    for p in range(8):
        out.send_message([CH[d], p, 0])
