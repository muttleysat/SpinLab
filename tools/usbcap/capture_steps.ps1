# Catture brevi e controllate del DDJ-FLX10 (display del jog) con USBPcap, una per ogni passo.
# Da una PowerShell aperta come amministratore:   .\capture_steps.ps1
# Prima di cominciare: VirtualDJ aperto con la FLX10 e i display accesi (stessa vista dell'altra volta: waveform).
param([int]$Seconds = 20)

$cmd = "C:\Program Files\USBPcap\USBPcapCMD.exe"
$dev = "\\.\USBPcap4"
$out = "C:\Users\Vincenzo\Documents\flx10cap\passi"
New-Item -ItemType Directory -Force $out | Out-Null

$steps = @(
    @("01_brano_fermo_senza_cue",   "Carica un brano SENZA hot cue sul deck 1 e lascialo FERMO. Non toccare niente durante la cattura."),
    @("02_un_hot_cue",              "Ora sul deck 1 (brano fermo): premi UN solo pad per mettere l'hot cue 1 all'inizio, poi non toccare niente."),
    @("03_due_hot_cue",             "Sposta il brano un po' avanti (jog) e metti l'hot cue 2 con il pad 2. Poi fermo, non toccare niente."),
    @("04_tre_hot_cue",             "Sposta ancora avanti e metti l'hot cue 3 con il pad 3. Poi fermo."),
    @("05_play_10_secondi",         "Premi PLAY sul deck 1 e lascia suonare per tutta la cattura (non toccare altro)."),
    @("06_pausa",                   "Premi PLAY per mettere in pausa il deck 1 e lascia fermo."),
    @("07_cambio_brano",            "Carica un ALTRO brano diverso sul deck 1 (di un altro artista, con copertina diversa) e lascialo fermo."),
    @("08_deck2_caricato",          "Carica un brano anche sul deck 2 (fermo). Il deck 1 resta fermo."),
    @("09_vista_display",           "Cambia la vista del display del deck 1 (waveform, copertina, ecc.) UNA volta, con il pulsante del controller."),
    @("10_sezioni",                 "Carica un brano con le sezioni del brano visibili sul display (se VirtualDJ le mostra) e lascialo fermo.")
)

foreach ($s in $steps) {
    Write-Host ""
    Write-Host "PASSO $($s[0])" -ForegroundColor Cyan
    Write-Host $s[1]
    Read-Host "Quando sei pronto premi Invio: la cattura dura $Seconds secondi"
    $f = Join-Path $out "$($s[0]).pcap"
    $p = Start-Process -FilePath $cmd -ArgumentList "-d `"$dev`" -o `"$f`" -A --snaplen 65535" -PassThru -WindowStyle Hidden
    for ($i = $Seconds; $i -gt 0; $i--) { Write-Host -NoNewline "`r$i s   "; Start-Sleep 1 }
    if (-not $p.HasExited) { Stop-Process -Id $p.Id -Force }
    Write-Host "`rcatturato: $f" -ForegroundColor Green
}
Write-Host ""
Write-Host "Finito: scrivimi 'passi fatti'." -ForegroundColor Green
