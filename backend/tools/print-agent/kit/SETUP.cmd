@echo off
rem Regal print helper: double-click this on the PC that should print on its own printers.
title Regal print helper setup
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0setup.ps1"
