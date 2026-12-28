@echo off
setlocal
cd /d "%~dp0"
if not exist "instance\desktop.pid" exit /b 0
powershell.exe -NoProfile -Command "$idText = Get-Content -LiteralPath 'instance\desktop.pid' -TotalCount 1; if ($idText -match '^[0-9]+$') { $proc = Get-Process -Id ([int]$idText) -ErrorAction SilentlyContinue; $exe = (Resolve-Path -LiteralPath '.runtime\cpython-3.12.15-windows-x86_64-none\python.exe').Path; if ($proc -and $proc.Path -eq $exe -and $proc.StartTime -lt (Get-Item -LiteralPath 'instance\desktop.pid').LastWriteTime.AddSeconds(1)) { $proc | Stop-Process } }"
