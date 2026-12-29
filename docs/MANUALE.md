# SpinLab DJ — Manuale

[English](MANUALE.en.md) · **Italiano**

![ASIO Compatible - ASIO is a registered trademark of Steinberg Media Technologies GmbH](../ui/assets/asio-logo-bw.png)

SpinLab DJ è un programma per DJ con due deck, mixer, effetti, separazione in stem, batteria, campionatore, uscita video per schermi e proiettori, registrazione del master e supporto per qualsiasi controller MIDI. Questo manuale spiega come usarlo, come collegare un controller e come risolvere i problemi più comuni.

> I tasti e i comandi sono descritti come compaiono sullo schermo. Passando il mouse sopra quasi ogni pulsante compare un suggerimento.

## Primo avvio

All'avvio compare la schermata di SpinLab con una barra di avanzamento: sparisce da sola quando il motore audio e la libreria sono pronti.

1. **Scegli la scheda audio.** Apri **SETTINGS** (o l'ingranaggio in alto a destra) → scheda **AUDIO**. Se hai una scheda con driver ASIO (per esempio Focusrite) scegli driver **ASIO®**: la latenza è molto più bassa e i pad della batteria rispondono subito. Altrimenti lascia **Windows (WASAPI)**. Premi **Applica**.
2. **Scegli le cuffie.** Nello stesso pannello, «Uscita cuffie». Vedi [Impostazioni audio](#impostazioni-audio).
3. **Aggiungi la musica.** Nella colonna **ESPLORA** a sinistra scegli una cartella: i brani compaiono nella tabella. Vengono analizzati (BPM, tonalità, griglia dei battiti) in sottofondo.
4. **Carica un brano.** Seleziona un brano e premi **LOAD** nella sua riga, oppure trascinalo su un deck.

**Su Mac.** L'installer contiene già tutto (modello degli stem, modelli dei battiti, FFmpeg e l'encoder MP3): la registrazione in MP3 funziona senza installare altro. Al primo avvio macOS può non aprire l'app: vai in **Impostazioni di Sistema → Privacy e sicurezza** e premi **Apri comunque**.

---

## La schermata

- **Barra in alto.** Navigazione (**LIBRARY**, **MIXER**, **RECORD**, **SETTINGS**), indicatore **REC** quando registri, carico del processore (**CPU**), orologio, comandi delle cuffie (pulsanti 1 e 2, **CUE MIX**, **PHONES**) e volume **MASTER**. A destra del volume ci sono la **i** (informazioni su SpinLab: licenza, versione, crediti e il pulsante **Dona con PayPal**) e il **?** (questa guida).
- **Centro.** I due deck con le waveform e, in mezzo, il mixer a due canali con il crossfader.
- **In basso a sinistra.** Esplora cartelle e playlist.
- **In basso al centro.** La libreria: ricerca, tabella dei brani, scheda **TAG & INFO**.
- **In basso a destra.** Il pannello con **AUTOMIX**, **SAMPLER**, **DRUMS**, **STEMS** e, sotto, gli **FX**.

La grafica si adatta alla finestra: se la riduci molto, si rimpicciolisce in blocco. Su un **monitor ultrawide** (dal formato 2,4:1 in su, per esempio 32:9) la disposizione cambia da sola: vedi [Aspetto: skin, colori e monitor ultrawide](#aspetto-skin-colori-e-monitor-ultrawide).

**Scorciatoie**

| Tasto | Cosa fa |
|---|---|
| Barra spaziatrice | Play / pausa del deck sotto il mouse (altrimenti dell'ultimo usato) |
| Freccia su / giù | Sfoglia i brani della libreria |
| Invio | Carica il brano selezionato sul deck in uso |
| Canc | Toglie i brani selezionati dalla playlist aperta |
| Z X C V · A S D F · Q W E R · 1 2 3 4 | Pad della batteria (con la scheda DRUMS aperta) |
| Maiusc + clic su un pad della batteria | Colpo più leggero |

### Waveform verticali e in parallelo

Due pulsanti in alto cambiano la disposizione delle forme d'onda:

- **VERT** affianca le waveform in verticale fra i fader del volume (comodo per lo scratch).
- **PARALLEL** (accanto a VERT) apre una **striscia a tutta larghezza** sopra i deck con la waveform del deck 1 in alto e quella del deck 2 in basso, **con la stessa scala di tempo**: per il beatmatch basta confrontare in verticale i colpi dei due brani. Funziona anche sui monitor ultrawide.

---

## Libreria e playlist

- **Esplora cartelle.** Scegli una cartella: SpinLab ne legge i brani e li analizza. La sottocartella `stems` (vedi [Stem](#stem)) viene ignorata.
- **Ricerca.** Il campo in alto cerca per titolo, artista, tag, tonalità e BPM. Le colonne si ordinano con un clic sull'intestazione.
- **Anteprima in cuffia.** Il pulsante a forma di triangolo accanto al brano lo ascolta nelle cuffie senza passare dal master. Maiusc + clic parte da metà brano. Clic o trascinamento sulla riga per spostarsi.
- **Playlist.** **+** accanto a PLAYLIST ne crea una. Trascina i brani su una playlist per aggiungerli. Tasto destro su una playlist: rinomina, elimina, **Crea stem di tutta la playlist**. Aggiungere un brano a una playlist ne avvia l'analisi completa.
- **TAG & INFO.** Il pulsante con la «i» accanto alla ricerca apre il pannello per titolo, artista, album, genere, tag, valutazione a stelle e commento.
- **Doppio clic su un brano** lo carica sul primo deck libero.
- **Larghezza delle colonne.** Trascina il bordo sinistro dell'elenco dei brani per allargare o stringere la colonna di cartelle e playlist, e quello destro per il pannello di destra (AUTOMIX, SAMPLER, DRUMS, STEMS). L'elenco prende lo spazio che resta, senza scendere sotto una larghezza minima. Le misure si ricordano; un doppio clic sul bordo torna a quelle iniziali.
- **Vista LIBRARY.** Con **LIBRARY** nella barra in alto la libreria prende più spazio. Nel pannello di destra le sezioni (stem, sampler, drum, automix) restano della loro misura e sotto compare il **riquadro del brano selezionato**: copertina, titolo, artista, BPM, tonalità, durata, album, genere, tag, valutazione, se è analizzato, formato, commento e percorso del file. Con più brani selezionati ne indica il numero.
- **Tasto destro su un brano.** Carica sul deck 1 o 2, aggiungi a una playlist (esistente o nuova con la selezione), **Modifica tag e informazioni…**, analizza (BPM, tonalità, griglia), crea o elimina gli stem preparati, rimuovi dalla playlist (se ne hai una aperta), cerca la copertina online, ricollega i file mancanti.
- **Seleziona tutto.** **Ctrl + A** seleziona tutti i brani dell'elenco.
- **Playlist intelligenti ✦.** Il pulsante **✦** accanto a **+** crea una playlist che si riempie da sola secondo dei filtri: testo, genere, tag, intervallo di BPM, tonalità (anche «compatibili» secondo Camelot), valutazione minima, aggiunti negli ultimi N giorni, intervallo di anni. Il numero di brani si aggiorna mentre cambi i filtri. Tasto destro: modifica i filtri, rinomina, duplica, elimina. Cercano tra i brani già in libreria (in una playlist o in una cartella aperta).
- **Copertine online.** Tasto destro su uno o più brani → **Cerca la copertina online** (iTunes, poi Deezer, poi la foto dell'artista); con **Scegli tra altre copertine…** vedi le alternative, con **Rimuovi la copertina scaricata** torni a quella del file. Le copertine scaricate si conservano e non toccano i file audio. **Quando aggiungi un brano a una playlist** (o una cartella intera) e non ha la copertina, SpinLab la cerca da solo in sottofondo; si spegne in **Impostazioni → INTERFACCIA**. Per la ricerca vengono inviati solo l'artista e il titolo.
- **Manutenzione della libreria 🔧.** Il pulsante 🔧 vicino alla ricerca apre due schede. **FILE MANCANTI**: i brani spostati o rinominati sono in grigio con ⚠ nell'elenco; SpinLab li cerca per nome nella cartella che indichi e, se li trova, li ricollega portandosi dietro analisi, griglie, sezioni e hot cue. **DOPPIONI**: raggruppa i brani con stesso titolo, artista e durata quasi uguale; puoi unirli (si tiene un solo brano con i dati di entrambi) o toglierli dalla libreria. I file sul disco non vengono mai cancellati.
- **ARMONICI.** Con un brano sul deck, la scheda **ARMONICI** propone i brani della libreria che stanno bene dopo: tre fasce per tonalità Camelot (stessa tonalità, vicine, più lontane ma mescolabili) e un tempo entro ±6% da quello del deck.
- **STORICO.** La scheda **STORICO**, dopo STEMS, elenca i brani suonati nella serata con l'ora. **Nuova serata** azzera l'elenco; si esporta in **TXT** o **CSV** (tracklist da pubblicare). **Pubblica su Mixcloud** carica sul tuo account la registrazione del set (MP3 o M4A, fino a 4 GB) con la tracklist della serata scelta (gli orari partono dall'inizio della registrazione; si può correggere il testo prima dell'invio), titolo, descrizione, fino a 5 tag, copertina e opzione «privato». Serve un **token personale «Read and write»** che crei una volta su mixcloud.com/developers (resta solo su questo computer); l'avanzamento si vede nella finestra e l'invio si può annullare.

---

## I deck

Ogni deck mostra due waveform: quella grande (zoom, scorre) e quella piccola (panoramica dell'intero brano), il piatto, i pulsanti e il fader del pitch.

- **Il piatto** si illumina secondo lo stato del deck: tenue senza brano, fermo in pausa, con la luce che corre insieme al disco mentre suona, più acceso durante lo scratch e color ambra quando tieni premuto CUE mentre il brano suona. Nella skin Dark Club il braccio del giradischi appoggia la puntina sul disco quando carichi un brano e avanza verso il centro mentre il brano procede.
- **Il conto alla rovescia** in alto a destra (il tempo che manca alla fine) **lampeggia in rosso negli ultimi 20 secondi** del brano, per avvisare che sta per finire. Con «Riduci movimento» attivo nel sistema resta rosso fisso.

### Trasporto

- **PLAY** e **CUE**. CUE tenuto premuto fa partire il brano dal punto di cue finché non rilasci.
- **LOAD** carica il brano selezionato nella libreria; il tasto accanto svuota il deck.
- **Il pitch** si regola con il fader a destra. **±8** (o il valore indicato) cambia l'escursione: 4, 8, 16, 50, 100%. Doppio clic sul fader lo riporta a zero di colpo.
- **→0** (sotto il valore del pitch) lo riporta a zero **gradualmente**, senza scatti udibili: il pitch si avvicina a 0 a velocità costante di 0,5 punti percentuali al secondo (da +8% servono 16 secondi, da +2% quattro). Il pulsante si accende mentre il rientro è in corso e un secondo clic lo ferma dove si trova. Muovere il fader a mano, caricare un brano o accendere il SYNC lo interrompe; se il deck stava seguendo il SYNC, il SYNC si spegne, come quando si muove il pitch a mano. Il pulsante è spento quando il pitch è già a 0.
- **SYNC** allinea tempo e fase al deck che fa da guida. Resta attivo anche dopo aver caricato un altro brano.

### Scrub

Tieni premuto il mouse sulla waveform grande e trascina: il brano segue come un disco (un trascinamento a sinistra avanza). Anche il piatto si può girare con il mouse. Sulla waveform piccola un clic porta la testina esattamente in quel punto; **Alt + clic** salta invece all'inizio della sezione cliccata.

### Griglia e tonalità

La griglia dei battiti viene calcolata dall'analisi e, quando possibile, affinata da una rete neurale (Beat This!) che riconosce i battiti anche nei brani suonati dal vivo.

- **⚓ (ancora)**, sul deck sopra **GRID**: sposta tutta la griglia in modo che il battito più vicino cada esattamente sulla testina. Fermati su una cassa e premilo quando le linee cadono un po' prima o dopo i colpi.
- **GRID** apre la finestra della griglia, salvata per quel brano:
  - **½** dimezza il BPM (un marker ogni due), **×2** lo raddoppia, **↺** torna alla griglia dell'analisi (annulla ⚓, ½ e ×2).
  - **AUTO** usa un solo tempo finché i battiti non se ne allontanano a lungo, poi apre un nuovo tratto: va bene per quasi tutto. **FISSA** usa un tempo e una fase costanti per tutto il brano (musica elettronica, brani fatti al computer). **FLESS.** segue un batterista vero battuta per battuta (rock, funk, disco anni '70, dal vivo).
  - **QUANTIZE** come il pulsante QUANT.
- **QUANT** fa agganciare cue, loop, roll e hot cue ai battiti della griglia.
- **KEY** apre la tonalità: **KEY LOCK** tiene la tonalità quando cambi il pitch, il passo Camelot ±1 e le correzioni di mezzo tono.
- **− / +** ai lati della tonalità, sulla testata del deck, spostano il brano di **un semitono** per volta (tasto destro: torna all'originale). Si illuminano quando il brano è spostato.
- **Suggerimento armonico.** Se due brani non sono compatibili sulla ruota Camelot ma lo diventano spostandone uno di **non più di 2 semitoni**, sotto la tonalità del deck compare un'etichetta gialla («−2 st», «+1 st»…) con il semitono giusto. Un clic lo applica. Il suggerimento riguarda il deck che non sta suonando (o, se suonano entrambi, quello di numero più alto) rispetto al deck che suona.

### I pad

Il pulsante sopra i pad cambia la loro funzione:

| Modalità | Cosa fanno i pad |
|---|---|
| **HOT CUE 1–8** | Otto pad su due file. Un clic salva il punto o ci salta. Maiusc + clic lo cancella. **Tasto destro** su un hot cue memorizzato apre il menu: **Nome…** (il nome compare sul pad e sulla forma d'onda), uno dei 9 colori o un colore a scelta, ritorno al colore del tema, elimina. Gli hot cue, con nome e colore, si salvano per brano. Un hot cue vuoto è spento; uno memorizzato si accende del suo colore e fa un breve lampo quando lo richiami. Quando ne crei più d'uno ricevono **colori vivaci diversi** in automatico. Gli hot cue sono **16 per brano**: a schermo i pad sono 8, i numeri 9–16 si raggiungono dai tasti PAGE di un controller (vedi [Pioneer DDJ-FLX10](#pioneer-ddj-flx10)) e si vedono come segni sulla waveform. |
| **BEAT JUMP** | Salta di −2, −1, +1, +2 volte la misura scelta con ‹ ›. |
| **LOOP ROLL** | **Otto pad**, da 1/8 di battito fino a 16 battiti (la lunghezza del primo pad si cambia con ‹ ›, gli altri sono 2×, 4×, 8×…). Funziona **a ritenuta** come sui Pioneer: il **primo pad** premuto prende un tratto del brano a partire dal battito più vicino e lo mette in loop, e il brano si ferma su quel tratto; **gli altri pad lo accorciano o allungano**; **ripremere il pad attivo** spegne il loop e il brano riprende da dove era il roll, senza salti in avanti. Il loop roll non fa mai slip. |
| **PAD FX** | Otto pad. **BRAKE**: il disco si ferma finché tieni premuto. **SPIN**: spinback. **REV**: reverse finché premi. Poi cinque schemi di **Beatgrid**, lo slicer di VirtualDJ che taglia le mezze battute della battuta e le ripete o le riordina a tempo: **SHUF** (shuffle, le mezze battute si scambiano a coppie), **STUT** (stutter), **STUT 2** (stutter lungo), **PING** (ping-pong) e **GATE** (silenzio a mezze battute alterne). Ripremere lo schema acceso lo spegne. Il valore con ‹ › è la durata di freno e spinback. |

Nelle modalità diverse dagli hot cue e dal loop roll si usano i pad necessari (da 4 a 8).

**SLIP** (il pulsante accanto ai pad, o la funzione «Slip» assegnabile a qualsiasi controller): durante freno e reverse il brano continua «in silenzio» e al rilascio ti ritrovi dove sarebbe arrivato. **Q** attiva la quantizzazione.

### Loop

- **‹ ›** dimezza e raddoppia il loop, il numero al centro lo accende o spegne.
- **IN** e **OUT** impostano inizio e fine; OUT lo attiva.

---

## Le sezioni del brano

SpinLab divide ogni brano in **sezioni** (intro, verse, pre-chorus, chorus, bridge, build, drop, breakdown, outro…). Le trova da solo dalla griglia dei battiti e dai livelli di bassi, medi e alti della forma d'onda (metodo di openDJ, GPL 2.0 o successiva) e dà a ognuna un'**energia da 1 a 10**. Se il risultato non ti convince lo correggi.

- **Sulla forma d'onda e sulla panoramica.** La waveform grande e la panoramica prendono il **colore di ogni sezione**; sulla grande il nome sta su una piccola bandierina in basso, che resta a sinistra mentre la sezione scorre. Un clic sulla panoramica porta esattamente dove clicchi (e trascinando si scorre il brano); con **Alt** premuto il clic porta invece all'inizio della sezione sotto il puntatore.
- **Marker.** Ogni sezione è delimitata da un marker: **trascinalo** con il mouse sulla waveform o sulla panoramica. Si aggancia alle battute; con **Maiusc** al singolo battito.
- **Tasto destro** sulla fascia, sul marker o su un riquadro: **Rinomina**, **Tipo** (12 tipi, ognuno con un colore), **Colore…** (un colore qualsiasi; *Torna al colore del tipo* lo annulla), **Nuovo marker qui**, **Sposta l'inizio di questa sezione sulla testina**, **Elimina il marker d'inizio** (la sezione si unisce alla precedente), **Ripristina le sezioni dell'analisi automatica**. Anche un doppio clic sulla fascia rinomina.
- **Le correzioni si salvano per brano** e l'analisi automatica non le tocca più.

**Modalità pad SEZIONI (ZOLTHAR).** Nel selettore dei pad, **SEZIONI** (nel layout senza jogwheel la scheda **ZOLTHAR**) mostra un box di riquadri sottili e semitrasparenti, 4 × 2, uno per sezione, col nome e il colore. **Clic** = salta all'inizio della sezione, **doppio clic** = rinomina, **tasto destro** = il menu qui sopra. Con più di 8 sezioni le pagine si cambiano con ‹ › (**BANK A, B…**). In basso: **+ MARKER** (aggiunge un marker dove si trova la testina), **VISTA AMPIA** (la waveform mostra circa 90 secondi, così si vedono più confini; niente battiti singoli, solo una battuta ogni 4 o 8) e **RIPRISTINA**. La sezione in cui ti trovi è evidenziata.

**Dal controller.** Nella finestra MIDI trovi **Sezione 1…8**, **Sezione successiva** e **precedente**. Con l'opzione **LED a colori** il LED del pad del controller prende il colore della sezione.

**Loop agganciato ai kick.** Con **QUANTIZE** acceso, inizio e fine di un loop si agganciano all'attacco del **kick più vicino** (entro 40 ms) con la stessa fase, così quando il loop riparte non si sente un secondo kick sovrapposto.

### Conto alla rovescia DROP

Sulla waveform grande, quando la prossima sezione (un drop, un chorus…) è a **8 battute o meno**, compare «NOME TRA n battute» con 8 segmenti che si spengono man mano. Il pulsante **DROP** in alto a destra della waveform lo accende o lo spegne (la scelta resta).

---

## Il mixer, le cuffie e il preascolto

Ogni canale ha fader, **TRIM** (il guadagno del canale: da −12 a +12 dB, al centro 0), EQ a tre bande (**HI**, **MID**, **LOW**), **FILTER** e un indicatore di livello dopo il fader. Le manopole si girano trascinando in su e in giù (con Maiusc la regolazione è fine) o con la rotella; il doppio clic le riporta al valore iniziale. L'arco colorato attorno alla manopola mostra il valore. Il **crossfader** è in basso; doppio clic lo centra.

**AUTO GAIN** (acceso di default) porta un brano appena caricato alla stessa sonorità di quello che sta suonando, con un riferimento di −9 LUFS (più forte che in passato); il **crossfader** ha il suo guadagno unitario al centro, senza il calo di 3 dB di prima. **AUTO STEM** separa in anticipo gli stem di ogni brano caricato.

**Cuffie.** I pulsanti **1** e **2** in alto accendono il preascolto (PFL) dei canali. **CUE MIX** dosa tra i due lati, **PHONES** è il volume. Il PFL si accende anche dall'icona delle cuffie sul piatto.


**Z-MIX.** Il pulsante **Z-MIX** (in alto nel mixer, con la freccia per lo stile) fa del crossfader una **transizione con gli stem**: spostandolo da A a B entrano la batteria, poi la voce e la melodia di B mentre escono quelle di A, e i bassi si scambiano sul battito. Spento è un crossfader normale. Funziona anche con gli stem in tempo reale (dove non sono ancora pronti suona il brano intero) e le manopole degli stem seguono la transizione. Gli stili sono cinque: **Classica**, **Bass swap**, **Batteria prima**, **Voce libera** e **Taglio sulla frase**.

---

## Quattro deck

Il selettore **DECK 2 | 4** in alto sceglie il numero di deck; la scelta resta. Con **2 deck** tutto è come sempre.

Con **4 deck** ogni lato ha due deck impilati: a sinistra 1 e 3, a destra 2 e 4. Ognuno ha la sua testata (**LOAD**, tonalità, BPM, tempo, **SYNC**), la sua waveform con scrub e il suo blocco **CUE, PLAY, ⚓, GRID** e cuffie. Sotto c'è **un solo set di comandi** per lato (pad, ZOLTHAR, beat jump, loop, pitch e **KEY**) che i pulsanti **1 | 3** e **2 | 4** di «COMANDI DECK» puntano su uno dei due deck; un clic sul numero grande di un deck fa lo stesso. Il deck puntato ha il bordo illuminato.

- **Mixer a 4 canali**: ai lati i canali del deck puntato (filtro, EQ ed FX), al centro quelli compatti dell'altro deck di ogni lato. Sotto ogni canale **A / B / T** assegna il canale al lato A, al lato B o lo lascia sempre aperto (THRU).
- Ogni deck ha **un colore suo**: il primo quello del tema, poi arancione, azzurro e verde.
- Gli **stem** tornano nel pannello STEMS e gli **FX** hanno la loro scheda **FX**; il campionatore resta pulito.
- Anche i pulsanti delle cuffie e quelli di caricamento nella libreria passano a quattro.
- Nella vista LIBRARY, nel cockpit, sul telefono e con le waveform verticali o in parallelo restano i deck 1 e 2. AUTOMIX lavora con i deck 1 e 2.

---

## Effetti

Il pannello **FX** lavora sul deck scelto con i pulsanti **DECK** (1 / 2) sopra i pad; resta allineato alla striscia del canale.

- **Effetti sul segnale:** ECHO, PING-PONG, REVERB, FLANGER, PHASER, BITCRUSH, GATER, SCATTER, NOISE.
- **Effetti sul brano:** BEAT JUMP, BRAKE, SPINBACK, REVERSE. Agiscono sul disco e non sul segnale.
- **TIME** e **FEEL** (dritto, terzina, puntato) fissano il passo degli effetti a tempo.
- **I tre pomelli** cambiano nome a seconda dell'effetto. Per esempio nell'echo sono **TONE**, **FEEDBACK** e **MIX**.
- **Quarto pomello (terzo parametro).** Sotto i tre, un quarto pomello cambia nome con l'effetto: il **PRE-DELAY** del reverb (ritardo prima della coda, 0–120 ms), la **PROFONDITÀ** del flanger, l'estensione (**RANGE**) del phaser e dello sweep. Al centro vale come prima. Nel reverb **DAMP** scurisce la coda.
- **FILTER sull'effetto.** Il pomello **FILTER** è un filtro che agisce **solo sul suono dell'effetto**, senza toccare il brano: a sinistra passa-basso (l'effetto si scurisce), a destra passa-alto, al centro neutro.
- **Su quali parti agisce (FX PART SELECT).** Se gli stem del brano sono pronti, l'effetto può agire solo su alcune parti. La regola dei tre tasti **voce / strumentale / batteria**: **tutti accesi** = l'effetto va su tutto il brano; **spegnendone uno** l'effetto va solo sulle parti rimaste accese (per esempio, spenta la voce, l'effetto agisce su strumentale e batteria). Servono gli stem preparati («Crea stem»): se non lo sono ancora SpinLab lo segnala e l'effetto resta su tutto il brano.
- Il pulsante accanto al nome dell'effetto lo accende. Per freno e reverse, tenendo premuto più di 0,35 secondi l'effetto dura quanto la pressione.

---

## Stem

Gli stem separano un brano in **voce**, **batteria**, **basso** e **altro**. Nel pannello **STEMS** ogni stem ha una manopola del volume (la ghiera a segmenti si accende in proporzione), un pulsante muto (**M**) e un solo (**S**). Un clic sull'icona o sul nome dello stem lo esclude o lo riammette. I preset **ACAPELLA**, **INSTRUMENTAL** e **ALL** sistemano tutto con un clic.

SpinLab funziona in due modi:

- **Tempo reale.** Gli stem si separano mentre il brano suona, con il processore. Non serve preparare niente.
- **Preparati.** Gli stem si calcolano prima e si salvano. Il caricamento è praticamente immediato e la qualità è massima. Sono la scelta per i PC più lenti.

In **Impostazioni → STEM** scegli la modalità: **Automatico** (in base alla velocità misurata del PC), **Sempre in tempo reale** o **Solo stem preparati**. Il pulsante **Misura la velocità di questo PC** ripete la misura. Per il tempo reale serve almeno 2× la velocità di riproduzione, perché due deck separano insieme.

**Preparare gli stem.** Tasto destro su un brano (anche più brani) o su una playlist → **Crea stem**. Si salvano in una cartella `stems` accanto ai brani, compressi senza perdita di qualità (circa il 45% della dimensione originale). **Elimina gli stem preparati** li cancella.

Il modello di separazione è uno solo e viene scaricato da internet al primo uso (circa 460 MB). In «Solo stem preparati», un brano senza stem mostra un avviso che invita a prepararli.

### La waveform degli stem

Appena gli stem esistono (salvati, oppure in separazione in tempo reale) la waveform li mostra **da sola**: la solita forma con i **quattro stem sovrapposti**, ognuno col suo colore. Se silenzi un stem con **M** o lo isoli con **S**, il suo strato sparisce o resta da solo. Le parti non ancora separate sono grigie e si riempiono man mano che sono pronte. I picchi si salvano accanto agli stem in un file piccolo, quindi la waveform compare subito.

**Colori degli stem.** In **Impostazioni → INTERFACCIA → Colori degli stem** scegli tra cinque palette: **Pastello** (predefinita), **Tramonto**, **Oceano**, **Terra** e **Vivace** (l'originale). Valgono per la waveform e per il pannello STEMS (icona, nome, ghiera della manopola, pulsanti M e S). Nel layout senza jogwheel ogni deck ha anche una **striscia stem** con volume, muto e solo, che lavora sul suo deck indipendentemente da quello scelto nel pannello STEMS.

**La separazione si adatta al computer.** La parte di brano che sta per essere ascoltata gira sempre a piena velocità; il resto rallenta solo con il portatile a batteria o quando un Mac si scalda (pressione termica di macOS). Su Apple Silicon si usano solo i core prestazionali. I computer veloci e le GPU non vengono rallentati. Fra un'operazione e l'altra la separazione non consuma processore e, sui PC con molti core, usa meno thread per lasciare spazio all'interfaccia e all'audio.

---

## AUTOMIX

AUTOMIX suona da solo i brani della libreria, uno dopo l'altro, con transizioni a tempo come farebbe un DJ. Si trova nella scheda **AUTOMIX** del pannello in basso a destra.

**Come si usa**
1. Scegli quali brani suonare: apri una playlist, una cartella o fai una ricerca. AUTOMIX usa i brani che vedi nella tabella, a partire da quello selezionato.
2. Scegli **Ordine**, **Transizione** e **Stile** (sotto).
3. Premi **AVVIA AUTOMIX**. Se un deck sta già suonando, quel brano continua e i successivi partono alla sua fine.
4. **FERMA AUTOMIX** lo ferma: i deck restano come sono. **Salta** passa subito al brano successivo con una transizione.

**Le impostazioni**
- **Ordine.** *Come in elenco* (quello della tabella), *BPM crescente* o *BPM decrescente* (i brani senza BPM vanno in fondo), *Intelligente* (dopo ogni brano sceglie quello con tonalità, codice Camelot, e tempo più vicini, per mix più armonici) oppure *Casuale*.
- **La coda si può modificare.** Sotto le impostazioni c'è l'elenco dei prossimi brani. Su ogni riga: ⤒ lo mette per primo, ▲ e ▼ lo spostano, ✕ lo toglie. Da fermo, *ripristina* annulla le modifiche; cambiando l'ordine la coda si rifà da capo.
- **Transizione.** Quante battute dura il mix: 4, 8, 16 o 32. A 120 BPM, 16 battute sono circa 32 secondi.
- **Stile.** *Scambio dei bassi*: il nuovo brano entra senza bassi e a metà transizione i bassi passano da un brano all'altro, così non si sommano due bassi. *Dissolvenza semplice*: solo il crossfader. *Taglio rapido*: due battute, senza allineare il tempo.
- **Ripeti.** Quando la coda finisce, ricomincia da capo.

**Cosa fa il programma**
- Circa 75 secondi prima della fine del brano che suona, carica il successivo sull'altro deck.
- Allinea tempo e battiti con **SYNC**. Se i due brani hanno tempi troppo diversi (oltre il 12%, dopo aver tenuto conto del raddoppio e del dimezzamento) non li sincronizza e fa una transizione rapida.
- A transizione finita svuota il deck vecchio, e il nuovo brano torna con calma al suo tempo originale.

**Cose da sapere**
- I brani devono essere stati analizzati (tempo e tonalità). Senza analisi la transizione è una semplice dissolvenza senza sincronizzazione.
- Se sposti a mano il crossfader o i bassi durante un mix, AUTOMIX li rimette a posto al passo successivo.
- Dal controller MIDI si può assegnare **AUTOMIX avvia / ferma** e **AUTOMIX: salta**.

---

## Batteria e campionatore

### Batteria (DRUMS)

16 pad con campioni singoli, da suonare con il mouse, con la tastiera (Z X C V · A S D F · Q W E R · 1 2 3 4) o con un controller. La batteria parte vuota a ogni avvio; si ricordano solo le note MIDI dei pad.

- **Carica un campione:** clic su un pad vuoto, oppure trascina un file sul pad. Massimo 30 secondi. Puoi trascinare **più campioni insieme** (per esempio tutto un kit selezionato in Finder): il primo va sul pad dove li lasci, gli altri nei pad vuoti che seguono. Un file lasciato fra i pad va nel primo pad vuoto; quello che lasci nel pannello non finisce mai nella playlist.
- **Il suono del pad.** Sotto i pad c'è la striscia del **pad scelto** (l'ultimo che hai cliccato o suonato dalla tastiera, con il bordo acceso). Le manopole sono descritte nella tabella qui sotto.
- **Tasto destro su un pad:** **◀ Reverse** (suona il campione al contrario; il pad mostra ◀ davanti al nome), MIDI learn, modo **gate** (suona finché tieni premuto), **aftertouch**, **gruppo choke** (per esempio hi-hat chiuso e aperto che si zittiscono a vicenda), nota MIDI, svuota.
- **Aftertouch.** Premendo il pad dopo il colpo, il suono cresce. La destinazione è per pad: spento, volume (fino a +60%), intonazione (fino a +7 semitoni) o entrambi. Funziona con l'aftertouch per singolo pad e con quello di canale. Una barra colorata sul pad mostra la pressione.
- **Note MIDI di default:** i 16 pad rispondono alle note 36–51. Le note dei controller DJ con i profili già pronti (per esempio i DDJ) non suonano la batteria: serve l'apprendimento MIDI.
- **Sul controller.** Con il Pioneer DDJ-FLX10 i pad della batteria si usano con **SHIFT + HOT CUE**: otto pad per pagina, i tasti **PAGE** passano ai pad 9–16, e ogni pad ha un colore suo. Con la scheda DRUMS aperta la manopola **volume del sampler** del controller regola il **volume della batteria**.

| Manopola | Valori | Cosa fa |
|---|---|---|
| **ATT** (attacco) | da 1 ms a 2 s | quanto ci mette il suono a salire |
| **DEC** (decadimento) | da nessuno a 4 s | quanto ci mette a scendere fino al sostegno |
| **SUS** (sostegno) | 0–100% | il volume dopo il decadimento |
| **REL** (rilascio) | da 4 ms a 4 s | quanto ci mette a spegnersi quando lasci il pad; si sente in modo **gate** (in modo normale il colpo suona fino alla fine del campione) |
| **VOL** | 0–150% | volume del pad |
| **TUNE** | ±12 semitoni | intonazione, a mezzi semitoni |

Ogni manopola mostra il suo valore sotto; un doppio clic la riporta al valore iniziale. Con i valori iniziali il colpo suona com'è.

### Campionatore (SAMPLER)

Pad per suoni più lunghi e loop. **Ogni deck ha il suo banco di 8 pad**: il selettore **DECK 1 / 2** in alto nel pannello sceglie quale banco vedi e carichi. I pad già partiti continuano a suonare anche se passi all'altro banco; un punto acceso sul tasto 1 o 2 indica il banco che sta suonando.

- **Carica:** trascina un file (o un brano della libreria) su un pad, oppure clic su un pad vuoto. Più file trascinati insieme riempiono i pad vuoti che seguono.
- **Suona:** clic per farlo partire, un altro clic per fermarlo. Tasti **1–8** della tastiera (banco mostrato).
- **CUE del sampler (PFL).** Il pulsante **CUE** nella testata del pannello manda i pad del sampler anche in **cuffia** per ascoltarli prima di lanciarli (si somma al PFL dei deck).
- **Tasto destro:** loop acceso o spento, stop, BPM del campione (scritto a mano, ÷2, ×2), sostituisci.
- **SYNC.** I pad di un banco seguono il **loro deck**: partono sul battito successivo, si allungano o si accorciano sul suo tempo (senza cambiare tonalità) e restano agganciati alla **battuta**: se lanci un loop sul 3 del brano, entra al suo 3, così cassa e rullante cadono al posto giusto. Seguono anche una griglia **flessibile** e si riallineano subito dopo un salto del brano (hot cue, beat jump). Se il deck del banco è fermo seguono il deck che suona. Lo stesso loop caricato nel banco del deck 1 e in quello del deck 2 resta a tempo con due brani a BPM diversi.
- **BPM del campione.** Si legge dal nome del file quando c'è (per esempio `electro-drums_132bpm.wav`), altrimenti si calcola; un campione che dura un numero intero di battiti è un loop e parte dal suo inizio. Il loop segue la griglia del deck: se la griglia del brano non cade sui colpi, sistemala prima (vedi [Griglia e tonalità](#griglia-e-tonalità)).

---

## Sequencer

La scheda **SEQ** è uno step sequencer per la batteria: una riga per ognuno dei 16 pad della batteria, che suonano i campioni caricati nei pad.

- **Griglia.** Fino a **64 step**, con suddivisione da 1/4 a 1/32. **Ogni riga può avere la sua suddivisione e la sua lunghezza** (pulsante a sinistra della riga): per esempio i charleston in 1/32 sopra una cassa in 1/4. Un clic accende o spegne lo step; il tasto destro (o Alt + clic) apre il menu dello step, con il **reverse** del campione.
- **Campioni.** Si caricano dal pad o trascinando un file sulla riga; ogni riga ha il suo **volume**. I percorsi dei campioni si **ricordano** al riavvio.
- **Tempo.** Segue il deck guida (o il tempo di Link) e parte a tempo; **START / STOP** è nella scheda e anche in alto (indicatore **SEQ**), così si ferma anche dalla scheda MIXER.
- **Mandata FX.** Una barra invia il suono del sequencer agli effetti.

---

## Video

SpinLab può mostrare un'immagine su uno schermo esterno o su un proiettore mentre suoni: i **video** che carichi sui deck, oppure, per i brani senza video, la **copertina con titolo e artista** o una **visualizzazione animata** a tempo di musica. I due deck si mescolano con il crossfader, con una transizione che scegli tu.

Il video non cambia il modo di suonare: l'audio comanda sempre. Un video si carica, si ferma, si sposta e si scratcha come un brano, e la griglia dei battiti, il BPM, la tonalità e gli stem funzionano sul suo audio come per qualunque altro file.

### Attivare la modalità VIDEO

La modalità si accende **da sola** quando carichi un video su un deck e si spegne quando sui deck restano solo brani audio. Con la modalità spenta il programma non usa risorse per il video e non apre nessuna finestra.

Il pulsante **VIDEO**, in alto vicino all'orologio, la forza a mano: a ogni clic passi alla scelta successiva tra **automatica**, **sempre accesa** (utile per vedere le visualizzazioni anche con soli brani audio) e **sempre spenta**. Quando è accesa il pulsante si illumina e accanto compaiono i menu delle transizioni e delle visualizzazioni e l'indicazione della qualità in uso.

### Il deck con un video

Quando un deck ha un video, il deck cambia aspetto da solo: al posto delle forme d'onda e del piatto compare lo **schermo con l'anteprima del video**, muta e a tempo con la musica. La **panoramica del brano** sta nella fascia sopra i pad, accanto al pulsante del pitch, e si usa come sempre (clic o trascinamento per spostarsi). Trascinando in orizzontale sullo schermo si fa lo **scratch** (tutta la larghezza vale 4 secondi). Il deck con un brano audio resta classico; quando togli il video, il deck torna come prima.

### Formati supportati

La libreria riconosce **mp4, m4v, mov, mkv, webm, avi, ts, mpg, mpeg**. I video scaricati da YouTube e convertiti in **mp4 (H.264)** sono il caso più semplice e funzionano senza altro.

- L'**immagine** viene riprodotta dal motore web del programma: i formati che il sistema (Windows o macOS) non sa leggere non si vedono. H.264 è sempre il più sicuro; per altri codec (H.265, VP9, AV1…) dipende dal computer.
- L'**audio** si decodifica come quello di un brano. Per i formati meno comuni serve FFmpeg, come per i brani: vedi **Soluzione dei problemi**.
- L'uscita è limitata a 1080p: i video 4K, se il sistema li legge, vengono mostrati a una risoluzione più bassa, e l'HDR non è gestito.

### L'uscita su schermo o proiettore

La finestra di uscita si apre da sola con la modalità VIDEO. Per mandarla su un monitor esterno, un proiettore o un televisore (HDMI, DisplayPort, USB-C), fai **clic destro sul pulsante VIDEO** e scegli lo schermo dall'elenco; **Finestra normale** la tiene in una finestra sul monitor del programma. La scelta si ricorda.

- Se lo schermo scelto si **scollega** mentre suoni, l'uscita passa in una finestra normale e compare un avviso: musica e video non si fermano. Quando lo **ricolleghi** torna a schermo intero.
- Nella finestra di uscita, **H** mostra o nasconde le misure (fotogrammi saltati, sfasamento rispetto all'audio, qualità in uso) ed **Esc** la chiude.

### Transizioni

Il menu a tendina accanto al pulsante VIDEO sceglie l'effetto con cui la miscela passa da un deck all'altro. Di default la miscela segue il **crossfader**; chi mixa con i fader del volume dei canali e lascia il crossfader fermo può scegliere **i fader dei canali** in **Impostazioni → VIDEO → Miscela** (o dal clic destro sul pulsante VIDEO): in quel caso il crossfader è ignorato e il video passa da un deck all'altro in base al volume dei due canali (se uno è a zero si vede solo l'altro; con i due volumi uguali, la miscela a metà; con entrambi a zero l'immagine resta com'era). L'effetto segue la posizione della miscela: a sinistra si vede il deck 1, a destra il deck 2, in mezzo la transizione. Si può cambiare anche durante il set.

Le transizioni sono: **Dissolvenza**, **Taglio**, **Dissolvenza al nero**, **Flash bianco**, **Wipe**, **Zoom a spinta**, **Glitch**, **Pixel**, **Caleidoscopio**, **Ondulazione**, **Cubo 3D**, **Vortice** e **Stroboscopio sul ritmo**. L'ultima alterna i due deck a tempo con la **griglia dei battiti**, quindi funziona meglio con brani la cui griglia è giusta.

Se un solo deck ha qualcosa da mostrare, si vede quello senza effetti. Con la qualità **Bassa** (vedi sotto) restano disponibili solo le prime cinque, le più leggere; le altre compaiono disattivate.

### Brani senza video: scheda e visualizzazioni

Un deck che ha un brano senza video partecipa comunque alla miscela. Il secondo menu accanto al pulsante VIDEO sceglie cosa mostrare:

- **Scheda del brano**: la copertina (se il file ne ha una) con titolo e artista, su uno sfondo che ne riprende i colori.
- **Dieci visualizzazioni**: Anelli, Tunnel, Onde luminose, Griglia al neon, Stelle, Plasma, Barre, Esagoni, Fluido e Raggi. Pulsano sul **battito** della griglia, reagiscono al **livello** del deck e prendono il colore dalla **tonalità** del brano.

Le visualizzazioni sono animazioni astratte create per SpinLab. Si possono usare anche senza nessun video, con la modalità VIDEO accesa a mano, per riempire uno schermo mentre suoni solo musica.

### Titolo e artista

Sopra i video e le visualizzazioni, in basso a sinistra, compaiono **titolo** e **artista** del brano del lato dominante del crossfader, con una comparsa morbida al cambio di brano. Sulle visualizzazioni una leggera ombra scura in basso tiene il testo leggibile. La scheda del brano contiene già titolo e artista.

### Scratch, salti e la copia di lavoro

I video comuni hanno un'immagine completa solo ogni qualche secondo: per mostrare un punto qualsiasi il programma deve ricostruirla, e questo rallenta scratch e salti. Per questo, quando carichi un video, SpinLab ne prepara in sottofondo una **copia di lavoro** leggera (480p) in cui ogni fotogramma è completo:

- Il video parte subito dall'originale; quando la copia è pronta la sostituisce senza che tu faccia nulla.
- La copia sta in una cartella temporanea e si **cancella da sola** quando il video lascia il deck. All'avvio il programma elimina quelle rimaste da una chiusura anomala. L'originale non viene mai modificato.
- Serve FFmpeg. Una copia occupa circa 85 MB per un video di quattro minuti e si prepara in pochi secondi.

### Stem sui video

Gli stem dei video si creano come per i brani: tasto destro sul video nella libreria o in una playlist → **Crea stem**. Si calcolano sull'audio e restano salvati per gli usi futuri. Per le modalità e la preparazione vedi **Stem**.

### Qualità e prestazioni

In **Impostazioni → VIDEO** scegli la qualità dell'uscita:

| Profilo | Risoluzione e fotogrammi | Transizioni |
|---|---|---|
| **Bassa** | fino a 480p, 24 fps | solo le cinque più leggere |
| **Media** | fino a 720p, 30 fps | tutte |
| **Alta** | fino a 1080p, 30 fps | tutte |
| **Massima** | fino a 1080p, 60 fps | tutte |

- **Automatico** (consigliato). Qualche secondo dopo l'avvio, a deck fermi, il programma analizza il computer (processore, memoria, scheda grafica, velocità della grafica, della decodifica e della codifica video) e sceglie un profilo di partenza. La misura si ripete da sola solo se cambia l'hardware o se la prima è fallita.
- **Ottimizza con un video in riproduzione.** Avvia un video su un deck, premi il pulsante e per circa 10 secondi il programma prova la qualità più alta e scende finché l'uscita è fluida; il risultato diventa il profilo automatico.
- **Durante il set.** Se il computer fatica, l'uscita scende da sola di un livello e compare un avviso; se il carico cala per un po', risale. L'audio non viene mai toccato.
- **Scelta a mano.** Un profilo scelto da menu resta valido finché non torni su **Automatico**: finché è forzato, la misura non lo cambia.

Per sapere a che qualità sei, guarda l'etichetta accanto al pulsante VIDEO (per esempio «1080p 60», arancione se l'uscita è stata ridotta dal carico) oppure la riga **Uscita in questo momento** nella scheda VIDEO. La scheda mostra anche i dati dell'analisi del computer.

Il profilo limita risoluzione e fotogrammi al secondo dell'uscita **a schermo intero**: su una piccola finestra, o con un video a 25 fps, profili diversi sembrano uguali.

### Registrare il set in MP4

Oltre all'audio, SpinLab può registrare **l'immagine dell'uscita video** (con transizioni, visualizzazioni, titolo e artista) e salvarla insieme al suono del master in un solo file **MP4** (video H.264, audio AAC).

1. **RECORD** → nel menu **Formato** scegli **MP4 con video (H.264 + AAC)**.
2. **Qualità del video**: *Come il profilo video in uso* (consigliato) oppure 480p 24 fps, 720p 30 fps, 1080p 30 fps, 1080p 60 fps. La qualità della registrazione è indipendente da quella dell'uscita: puoi proiettare a una risoluzione e registrare a un'altra. Il video registrato ha la **stessa forma dell'immagine sull'uscita** (16:9, 16:10…), senza barre nere aggiunte: se il video originale è 4:3 vedrai comunque le bande ai lati, che sono parte dell'immagine. Il 1080p a 60 fps richiede un computer potente.
3. Scegli dove salvare il file e premi **Avvia registrazione**. L'uscita video si accende da sola per tutta la durata (anche se sui deck ci sono solo brani audio: vedrai la scheda o la visualizzazione scelta).
4. **Ferma** con un clic sull'indicatore **REC** o su **STOP REC**. Il file va preparato (si uniscono audio e video): può servire qualche secondo, e compare un avviso con il percorso e la dimensione.

Cose da sapere:

- Serve **FFmpeg** (come per le copie di lavoro); se manca, la registrazione non parte e un messaggio lo spiega.
- La registrazione cattura quello che si vede sull'uscita, quindi richiede il **disegno WebGL** attivo (la modalità semplice senza WebGL non è registrabile).
- Se il computer non tiene il ritmo, alcuni fotogrammi si perdono (il video si vede un po' a scatti) ma **l'audio non si interrompe**; a fine registrazione compare un avviso con il numero di fotogrammi persi.
- Se qualcosa va storto dopo la registrazione (per esempio non riesce l'unione), l'audio resta salvato in un file temporaneo e il messaggio indica dove.
- I file intermedi si cancellano da soli quando il file finale è pronto.

### Cosa non c'è ancora

- Il video su più di due deck e un fader video separato dal crossfader.

I video musicali e i filmati sono coperti da diritti d'autore: ciò che proietti, registri o pubblichi è responsabilità tua.

### Se qualcosa non va con il video

**Lo schermo resta nero o compare un errore.** Il formato non è letto dal sistema. Premi **H** nella finestra di uscita: se vedi un errore sul deck, converti il video in mp4 (H.264).

**Il video va a scatti o si riallinea di continuo.** Attendi qualche secondo dopo il caricamento: la copia di lavoro deve finire (in **H** compare «copia di lavoro: sì»). Se dopo non basta, abbassa la qualità in **Impostazioni → VIDEO** o premi **Ottimizza**.

**Il video non è a tempo con la musica.** Una differenza fissa tra audio e immagine si regola con il cursore **Allineamento della grafica** (**Impostazioni → AUDIO**), lo stesso delle waveform.

**Non vedo lo schermo esterno nell'elenco.** Collegalo prima di aprire il menu e controlla che il sistema lo riconosca. Due monitor identici (stesso nome e stessa risoluzione) non si distinguono: SpinLab sceglie il primo.

**Le transizioni sono disattivate o ce n'è una sola.** Con il profilo **Bassa** restano solo le più leggere. Scegli un altro profilo nelle Impostazioni.

**La registrazione MP4 non parte o il video è a scatti.** Controlla che FFmpeg sia disponibile e che l'uscita video mostri l'immagine (premi **H** nella finestra di uscita: «disegno: WebGL»). Con un computer lento scegli una qualità più bassa nel dialogo di registrazione.

**Nel pannello compaiono misure a zero o «non misurata».** La prima analisi non è riuscita (di solito manca FFmpeg o la scheda grafica non è stata letta). Riavvia il programma: si ripete da sola; oppure scegli un profilo a mano.

---

## Aspetto: skin, colori e monitor ultrawide

Tutto si sceglie in **Impostazioni → INTERFACCIA** e si applica subito; la scelta si ricorda.

### Skin

| Skin | Aspetto |
|---|---|
| **Dark Club** (predefinita) | Grafite e alluminio con luci viola, piatto con bordo forato e braccio del giradischi. |
| **Industrial** | Metallo scuro, lamiera forata e mandorlata, luci ambra; piatto motorizzato con l'anello di luce ambra. |
| **Retro Hardware** | Alluminio spazzolato, tasti color crema, accenti rossi; un tasto attivo resta premuto e la sua scritta si illumina. |
| **Neon Sunset** | Notte anni '80: neon rosa e ciano, tramonto con le palme nella barra in alto, piatti con una luce neon multicolore che scorre, manopole cromate con un anello di luce che segue il valore, hot cue colorati. |

### Colore del tema

Ogni skin ha il suo colore (viola, ambra o rosso), che vale per luci, manopole, piatti, forme d'onda e hot cue. Per cambiarlo scegli la tinta sulla **barra colorata** e la sfumatura nel **quadrato** sopra (come in Photoshop), oppure scrivi il codice esadecimale. Sotto vedi un'**anteprima reale** dell'interfaccia che cambia mentre scegli. **↺ Ripristina colore predefinito** torna al colore della skin. PLAY verde, CUE ambra e i meter verde-giallo-rosso restano fissi perché hanno un significato.

### Altre opzioni dell'interfaccia

In **Impostazioni → INTERFACCIA**:

- **Lingua**: Automatica (quella del sistema), Italiano o English; cambia subito.
- **Scarica la copertina mancante quando aggiungo un brano a una playlist**: accesa di base; spegnila se non vuoi che SpinLab usi internet per le copertine.
- **Colori degli stem**: la palette di voce, batteria, basso e strumenti (vedi [Stem](#stem)).
- **Senza jogwheel (pad al posto del piatto)**: toglie il piatto e il braccio. Al loro posto stanno i **pad** con le schede **HOT CUE · ZOLTHAR · BEAT JUMP · LOOP ROLL · FRENO / REV**, il loop, **CUE e PLAY impilati**, i tasti rotondi (ANCHOR, GRID, QUANT, PFL), una **striscia stem** per deck con volume, muto e solo, una **scheda FX** dedicata, i pad del sampler quadrati e una colonna del mixer più stretta. **ZOLTHAR** (le sezioni del brano) prende il posto dei pad. Spenta l'opzione, tornano il piatto e il braccio.
- **Carattere.** Tutta l'interfaccia, i menu e i testi disegnati sulle waveform usano **Rajdhani**, incluso nel programma (licenza SIL Open Font): stesso aspetto su ogni computer, senza scaricare nulla.

Nelle skin il piatto, quando c'è, **si muove in modo fluido**: la posizione mostrata non torna mai indietro durante la riproduzione. Il braccio del giradischi della skin Dark Club sta sempre accanto al piatto.

### Monitor ultrawide

Quando la finestra è almeno 2,4 volte più larga che alta (per esempio un monitor 32:9 a schermo intero), SpinLab usa una disposizione dedicata:

- **a sinistra** deck e mixer, nelle stesse proporzioni di un monitor normale;
- **sotto i deck**, affiancati: gli **stem** (sempre visibili), il pannello scelto fra **SAMPLER**, **DRUMS** e **AUTOMIX** e gli **FX**;
- **a destra** cartelle, playlist ed elenco dei brani a tutta altezza.

In questa disposizione la libreria è sempre aperta, quindi la vista LIBRARY non serve. Se stringi la finestra torna la disposizione normale. Sui monitor tradizionali non cambia nulla.

---

## Ableton Link

**LINK** (accanto a PARALLEL, in alto) sincronizza il tempo e il battito con altri programmi e dispositivi sulla stessa rete che usano Ableton Link (Ableton Live, djay, app per iPad, drum machine…). Si apre un pannello con:

- l'interruttore e il numero di dispositivi collegati;
- il tempo condiviso e quattro indicatori di battito;
- **SEGUI**: i deck con SYNC acceso seguono il tempo e il battito della rete; **GUIDA**: SpinLab comanda e gli altri seguono il tuo tempo;
- **ALLINEA**: porta subito i deck in fase con la rete;
- **sfasamento (ms)**: per compensare la latenza della tua scheda audio.

La fase è allineata al battito, non alla battuta. Al primo uso Windows può chiedere il permesso del firewall: consentilo per le reti private. Le impostazioni si ricordano.

## Diretta live

SpinLab può trasmettere l'**uscita master** (tutto quello che senti nelle casse) in diretta a un server **RTMP o RTMPS**: Mixcloud Live, YouTube, Twitch, Facebook o un server qualsiasi. Il lavoro lo fa FFmpeg, già incluso nel programma. Si può registrare nello stesso momento.

**Impostazioni → DIRETTA**:

1. **Servizio**: Mixcloud Live, YouTube Live, Twitch, Facebook Live, **Server locale (prova)** o **Altro server RTMP**. L'indirizzo si compila da solo; sotto compare un promemoria su dove trovare la chiave.
2. **Chiave della diretta**: la dà il servizio. Si vede solo se spunti **Mostra la chiave** e resta salvata **solo su questo computer**. Col server locale si può scrivere una chiave qualsiasi.
3. **Qualità dell'audio**: 128, 192, 256 o 320 kbps.
4. **Video**: **Immagine fissa** (serve a Twitch, YouTube e Facebook, che vogliono un video; si sceglie un'immagine con **Scegli…**, se la lasci vuota è uno sfondo scuro 1280×720) oppure **Solo audio**.
5. **AVVIA LA DIRETTA**. La connessione può richiedere qualche secondo.

Accanto a REC, in alto, c'è l'indicatore **LIVE** con il tempo trascorso: un clic avvia la diretta con le ultime impostazioni; a diretta in corso un clic chiede conferma e la ferma. Nel pannello vedi lo stato (Connessione in corso, In diretta, Connessione persa: riprovo…, Errore), i kbps, la velocità, i tentativi di riconnessione e gli eventuali blocchi audio scartati. **Se la connessione cade SpinLab riprova da solo.**

Per provare senza account avvia un server RTMP sul computer (per esempio MediaMTX) e usa «Server locale». **Diritti musicali:** dipendono dal servizio. Mixcloud ha le licenze per i set dei DJ e richiede un abbonamento Pro; YouTube, Twitch e Facebook possono silenziare o interrompere la diretta con musica protetta (Twitch ha un programma DJ con un catalogo di brani).

---

## Registrare il master

**RECORD** in alto apre la finestra della registrazione, dove scegli formato, qualità del video e cartella e premi **Avvia registrazione**: la finestra si chiude e compare l'indicatore **REC** con il tempo. Registra tutto ciò che esce dal master: deck con effetti, campionatore e batteria. **Dopo la prima volta** puoi avviare e fermare anche con il pulsante tondo **●** in alto, accanto all'orologio: usa le stesse impostazioni e un nome automatico (`SpinLab AAAA-MM-GG HH.MM.SS`) nella stessa cartella, senza riaprire la finestra. Durante la registrazione il pulsante diventa l'indicatore **REC** (un clic lo ferma) e il pulsante RECORD diventa **STOP REC**.

1. Scegli il formato: WAV 16 o 24 bit, MP3 a 128, 192, 256 o 320 kbps, oppure **MP4 con video** (vedi [Registrare il set in MP4](#registrare-il-set-in-mp4)).
2. Scegli dove salvare il file.
3. **Avvia registrazione.** Compare l'indicatore **REC** con il tempo. Un clic sull'indicatore, o su **STOP REC**, ferma la registrazione.

Non si possono cambiare le impostazioni audio mentre si registra.

---

## Impostazioni audio

**SETTINGS** → scheda **AUDIO**.

- **Driver audio.** **Windows (WASAPI)** funziona con qualsiasi scheda. **ASIO** usa il driver della scheda e dà latenze molto più basse, ma la scheda diventa dedicata a SpinLab.
- **Uscita principale (master).** Con ASIO l'elenco mostra i driver ASIO installati. Per usare la scheda integrata del PC scegli il driver **Windows (WASAPI)**.
- **Frequenza e buffer.** Un buffer piccolo dà meno latenza ma più rischio di scatti: se senti click, aumentalo. 128 frame è un buon punto di partenza con ASIO.
- **Uscita cuffie.** È l'uscita del preascolto e dell'anteprima dei brani. L'elenco mostra i dispositivi Windows. In alternativa **Stesso dispositivo dell'uscita principale, canali 3-4**: master sui canali 1-2 e cuffie sui canali 3-4 della stessa scheda (serve un'uscita con almeno 4 canali).

### ASIO: da dove viene il driver

**SpinLab non installa nessun driver ASIO.** ASIO è un sistema di driver a bassa latenza: il driver lo scrive e lo installa il **produttore della scheda audio** (per esempio Focusrite, Behringer, RME, MOTU, Denon DJ). Quando installi la scheda, il suo driver si registra in Windows, e SpinLab ne mostra l'elenco nel menu «Uscita audio principale». Ogni utente usa quindi il driver ASIO della **propria** scheda, già installato sul suo PC.

- **La scheda ha un driver ASIO** (di solito sì, nelle schede audio esterne e nelle interfacce per DJ e musica): scegli driver **ASIO** e la scheda dall'elenco.
- **La scheda integrata del PC o altre schede senza driver ASIO**: usa **Windows (WASAPI)**. Funziona sempre, con una latenza più alta. Se vuoi comunque ASIO su una scheda qualsiasi esistono driver universali di terze parti (per esempio ASIO4ALL o FlexASIO): se li installi, compaiono nell'elenco come gli altri.
- **Con ASIO la scheda è dedicata a SpinLab**: altri programmi non possono usarla nello stesso momento.

**Dopo «Applica»**, l'area sotto mostra l'uscita realmente attiva e la latenza stimata. Se l'uscita scelta non parte, SpinLab torna a Windows (WASAPI) e ti dice il motivo.

**Esempi di configurazione**

| Situazione | Master | Cuffie |
|---|---|---|
| Scheda esterna con ASIO e controller | ASIO → la scheda | Dispositivo Windows delle cuffie del controller (di solito compare con un nome tipo «Line 3/4 (nome del controller)») |
| Tutto sul controller | ASIO o WASAPI del controller | Stesso dispositivo, canali 3-4 |
| Solo PC | WASAPI | Un secondo dispositivo, o nessuno |

---

## Controller MIDI

SpinLab funziona con qualsiasi controller MIDI. Le funzioni si assegnano nel pannello **SETTINGS → CONTROLLER MIDI** con il MIDI learn. La mappatura si salva da sola e si esporta e importa come testo.

### Profili dei controller

SpinLab include **87 profili** già pronti per i controller più diffusi (derivano dalle mappature di Mixxx, GPL). Quando colleghi un controller noto, all'avvio o dopo, compare una **finestra** con il nome, l'immagine (o un disegno generico del tipo di controller) e lo stato (**Collegato** con il nome della porta, oppure **Non collegato**). **Applica la mappatura** carica il profilo al posto di quella attuale; **Non mostrare più per questo controller** la silenzia; **Chiudi** la chiude. Dal pannello MIDI, in alto, il menu **Profilo del controller** con **Applica** fa lo stesso a mano.

### Pioneer DDJ-FLX10

Il **Pioneer DDJ-FLX10** ha un profilo completo. Applicalo dalla finestra del controller (o dal menu **Profilo del controller**). Cosa comanda:

- **Mixer e deck:** jog e scratch, fader del pitch a 14 bit, **TEMPO RESET** (riporta il pitch a zero **gradualmente**), EQ a tre bande, **TRIM**, filtro, fader di canale, crossfader, volume master e cuffie, CUE MIX. I tre pulsanti degli **stem** (drums, vocal, instrument) mutano la parte e **si spengono quando è muta**.
- **Cue e play** con i LED come in VirtualDJ: il CUE lampeggia insieme al PLAY quando il brano è in pausa, fisso mentre suona.
- **Le sezioni dei pad.** Ogni tasto di modalità cambia anche il pannello a schermo, e i LED dei pad si accendono solo per la sezione attiva:

| Tasto | Sezione |
|---|---|
| **HOT CUE** | hot cue, con i colori del brano; **PAGE ◄ ►** per gli hot cue 1–8 e 9–16 |
| **PAD FX** | BRAKE, SPIN, REV e i cinque schemi Beatgrid |
| **BEAT JUMP** | beat jump |
| **SHIFT + BEAT JUMP** (BEAT LOOP) | loop roll a otto pad |
| **SAMPLER** | i pad del sampler del deck (si apre il pannello SAMPLER); il tasto **CUE** del sampler è il PFL |
| **SHIFT + HOT CUE** (KEYBOARD) | batteria (**DRUMS**), otto pad per pagina con **PAGE ◄ ►** per i pad 9–16 |
| **SHIFT + SAMPLER** (KEY SHIFT) | **sezioni** del brano (ZOLTHAR) |

Le frecce PAGE si accendono quando sei su una pagina diversa dalla prima e restano accese finché non torni alla prima.
- **Colori dei pad:** gli hot cue hanno quelli del brano; i pad di loop roll, PAD FX e drums hanno ognuno un colore diverso (acceso fisso, bianco mentre lavorano).
- **Beat FX.** Il selettore a scatti sceglie fra gli effetti del controller: scatti 1–4 e 9–12 **Low Cut Echo**, 5 **Trans**, 6 **Enigma Jet**, 7 **Flanger**, 8 **Phaser**, 13 **Mobius TRI** (in SpinLab: echo, gater, scatter, flanger, phaser, ping-pong). Il selettore dei canali manda l'effetto ai deck **1–4**, a **MIC** (tutti i deck) o a **MASTER**; **ON/OFF** accende l'effetto e la manopola è il livello. I tre tasti **FX PART SELECT** seguono la regola descritta in [Effetti](#effetti).
- **Stato iniziale.** All'avvio il controller manda la posizione di fader e manopole: SpinLab la applica dopo qualche secondo (fader di canale, crossfader, EQ, trim, filtro, pitch…), e si vede un avviso. Il fader del pitch fuori dallo zero dà quindi un brano che parte già a quel tempo.
- **Alla chiusura** di SpinLab tutti i LED del controller vengono spenti.
- **Uscita audio.** Le cuffie del controller passano dal suo driver **ASIO**, anche a 24 bit.

**Display dei jog (sperimentale).** SpinLab può mostrare sui display del controller la **waveform**, la copertina (il logo di SpinLab quando il brano non ne ha), gli hot cue con il loro nome e colore, il tempo del brano e il nome dell'effetto dei Beat FX. Si accende solo avviando SpinLab con la variabile d'ambiente `SPINLAB_FLXDISP=1` (per esempio in PowerShell: `$env:SPINLAB_FLXDISP="1"` e poi si lancia SpinLab). Il titolo non viene mostrato (il controller non lo accetta). Con i display attivi **il controller passa al comando del computer**: per cambiare sezione dei pad e per i selettori del Beat FX serve che il programma risponda accendendo il LED della posizione scelta, e SpinLab lo fa da solo. Senza la variabile i display restano quelli standard Pioneer e il controller gestisce da sé la sezione FX. Chiudi VirtualDJ e rekordbox prima di avviare i display di SpinLab, e spegni e riaccendi il controller se i display non partono.

### Il pannello

- **Collegati** elenca i controller trovati. **Ultimo messaggio** mostra in tempo reale quello che arriva: serve a capire cosa manda un controllo.
- **Uscita LED** è la porta per accendere i LED del controller.
- **Jog per giro**: quanti messaggi manda il jog per un giro completo del piatto. **Calibra il jog** lo misura da solo: premi, gira il piatto di un giro, premi di nuovo.
- **Analizza un controllo**: per 8 secondi registra tutti i messaggi. Gira un controllo in un senso e poi nell'altro; il riepilogo mostra quale messaggio manda e con che valori. Utile per capire un encoder o la jog.
- **Ignora un tasto…**: per i sensori di tocco (per esempio un encoder che manda un messaggio quando lo sfiori). Premi, tocca il sensore: quel messaggio non comanda più nulla e il learn lo salta.
- **Cerca una funzione** filtra l'elenco. Le funzioni sono raggruppate per deck e per mixer, libreria ed effetti.
- **Esporta / Importa / Cancella tutto** per copiare o azzerare la mappatura.

### Assegnare una funzione

1. Premi **Learn** sulla riga della funzione.
2. Premi il tasto, gira la manopola o muovi il fader sul controller.
3. Il Learn riconosce da solo il tipo di controllo: pulsante, fader a 7 bit, encoder relativo (complemento a 2, offset 64, bit di segno) o valore assoluto che gira (tipico di una jog). Se sbaglia, cambia il **Modo** nel menu della riga.
4. Per **togliere** un'assegnazione usa la ✕ della riga. Esc annulla un Learn in corso.

Per i controlli continui (fader, manopole, encoder) il Learn aspetta un movimento vero: il rumore o i sensori che mandano sempre lo stesso valore non vengono assegnati.

### Più assegnazioni

- Una funzione può avere **più assegnazioni**: premi **+ Altro** per aggiungerne un'altra (per esempio due tasti che fanno la stessa cosa).
- Un **messaggio** può comandare **più funzioni** (per esempio un solo clic che fa scattare due cose). Se capita, la riga mostra un avviso «⚠ anche …» che elenca le altre funzioni: serve a scoprire assegnazioni vecchie dimenticate.

### SHIFT

Assegna prima il tasto **SHIFT** del controller. Per fare una combinazione:

1. Premi **Learn** su una funzione.
2. **Tieni premuto SHIFT** sul controller.
3. Premi il tasto da combinare (per esempio un pad) e rilascia.

La funzione risulta «SHIFT + pad». Lo stesso pad, senza SHIFT, può comandare un'altra funzione. Se non hai ancora assegnato SHIFT, tieni premuto il tasto e premi l'altro: SpinLab capisce da solo che il primo è SHIFT. Puoi assegnare anche due tasti SHIFT (uno per deck).

### Livelli dei pad

Se il controller ha tasti di modalità per i pad (per esempio HOT CUE, LOOP, ROLL, BANK), SpinLab li usa come **livelli**:

1. Nel gruppo del deck assegna **Livello dei pad: Hot cue / Loop / Roll / Bank** ai quattro tasti di modalità.
2. Premi **Learn** su una funzione, premi il tasto di modalità (per esempio LOOP), poi il pad.
3. L'assegnazione vale solo in quel livello. Il menu **Livello** sulla riga permette di correggere.

Se in un livello non ci sono assegnazioni per un pad, vale quella «Ogni livello». I livelli sono indipendenti per deck, e all'avvio i pad sono in Hot cue.

### Jog, encoder e tasti speciali

- **Jog.** Con il piatto toccato fa scratch; a brano in play e piatto non toccato, fa un piccolo pitch bend. Assegna la rotazione a **Jog (scratch e pitch bend)** e il tocco a **Jog: tocco del piatto**.
- **Encoder come pulsante.** Su una funzione a pulsante (per esempio **Loop × 2**) puoi usare la rotazione di un encoder: il Learn la riconosce e imposta «Encoder: solo rotazione oraria». Per l'altra direzione usa il menu Modo.
- **Loop IN / OUT con un solo tasto:** primo clic = IN, secondo = OUT, terzo = esce dal loop.
- **Roll:** lunghezza più lunga / più corta / encoder.
- **Libreria:** scorri i brani (un encoder per ogni deck, anche a 10 brani per scatto) e carica il brano scelto.

### Effetti dal controller

Il gruppo **Effetti del controller** pensa a controller con un solo set di comandi effetti:

- **Assegna l'effetto al deck 1 / 2.** Premuti insieme (entro 0,4 secondi) valgono per entrambi i deck.
- **Effetto acceso / spento** sui deck assegnati.
- **Parametro (encoder)** con **clic dell'encoder** che alterna tra il primo e il secondo parametro (per esempio TONE e FEEDBACK). Il nome sottolineato nel pannello FX mostra quale è attivo.
- **MIX dry / wet** (manopola).
- **Effetto successivo / precedente** o encoder di scelta dell'effetto.

Gli scatti dell'encoder hanno un'accelerazione e una piccola rampa per non sentire a gradini. Gli scatti subito prima di un clic vengono scartati, perché sono solo lo spostamento causato dalla pressione.

### LED

Scegli la porta in **Uscita LED**. Ogni assegnazione di un tasto ha due valori (acceso e spento) che SpinLab manda al controller quando la funzione cambia stato. Funziona solo se il controller accetta messaggi di LED via MIDI.

**LED a colori.** Con l'opzione attiva i LED dei pad del controller prendono il colore dell'hot cue o della sezione che controllano.

**Posizione dei controlli all'avvio.** I controller che mandano la posizione di fader e manopole appena si collegano (come l'FLX10) vengono letti: dopo l'avvio SpinLab applica quei valori ai controlli assoluti (fader, manopole, pitch); jog ed encoder non si toccano.

---

## Soluzione dei problemi

**Il driver ASIO non parte e resto in Windows (WASAPI).**
Leggi il messaggio sotto «Applica». Cause frequenti: un altro programma tiene il driver aperto (un'altra copia di SpinLab, il pannello della scheda, una DAW); un controller con scheda audio collegato può avere il suo driver ASIO caricato; SpinLab apre solo il driver che scegli e non tocca gli altri. Chiudi le copie in più di SpinLab dal Gestore attività.

**Click o interruzioni nell'audio.** Aumenta il buffer. Con ASIO prova 256.

**Le cuffie non suonano.**
- L'uscita cuffie va scelta tra i dispositivi Windows. Il preascolto ha i suoi pulsanti PFL (1 e 2 in alto, o l'icona sul piatto) e il volume **PHONES**.
- Per «Stesso dispositivo, canali 3-4» l'uscita principale deve avere almeno 4 canali.

**Il jog va in una sola direzione o a scatti.** Il modo è sbagliato. Rifai il Learn girando il piatto per un secondo, oppure scegli *Assoluto, usato come differenza* nel menu Modo. Se è troppo veloce, usa **Calibra il jog**.

**Lo scratch è distorto.** Ricalibra «Jog per giro». Un valore troppo basso fa correre il disco.

**Il Learn assegna da solo.** Il controller sta mandando messaggi senza che tu tocchi niente (rumore, sensori). Il Learn dei controlli continui aspetta un movimento vero. Se continua, usa **Ignora un tasto…**.

**Un encoder muove due cose.** Guarda gli avvisi «⚠ anche …» nella lista: una vecchia assegnazione sullo stesso messaggio muove altre funzioni. Cancellala con la ✕.

**Il video non si vede, va a scatti o non è a tempo.** Vedi [Video](#video), in particolare «Se qualcosa non va con il video».

**Gli stem sono lenti o non partono.** Vedi **Impostazioni → STEM**: con «Solo stem preparati» prepara prima i brani (tasto destro → Crea stem). Il primo uso scarica il modello e richiede internet.

**FLX10: i pad restano sulla stessa sezione, o lo schermo dell'effetto non cambia.** Succede se i display di SpinLab sono accesi ma il controller non riceve le risposte (per esempio con un altro programma DJ aperto): chiudi gli altri programmi che usano il controller, poi spegni e riaccendi il controller e riavvia SpinLab. Senza `SPINLAB_FLXDISP` il controller si comporta da solo come di fabbrica.

**FLX10: i display mostrano ancora lo schermo Pioneer.** Il controller deve partire da zero: spegnilo e riaccendilo, poi avvia SpinLab con `SPINLAB_FLXDISP=1`.

**I fader del controller non sono dove dovrebbero all'avvio.** SpinLab applica la loro posizione pochi secondi dopo l'avvio (se il controller la manda da solo). Muovi un fader per riallinearlo.

---

---

## Licenza, donazioni e crediti

SpinLab DJ è **software libero e gratuito**: puoi usarlo, studiarlo, modificarlo e ridistribuirlo secondo la licenza **GNU GPL 3.0 o successiva**. Non serve nessuna registrazione e il programma non si collega a internet. Il codice sorgente e le nuove versioni sono su GitHub (https://github.com/muttleysat/SpinLab).

Se SpinLab ti è utile puoi sostenerlo con una **donazione libera**: pulsante **Dona con PayPal** nella finestra Informazioni (la **i** in alto a destra), che apre PayPal nel browser.

L'adattamento della griglia dei battiti deriva da openDJ (GPL-2.0 o successiva). I componenti di terze parti (FFmpeg, ONNX Runtime, HT-Demucs, Beat This! e le librerie del motore) e le loro licenze sono elencati nella cartella «licenses» del programma.


ASIO is a trademark of Steinberg Media Technologies GmbH, registered in Europe and other countries.

![ASIO Compatible](../ui/assets/asio-logo-bw.png)
