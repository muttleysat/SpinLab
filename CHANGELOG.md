# SpinLab DJ changelog

**English** · [Italiano](CHANGELOG.it.md)

## 0.5.0 — 29 December 2026

### Pioneer DDJ-FLX10
- **Full mapping** of the FLX10: jog and scratch, pitch fader (14 bit), EQ, **trim**, filter, channel faders, crossfader, stems (voice, instrumental, drums), cue/play with blinking LEDs like VirtualDJ, and **every pad section**: hot cue (with the track's colours), PAD FX, beat jump, loop roll, sampler, **drums** (SHIFT + hot cue) and **sections** (SHIFT + sampler). Pressing a mode button also switches the matching panel on screen; the LEDs are sent only for the active section.
- **Jog displays** (experimental, started with `SPINLAB_FLXDISP=1`): waveform, cover (the SpinLab logo when a track has none), hot cues and times shown on the controller; the mode buttons, the PAGE arrows and the Beat FX selector (effect name on the screen) answer like VirtualDJ. The controller's faders and knobs are read at start-up and all LEDs are turned off when SpinLab quits.
- **24-bit ASIO** output (the headphones of the controller work through its ASIO driver).
- **Beat FX**: the selector steps are the controller's effects (Low Cut Echo, Trans, Enigma Jet, Flanger, Phaser, Mobius TRI); channel select 1-4, MIC and MASTER; ON/OFF and level. **FX PART SELECT**: all three buttons lit = effect on the whole track; turning one off excludes that part (needs the stems).

### Pads and effects
- **PAD FX** (renamed from brake/reverse): brake, spinback, reverse and the **Beatgrid** slicer of VirtualDJ in five patterns (shuffle, stutter, long stutter, ping-pong, gate).
- **Loop roll with eight pads** (from 1/8 beat up to 16), latching like on Pioneer: the first pad starts the loop, the others shorten or lengthen it, pressing the active pad stops it. The song stops while rolling and the roll never slips.
- **Hot cues: 16 per track** in two pages (the controller PAGE buttons; arrows stay lit off the first page), with bright automatic colours when you create several.
- **Drums pads on the controller** with two pages of eight and a different colour for every pad; the sampler volume knob sets the drums volume while the DRUMS tab is open.
- **Sampler PFL**: CUE button on the sampler to listen to the pads in the headphones.
- **Trim** knob on all four channels (−12…+12 dB), mapped on the controllers of the library (from the Mixxx «pregain»).
- **Tempo reset** brings the pitch back to zero gradually.

### Sound and controllers
- **Auto gain** on by default and louder (−9 LUFS reference); the crossfader is no longer 3 dB lower at the centre.
- Fixed the **EQ highs** on 26 imported controller profiles (the action name was wrong and was silently dropped).
- Notes of DJ controllers no longer play the drum pads by accident.
- The controller's faders and knobs are applied at start-up (SpinLab used to start with every fader up).

### Live and library
- **Publish on Mixcloud** (STORICO tab): uploads the recorded set (MP3/M4A, up to 4 GB) with the night's tracklist (editable), title, description, up to 5 tags, cover and a private option. Uses a personal «Read and write» API token created at mixcloud.com/developers; progress bar and cancel.
- **AUTOMIX on four decks**: with the 2|4 selector on 4, it uses all decks, preparing the next track on a stopped deck on the opposite crossfader side (it also reads the real A/B/T assignment).
- Ultrawide: the drum pads are no longer cut off.

## 0.4.0 — 12 December 2026

### Library
- **Smart playlists (✦)** filled by filters (text, genre, tags, BPM, key and Camelot-compatible keys, rating, date added, year) with a live count.
- **Online covers**: search by title and artist (iTunes, Deezer, artist photo) for one or many tracks, choose among alternatives, remove the downloaded one.
- **Library maintenance (🔧)**: relink missing files keeping analysis, grids, sections and cues; find and merge duplicates. Files on disk are never deleted.
- **ARMONICI** tab (harmonic suggestions in three Camelot bands, tempo ±6%) and **STORICO** tab (night tracklist, export TXT/CSV).
- Ctrl+A selects all tracks; "Remove from playlist" is first in the track menu; the browser's native menu no longer appears.
- Camelot colours and the analysis bar no longer change with the palette.
- Faster analysis: several tracks in parallel and more threads for the beat network.

### Four decks
- **DECK 2 | 4** selector at the top. With four decks each side has two stacked decks (1 and 3 on the left, 2 and 4 on the right), each with a header, a waveform with scrub and a CUE/PLAY/anchor/GRID/headphones block, and **a single set of controls** per side pointed at one of the two decks.
- **4-channel mixer** with **A / B / T** crossfader assignment, a different colour for every deck, stems in the STEMS panel and FX in the FX tab. With two decks everything stays as before.

### Sequencer, Z-Mix and DROP
- **SEQ step sequencer** for the drums: up to 64 steps, a division down to 1/32 and a length for every row, per-step reverse, volume per row, FX send, start/stop indicator at the top; the pad and sequencer samples are remembered at restart.
- **Z-MIX**: the crossfader performs a stem transition, in five styles (Classic, Bass swap, Drums first, Free vocals, Cut on the phrase), also with real-time stems.
- **DROP countdown** on the waveform 8 bars before the next section, with a button to turn it off.
- **Harmonic semitone suggestion** (up to ±2) and **− / +** buttons for manual semitone shifts on the deck.
- On the overview a click goes exactly where you click; **Alt + click** jumps to the start of the section.

### Decks
- **Hot cues are now saved per track, with name and colour** (right click on a pad).
- **PARALLEL** strip with both waveforms, also on ultrawide monitors.

### Live, controllers and layout
- **Live broadcast** of the master output over RTMP/RTMPS (Mixcloud, YouTube, Twitch, Facebook, local server), DIRETTA panel and LIVE indicator, automatic reconnection.
- **Layout without jogwheel** (pads, stem strip per deck, FX tab, ZOLTHAR sections in place of the pads), also in the Retro skin.
- **Effects**: third parameter (reverb pre-delay, flanger depth, phaser range) and a filter on the effect's sound only.
- **Controller profiles**: 87 mappings converted from Mixxx, list in the MIDI settings and a window when a known controller is connected.
- **Loop snapped to kicks** with QUANTIZE.

### Sync
- **Ableton Link**: LINK button with follow/lead, align and phase offset.

### Track structure
- **Sections of the track** (intro, verse, pre-chorus, chorus, bridge, build, drop, breakdown, outro…) found from the beat grid and the bass, mid and high levels of the waveform (method from openDJ, GPL 2.0 or later), with an energy from 1 to 10.
- **You can correct them**: every section is bounded by a marker you drag on the waveform or the overview (it snaps to the bars; Shift = single beat); rename, change the type (12 types with a colour), pick **any colour**, add or delete markers, move a section start to the playhead, restore the automatic analysis. Corrections are saved per track.
- The big waveform and the overview take the **colour of each section**; the name is shown on a small tag.
- **SECTIONS pad mode**: the platter gives way to a box of thin, semi-transparent tiles (4 x 2, banks A, B…): click to jump to the start of a section.
- **MIDI**: Section 1…8, next and previous section; the controller pad LED can take the section's colour (option «Colour LEDs»).

### Waveform of the stems
- The waveform **shows the stems by itself** as soon as they exist (saved, or being separated in real time): the usual shape with the four stems overlaid. Muting or soloing a stem removes or isolates its layer. Parts not separated yet are grey and fill in as they are ready.
- **Stem colours** in five palettes (pastel by default, sunset, ocean, earth and the original vivid one), chosen in Settings → Interface, and used in the STEMS panel too (icon, name, knob ring, M and S buttons).
- The peaks are saved next to the stems in a small file, so the waveform appears at once.

### Interface and performance
- **Rajdhani** typeface for the whole interface, the menus and the texts drawn on the waveforms, included in the program (SIL Open Font License): same look on every computer, with no download.
- Stem separation no longer burns processor between operations (ONNX Runtime thread spinning off) and uses fewer threads on PCs with many cores, leaving room for the interface and the audio.

## 0.3.0 — 29 November 2026

### Beatgrid and sampler
- **Beatgrid identical to openDJ's** (marker grid, octave choice and genre tempos); edited grids and modes are saved.
- **Sampler with a bank of 8 pads per deck**: in sync each bank follows the tempo and bar of its own deck, so the same sample stays in time with two tracks at different BPMs. Loops enter at the right point of the bar.

### Drums
- **ADSR envelope and reverse** for each pad, several samples loaded at once.
- Pads triggered with the mouse or keyboard no longer wait for the interface; the **Release** knob now works.

### Stems
- **Separation adapts to the computer**: the part about to be heard always runs at full speed; the rest of the track slows down only on battery or when a Mac heats up (macOS thermal pressure). On Apple Silicon only the performance cores are used. Fast machines and GPUs are not slowed down.

### macOS
- The installer contains everything: stem model, beat models, FFmpeg and the **MP3 encoder** (LAME), so **MP3 recording works on Mac** without installing anything else. The app is signed as a whole, so macOS no longer reports it as damaged; the first launch only needs **Open Anyway** in Privacy & Security.

### Interface
- New **Neon Sunset** skin: 1980s night, pink and cyan neon, sunset with palm trees in the top bar, platters with a flowing multicolour neon light, chrome knobs with a light ring that follows the value, coloured hot cues.
- **Platters and waveforms move smoothly**: the displayed position never goes backwards during playback (before, platters slowed down, stepped back and jumped).
- Dark Club: the **tonearm** always fits next to the platter.
- Library: adjustable columns; **Edit tags and info…** in the right-click menu.
- App icon with transparent corners.

## 0.2.0 — 26 November 2026

Compared with 0.1.1 (31 October 2026, the test release for automatic updates). First version for **macOS** too (Apple Silicon).

### Free and open source
- SpinLab becomes **free software** under the **GNU GPL 3.0 or later** and **free of charge**, with **voluntary donations** via PayPal (button in the About window).
- Removed licence-key registration, the licence server and automatic updates: new versions are downloaded from the GitHub Releases.
- Credits to openDJ, from which the beatgrid fitting and the use of Beat This! are derived.

### Video
- **Videos on both decks**, in time with the music: they load, pause, seek and scratch like a track; beatgrid, BPM, key and stems work on their audio.
- **Output to a window or to an external screen / projector**, with hot plugging and unplugging of the screen.
- **13 transitions** (fade, cut, wipe, zoom, glitch, cube, vortex…) driven by the crossfader or by the channel faders.
- For tracks without video: **card with cover, title and artist** or **10 animated visualizers** in time; title and artist also over the videos.
- **Automatic VIDEO mode**: it turns on by itself when you load a video.
- **Quality adapted to the computer**: graphics, decoding and encoding are measured at startup, Low / Medium / High / Maximum profiles, adjustment during the set.
- **Set recording in MP4** (H.264 + AAC) with the master's picture and audio.
- **Deck with a video**: the preview screen replaces waveforms and platter, with a scrubbable overview and scratching by dragging on the screen.
- **FFmpeg included** in the program (LGPL build only), with licences and credits.

### Beatgrid and analysis
- More accurate beatgrid: fixed the 3:2 tempo error, limited tempo interpolation, new tracking logic (Pulse Engine) with accelerating and slowing tempo.
- **Beats from the Beat This! neural network** and per-track modes **AUTO / FIXED / FLEX** (the last one follows a real drummer bar by bar).
- **⚓ ANCHOR** button on the deck to correct the grid at a point; simplified GRID window (½, ×2, reset).
- BPM and key restored when a track comes back to the library.

### Playing
- **PLAY** starts immediately even with SYNC.
- **→0**: gradual return of the pitch to zero (0.5 points per second).
- **8 hot cues on one page**, unlit while empty and lit in their colour when stored.
- Loops: OUT with the loop active exits it instead of shortening it; new loop lengths.
- **Red flashing countdown in the last 20 seconds**.
- Headphones: the pre-listen delay is reset immediately; the preview reopens by itself if the stream stops.
- Stems on Windows: they start on the CPU straight away, the GPU is used only if it is faster.

### Look
- **New "Dark Club" look**: graphite, aluminium and purple lights; platter with a perforated rim and a light that follows the rotation; metal knobs with a value arc; Pioneer-style faders; CUE and PLAY with a chrome ring.
- **Industrial and Retro Hardware skins** with real materials (perforated and diamond plate, brushed aluminium, leather) and **motorised platters**.
- **Custom theme colour** with a Photoshop-style picker and a live preview of the interface.
- **Layout for ultrawide monitors** (32:9): decks and mixer on the left, full-height library on the right, stems, sampler and FX side by side.
- Stems with knobs instead of faders; bigger EQ knobs.
- LIBRARY view with the selected-track panel; redesigned About window.
- New logo, app icon and splash screen.
- Vertical waveforms (scratch view) and smoother waveforms.
- Performance diagnostics (Ctrl+Shift+D).

### AUTOMIX
- Queue saved between sessions, reordering and adding tracks by dragging; the Start button no longer loses clicks.

### Documentation
- Updated manual (video, beatgrid, skins, ultrawide), technical document for the video module, decisions and licence logs, terms of use and privacy notice for the free software, instructions for testing on Windows.

## 0.1.1 — 31 October 2026

Test release for automatic updates (Windows only).
