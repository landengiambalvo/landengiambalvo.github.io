# Drives a private headless Chrome over the DevTools protocol. Steps is a JSON file:
# { "w":1440, "h":860, "mobile":false, "url":"file:///...", "steps":[ {"js":"scrollTo(0,900)","wait":1500,"shot":"C:\\a.png"} , {"js":"1+1"} ] }
param([string]$Steps)
$cfg = Get-Content $Steps -Raw | ConvertFrom-Json
$prof = Join-Path $env:TEMP ('lgcdp_' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory $prof | Out-Null
$p = Start-Process 'C:\Program Files\Google\Chrome\Application\chrome.exe' -PassThru -ArgumentList '--headless=new', '--no-first-run', '--hide-scrollbars', '--ignore-gpu-blocklist', '--remote-debugging-port=0', "--user-data-dir=$prof", 'about:blank'
$pf = Join-Path $prof 'DevToolsActivePort'
for ($i = 0; $i -lt 80 -and -not (Test-Path $pf); $i++) { Start-Sleep -Milliseconds 150 }
Start-Sleep -Milliseconds 300
$port = (Get-Content $pf)[0]
$tab = (Invoke-RestMethod "http://127.0.0.1:$port/json") | Where-Object { $_.type -eq 'page' } | Select-Object -First 1
$ws = New-Object Net.WebSockets.ClientWebSocket
$ws.Options.KeepAliveInterval = [TimeSpan]::FromSeconds(20)
$none = [Threading.CancellationToken]::None
$ws.ConnectAsync([Uri]$tab.webSocketDebuggerUrl, $none).Wait()
$script:id = 0; $script:events = @(); $buf = New-Object byte[] 1048576
function Receive-Msg { $ms = New-Object IO.MemoryStream; do { $r = $ws.ReceiveAsync((New-Object ArraySegment[byte] (, $buf)), $none).Result; $ms.Write($buf, 0, $r.Count) } while (-not $r.EndOfMessage); [Text.Encoding]::UTF8.GetString($ms.ToArray()) }
function Send-Cdp($method, $params = @{}) {
  $script:id++; $me = $script:id
  $b = [Text.Encoding]::UTF8.GetBytes((@{ id = $me; method = $method; params = $params } | ConvertTo-Json -Depth 8 -Compress))
  $ws.SendAsync((New-Object ArraySegment[byte] (, $b)), 'Text', $true, $none).Wait()
  while ($true) { $t = Receive-Msg
    if ($t -match '^\{"id":(\d+)' -and [int]$Matches[1] -eq $me) { return $t }
    if ($t -match 'Runtime\.exceptionThrown' -or ($t -match 'Runtime\.consoleAPICalled' -and $t -match '"type":"(error|warning)"') -or ($t -match 'Log\.entryAdded' -and $t -match '"level":"error"')) { $script:events += $t.Substring(0, [Math]::Min(500, $t.Length)) } }
}
$null = Send-Cdp 'Runtime.enable'; $null = Send-Cdp 'Log.enable'; $null = Send-Cdp 'Page.enable'
$null = Send-Cdp 'Emulation.setDeviceMetricsOverride' @{ width = [int]$cfg.w; height = [int]$cfg.h; deviceScaleFactor = 1; mobile = [bool]$cfg.mobile }
if ($cfg.reduced) { $null = Send-Cdp 'Emulation.setEmulatedMedia' @{ features = @(@{ name = 'prefers-reduced-motion'; value = 'reduce' }) } }
if ($cfg.mobile) { $null = Send-Cdp 'Emulation.setTouchEmulationEnabled' @{ enabled = $true } }
$null = Send-Cdp 'Page.navigate' @{ url = $cfg.url }
Start-Sleep -Milliseconds 3500
foreach ($s in $cfg.steps) {
  if ($s.js) {
    $r = (Send-Cdp 'Runtime.evaluate' @{ expression = $s.js; awaitPromise = $true; returnByValue = $true }) | ConvertFrom-Json
    if ($r.result.exceptionDetails) { 'JS ERROR: ' + $r.result.exceptionDetails.exception.description } elseif ($null -ne $r.result.result.value -and $s.print) { $r.result.result.value | ConvertTo-Json -Depth 6 -Compress }
  }
  if ($s.wait) { Start-Sleep -Milliseconds ([int]$s.wait) }
  if ($s.shot) {
    $t = Send-Cdp 'Page.captureScreenshot' @{ format = 'png' }
    if ($t -match '"data":"([^"]+)"') { [IO.File]::WriteAllBytes($s.shot, [Convert]::FromBase64String($Matches[1])); 'saved ' + $s.shot }
  }
}
if ($script:events.Count) { 'PAGE ERRORS:'; $script:events | Select-Object -First 12 } else { 'no console errors' }
try { $null = Send-Cdp 'Browser.close' } catch {}
Start-Sleep -Milliseconds 700
if (-not $p.HasExited) { Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue }
try { Remove-Item $prof -Recurse -Force -ErrorAction Stop } catch {}
