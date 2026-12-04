# Cai Visual C++, Node.js, ffmpeg (+PATH), XAMPP (MySQL) neu thieu, npm install, nhap cookie/imei neu chua co.
# Bo cai lay tu thu muc installers\ (tai san bang taiungdung.bat); thieu file nao thi tai song song cac file do.
param([switch]$DownloadOnly)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue' # the progress bar makes Invoke-WebRequest very slow
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
$tmp = Join-Path $env:TEMP 'zalobot-setup'
New-Item -ItemType Directory -Force $tmp | Out-Null

# shortcut: pinned versions; bump them here when a link stops working.
$downloads = [ordered]@{
  'vc_redist.x64.exe'                             = 'https://aka.ms/vs/17/release/vc_redist.x64.exe'
  'node-v24.22.3-x64.msi'                         = 'https://nodejs.org/dist/v24.22.3/node-v24.22.3-x64.msi'
  'ffmpeg-release-essentials.zip'                 = 'https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip'
  'xampp-windows-x64-8.4.27-0-VS17-installer.exe' = 'https://downloads.sourceforge.net/project/xampp/XAMPP%20Windows/8.4.27/xampp-windows-x64-8.4.27-0-VS17-installer.exe?use_mirror=deac-fra' # default mirror ran at ~80KB/s
}
$installers = Join-Path $root 'installers'
$UA = 'Wget/1.21' # SourceForge serves an HTML page instead of the file to browser user agents.

function Test-Cmd($name) { [bool](Get-Command $name -ErrorAction SilentlyContinue) }

function Get-Installer($name) {
  $file = Join-Path $installers $name
  if (-not (Test-Path $file)) { Save-Installers @($name) }
  return $file
}

# Downloads the missing files at the same time, with one "name xx%" line updated in place.
function Save-Installers($names) {
  $names = @($names | Where-Object { -not (Test-Path (Join-Path $installers $_)) })
  if (-not $names.Count) { return }
  New-Item -ItemType Directory -Force $installers | Out-Null
  if (-not (Test-Cmd curl.exe)) { # curl.exe ships with Windows 10 / Server 2019+
    foreach ($n in $names) {
      Write-Host "Dang tai $n..."
      Invoke-WebRequest $downloads[$n] -OutFile "$installers\$n.part" -UserAgent $UA -UseBasicParsing
      Move-Item "$installers\$n.part" "$installers\$n" -Force
    }
    return
  }
  Write-Host "Dang tai song song $($names.Count) file vao $installers"
  $jobs = foreach ($n in $names) {
    $part = Join-Path $installers "$n.part" # .part: an interrupted download is never mistaken for a finished one
    Remove-Item $part -ErrorAction SilentlyContinue
    $size = (curl.exe -sIL -A $UA $downloads[$n] | Select-String '^content-length:\s*(\d+)' | Select-Object -Last 1).Matches.Groups[1].Value
    $p = Start-Process curl.exe -ArgumentList "-sL --fail --retry 3 -A $UA -o `"$part`" `"$($downloads[$n])`"" -NoNewWindow -PassThru
    $null = $p.Handle # without this, ExitCode stays empty after the process ends
    [pscustomobject]@{ Name = $n; Label = $n.Split('-.')[0]; Part = $part; Size = [int64]$size; Proc = $p }
  }
  do {
    Start-Sleep -Milliseconds 700
    $line = ($jobs | ForEach-Object {
      $got = if (Test-Path $_.Part) { (Get-Item $_.Part).Length } else { 0 }
      if ($_.Proc.HasExited -and -not $_.Proc.ExitCode) { "$($_.Label) 100%" }
      elseif ($_.Size) { '{0} {1}%' -f $_.Label, [math]::Floor($got * 100 / $_.Size) }
      else { '{0} {1}MB' -f $_.Label, [math]::Round($got / 1MB) }
    }) -join ' | '
    Write-Host -NoNewline "`r$line    "
  } while ($jobs | Where-Object { -not $_.Proc.HasExited })
  Write-Host ''
  foreach ($j in $jobs) {
    if ($j.Proc.ExitCode) { throw "Tai $($j.Name) loi (curl ma $($j.Proc.ExitCode)). Chay lai de tai tiep." }
    Move-Item $j.Part (Join-Path $installers $j.Name) -Force
  }
}

