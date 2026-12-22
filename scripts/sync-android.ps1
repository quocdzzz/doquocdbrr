[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$ErrorActionPreference = "Stop"

$RootDir = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$BinDir = Join-Path $RootDir "bin"
$PlatformToolsDir = Join-Path $BinDir "platform-tools"
$TempDir = Join-Path $env:TEMP "bot9-adb-sync"

Write-Host "==================================================" -ForegroundColor Cyan
Write-Host "  BOT9 - DONG BO CODE SANG DIEN THOAI QUA USB" -ForegroundColor Cyan
Write-Host "==================================================" -ForegroundColor Cyan
Write-Host "Thu muc nguon: $RootDir"
Write-Host ""

# 1. Tim hoac tai ADB (Android Platform Tools)
function Find-Adb {
    $cmd = Get-Command adb -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }

    $candidates = @(
        (Join-Path $PlatformToolsDir "adb.exe"),
        (Join-Path $env:LOCALAPPDATA "Android\Sdk\platform-tools\adb.exe"),
        "C:\platform-tools\adb.exe",
        "C:\adb\adb.exe"
    )
    foreach ($c in $candidates) {
        if (Test-Path -LiteralPath $c) { return $c }
    }
    return $null
}

$Adb = Find-Adb
if (-not $Adb) {
    Write-Host "[1/5] Chua co ADB tren may, dang tai Android Platform Tools..." -ForegroundColor Yellow
    New-Item -ItemType Directory -Force -Path $BinDir | Out-Null
    $zipPath = Join-Path $env:TEMP "platform-tools-latest-windows.zip"
    $url = "https://dl.google.com/android/repository/platform-tools-latest-windows.zip"
    Invoke-WebRequest -Uri $url -OutFile $zipPath -UseBasicParsing
    Expand-Archive -Path $zipPath -DestinationPath $BinDir -Force
    Remove-Item -Path $zipPath -Force -ErrorAction SilentlyContinue
    $Adb = Join-Path $PlatformToolsDir "adb.exe"
    if (-not (Test-Path -LiteralPath $Adb)) {
        throw "Khong tim thay adb.exe sau khi giai nen."
    }
    Write-Host "      Da tai ADB thanh cong: $Adb" -ForegroundColor Green
} else {
    Write-Host "[1/5] Da tim thay ADB: $Adb" -ForegroundColor Green
}

# 2. Kiem tra dien thoai cam USB & bat go loi USB
Write-Host "[2/5] Dang kiem tra ket noi USB & che do go loi..." -ForegroundColor Cyan
& $Adb start-server | Out-Null

while ($true) {
    $rawDevices = & $Adb devices 2>&1 | Out-String
    $lines = @($rawDevices -split "`r?`n" | Where-Object { $_ -match "^\S+\s+(device|unauthorized|offline)\s*$" })

    if ($lines.Count -eq 0) {
        Write-Host ""
        Write-Host "[!] Chua phat hien dien thoai nao qua USB." -ForegroundColor Yellow
        Write-Host "    Vui long kiem tra:"
        Write-Host "    1. Cap USB da cam chac chan vao may tinh (uu tien cong sau/cap truyen du lieu)."
        Write-Host "    2. Tren dien thoai: Cai dat -> Tuy chon nha phat trien -> Bat 'Go loi USB' (USB Debugging)."
        Write-Host "    3. Chon che do USB la 'Truyen tep' (File Transfer / MTP) neu may hoi."
        $ans = Read-Host "Nhan Enter de thu lai, hoac go 'q' de thoat"
        if ($ans -eq "q") { exit 1 }
        continue
    }

    $ready = @($lines | Where-Object { $_ -match "\sdevice\s*$" })
    $unauth = @($lines | Where-Object { $_ -match "\sunauthorized\s*$" })
    $offline = @($lines | Where-Object { $_ -match "\soffline\s*$" })

    if ($ready.Count -gt 0) {
        $deviceId = ($ready[0].Trim() -split "\s+")[0]
        Write-Host "      Da ket noi thiet bi: $deviceId" -ForegroundColor Green
        break
    } elseif ($unauth.Count -gt 0) {
        Write-Host ""
        Write-Host "[!] Dien thoai dang cho cap quyen go loi USB (unauthorized)." -ForegroundColor Yellow
        Write-Host "    Hay mo khoa man hinh dien thoai -> Tich 'Luon cho phep tu may tinh nay' -> Bam 'Cho phep'."
        $ans = Read-Host "Sau khi bam Cho phep, nhan Enter de tiep tuc (hoac 'q' de thoat)"
        if ($ans -eq "q") { exit 1 }
    } elseif ($offline.Count -gt 0) {
        Write-Host ""
        Write-Host "[!] Thiet bi dang o trang thai offline. Dang khoi dong lai ADB..." -ForegroundColor Yellow
        & $Adb kill-server | Out-Null
        Start-Sleep -Seconds 1
        & $Adb start-server | Out-Null
    }
}

