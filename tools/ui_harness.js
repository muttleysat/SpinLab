// Carica ui/midi.js in un ambiente finto (nessuna finestra) ed espone ACT. Uso: node tools/ui_harness.js [acts|fire]
const vm = require("vm"), fs = require("fs"), path = require("path");
const root = path.join(__dirname, "..");
const calls = [], out = {};
function stub(name = "stub") {
  const f = function () { return stub(name + "()"); };
  return new Proxy(f, {
    get(t, k) {
      if (k === Symbol.toPrimitive) return () => 0;
      if (k === "then") return undefined;
      if (k === "length") return 0;
      if (k === Symbol.iterator) return function* () {};
      if (k === "toString" || k === "valueOf") return () => "0";
      if (k === "style" || k === "dataset" || k === "classList" || k === "value") return k === "value" ? "0" : stub(name + "." + String(k));
      return stub(name + "." + String(k));
    },
    set() { return true; }, apply() { return stub(name + "()"); }, construct() { return stub(name); },
  });
}
const sandbox = { __out: out,
  console, setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {}, requestAnimationFrame: () => 0,
  performance: { now: () => 0 }, Math, JSON, Date, Map, Set, Array, Object, Number, String, Promise, RegExp, Error, parseInt, parseFloat, isNaN, Infinity, NaN,
  document: stub("document"), window: undefined, navigator: stub("navigator"), localStorage: { getItem: () => null, setItem() {} },
  inv: (c, a) => { calls.push([c, a]); return Promise.resolve(null); }, T: stub("T"), toast: stub("toast"), $: () => stub("$"), $$: () => [],
  decks: [0, 1, 2, 3].map(() => ({ dur: 0, pos: 0, snap: {}, secJump() {}, secStep() {}, rollBase: 1, fx: { wet: 0 }, sendFx() {}, mode: "hc", padMode: "hc" })), ROLL_MUL: [1, 2, 4, 8, 16, 32, 64, 128], dc: stub("dc"), activeDecks: 4, DK: stub("DK"), currentPos: () => 0,
};
sandbox.window = sandbox;
const ctx = vm.createContext(new Proxy(sandbox, { has: () => true, get: (t, k) => (k in t ? t[k] : (typeof k === "string" && /^[A-Z_]+$/.test(k) ? undefined : stub(String(k)))) , set: (t, k, v) => { t[k] = v; return true; } }));
let src = fs.readFileSync(path.join(root, "ui/midi.js"), "utf8");
src += "\n;try{buildActions();}catch(e){__out.err=String(e && e.stack || e)}\n;__out.ACT = ACT; __out.MM = MM;";
try { vm.runInContext(src, ctx, { filename: "midi.js" }); } catch (e) { console.error("ERRORE caricando midi.js:", e.message.split("\n")[0]); }
module.exports = { ctx, calls, out };
if (require.main === module) {
  const ACT = out.ACT || {}; if (out.err && typeof out.err === "string") console.error("buildActions:", out.err);
  if (process.argv[2] === "acts") { console.log(Object.keys(ACT).join("\n")); }
  else console.log(Object.keys(ACT).length, "azioni");
}
