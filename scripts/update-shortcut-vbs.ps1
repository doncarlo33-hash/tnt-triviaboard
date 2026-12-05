$ProjectRoot = Split-Path -Parent $PSScriptRoot
$WshShell = New-Object -comObject WScript.Shell
$DesktopPath = [Environment]::GetFolderPath("Desktop")
$Shortcut = $WshShell.CreateShortcut("$DesktopPath\Launch Trivia Scoreboard.lnk")
$Shortcut.TargetPath = "wscript.exe"
$Shortcut.Arguments = "`"$(Join-Path $ProjectRoot 'Launch-PWA.vbs')`""
$Shortcut.WorkingDirectory = $ProjectRoot
$Shortcut.IconLocation = "$(Join-Path $ProjectRoot 'public\trivia-ps.ico'), 0"
$Shortcut.Save()
