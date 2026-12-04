# Nhap cookie, imei (va userAgent) vao config.json. Tao config.json moi neu chua co.
$ErrorActionPreference = 'Stop'
$path = Join-Path (Split-Path -Parent $PSScriptRoot) 'config.json'
$utf8 = New-Object System.Text.UTF8Encoding $false # node JSON.parse fails on a BOM

$defaults = @'
{
  "imei": "", "cookie": "", "userAgent": "", "typePlatform": "web", "ownerId": "", "prefix": "!",
  "nameServer": "Zalo Bot", "sepayPort": 3457, "webhookUrl": "",
  "database": { "host": "localhost", "port": 3306, "user": "root", "password": "", "database": "zalobotsell" },
  "gemini": { "apiKey": "" }, "settings": {}
}
'@ | ConvertFrom-Json
if (Test-Path $path) { $config = [IO.File]::ReadAllText($path, $utf8) | ConvertFrom-Json } else { $config = $defaults }
foreach ($p in $defaults.PSObject.Properties) {
  if (-not $config.PSObject.Properties[$p.Name]) { $config | Add-Member $p.Name $p.Value }
}

Write-Host ''
Write-Host '1) Dan COOKIE roi nhan Enter.'
Write-Host '   (Cookie qua dai: copy cookie, o day chi can nhan Enter - lay tu clipboard)'
$cookie = "$(Read-Host 'Cookie')".Trim()
if (-not $cookie) { $cookie = "$(Get-Clipboard -Raw)".Trim() }
if (-not $cookie) { throw 'Chua nhap cookie.' }
# JSON cookie (extension J2TEAM, Cookie-Editor...): doi sang dang "ten=giatri; ..." ma bot gui len Zalo.
if ($cookie.StartsWith('{') -or $cookie.StartsWith('[')) {
  $json = $cookie | ConvertFrom-Json
  $list = if ($json.cookies) { $json.cookies } else { $json }
  $cookie = ($list | ForEach-Object { $n = if ($_.name) { $_.name } else { $_.key }; "$n=$($_.value)" }) -join '; '
}

Write-Host ''
Write-Host '2) Dan IMEI roi nhan Enter.'
$imei = "$(Read-Host 'IMEI')".Trim()
if (-not $imei) { throw 'Chua nhap IMEI.' }

Write-Host ''
Write-Host '3) userAgent cua trinh duyet da lay cookie/imei (Enter = giu nguyen):'
if ($config.userAgent) { Write-Host "   Hien tai: $($config.userAgent)" }
$ua = "$(Read-Host 'userAgent')".Trim()
if ($ua) { $config.userAgent = $ua }
if (-not $config.userAgent) {
  $config.userAgent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
  Write-Host '   Chua co userAgent, dung mac dinh Chrome. Zalo tu choi thi chay lai va dan dung userAgent.'
}

$config.cookie = $cookie
$config.imei = $imei
[IO.File]::WriteAllText($path, ($config | ConvertTo-Json -Depth 10), $utf8)
Write-Host ''
Write-Host "Da luu cookie + imei vao $path" -ForegroundColor Green
