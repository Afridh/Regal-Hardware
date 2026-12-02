@echo off
rem Regal Hardware print helper - keeps running in the background; bills print on this PC's printers.
cd /d "%~dp0"
title Regal print helper
:loop
"%~dp0node.exe" agent.mjs
echo helper stopped, restarting in 5s...
timeout /t 5 >nul
goto loop
