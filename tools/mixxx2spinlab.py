#!/usr/bin/env python3
"""Converte un mapping MIDI di Mixxx (*.midi.xml) in un profilo controller di SpinLab (JSON).

Uso:  python tools/mixxx2spinlab.py "Pioneer-DDJ-400.midi.xml" [-o ui/controllers/pioneer-ddj-400.json]

I mapping di Mixxx (https://github.com/mixxxdj/mixxx, cartella res/controllers) sono sotto GPL v2 o successiva,
compatibile con la GPL v3 di SpinLab: i profili generati ne derivano e vanno distribuiti con la stessa licenza.

Cosa converte:
  - i collegamenti diretti (play, cue, hot cue, loop, volume, EQ, filtro, crossfader, pitch, libreria...)
  - le funzioni dello script riconosciute dal nome (shift, jog, tocco del jog, sync, quantize...)
  - i valori dei LED (<outputs>) quando usano lo stesso messaggio del tasto
Cosa NON converte: la logica scritta nel JavaScript (pad con banchi, FX a piu' pagine...). Quei controlli sono
elencati nel rapporto finale, cosi' si possono assegnare a mano con il MIDI learn.
"""
import argparse, json, re, sys, xml.etree.ElementTree as ET
from pathlib import Path

# ---- tabelle di traduzione: chiave di Mixxx -> azione di SpinLab (senza il prefisso "dN.") ----
DECK_BTN = {
    "play": "play", "cue_default": "cue", "cue_gotoandplay": "cue", "cue_simple": "cue",
    "sync_enabled": "sync", "pfl": "pfl", "LoadSelectedTrack": "load", "eject": "eject",
    "loop_in": "loopin", "loop_out": "loopout", "reloop_toggle": "loop", "reloop_andstop": "loop", "loop_enabled": "loop",
    "loop_halve": "loophalf", "loop_double": "loopdbl", "beatjump_forward": "jumpf", "beatjump_backward": "jumpb",
    "reverse": "rev", "reverseroll": "rev", "keylock": "keylock", "quantize": "quant", "slip_enabled": "slip",
    "rateRange": "range",
}
for _n in range(1, 9):
    DECK_BTN[f"hotcue_{_n}_activate"] = f"hot{_n}"
    DECK_BTN[f"hotcue_{_n}_clear"] = f"hotclr{_n}"
DECK_ABS = {"volume": "vol", "rate": "tempo", "super1": "filter", "pregain": "trim"}
EQ_PARAM = {"parameter1": "low", "parameter2": "mid", "parameter3": "hi"}
# funzioni dello script (confronto sul nome senza prefisso, minuscolo): contengono -> azione e tipo
SCRIPT_HINTS = [
    (r"shift(pressed|button)?$", "shift", "btn"),
    (r"jogtouch|jogtouched|wheeltouch", "jogtouch", "btn"),
    (r"jogturn|wheelturn|jogwheel|jog$", "jog", "rel"),
    (r"temposlider(msb)?$|pitchslider(msb)?$|temposliderhigh", "tempo", "abs14"),
    (r"^sync(pressed)?$|syncbutton", "sync", "btn"),
    (r"togglequantize|quantize(pressed)?$", "quant", "btn"),
    (r"cycletemporange|temporange", "range", "btn"),
    (r"keylock", "keylock", "btn"),
    (r"loadselectedtrack|loadtrack", "load", "btn"),
    (r"slip(pressed)?$", "slip", "btn"),
]
SCRIPT_IGNORE = re.compile(r"lsb$|temposliderlsb|pitchsliderlsb|midi?init|shutdown|incomingdata", re.I)
# uscite (LED): chiave Mixxx -> azione
LED_KEYS = {"play_indicator": "play", "play": "play", "cue_indicator": "cue", "cue_default": "cue", "sync_enabled": "sync",
            "pfl": "pfl", "loop_enabled": "loop", "quantize": "quant", "keylock": "keylock", "slip_enabled": "slip",
            "track_loaded": None, "reverse": "rev"}
