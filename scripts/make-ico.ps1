Add-Type -AssemblyName System.Drawing
$ProjectRoot = Split-Path -Parent $PSScriptRoot
$img = [System.Drawing.Image]::FromFile((Join-Path $ProjectRoot "public\pwa-192x192.png"))
$bmp = New-Object System.Drawing.Bitmap($img, (New-Object System.Drawing.Size(256, 256)))
$iconHandle = $bmp.GetHicon()
$icon = [System.Drawing.Icon]::FromHandle($iconHandle)
$stream = New-Object System.IO.FileStream((Join-Path $ProjectRoot "public\trivia-ps.ico"), [System.IO.FileMode]::Create)
$icon.Save($stream)
$stream.Close()
$img.Dispose()
$bmp.Dispose()
$icon.Dispose()