if ($DownloadOnly) {
  Save-Installers $downloads.Keys
  Get-ChildItem $installers -File | ForEach-Object { Write-Host ("OK {0} ({1} MB)" -f $_.Name, [math]::Round($_.Length / 1MB)) }
  Write-Host "Da tai xong vao $installers" -ForegroundColor Green
  return
}

function Update-SessionPath {
  $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
}
function Add-MachinePath($dir) {
  $key = 'HKLM:\SYSTEM\CurrentControlSet\Control\Session Manager\Environment'
  # Raw value keeps %SystemRoot%-style entries unexpanded.
  $raw = (Get-Item $key).GetValue('Path', '', 'DoNotExpandEnvironmentNames')
  if (($raw -split ';') -notcontains $dir) {
    Set-ItemProperty $key -Name Path -Value ($raw.TrimEnd(';') + ';' + $dir) -Type ExpandString
    # Any Machine/User env write broadcasts WM_SETTINGCHANGE, so new CMD windows see the new PATH.
    [Environment]::SetEnvironmentVariable('ZALOBOT_SETUP', $null, 'User')
  }
  Update-SessionPath
}

# What is missing on this machine decides what to download.
$hasVc = (Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\VisualStudio\14.0\VC\Runtimes\x64' -ErrorAction SilentlyContinue).Installed
$nodeMajor = if (Test-Cmd node) { [int]((node -v).TrimStart('v').Split('.')[0]) } else { 0 }
$ffDir = 'C:\ffmpeg'
$hasFfmpeg = (Test-Path "$ffDir\bin\ffmpeg.exe") -or (Test-Cmd ffmpeg)
$xampp = 'C:\xampp'
$db = @{ host = 'localhost'; port = 3306; user = 'root'; password = '' }
if (Test-Path 'config.json') {
  $cfgDb = ([IO.File]::ReadAllText("$root\config.json") | ConvertFrom-Json).database
  if ($cfgDb) { foreach ($k in 'host', 'port', 'user', 'password') { if ($null -ne $cfgDb.$k) { $db[$k] = $cfgDb.$k } } }
}
function Test-Port { try { $c = New-Object Net.Sockets.TcpClient; $c.Connect($db.host, [int]$db.port); $c.Close(); $true } catch { $false } }
$mysqlUp = Test-Port
$isLocalDb = $db.host -in 'localhost', '127.0.0.1'

$need = @()
if (-not $hasVc) { $need += 'vc_redist.x64.exe' }
if ($nodeMajor -lt 20) { $need += 'node-v24.22.3-x64.msi' }
if (-not $hasFfmpeg) { $need += 'ffmpeg-release-essentials.zip' }
if (-not $mysqlUp -and $isLocalDb -and -not (Test-Path "$xampp\mysql\bin\mysqld.exe")) { $need += 'xampp-windows-x64-8.4.27-0-VS17-installer.exe' }
Save-Installers $need

Write-Host '== [0/5] Visual C++ Redistributable' -ForegroundColor Cyan
# Needed by XAMPP's MySQL/Apache and by native npm modules (sharp, canvas).
if (-not $hasVc) {
  Write-Host 'Dang cai...'
  $p = Start-Process (Get-Installer 'vc_redist.x64.exe') -ArgumentList '/install /quiet /norestart' -Wait -PassThru
  if ($p.ExitCode -notin 0, 1638, 3010) { throw "Cai Visual C++ loi (ma $($p.ExitCode))." } # 1638 = newer already installed
} else { Write-Host 'Da co.' }

Write-Host '== [1/5] Node.js' -ForegroundColor Cyan
if ($nodeMajor -lt 20) {
  Write-Host 'Dang cai...'
  $msi = Get-Installer 'node-v24.22.3-x64.msi'
  $p = Start-Process msiexec.exe -ArgumentList "/i `"$msi`" /qn /norestart" -Wait -PassThru
  if ($p.ExitCode -notin 0, 3010) { throw "Cai Node.js loi (ma $($p.ExitCode))." }
  Update-SessionPath
}
Write-Host "Node $(node -v)"
# npm modules download in the background while ffmpeg and XAMPP install; step 4 waits for it.
$npmLog = Join-Path $tmp 'npm-install.log'
$npm = Start-Process npm.cmd -ArgumentList 'install --no-audit --no-fund' -NoNewWindow -PassThru `
  -RedirectStandardOutput $npmLog -RedirectStandardError "$npmLog.err"
$null = $npm.Handle # without this, ExitCode stays empty after the process ends
Write-Host 'Dang tai module npm o nen...'

Write-Host '== [2/5] ffmpeg' -ForegroundColor Cyan
if (-not $hasFfmpeg) {
  Write-Host 'Dang giai nen vao C:\ffmpeg...'
  $zip = Get-Installer 'ffmpeg-release-essentials.zip'
  Remove-Item "$tmp\ffmpeg" -Recurse -Force -ErrorAction SilentlyContinue
  Expand-Archive $zip "$tmp\ffmpeg" -Force
  $inner = Get-ChildItem "$tmp\ffmpeg" -Directory | Select-Object -First 1
  New-Item -ItemType Directory -Force $ffDir | Out-Null
  Copy-Item "$($inner.FullName)\*" $ffDir -Recurse -Force
}
if (Test-Path "$ffDir\bin\ffmpeg.exe") { Add-MachinePath "$ffDir\bin" }
Write-Host ((ffmpeg -hide_banner -version | Select-Object -First 1))

Write-Host '== [3/5] MySQL (XAMPP)' -ForegroundColor Cyan
if ($mysqlUp) {
  Write-Host "MySQL dang chay o $($db.host):$($db.port)"
} elseif (-not $isLocalDb) {
  Write-Host "Khong ket noi duoc MySQL $($db.host):$($db.port) - kiem tra may chu do." -ForegroundColor Yellow
} else {
  if (-not (Test-Path "$xampp\mysql\bin\mysqld.exe")) {
    $exe = Get-Installer 'xampp-windows-x64-8.4.27-0-VS17-installer.exe'
    Write-Host 'Dang cai XAMPP vao C:\xampp (vai phut)...'
    $p = Start-Process $exe -ArgumentList "--mode unattended --unattendedmodeui none --prefix $xampp --launchapps 0" -Wait -PassThru
    if (-not (Test-Path "$xampp\mysql\bin\mysqld.exe")) { throw "Cai XAMPP loi (ma $($p.ExitCode))." }
  }
  # XAMPP does not start MySQL by itself: register it as a Windows service so it runs after every reboot.
  if (-not (Get-Service mysql -ErrorAction SilentlyContinue)) {
    & "$xampp\mysql\bin\mysqld.exe" --install mysql "--defaults-file=$xampp\mysql\bin\my.ini"
    if ($LASTEXITCODE) { throw 'Khong dang ky duoc dich vu MySQL cua XAMPP.' }
  }
  Set-Service mysql -StartupType Automatic
  Start-Service mysql
  Start-Sleep 3
  if (-not (Test-Port)) { throw 'Da cai XAMPP nhung chua ket noi duoc cong MySQL.' }
  # XAMPP root has no password; set the one config.json expects.
  if ($db.user -eq 'root' -and $db.password) {
    & "$xampp\mysql\bin\mysqladmin.exe" -u root password "$($db.password)"
  } elseif ($db.user -ne 'root') {
    Write-Host "Luu y: XAMPP chi co user root, config dang dung user '$($db.user)'." -ForegroundColor Yellow
  }
  Write-Host 'MySQL (XAMPP) da chay. Quan ly DB: bat Apache trong C:\xampp\xampp-control.exe roi vao http://localhost/phpmyadmin'
}

Write-Host '== [4/5] npm install' -ForegroundColor Cyan
$spin = 0
while (-not $npm.HasExited) { Write-Host -NoNewline ("`rDang cho module npm... {0}s" -f $spin); Start-Sleep 1; $spin++ }
Write-Host ''
if ($npm.ExitCode) {
  Get-Content $npmLog, "$npmLog.err" -Tail 20 -ErrorAction SilentlyContinue | Write-Host
  throw "npm install loi (ma $($npm.ExitCode)). Log: $npmLog"
}
Write-Host ((Get-Content $npmLog -ErrorAction SilentlyContinue | Select-Object -Last 1))

Write-Host '== [5/5] config.json' -ForegroundColor Cyan
$cfg = if (Test-Path 'config.json') { [IO.File]::ReadAllText("$root\config.json") | ConvertFrom-Json } else { $null }
if (-not ($cfg.imei -and $cfg.cookie -and $cfg.userAgent)) { & "$PSScriptRoot\nhapimeicookie.ps1" }
else { Write-Host 'Da co cookie + imei (doi lai: chay nhapimeicookie.bat).' }

Write-Host 'Setup xong!' -ForegroundColor Green
