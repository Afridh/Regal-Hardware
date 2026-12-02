# Regal print helper - setting up another PC of the shop.
# Copies the helper to C:\RegalPrint, asks which of this PC's printers is for receipts and which for large
# bills, starts the helper and makes it start by itself whenever this user signs in to Windows.
# Run it again any time to choose other printers.
$ErrorActionPreference = 'Stop'
$from = Join-Path (Split-Path -Parent $MyInvocation.MyCommand.Path) 'helper'
$to = 'C:\RegalPrint'
$site = 'https://regalhw.lk'

Write-Host ''
Write-Host '  REGAL HARDWARE - print helper setup' -ForegroundColor Cyan
Write-Host '  -----------------------------------'

# 1. a browser to draw the bills with
$browsers = @("$env:ProgramFiles\Google\Chrome\Application\chrome.exe", "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
  "$env:ProgramFiles\BraveSoftware\Brave-Browser\Application\brave.exe", "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe")
if (-not ($browsers | Where-Object { $_ -and (Test-Path $_) })) {
  Write-Host '  Google Chrome is not installed on this PC. Install Chrome first, then run SETUP again.' -ForegroundColor Red
  Read-Host '  Press Enter to close'; exit 1
}

# 2. the printers this PC has
$printers = @(Get-WmiObject Win32_Printer | Sort-Object Name | ForEach-Object { $_.Name })
if (-not $printers.Count) {
  Write-Host '  This PC has no printers installed. Add the printers in Windows first, then run SETUP again.' -ForegroundColor Red
  Read-Host '  Press Enter to close'; exit 1
}
Write-Host ''
Write-Host '  The printers on this PC:'
for ($i = 0; $i -lt $printers.Count; $i++) { Write-Host ("    {0}.  {1}" -f ($i + 1), $printers[$i]) }
Write-Host ''
function Pick($question, $optional) {
  while ($true) {
    $a = Read-Host $question
    if ($optional -and -not $a) { return $null }
    $n = 0
    if ([int]::TryParse($a, [ref]$n) -and $n -ge 1 -and $n -le $printers.Count) { return $printers[$n - 1] }
    Write-Host '    Type one of the numbers above.' -ForegroundColor Yellow
  }
}
$r80 = Pick '  Number of the RECEIPT printer (small 80mm bills)' $false
$a5 = Pick '  Number of the LARGE BILL printer (A5 bills)' $false
$label = Pick '  Number of the LABEL printer (just press Enter if this PC has none)' $true

# 3. stop an older copy of this helper, then copy the files
Get-WmiObject Win32_Process -Filter "Name='node.exe' OR Name='cmd.exe'" | Where-Object { $_.CommandLine -and $_.CommandLine -like '*RegalPrint*' } | ForEach-Object { try { $_.Terminate() | Out-Null } catch {} }
Start-Sleep -Seconds 1
New-Item -ItemType Directory -Force $to | Out-Null
Write-Host ''
Write-Host '  Copying the helper to C:\RegalPrint ...'
& robocopy $from $to /E /NFL /NDL /NJH /NJS /NP | Out-Null
if ($LASTEXITCODE -ge 8) { Write-Host '  The files could not be copied.' -ForegroundColor Red; Read-Host '  Press Enter to close'; exit 1 }

# 4. this PC's settings. No queue key here: this PC prints only its own bills.
$cfg = [ordered]@{
  port = 4100; server = $site
  r80 = [ordered]@{ printer = $r80; widthPx = 576; dots = 576; dpi = 203; scale = 1 }
  a5 = [ordered]@{ printer = $a5; paper = 'A5'; landscape = $true; widthPx = 733; scale = 2; oversample = 2 }
}
if ($label) { $cfg.label = [ordered]@{ printer = $label; dpi = 203 } }
[IO.File]::WriteAllText((Join-Path $to 'config.json'), ($cfg | ConvertTo-Json -Depth 5), (New-Object Text.UTF8Encoding($false)))

# 5. start with Windows, and start now
$sh = New-Object -ComObject WScript.Shell
$lnk = $sh.CreateShortcut((Join-Path ([Environment]::GetFolderPath('Startup')) 'Regal print helper.lnk'))
$lnk.TargetPath = Join-Path $to 'start.cmd'; $lnk.WorkingDirectory = $to; $lnk.WindowStyle = 7; $lnk.Save()
Start-Process -FilePath (Join-Path $to 'start.cmd') -WorkingDirectory $to -WindowStyle Minimized

# 6. is it answering?
$ok = $false
for ($i = 0; $i -lt 15 -and -not $ok; $i++) {
  Start-Sleep -Seconds 1
  try { $wc = New-Object Net.WebClient; $s = $wc.DownloadString('http://localhost:4100/status'); if ($s -like '*"ok":true*') { $ok = $true } } catch {}
}
Write-Host ''
if ($ok) {
  Write-Host '  DONE. The print helper is running on this PC.' -ForegroundColor Green
  Write-Host "    Receipts    ->  $r80"
  Write-Host "    Large bills ->  $a5"
  if ($label) { Write-Host "    Labels      ->  $label" }
  Write-Host ''
  Write-Host "  Now open Chrome, go to $site , sign in and print a bill."
  Write-Host '  If Chrome asks to let the site reach devices on your local network, choose Allow.'
} else {
  Write-Host '  The helper did not answer. Open C:\RegalPrint\helper.log and send a photo of it.' -ForegroundColor Red
}
Write-Host ''
Read-Host '  Press Enter to close'