# 3. Dong goi code bot9 (bo qua node_modules, installers, file tam, config.json)
Write-Host "[3/5] Dang dong goi ma nguon bot9..." -ForegroundColor Cyan
if (Test-Path -LiteralPath $TempDir) {
    Remove-Item -Path $TempDir -Recurse -Force
}
New-Item -ItemType Directory -Force -Path $TempDir | Out-Null

$ArchivePath = Join-Path $TempDir "bot9-update.tar.gz"
$tarArgs = @(
    "-czf", $ArchivePath,
    "-C", $RootDir,
    "--exclude=node_modules",
    "--exclude=installers",
    "--exclude=bin",
    "--exclude=assets/temp",
    "--exclude=tests/media",
    "--exclude=tests/assets",
    "--exclude=bot9",
    "--exclude=.git",
    "--exclude=config.json",
    "--exclude=data",
    "--exclude=bot9.log",
    "--exclude=*.tar.gz",
    "--exclude=*.zip",
    "."
)
& tar.exe @tarArgs
if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $ArchivePath)) {
    throw "Dong goi tar.gz that bai!"
}
$sizeMB = [math]::Round((Get-Item -LiteralPath $ArchivePath).Length / 1MB, 2)
Write-Host "      Da tao goi cap nhat ($sizeMB MB)." -ForegroundColor Green

# Tao script cap nhat chay tren Termux (dinh dang LF)
$ApplyScriptPath = Join-Path $TempDir "bot9-apply-update.sh"
$applyScriptContent = @'
#!/data/data/com.termux/files/usr/bin/bash
set -e

ARCHIVE="/sdcard/Download/bot9-update.tar.gz"
BOT_DIR="$HOME/bot9"
CFG_BACKUP="${TMPDIR:-/tmp}/bot9_config_backup.json"

if [ ! -r "$ARCHIVE" ]; then
  echo "[!] Khong doc duoc $ARCHIVE"
  echo "    Neu lan dau dung, hay chay: termux-setup-storage"
  exit 1
fi

mkdir -p "$BOT_DIR"

# Giu lai config.json cu tren dien thoai neu da co
if [ -f "$BOT_DIR/config.json" ]; then
  cp -f "$BOT_DIR/config.json" "$CFG_BACKUP"
fi

OLD_PKG_HASH=""
if [ -f "$BOT_DIR/package.json" ]; then
  OLD_PKG_HASH=$(md5sum "$BOT_DIR/package.json" | awk '{print $1}')
fi

