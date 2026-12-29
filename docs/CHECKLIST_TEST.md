# Checklist di prova manuale (circa 25 minuti)

Le prove automatiche (`python tools/audit.py`, `node tools/ui_fire.js`, `cargo test --lib`) coprono il cablaggio e i crash del motore.
Qui restano solo le cose che servono orecchie, occhi o hardware. Segna ogni voce; se qualcosa non va, il registro degli errori è
`%APPDATA%\com.spinlab.dj\crash.log` (panic del motore ed errori JS, con data in secondi Unix).

## Avvio e libreria (3 min)
- [ ] L'app parte senza messaggi di errore; libreria vuota o con le sole cartelle scelte
- [ ] Trascina 3 brani (mp3, wav, flac): caricano su deck 1, 2, 3; le forme d'onda e la griglia compaiono
- [ ] Un file corrotto o non audio: messaggio d'errore, nessun blocco

## Deck (6 min)
- [ ] Play, pausa, CUE (tieni premuto), hot cue 1–8, cancella un hot cue
- [ ] Loop (auto, ½ ×2, esci), beat jump, loop roll, freno / reverse / spin
- [ ] Tempo ±8 % e ±50 %, keylock acceso e spento, key shift
- [ ] SYNC tra due deck: restano in fase per 1 minuto
- [ ] Jog: scratch, pitch bend, slip
- [ ] 4 deck: carica e suona il 3 e il 4

## Mixer ed effetti (4 min)
- [ ] EQ a 3 bande e kill, trim, fader canale, crossfader (tutte e tre le curve)
- [ ] Color FX, Beat FX (tutti gli effetti del selettore), FX part select con stem pronti
- [ ] Cue / PFL in cuffia, volume master, limiter: nessuno scricchiolio ai picchi

## Stem, sampler, batteria (4 min)
- [ ] Stem: voce / batteria / strumenti muti uno alla volta
- [ ] Sampler: trascina un file su un pad, suona, CUE del sampler
- [ ] Drums: pad, due pagine, volume, sequencer play/stop

## Funzioni avanzate (5 min)
- [ ] AUTOMIX: due transizioni complete
- [ ] Registrazione: avvia, ferma, il file si apre
- [ ] Cronologia: la tracklist elenca i brani suonati
- [ ] Cambio dispositivo audio (WASAPI / ASIO) a brano fermo e a brano in riproduzione
- [ ] Chiudi e riapri: tema, mappatura, playlist e posizione delle finestre tornano come prima

## Controller (se disponibile)
- [ ] FLX10: pad per ogni sezione, selettore effetti, jog display, EQ, fader all'avvio
- [ ] Un controller generico: MIDI learn di un pulsante e di una manopola, Esporta mappatura (file + appunti), Importa
- [ ] Spegni l'app: i LED del controller si spengono

## Prima di una release
- [ ] `python tools/audit.py` → «TOTALE problemi: 0»
- [ ] `cargo test --lib` (con il trucco del manifest) → tutti passati (`ableton_link_follow_and_lead_tempo` è instabile)
- [ ] Installer su una cartella pulita: libreria senza playlist, primo avvio senza errori
