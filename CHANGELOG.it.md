# Novità di SpinLab DJ

[English](CHANGELOG.md) · **Italiano**

## 0.5.0 — 29 dicembre 2026

### Pioneer DDJ-FLX10
- **Mappatura completa** dell'FLX10: jog e scratch, fader del pitch (14 bit), EQ, **trim**, filtro, fader di canale, crossfader, stem (voce, strumentale, batteria), cue/play con LED lampeggianti come in VirtualDJ e **tutte le sezioni dei pad**: hot cue (con i colori del brano), PAD FX, beat jump, loop roll, sampler, **drums** (SHIFT + hot cue) e **sezioni** (SHIFT + sampler). Premere un tasto di modalità cambia anche il pannello a schermo; i LED si accendono solo per la sezione attiva.
- **Display dei jog** (sperimentali, si avviano con `SPINLAB_FLXDISP=1`): waveform, copertina (il logo di SpinLab se il brano non ne ha), hot cue e tempi sul controller; i tasti di modalità, le frecce PAGE e il selettore del Beat FX (nome dell'effetto sullo schermo) rispondono come con VirtualDJ. Fader e manopole del controller si leggono all'avvio e alla chiusura di SpinLab tutti i LED si spengono.
- Uscita **ASIO a 24 bit** (le cuffie del controller passano dal suo driver ASIO).
- **Beat FX**: gli scatti del selettore sono gli effetti del controller (Low Cut Echo, Trans, Enigma Jet, Flanger, Phaser, Mobius TRI); selettore canale 1-4, MIC e MASTER; ON/OFF e livello. **FX PART SELECT**: tutti e tre i tasti accesi = effetto su tutto il brano; spegnerne uno esclude quella parte (servono gli stem).

### Pad ed effetti
- **PAD FX** (prima freno/reverse): freno, spinback, reverse e lo slicer **Beatgrid** di VirtualDJ in cinque schemi (shuffle, stutter, stutter lungo, ping-pong, taglio).
- **Loop roll a otto pad** (da 1/8 di battito fino a 16), a ritenuta come sui Pioneer: il primo pad avvia il loop, gli altri lo accorciano o allungano, ripremere il pad attivo lo ferma. Il brano si ferma durante il roll e il roll non fa mai slip.
- **Hot cue: 16 per brano** in due pagine (i tasti PAGE del controller; le frecce restano accese fuori dalla prima pagina), con colori vivaci automatici quando ne crei più d'uno.
- **Pad della batteria sul controller** con due pagine da otto e un colore diverso per ogni pad; la manopola del volume del sampler regola il volume della batteria con la scheda DRUMS aperta.
- **PFL del sampler**: tasto CUE sul sampler per ascoltare i pad in cuffia.
- Manopola **trim** su tutti e quattro i canali (−12…+12 dB), mappata sui controller della libreria (dal «pregain» di Mixxx).
- **Tempo reset** riporta il pitch a zero in modo graduale.

### Suono e controller
- **Auto gain** acceso di default e più alto (riferimento −9 LUFS); il crossfader non è più 3 dB più basso al centro.
- Corretti gli **alti dell'EQ** in 26 profili di controller importati (il nome dell'azione era sbagliato e veniva scartato senza avvisi).
- Le note dei controller DJ non fanno più suonare per errore i pad della batteria.
- Fader e manopole del controller vengono applicati all'avvio (SpinLab prima partiva sempre con tutti i fader alzati).

