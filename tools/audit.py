"""Audit statico di coerenza: comandi inv() vs Rust, #id vs index.html, profili controller."""
import re, glob, json, sys, os
os.chdir(os.path.join(os.path.dirname(__file__), ".."))
bad = 0
def rep(t, items):
    global bad
    if items:
        bad += len(items); print(f"\n[{t}] {len(items)}")
        for i in items[:60]: print("  ", i)
js = {f: open(f, encoding="utf-8").read() for f in glob.glob("ui/*.js")}
html = open("ui/index.html", encoding="utf-8").read()
# 1) comandi
rs = open("src-tauri/src/lib.rs", encoding="utf-8").read()
m = re.search(r"generate_handler!\[(.*?)\]\)", rs, re.S)
cmds = set(re.findall(r"[A-Za-z_][A-Za-z0-9_:]*", m.group(1))) if m else set()
cmds = {c.split("::")[-1] for c in cmds}
used = {}
for f, t in js.items():
    for n in re.findall(r"\binv\(\s*[\"'`]([a-z_0-9]+)[\"'`]", t): used.setdefault(n, set()).add(os.path.basename(f))
rep("inv() verso comando Rust non registrato", [f"{n} ({', '.join(sorted(v))})" for n, v in sorted(used.items()) if n not in cmds])
# 2) id
ids = set(re.findall(r'\bid="([^"]+)"', html))
for f, t in js.items():  # id creati da JS
    ids |= set(re.findall(r'\bid="([A-Za-z0-9_\-]+)"', t))
    ids |= set(re.findall(r'\.id\s*=\s*[\"\']([A-Za-z0-9_\-]+)[\"\']', t))
miss = {}
for f, t in js.items():
    if f.endswith(("i18n.js",)): continue
    for n in re.findall(r"""(?:\$|\$\$|getElementById|querySelector)\(\s*["'`]#([A-Za-z][\w\-]*)["'`]""", t):
        if n not in ids: miss.setdefault(n, set()).add(os.path.basename(f))
rep("#id usato in JS ma assente in index.html", [f"#{n} ({', '.join(sorted(v))})" for n, v in sorted(miss.items())])
# 3) profili
idx = json.load(open("ui/controllers/index.json", encoding="utf-8"))
lst = idx if isinstance(idx, list) else idx.get("controllers", idx)
import subprocess
try: acts = set(subprocess.run(["node", "tools/ui_harness.js", "acts"], capture_output=True, text=True, check=True).stdout.split())
except Exception as e: print("(azioni non verificate: node non disponibile)"); acts = None
for c in lst:
    p = f"ui/controllers/{c['id']}.json"
    if not os.path.exists(p): rep("profilo mancante", [p]); continue
    j = json.load(open(p, encoding="utf-8"))
    bl = j.get("bindings", [])
    seen = {}; dup = []; unk = []
    for b in bl:
        key = (b["k"], b.get("sh", False), b.get("ly", ""))
        if key in seen: dup.append(f"{c['id']}: {b['k']} -> {seen[key]} e {b['a']}")
        seen[key] = b["a"]
        if acts is not None and b["a"] not in acts: unk.append(f"{c['id']}: {b['a']}")
    rep("binding duplicati (stesso tasto/shift/layer)", dup)
    rep("azione sconosciuta in profilo", unk)
print("\nTOTALE problemi:", bad); sys.exit(1 if bad else 0)
