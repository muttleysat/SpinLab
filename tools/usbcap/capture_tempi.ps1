# Catture da 10 secondi con i tempi noti, per decifrare posizione e hot cue dei display del DDJ-FLX10.
# Da una PowerShell da amministratore:   .\capture_tempi.ps1
# VirtualDJ aperto, display accesi, SEMPRE lo stesso brano sul deck 1 (usa un brano senza hot cue o cancellali prima).
param([int]$Seconds = 10)

$cmd = "C:\Program Files\USBPcap\USBPcapCMD.exe"
$dev = "\\.\USBPcap4"
$out = "C:\Users\Vincenzo\Documents\flx10cap\tempi"
New-Item -ItemType Directory -Force $out | Out-Null
$note = Join-Path $out "tempi.txt"
"" | Set-Content $note

$steps = @(
    @("A_inizio",     "Carica il brano sul deck 1 e portalo a 0:00 esatto. Fermo."),
    @("B_circa_1m",   "Porta il brano intorno a 1:00 e fermalo. Poi non toccare piu' nulla."),
    @("C_circa_2m",   "Porta il brano intorno a 2:00 e fermalo. Poi non toccare piu' nulla."),
    @("D_cue1_a_2m",  "Qui (circa 2:00, fermo) premi il pad 1: hot cue 1. Poi non toccare piu' nulla."),
    @("E_cue2_a_1m",  "Torna intorno a 1:00, fermo, e premi il pad 2: hot cue 2. Poi non toccare piu' nulla."),
    @("F_cue3_a_3m",  "Vai intorno a 3:00, fermo, e premi il pad 3: hot cue 3. Poi non toccare piu' nulla."),
    @("G_pad1",       "Premi il pad 1 per saltare all'hot cue 1 e fermati li' (fermo).")
)

foreach ($s in $steps) {
    Write-Host ""
    Write-Host "PASSO $($s[0])" -ForegroundColor Cyan
    Write-Host $s[1]
    do { $t = Read-Host "Scrivi il tempo che mostra VirtualDJ sul deck 1 (es. 1:02.4) e premi Invio per iniziare" } while ([string]::IsNullOrWhiteSpace($t))
    "$($s[0])`t$t" | Add-Content $note
    $f = Join-Path $out "$($s[0]).pcap"
    if (Test-Path $f) { Remove-Item $f -Force }
    $p = Start-Process -FilePath $cmd -ArgumentList "-d `"$dev`" -o `"$f`" -A --snaplen 65535" -PassThru -WindowStyle Hidden
    for ($i = $Seconds; $i -gt 0; $i--) { Write-Host -NoNewline "`r$i s   "; Start-Sleep 1 }
    if (-not $p.HasExited) { Stop-Process -Id $p.Id -Force }
    Write-Host "`rcatturato: $f" -ForegroundColor Green
}
Write-Host ""
Write-Host "Finito: scrivimi 'tempi fatti'. I tempi sono in $note" -ForegroundColor Green
