$ProjectRoot = Split-Path -Parent $PSScriptRoot
$WshShell = New-Object -comObject WScript.Shell
$DesktopPath = [Environment]::GetFolderPath("Desktop")
$Shortcut = $WshShell.CreateShortcut("$DesktopPath\Launch Trivia Scoreboard.lnk")
$Shortcut.TargetPath = "powershell.exe"
$Shortcut.Arguments = "-ExecutionPolicy Bypass -NoExit -File `"$(Join-Path $ProjectRoot 'Launch-Trivia.ps1')`""
$Shortcut.WorkingDirectory = $ProjectRoot
$Shortcut.IconLocation = "powershell.exe, 0"
$Shortcut.Save()