echo "[*] Dang giai nen code moi vao $BOT_DIR..."
tar -xzf "$ARCHIVE" -C "$BOT_DIR"
rm -f "$BOT_DIR/src/commands/folk-horror.js" "$BOT_DIR/src/services/folk-horror-video.js"
mkdir -p "$BOT_DIR/assets/temp" "$BOT_DIR/bin"
chmod +x "$BOT_DIR"/*.sh "$BOT_DIR"/scripts/*.sh 2>/dev/null || true

if [ -f "$CFG_BACKUP" ]; then
  mv -f "$CFG_BACKUP" "$BOT_DIR/config.json"
  if [ -f "/sdcard/Download/bot9-config.json" ] && command -v node >/dev/null 2>&1; then
    node -e '
      const fs = require("fs");
      const dstPath = process.argv[1], srcPath = process.argv[2];
      try {
        const dst = JSON.parse(fs.readFileSync(dstPath, "utf8"));
        const src = JSON.parse(fs.readFileSync(srcPath, "utf8"));
        for (const k of ["gemini", "openai", "aquaAiApiUrl", "aquaAiApiKey", "videoTemplateApiUrl", "videoTemplateApiKey", "videoTemplateProfileId"]) {
          if (src[k] !== undefined) dst[k] = src[k];
        }
        fs.writeFileSync(dstPath, JSON.stringify(dst, null, 2) + "\n", "utf8");
      } catch {}
    ' "$BOT_DIR/config.json" "/sdcard/Download/bot9-config.json"
  fi
elif [ ! -f "$BOT_DIR/config.json" ] && [ -f "/sdcard/Download/bot9-config.json" ]; then
  cp -f "/sdcard/Download/bot9-config.json" "$BOT_DIR/config.json"
fi

NEW_PKG_HASH=""
if [ -f "$BOT_DIR/package.json" ]; then
  NEW_PKG_HASH=$(md5sum "$BOT_DIR/package.json" | awk '{print $1}')
fi

if [ "$OLD_PKG_HASH" != "$NEW_PKG_HASH" ] || [ ! -d "$BOT_DIR/node_modules" ]; then
  echo "[*] package.json thay doi hoac chua co node_modules -> dang chay npm install..."
  if [ -d "$PREFIX/var/lib/proot-distro/installed-rootfs/debian" ]; then
    proot-distro login debian --bind "$BOT_DIR:/root/bot9" -- bash -c "cd /root/bot9 && npm install --omit=dev --no-audit --no-fund"
  elif command -v npm >/dev/null 2>&1; then
    cd "$BOT_DIR" && npm install --omit=dev --no-audit --no-fund
  fi
fi

echo "[*] Dang khoi dong lai bot9..."
if [ -x "$HOME/start-bot9.sh" ]; then
  "$HOME/start-bot9.sh"
elif [ -x "$BOT_DIR/restart_bot.sh" ]; then
  bash "$BOT_DIR/restart_bot.sh"
fi

echo "[OK] Da dong bo & khoi dong lai bot9 thanh cong!"
'@
$applyScriptLF = $applyScriptContent -replace "`r`n", "`n"
[System.IO.File]::WriteAllText($ApplyScriptPath, $applyScriptLF, (New-Object System.Text.UTF8Encoding($false)))

# 4. Day file qua USB vao dien thoai
Write-Host "[4/5] Dang chuyen code qua USB vao dien thoai..." -ForegroundColor Cyan
& $Adb -s $deviceId push $ArchivePath "/sdcard/Download/bot9-update.tar.gz"
if ($LASTEXITCODE -ne 0) { throw "adb push bot9-update.tar.gz that bai!" }

& $Adb -s $deviceId push $ApplyScriptPath "/sdcard/Download/bot9-apply-update.sh" | Out-Null
$localConfig = Join-Path $RootDir "config.json"
if (Test-Path -LiteralPath $localConfig) {
    & $Adb -s $deviceId push $localConfig "/sdcard/Download/bot9-config.json" | Out-Null
}
Write-Host "      Da chuyen xong vao /sdcard/Download/ tren dien thoai." -ForegroundColor Green

# 5. Tu dong giai nen & khoi dong lai bot trong Termux qua SSH-over-USB (cong 8022)
Write-Host "[5/5] Dang kich hoat cap nhat trong Termux..." -ForegroundColor Cyan
& $Adb -s $deviceId forward tcp:8022 tcp:8022 | Out-Null

$sshCmd = Get-Command ssh -ErrorAction SilentlyContinue
$syncedViaSsh = $false

if ($sshCmd) {
    # Kiem tra xem sshd trong Termux co dang mo khong
    $tcp = New-Object System.Net.Sockets.TcpClient
    $canConnect = $false
    try {
        $iar = $tcp.BeginConnect("127.0.0.1", 8022, $null, $null)
        if ($iar.AsyncWaitHandle.WaitOne(1500, $false)) {
            $tcp.EndConnect($iar)
            $canConnect = $true
        }
    } catch {} finally {
        $tcp.Close()
    }

    if ($canConnect) {
        Write-Host "      Phat hien Termux SSH qua USB (port 8022). Dang cap nhat tu dong..." -ForegroundColor Green
        # Thu dang nhap khong mat khau (SSH key) truoc
        & ssh -p 8022 -o BatchMode=yes -o ConnectTimeout=5 -o StrictHostKeyChecking=no -o UserKnownHostsFile=NUL termux@127.0.0.1 "bash /sdcard/Download/bot9-apply-update.sh"
        if ($LASTEXITCODE -eq 0) {
            $syncedViaSsh = $true
        } else {
            Write-Host "      Can xac thuc mat khau Termux (neu chua cai mat khau, hay bam Ctrl+C va xem huong dan ben duoi):" -ForegroundColor Yellow
            & ssh -p 8022 -o ConnectTimeout=10 -o StrictHostKeyChecking=no -o UserKnownHostsFile=NUL termux@127.0.0.1 "bash /sdcard/Download/bot9-apply-update.sh"
            if ($LASTEXITCODE -eq 0) {
                $syncedViaSsh = $true
            }
        }
    }
}

if (-not $syncedViaSsh) {
    # Mo Termux tren dien thoai va copy san lenh vao clipboard may tinh
    & $Adb -s $deviceId shell monkey -p com.termux -c android.intent.category.LAUNCHER 1 2>$null | Out-Null
    Set-Clipboard -Value "bash /sdcard/Download/bot9-apply-update.sh"
    Write-Host ""
    Write-Host "==================================================" -ForegroundColor Yellow
    Write-Host "  DA CHUYEN CODE SANG DIEN THOAI (/sdcard/Download)" -ForegroundColor Yellow
    Write-Host "==================================================" -ForegroundColor Yellow
    Write-Host "Termux chua bat sshd (hoac chua cai mat khau/SSH key) nen PC khong tu chay lenh ben trong Termux duoc."
    Write-Host "Hay mo Termux tren dien thoai va chay 1 lenh sau (da copy san vao clipboard):" -ForegroundColor Cyan
    Write-Host ""
    Write-Host "  bash /sdcard/Download/bot9-apply-update.sh" -ForegroundColor White
    Write-Host ""
    Write-Host "MEO DE LAN SAU TU DONG 100% KHONG CAN GO GI:" -ForegroundColor Green
    Write-Host "  Trong Termux, chay 1 lan duy nhat:"
    Write-Host "    pkg install -y openssh && passwd && sshd" -ForegroundColor White
} else {
    Write-Host ""
    Write-Host "==================================================" -ForegroundColor Green
    Write-Host "  DONG BO VA KHOI DONG LAI BOT9 THANH CONG!" -ForegroundColor Green
    Write-Host "==================================================" -ForegroundColor Green
}

# Don dep thu muc tam
Remove-Item -Path $TempDir -Recurse -Force -ErrorAction SilentlyContinue
