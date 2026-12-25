# Usage: powershell -ExecutionPolicy Bypass -File shot.ps1 -Url "file:///C:/Users/lande/Documents/landen-portfolio/dev/demo.html?demo=gearbox" -Out C:\path\a.png [-W 1360] [-H 900] [-Wait 9000]
# Script errors are printed in red at the bottom of dev/demo.html, so they show in the screenshot.
param([string]$Url, [string]$Out, [int]$W = 1360, [int]$H = 900, [int]$Wait = 9000)
$prof = Join-Path $env:TEMP ('lgshot_' + [guid]::NewGuid().ToString('N'))
if (Test-Path $Out) { Remove-Item $Out -Force }
& 'C:\Program Files\Google\Chrome\Application\chrome.exe' --headless=new --no-first-run --hide-scrollbars --ignore-gpu-blocklist "--user-data-dir=$prof" "--window-size=$W,$H" "--virtual-time-budget=$Wait" "--screenshot=$Out" $Url | Out-Null
for ($i = 0; $i -lt 160 -and -not (Test-Path $Out); $i++) { Start-Sleep -Milliseconds 250 }
Start-Sleep -Milliseconds 300
try { Remove-Item $prof -Recurse -Force -ErrorAction Stop } catch {}
if (Test-Path $Out) { "saved $Out" } else { 'no screenshot' }