for _n in range(1, 9):
    LED_KEYS[f"hotcue_{_n}_enabled"] = f"hot{_n}"


def slug(s):
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")


def num(s, default=0):
    s = (s or "").strip()
    try:
        return int(s, 0)
    except ValueError:
        return default


def deck_of(group):
    m = re.match(r"\[Channel(\d)\]", group or "")
    if m:
        return int(m.group(1)) - 1
    m = re.match(r"\[(?:Equalizer|QuickEffect)Rack\d_\[Channel(\d)\]", group or "")
    return int(m.group(1)) - 1 if m else None


def msg_key(status, midino):
    hi, ch = status & 0xF0, status & 15
    kind = {0x80: "n", 0x90: "n", 0xB0: "c", 0xE0: "p"}.get(hi)
    return None if kind is None else f"{kind}:{ch}:{0 if kind == 'p' else midino}"


def classify(group, key, opts):
    """-> (azione, tipo) oppure (None, motivo)."""
    d = deck_of(group)
    pre = f"d{d}." if d is not None else ""
    low = {o.lower() for o in opts}
    if group == "[Master]":
        t = {"crossfader": "xfader", "headGain": "phones", "headMix": "cuemix", "gain": "master"}.get(key)
        return (t, "abs") if t else (None, f"master/{key}")
    if group == "[Library]":
        if key in ("MoveVertical", "ScrollVertical"):
            return "browse", "rel"
        if key in ("GoToItem", "LoadSelectedTrack"):
            return "browseload", "btn"
        return None, f"libreria/{key}"
    if d is None:
        return None, f"{group}/{key}"
    if group.startswith("[EqualizerRack"):
        t = EQ_PARAM.get(key)
        return (pre + t, "abs") if t else (None, f"eq/{key}")
    if group.startswith("[QuickEffectRack"):
        return (pre + "filter", "abs") if key == "super1" else (None, f"quickeffect/{key}")
    if key in DECK_ABS:
        return pre + DECK_ABS[key], "abs"
    if key in DECK_BTN:
        return pre + DECK_BTN[key], "btn"
    if "script-binding" in low:
        fn = key.split(".")[-1].lower()
        if SCRIPT_IGNORE.search(fn):
            return None, "lsb"
        for pat, act, kind in SCRIPT_HINTS:
            if re.search(pat, fn):
                return (act if act == "shift" else pre + act), kind
        return None, f"script/{key}"
    return None, f"{group}/{key}"


