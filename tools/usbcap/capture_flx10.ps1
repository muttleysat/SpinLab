# Cattura il traffico USB (tutte le porte radice) per 90 secondi con USBPcap, per studiare come VirtualDJ pilota i display del DDJ-FLX10.
# Si avvia con doppio clic destro > "Esegui con PowerShell": chiede i permessi di amministratore da solo.
param([int]$Seconds = 90)

if (-not ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    Start-Process powershell -Verb RunAs -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File `"$PSCommandPath`" -Seconds $Seconds"
    exit
}

$cmd = "C:\Program Files\USBPcap\USBPcapCMD.exe"
$out = "C:\Users\Vincenzo\Documents\flx10cap"
New-Item -ItemType Directory -Force $out | Out-Null
$ifs = & $cmd --extcap-interfaces | Select-String -Pattern 'value=([^}]+)\}' | ForEach-Object { $_.Matches[0].Groups[1].Value }
if (-not $ifs) { Write-Host "Nessuna porta USBPcap trovata: serve riavviare Windows dopo l'installazione di USBPcap." -ForegroundColor Red; Read-Host "Invio per chiudere"; exit }
Write-Host "Porte: $($ifs -join ', ')"
$procs = @()
foreach ($i in $ifs) {
    $name = ($i -replace '[\\.]', '')
    $procs += Start-Process -FilePath $cmd -ArgumentList "-d `"$i`" -o `"$out\$name.pcap`" -A --snaplen 65535" -PassThru -WindowStyle Hidden
}
Write-Host ""
Write-Host "CATTURA IN CORSO per $Seconds secondi: in VirtualDJ carica un brano con hot cue e sezioni, premi PLAY, gira il jog, fai un cue, cambia brano." -ForegroundColor Green
for ($s = $Seconds; $s -gt 0; $s--) { Write-Host -NoNewline "`r$s s rimasti   "; Start-Sleep 1 }
$procs | ForEach-Object { if (-not $_.HasExited) { Stop-Process -Id $_.Id -Force } }
Write-Host ""
Get-ChildItem $out | Format-Table Name, Length
Write-Host "Fatto. I file sono in $out" -ForegroundColor Green
Read-Host "Invio per chiudere"
