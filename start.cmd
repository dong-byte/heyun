@echo off
setlocal
cd /d "%~dp0"
chcp 65001 >nul
set "PY=.runtime\cpython-3.12.15-windows-x86_64-none\python.exe"
if not exist "%PY%" set "PY=.venv\Scripts\python.exe"
if not exist "%PY%" (
  echo Python runtime is missing. See README.md for setup.
  pause
  exit /b 1
)
"%PY%" -B -X utf8 run.py --open %*
if errorlevel 1 pause
