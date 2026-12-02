@echo off
rem Builds the folder to carry to another PC of the shop:  Desktop\Regal-print-setup
rem (the helper, its own copy of Node, and SETUP.cmd to double-click there). Needs the internet once, for npm.
setlocal
set OUT=%USERPROFILE%\Desktop\Regal-print-setup
set SRC=%~dp0..
if exist "%OUT%" rmdir /s /q "%OUT%"
mkdir "%OUT%\helper"
copy /y "%~dp0SETUP.cmd" "%OUT%\" >nul
copy /y "%~dp0setup.ps1" "%OUT%\" >nul
copy /y "%~dp0start.cmd" "%OUT%\helper\" >nul
copy /y "%SRC%\agent.mjs" "%OUT%\helper\" >nul
copy /y "%SRC%\print-image.ps1" "%OUT%\helper\" >nul
copy /y "%SRC%\print-raw.ps1" "%OUT%\helper\" >nul
copy /y "C:\Program Files\nodejs\node.exe" "%OUT%\helper\" >nul
echo {"name":"regal-print-helper","private":true,"type":"module","dependencies":{"puppeteer-core":"25.11.0"}}> "%OUT%\helper\package.json"
pushd "%OUT%\helper"
call "C:\Program Files\nodejs\npm.cmd" install --omit=dev --no-audit --no-fund
popd
echo.
echo Made: %OUT%
