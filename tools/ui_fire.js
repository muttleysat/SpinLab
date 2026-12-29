// Invoca ogni azione MIDI con valori limite e segnala le eccezioni.
const { out } = require("./ui_harness.js");
let bad = 0, n = 0;
const vals = { btn: [[true], [false], [true, 1], [undefined]], abs: [[0], [1], [0.5], [-1], [2], [NaN]], rel: [[1], [-1], [0], [100], [-100]] };
for (const a of Object.values(out.ACT || {})) {
  for (const args of vals[a.kind] || [[]]) {
    n++;
    try { const r = a.fn(...args); if (r && r.catch) r.catch(() => {}); } catch (e) { bad++; if (bad < 40) console.log(`${a.id} (${a.kind}) ${JSON.stringify(args)}: ${String(e.message).slice(0, 100)}`); }
  }
  try { a.lit && a.lit(); } catch (e) { bad++; if (bad < 40) console.log(`${a.id} lit(): ${String(e.message).slice(0, 100)}`); }
}
console.log(`${n} chiamate, ${bad} eccezioni`);
