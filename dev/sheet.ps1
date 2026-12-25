# Contact sheet: sheet.ps1 -In a.png,b.png -Out s.png -Cols 2 -Scale 0.5
param([string[]]$In, [string]$Out, [int]$Cols = 2, [double]$Scale = 0.5)
Add-Type -A System.Drawing
if ($In.Count -eq 1) { $In = $In[0].Split(',') }
$im = $In | ForEach-Object { [Drawing.Image]::FromFile($_) }
$w = [int]($im[0].Width * $Scale); $h = [int]($im[0].Height * $Scale)
$b = New-Object Drawing.Bitmap (($w + 6) * $Cols), (($h + 6) * [Math]::Ceiling($im.Count / $Cols))
$g = [Drawing.Graphics]::FromImage($b); $g.InterpolationMode = 'HighQualityBicubic'; $g.Clear([Drawing.Color]::Magenta)
for ($i = 0; $i -lt $im.Count; $i++) { $g.DrawImage($im[$i], ($i % $Cols) * ($w + 6), [Math]::Floor($i / $Cols) * ($h + 6), $w, $h); $im[$i].Dispose() }
$b.Save($Out); $g.Dispose(); $b.Dispose()