def convert(path):
    root = ET.parse(path).getroot()
    info = root.find("info")
    name = (info.findtext("name") if info is not None else None) or Path(path).stem
    bindings, skipped, seen = [], [], set()
    for c in root.iter("control"):
        group, key = c.findtext("group") or "", c.findtext("key") or ""
        status, midino = num(c.findtext("status")), num(c.findtext("midino"))
        o_el = c.find("options")
        opts = [e.tag for e in o_el] if o_el is not None else []
        low = {o.lower() for o in opts}
        k = msg_key(status, midino)
        if k is None:
            skipped.append((c.findtext("description") or key, "messaggio non supportato"))
            continue
        act, kind = classify(group, key, opts)
        if act is None:
            if kind != "lsb":
                skipped.append((c.findtext("description") or key, kind))
            continue
        if "fourteen-bit-lsb" in low:
            continue                      # SpinLab legge l'LSB da solo (CC + 32) quando il modo e' abs14
        if kind == "abs" and "fourteen-bit-msb" in low:
            mode = "abs14"
        elif kind == "abs14":
            mode = "abs14" if k.startswith("c:") else "abs"
        elif kind == "abs":
            mode = "abs"
        elif kind == "rel":
            mode = "absd" if "diff" in low else "reloff" if "script-binding" in low else "rel"
        else:
            mode = "btn"
        if (act, k) in seen:
            continue
        seen.add((act, k))
        bindings.append({"a": act, "k": k, "m": mode, "sh": False, "ly": "", "port": "", "ledOn": 127, "ledOff": 0})
    # LED: valori on/off dichiarati da Mixxx, se il LED usa lo stesso messaggio del tasto
    leds = 0
    by = {}
    for b in bindings:
        by.setdefault(b["a"], []).append(b)
    for o in root.iter("output"):
        group, key = o.findtext("group") or "", o.findtext("key") or ""
        d = deck_of(group)
        t = LED_KEYS.get(key)
        if d is None or not t:
            continue
        k = msg_key(num(o.findtext("status")), num(o.findtext("midino")))
        for b in by.get(f"d{d}.{t}", []):
            if b["k"] == k and b["m"] == "btn":
                b["ledOn"] = num(o.findtext("on"), num(o.findtext("maximum"), 127)) or 127
                b["ledOff"] = num(o.findtext("off"), num(o.findtext("minimum"), 0))
                leds += 1
    # nomi con cui riconoscere la porta MIDI del controller (id del controller nell'XML e nome del mapping)
    match = []
    for el in root.iter("controller"):
        if el.get("id"):
            match.append(el.get("id"))
    match.append(name)
    acts = {b["a"] for b in bindings}
    layout = {"decks": len({a.split(".")[0] for a in acts if re.match(r"d\d\.", a)}) or 2,
              "jog": any(a.endswith(".jog") for a in acts), "pads": any(re.search(r"\.hot\d$", a) for a in acts),
              "fader": any(a.endswith(".vol") for a in acts), "xfader": "xfader" in acts}
    prof = {"v": 1, "id": slug(name), "name": name, "source": "Mixxx " + Path(path).name, "match": list(dict.fromkeys(match)),
            "layout": layout, "out": None, "ledColor": False, "jogTicks": 800, "ignore": [], "bindings": bindings}
    return prof, skipped, leds


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("xml", help="file .midi.xml, oppure con --all la cartella res/controllers di Mixxx")
    ap.add_argument("-o", "--out")
    ap.add_argument("--all", action="store_true", help="converte tutti i .midi.xml della cartella e scrive index.json (nella cartella -o)")
    ap.add_argument("--min", type=int, default=10, help="con --all: scarta i profili con meno assegnazioni (predefinito 10)")
    a = ap.parse_args()
    if a.all:
        out = Path(a.out or "ui/controllers")
        out.mkdir(parents=True, exist_ok=True)
        index, seen_ids = [], set()
        for f in sorted(Path(a.xml).glob("*.midi.xml")):
            try:
                prof, skipped, leds = convert(f)
            except Exception as e:
                print("errore", f.name, e)
                continue
            if len(prof["bindings"]) < a.min or prof["id"] in seen_ids:
                continue
            seen_ids.add(prof["id"])
            (out / (prof["id"] + ".json")).write_text(json.dumps(prof, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
            index.append({"id": prof["id"], "name": prof["name"], "match": prof["match"], "layout": prof["layout"], "n": len(prof["bindings"])})
        (out / "index.json").write_text(json.dumps(index, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
        print(f"{len(index)} profili in {out}")
        return
    prof, skipped, leds = convert(a.xml)
    out = Path(a.out) if a.out else Path(a.xml).with_suffix("").with_suffix(".json")
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(prof, indent=1, ensure_ascii=False), encoding="utf-8")
    print(f"{prof['name']}: {len(prof['bindings'])} assegnazioni ({leds} con LED), {len(skipped)} controlli non convertiti -> {out}")
    groups = {}
    for d, why in skipped:
        groups.setdefault(why, []).append(d)
    for why, ds in sorted(groups.items(), key=lambda x: -len(x[1]))[:15]:
        print(f"   non convertito x{len(ds)}: {why}")


if __name__ == "__main__":
    sys.exit(main())
