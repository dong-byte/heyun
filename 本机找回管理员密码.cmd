@echo off
setlocal
cd /d "%~dp0"
chcp 65001 >nul
set "PY=.runtime\cpython-3.12.15-windows-x86_64-none\python.exe"
if not exist "%PY%" set "PY=.venv\Scripts\python.exe"
"%PY%" -B -X utf8 recover_local.py
pause
