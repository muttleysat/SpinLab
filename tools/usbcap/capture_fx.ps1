# Cattura cosa manda VirtualDJ al controller quando si usa la sezione BEAT FX (schermo dell'effetto, selettore, livello).
# Da una PowerShell da amministratore:   .\capture_fx.ps1
param([int]$Seconds = 60)

$cmd = "C:\Program Files\USBPcap\USBPcapCMD.exe"
$dev = "\\.\USBPcap4"
$out = "C:\Users\Vincenzo\Documents\flx10cap\fx"
New-Item -ItemType Directory -Force $out | Out-Null

Write-Host "PREPARAZIONE: SpinLab CHIUSO, VirtualDJ aperto con il FLX10 funzionante (display accesi), un brano sul deck 1." -ForegroundColor Cyan
Write-Host "Durante la cattura: selettore canali su 1. Gira il knob a scatti dell'effetto tutto a sinistra, poi UNO SCATTO ALLA VOLTA verso destra"
Write-Host "fino all'ultima posizione, aspettando 3 secondi a ogni scatto (leggi e annota il nome sullo schermo dell'FX). Poi torna indietro, sempre a scatti."
Read-Host "Premi Invio per iniziare la cattura"
# il controller puo' trovarsi su un'altra porta USB dopo averlo ricollegato: si cattura su tutte e quattro
$procs = @()
foreach ($n in 1..4) {
    $f = Join-Path $out "beatfx$n.pcap"
    if (Test-Path $f) { Remove-Item $f -Force }
    $dev = "\\.\USBPcap$n"
    $procs += Start-Process -FilePath $cmd -ArgumentList "-d `"$dev`" -o `"$f`" -A --snaplen 65535" -PassThru -WindowStyle Hidden
}
Write-Host ">>> CATTURA PARTITA: fai le manovre <<<" -ForegroundColor Yellow
for ($i = $Seconds; $i -gt 0; $i--) { Write-Host -NoNewline "`r$i s   "; Start-Sleep 1 }
foreach ($p in $procs) { if (-not $p.HasExited) { Stop-Process -Id $p.Id -Force } }
Start-Sleep 1
foreach ($n in 1..4) { $f = Join-Path $out "beatfx$n.pcap"; $len = (Get-Item $f -ErrorAction SilentlyContinue).Length; Write-Host "USBPcap$n : $len byte" }
Write-Host "Scrivimi 'fx fatto'." -ForegroundColor Green
