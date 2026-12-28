# Cattura il CARICAMENTO di un brano con hot cue noti (posizioni, colori, nomi) per decifrare i blocchi dei cue.
# Da una PowerShell da amministratore:   .\capture_cue.ps1
param([int]$Seconds = 40)

$cmd = "C:\Program Files\USBPcap\USBPcapCMD.exe"
$dev = "\\.\USBPcap4"
$out = "C:\Users\Vincenzo\Documents\flx10cap\cue"
New-Item -ItemType Directory -Force $out | Out-Null
$note = Join-Path $out "cue.txt"

Write-Host "PREPARAZIONE (VirtualDJ aperto, controller acceso, display accesi):" -ForegroundColor Cyan
Write-Host " 1. Scegli un brano e cancellagli tutti gli hot cue."
Write-Host " 2. Mettigli esattamente 3 hot cue, con colori diversi e un NOME ciascuno:"
Write-Host "      pad 1 a circa 0:30  - colore ROSSO - nome ROSSO"
Write-Host "      pad 2 a circa 1:00  - colore VERDE - nome VERDE"
Write-Host "      pad 3 a circa 2:00  - colore BLU   - nome BLU"
Write-Host " 3. Carica sul deck 1 un ALTRO brano qualsiasi."
Write-Host "Poi premi Invio qui: parte la cattura e subito dopo RICARICA sul deck 1 il brano con i 3 hot cue."
$a = Read-Host "Tempo esatto del pad 1 (come lo mostra VirtualDJ, es. 0:30.2)"
$b = Read-Host "Tempo esatto del pad 2"
$c = Read-Host "Tempo esatto del pad 3"
$d = Read-Host "Durata del brano (come la mostra VirtualDJ, es. 5:12)"
"pad1`t$a`npad2`t$b`npad3`t$c`ndurata`t$d" | Set-Content $note

$f = Join-Path $out "carica_cue.pcap"
if (Test-Path $f) { Remove-Item $f -Force }
Read-Host "Premi Invio per iniziare la cattura di $Seconds secondi"
$p = Start-Process -FilePath $cmd -ArgumentList "-d `"$dev`" -o `"$f`" -A --snaplen 65535" -PassThru -WindowStyle Hidden
Write-Host ">>> ADESSO carica il brano A sul deck 1 (la cattura e' partita) <<<" -ForegroundColor Yellow
for ($i = $Seconds; $i -gt 0; $i--) { Write-Host -NoNewline "`r$i s   "; Start-Sleep 1 }
if (-not $p.HasExited) { Stop-Process -Id $p.Id -Force }
Write-Host "`rcatturato: $f" -ForegroundColor Green
Write-Host "Scrivimi 'cue fatto'." -ForegroundColor Green