### Libreria e live
- **Pubblica su Mixcloud** (scheda STORICO): carica il set registrato (MP3/M4A, fino a 4 GB) con la tracklist della serata (modificabile), titolo, descrizione, fino a 5 tag, copertina e opzione privato. Usa un token personale «Read and write» creato su mixcloud.com/developers; barra di avanzamento e annullo.
- **AUTOMIX sui quattro deck**: con il selettore 2|4 su 4 usa tutti i deck e prepara il brano successivo su un deck fermo dal lato opposto del crossfader (legge anche l'assegnazione A/B/T vera).
- Ultrawide: i pad della batteria non sono più tagliati.

## 0.4.0 — 12 dicembre 2026

### Libreria
- **Playlist intelligenti (✦)** riempite da filtri (testo, genere, tag, BPM, tonalità e tonalità compatibili Camelot, valutazione, data di aggiunta, anno) con conteggio in tempo reale.
- **Copertine online**: ricerca per titolo e artista (iTunes, Deezer, foto dell'artista) su uno o più brani, scelta tra le alternative, rimozione di quella scaricata.
- **Manutenzione della libreria (🔧)**: ricollega i file mancanti mantenendo analisi, griglie, sezioni e cue; trova e unisce i doppioni. I file sul disco non si cancellano mai.
- Scheda **ARMONICI** (suggerimenti in tre fasce Camelot, tempo ±6%) e scheda **STORICO** (tracklist della serata, esporta TXT/CSV).
- Ctrl+A seleziona tutti i brani; «Rimuovi dalla playlist» è la prima voce del menu del brano; non appare più il menu nativo del browser.
- I colori Camelot e la barra di analisi non cambiano più con la palette.
- Analisi più veloce: più brani in parallelo e più thread per la rete dei battiti.

### Quattro deck
- Selettore **DECK 2 | 4** in alto. Con quattro deck ogni lato ha due deck impilati (1 e 3 a sinistra, 2 e 4 a destra), ognuno con testata, forma d'onda con scrub e blocco CUE/PLAY/ancora/GRID/cuffie, e **un solo set di comandi** per lato puntato su uno dei due deck.
- **Mixer a 4 canali** con assegnazione **A / B / T** al crossfader, un colore diverso per ogni deck, stem nel pannello STEMS e FX nella scheda FX. Con due deck tutto resta come prima.

### Sequencer, Z-Mix e DROP
- **Step sequencer SEQ** per la batteria: fino a 64 step, suddivisione fino a 1/32 e lunghezza per ogni riga, reverse per step, volume per riga, mandata FX, indicatore start/stop in alto; i campioni dei pad e del sequencer si ricordano al riavvio.
- **Z-MIX**: il crossfader fa una transizione con gli stem, in cinque stili (Classica, Bass swap, Batteria prima, Voce libera, Taglio sulla frase), anche con gli stem in tempo reale.
- **Conto alla rovescia DROP** sulla forma d'onda a 8 battute dalla prossima sezione, con pulsante per spegnerlo.
- **Suggerimento armonico del semitono** (fino a ±2) e pulsanti **− / +** per il cambio manuale di semitono sul deck.
- Sulla panoramica un clic va esattamente dove clicchi; **Alt + clic** salta all'inizio della sezione.

### Deck
- **Gli hot cue ora si salvano per brano, con nome e colore** (tasto destro su un pad).
- Striscia **PARALLEL** con le due forme d'onda, anche sui monitor ultrawide.

### Diretta, controller e layout
- **Diretta live** dell'uscita master in RTMP/RTMPS (Mixcloud, YouTube, Twitch, Facebook, server locale), pannello DIRETTA e indicatore LIVE, riconnessione automatica.
- **Layout senza jogwheel** (pad, striscia stem per deck, scheda FX, sezioni ZOLTHAR al posto dei pad), anche nella skin Retro.
- **Effetti**: terzo parametro (pre-delay del reverb, profondità del flanger, range del phaser) e filtro sul solo suono dell'effetto.
- **Profili dei controller**: 87 mappature convertite da Mixxx, elenco nelle impostazioni MIDI e finestra al collegamento di un controller noto.
- **Loop agganciato ai kick** con QUANTIZE.

### Sincronia
- **Ableton Link**: pulsante LINK con segui/guida, allinea e sfasamento.

### Struttura del brano
- **Sezioni del brano** (intro, verse, pre-chorus, chorus, bridge, build, drop, breakdown, outro…) trovate dalla griglia e dai livelli di bassi, medi e alti della forma d'onda (metodo di openDJ, GPL 2.0 o successiva), con un'energia da 1 a 10.
- **Si possono correggere**: ogni sezione e' delimitata da un marker che si trascina sulla forma d'onda o sulla panoramica (si aggancia alle battute; Maiusc = singolo battito); si rinomina, si cambia il tipo (12 tipi con un colore), si sceglie **un colore qualsiasi**, si aggiungono e si tolgono marker, si sposta l'inizio di una sezione sulla testina, si ripristina l'analisi automatica. Le correzioni si salvano per brano.
- La forma d'onda grande e la panoramica prendono il **colore di ogni sezione**; il nome e' su una piccola etichetta.
- **Modalita' pad SEZIONI**: il piatto lascia il posto a un box di riquadri sottili e semitrasparenti (4 x 2, banchi A, B…): un clic salta all'inizio della sezione.
- **MIDI**: Sezione 1…8, successiva e precedente; il LED del pad del controller puo' prendere il colore della sezione (opzione «LED a colori»).

### Forma d'onda degli stem
- La forma d'onda **mostra gli stem da sola** appena esistono (salvati, o in separazione in tempo reale): la forma di sempre con i quattro stem sovrapposti. Mutare o mettere in solo uno stem toglie o isola il suo strato. Le parti non ancora separate sono grigie e si riempiono man mano.
- **Colori degli stem** in cinque palette (pastello di default, tramonto, oceano, terra e quella vivace originale), a scelta in Impostazioni → Interfaccia, usati anche nel pannello STEMS (icona, nome, anello della manopola, tasti M e S).
- I picchi si salvano accanto agli stem in un piccolo file, cosi' la forma d'onda compare subito.

### Interfaccia e prestazioni
- Carattere **Rajdhani** per tutta l'interfaccia, i menu e i testi disegnati sulle forme d'onda, incluso nel programma (SIL Open Font License): stesso aspetto su ogni computer, senza scaricare niente.
- La separazione degli stem non brucia piu' processore fra un'operazione e l'altra (niente spin dei thread di ONNX Runtime) e usa meno thread sui PC con molti core, lasciando spazio a interfaccia e audio.

## 0.3.0 — 29 novembre 2026

### Beatgrid e campionatore
- **Beatgrid identica a quella di openDJ** (griglia a marker, scelta dell'ottava e tempi dei generi); si salvano le griglie modificate e la modalita'.
- **Campionatore con un banco di 8 pad per deck**: in sync ogni banco segue tempo e battuta del suo deck, quindi lo stesso campione resta a tempo con due brani a BPM diversi. I loop entrano al punto giusto della battuta.

### Batteria
- **Inviluppo ADSR e suono al contrario** per ogni pad, caricamento di piu' campioni insieme.
- I colpi dati con il mouse o con la tastiera non aspettano piu' l'interfaccia; la manopola **Release** ora funziona.

### Stem
- **La separazione si regola da sola secondo il computer**: il tratto che si sta per sentire va sempre alla massima velocita'; il resto del brano rallenta solo a batteria o quando un Mac si scalda (pressione termica di macOS). Sui Mac con Apple Silicon si usano solo i core performance. Computer veloci e GPU non vengono rallentati.

### macOS
- L'installer contiene tutto: modello degli stem, modelli dei battiti, FFmpeg e l'**encoder MP3** (LAME), quindi la **registrazione in MP3 funziona su Mac** senza installare altro. L'app e' firmata per intero: macOS non la segnala piu' come danneggiata; al primo avvio basta **Apri comunque** in Privacy e sicurezza.

### Interfaccia
- Nuova skin **Neon Sunset**: notte anni '80, neon rosa e ciano, tramonto con le palme nella barra in alto, piatti con una luce neon multicolore che scorre, manopole cromate con l'anello di luce che segue il valore, hot cue colorati.
- **Piatti e forme d'onda si muovono in modo fluido**: la posizione disegnata non torna mai indietro durante la riproduzione (prima i piatti frenavano, arretravano e scattavano).
- Dark Club: il **braccio del giradischi** sta sempre accanto al piatto.
- Libreria: colonne regolabili; **Modifica tag e informazioni…** nel menu del tasto destro.
- Icona dell'app con gli angoli trasparenti.

## 0.2.0 — 26 novembre 2026

Rispetto alla 0.1.1 (31 ottobre 2026, la versione di prova dell'aggiornamento automatico). Prima versione anche per **macOS** (Apple Silicon).

### Software libero e gratuito
- SpinLab diventa **software libero** con licenza **GNU GPL 3.0 o successiva** e **gratuito**, con **donazioni libere** tramite PayPal (pulsante nella finestra Informazioni).
- Tolti la registrazione con chiave di licenza, il server delle licenze e gli aggiornamenti automatici: le nuove versioni si scaricano dalle Release su GitHub.
- Crediti a openDJ, da cui derivano l'adattamento della griglia e l'uso di Beat This!.

### Video
- **Video sui due deck**, a tempo con la musica: si caricano, si fermano, si spostano e si scratchano come un brano; griglia, BPM, tonalità e stem funzionano sul loro audio.
- **Uscita su finestra o su schermo esterno / proiettore**, con collegamento e scollegamento dello schermo a caldo.
- **13 transizioni** (dissolvenza, taglio, tendina, zoom, glitch, cubo, vortice…) guidate dal crossfader oppure dai fader dei canali.
- Per i brani senza video: **scheda con copertina, titolo e artista** oppure **10 visualizzazioni animate** a tempo; titolo e artista anche sopra i video.
- **Modalità VIDEO automatica**: si accende da sola quando carichi un video.
- **Qualità adattata al computer**: misura di grafica, decodifica e codifica all'avvio, profili Bassa / Media / Alta / Massima, adattamento durante il set.
- **Registrazione del set in MP4** (H.264 + AAC) con immagine e audio del master.
- **Deck con un video**: lo schermo con l'anteprima prende il posto di forme d'onda e piatto, con la panoramica scrubbabile e lo scratch trascinando sullo schermo.
- **FFmpeg incluso** nel programma (solo build LGPL), con licenze e crediti.

### Griglia dei battiti e analisi
- Griglia più precisa: corretto l'errore di tempo 3:2, interpolazione del tempo limitata, nuova logica di tracciamento (Pulse Engine) con tempo che accelera e rallenta.
- **Battiti con la rete neurale Beat This!** e modalità per brano **AUTO / FISSA / FLESS.** (quest'ultima segue un batterista vero battuta per battuta).
- Pulsante **⚓ ANCHOR** sul deck per correggere la griglia in un punto; finestra GRID semplificata (½, ×2, ripristino).
- BPM e tonalità ripristinati quando un brano torna in libreria.

### Suonare
- **PLAY** parte subito anche con SYNC.
- **→0**: rientro graduale del pitch a zero (0,5 punti al secondo).
- **8 hot cue in una pagina**, spenti finché vuoti e accesi del loro colore quando memorizzati.
- Loop: OUT con il loop attivo ne esce invece di accorciarlo; nuove lunghezze del loop.
- Conto alla rovescia **rosso lampeggiante negli ultimi 20 secondi**.
- Cuffie: il ritardo del preascolto si azzera subito; l'anteprima si riapre da sola se il flusso si interrompe.
- Stem su Windows: si parte subito dalla CPU, la GPU si usa solo se è più veloce.

### Aspetto
- **Nuovo aspetto «Dark Club»**: grafite, alluminio e luci viola; piatto con bordo forato e luce che segue la rotazione; manopole metalliche con arco del valore; fader stile Pioneer; CUE e PLAY con ghiera cromata.
- **Skin Industrial e Retro Hardware** con materiali veri (lamiera forata e mandorlata, alluminio spazzolato, pelle) e **piatti motorizzati**.
- **Colore del tema a scelta** con selettore stile Photoshop e anteprima reale dell'interfaccia.
- **Layout per monitor ultrawide** (32:9): deck e mixer a sinistra, libreria a tutta altezza a destra, stem, sampler e FX affiancati.
- Stem con manopole al posto dei fader; manopole dell'EQ più grandi.
- Vista LIBRARY con il riquadro del brano selezionato; finestra Informazioni rifatta.
- Nuovi logo, icona dell'app e schermata di avvio.
- Forme d'onda verticali (vista per lo scratch) e forme d'onda più fluide.
- Diagnostica delle prestazioni (Ctrl+Maiusc+D).

### AUTOMIX
- Coda salvata fra una sessione e l'altra, riordino e aggiunta dei brani trascinandoli; il pulsante Avvia non perde più i clic.

### Documentazione
- Manuale aggiornato (video, griglia, skin, ultrawide), documento tecnico del video, registro delle decisioni e delle licenze, condizioni d'uso e informativa sulla privacy per il software libero, istruzioni per la prova su Windows.

## 0.1.1 — 31 ottobre 2026

Versione di prova dell'aggiornamento automatico (solo Windows).
