# Cattura l'AVVIO di VirtualDJ con il DDJ-FLX10: serve a trovare il comando che accende i display.
# Da una PowerShell da amministratore:   .\capture_avvio.ps1
# VirtualDJ deve essere CHIUSO quando premi Invio. Lo apri tu subito dopo, mentre la cattura gira.
param([int]$Seconds = 75)

$cmd = "C:\Program Files\USBPcap\USBPcapCMD.exe"
$dev = "\\.\USBPcap4"
$out = "C:\Users\Vincenzo\Documents\flx10cap\avvio"
New-Item -ItemType Directory -Force $out | Out-Null
$f = Join-Path $out "avvio_vdj.pcap"
if (Test-Path $f) { Remove-Item $f -Force }

Write-Host "Controlla che VirtualDJ sia chiuso e che il controller sia acceso." -ForegroundColor Cyan
Read-Host "Premi Invio: parte la cattura di $Seconds secondi. Subito dopo APRI VirtualDJ e carica un brano sul deck 1"
$p = Start-Process -FilePath $cmd -ArgumentList "-d `"$dev`" -o `"$f`" -A --snaplen 65535" -PassThru -WindowStyle Hidden
for ($i = $Seconds; $i -gt 0; $i--) { Write-Host -NoNewline "`r$i s   "; Start-Sleep 1 }
if (-not $p.HasExited) { Stop-Process -Id $p.Id -Force }
Write-Host "`rcatturato: $f" -ForegroundColor Green
Write-Host "Scrivimi 'avvio fatto'." -ForegroundColor Green
