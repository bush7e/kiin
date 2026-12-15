<#
.SYNOPSIS
  Build / อัปเดต ระบบขออนุญาตให้บุคคลภายนอกเข้าพื้นที่ บนเซิร์ฟเวอร์ Windows ที่ใช้ IIS เป็น reverse proxy

.DESCRIPTION
  ทำตามลำดับ:
    1. ตรวจ Node.js 22+ และ api\.env
    2. หยุด service visitor-api / visitor-web (ถ้ามี) — ไม่งั้น prisma generate และ build web ล้มเพราะไฟล์ถูกล็อก
    3. api: npm ci → prisma generate → prisma migrate deploy → build
    4. web: npm ci → build (ลองซ้ำ 1 ครั้งถ้าโหลดฟอนต์ Google ไม่ทัน)
    5. เปิด service กลับ แล้วตรวจว่าหน้าเว็บและ API ตอบ
    6. (ถ้าใส่ -SetupIis) ตั้ง IIS: เปิด proxy ของ ARR, อนุญาต server variables, สร้าง app pool + site ที่ชี้ไปโฟลเดอร์ iis\

  ติดตั้งครั้งแรกให้รัน install\1-setup.bat ก่อน (สร้าง .env, seed, นำเข้าแบบฟอร์ม) และ install\2-services.bat
  สคริปต์นี้ไม่ seed และไม่ลบข้อมูล — ใช้ build ซ้ำ / อัปเดตเวอร์ชันใหม่ได้ทุกเมื่อ

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\build.ps1
  build + เปิด service ใหม่ (รันแบบ Run as administrator ถ้ามี service อยู่แล้ว)

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\build.ps1 -SetupIis -HostName visitor.surinsugar.com
  build แล้วตั้ง IIS site ให้ด้วย (ต้อง Run as administrator)

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\build.ps1 -IisOnly -HostName visitor.surinsugar.com
  ตั้ง IIS อย่างเดียว ไม่ build
#>
[CmdletBinding()]
param(
  # ตั้ง IIS site หลัง build
  [switch]$SetupIis,
  # ตั้ง IIS อย่างเดียว ไม่ build
  [switch]$IisOnly,
  # โดเมนของเว็บ เช่น visitor.surinsugar.com (ใช้กับ -SetupIis / -IisOnly)
  [string]$HostName,
  # ชื่อ site และ app pool ใน IIS
  [string]$SiteName = 'visitor-permit',
  # ข้าม npm ci (ใช้ node_modules เดิม — เร็วขึ้นเมื่อแพ็กเกจไม่เปลี่ยน)
  [switch]$SkipInstall,
  # build แล้วไม่ต้องเปิด service
  [switch]$NoRestart
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8

$Root = $PSScriptRoot
$Api = Join-Path $Root 'api'
$Web = Join-Path $Root 'web'
$IisDir = Join-Path $Root 'iis'
$ServiceNames = @('visitor-api', 'visitor-web')

function Write-Step([string]$Text) { Write-Host "`n▶ $Text" -ForegroundColor Cyan }
function Write-Ok([string]$Text) { Write-Host "  ✔ $Text" -ForegroundColor Green }
function Write-Warn([string]$Text) { Write-Host "  ⚠ $Text" -ForegroundColor Yellow }
function Stop-Build([string]$Text) { Write-Host "`n✖ $Text`n" -ForegroundColor Red; exit 1 }

# รันคำสั่งภายนอก (npm, npx, appcmd) แสดงผลบนจอ แล้วคืน $true/$false ตาม exit code
function Invoke-Native {
  param([string]$Label, [string]$Dir, [string]$Exe, [string[]]$Arguments, [switch]$Soft)
  if ($Label) { Write-Step $Label }
  # คำเตือนที่ npm เขียนลง stderr ไม่ใช่ความผิดพลาด — ตัดสินจาก exit code อย่างเดียว
  $ErrorActionPreference = 'Continue'
  Push-Location $Dir
  try { & $Exe @Arguments | Out-Host; $code = $LASTEXITCODE } finally { Pop-Location }
  if ($code -eq 0) { return $true }
  if ($Soft) { return $false }
  Stop-Build "ขั้นตอน `"$Label`" ไม่สำเร็จ (exit $code) — ดูข้อความด้านบน แก้แล้วรัน build.ps1 ซ้ำได้"
}

$IsAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole(
  [Security.Principal.WindowsBuiltInRole]::Administrator)

Write-Host '=== Build ระบบขออนุญาตให้บุคคลภายนอกเข้าพื้นที่ (Windows + IIS) ===' -ForegroundColor White
Write-Host "โฟลเดอร์: $Root"

# ---------------------------------------------------------------- 1. ตรวจเครื่อง + api\.env
Write-Step 'ตรวจความพร้อม'
if (($SetupIis -or $IisOnly) -and -not $IsAdmin) { Stop-Build 'การตั้ง IIS ต้องเปิด PowerShell แบบ Run as administrator' }
if (($SetupIis -or $IisOnly) -and -not $HostName) { Stop-Build 'ระบุโดเมนด้วย -HostName เช่น -HostName visitor.surinsugar.com' }

$envFile = Join-Path $Api '.env'
if (-not (Test-Path $envFile)) { Stop-Build 'ไม่พบ api\.env — ติดตั้งครั้งแรกให้รัน install\1-setup.bat ก่อน' }
$cfg = @{}
foreach ($line in Get-Content $envFile -Encoding UTF8) {
  if ($line -match '^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*?)\s*$') { $cfg[$Matches[1]] = $Matches[2] -replace '^"(.*)"$', '$1' }
}
# แสดงเฉพาะว่าตั้งแล้วหรือยัง — ไม่พิมพ์ค่าในไฟล์ (มีรหัสผ่าน)
if ($cfg['NODE_ENV'] -eq 'production') { Write-Ok 'NODE_ENV=production' } else { Write-Warn 'api\.env ยังไม่ได้ตั้ง NODE_ENV=production' }
if ($cfg['HOST'] -eq '127.0.0.1') { Write-Ok 'HOST=127.0.0.1' } else { Write-Warn 'api\.env ควรตั้ง HOST=127.0.0.1 (ให้ API รับเฉพาะจากเครื่องนี้)' }
if ($cfg['PUBLIC_URL'] -match '^https://([^/\s]+)$') {
  Write-Ok "PUBLIC_URL=$($cfg['PUBLIC_URL'])"
  if ($HostName -and $Matches[1] -ne $HostName) { Write-Warn "PUBLIC_URL ($($Matches[1])) ไม่ตรงกับ -HostName ($HostName) — ลิงก์และ QR จะชี้ไปโดเมนใน PUBLIC_URL" }
} else { Write-Warn 'PUBLIC_URL ควรเป็น https://<โดเมน> (ใช้ในลิงก์และ QR)' }

if (-not $IisOnly) {
  $node = Get-Command node -ErrorAction SilentlyContinue
  if (-not $node) { Stop-Build 'ไม่พบ node — ติดตั้ง Node.js 22 ขึ้นไป (https://nodejs.org) แล้วเปิด PowerShell ใหม่' }
  $nodeVersion = (& node -v).Trim()
  if ([int]($nodeVersion.TrimStart('v').Split('.')[0]) -lt 22) { Stop-Build "ต้องใช้ Node.js 22 ขึ้นไป (เครื่องนี้ $nodeVersion)" }
  Write-Ok "Node.js $nodeVersion"
}

# ---------------------------------------------------------------- 2-5. build
if (-not $IisOnly) {
  # หยุด service ก่อน: api ล็อกไฟล์ engine ของ Prisma (EPERM ตอน generate), web ล็อกโฟลเดอร์ .next
  $services = @(Get-Service -Name $ServiceNames -ErrorAction SilentlyContinue)
  $running = @($services | Where-Object { $_.Status -eq 'Running' })
  if ($running.Count -gt 0) {
    if (-not $IsAdmin) { Stop-Build "service $($running.Name -join ', ') กำลังทำงาน — ต้องหยุดก่อน build: เปิด PowerShell แบบ Run as administrator แล้วรันใหม่" }
    Write-Step 'หยุด service'
    foreach ($s in $running) { Stop-Service -Name $s.Name -Force; Write-Ok "หยุด $($s.Name)" }
    Start-Sleep -Seconds 3
  }
  foreach ($port in 3000, 4000) {
    if (Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue) {
      Write-Warn "ยังมีโปรแกรมใช้พอร์ต $port อยู่ (api/web ที่เปิดด้วยมือ?) — ปิดก่อน ไม่งั้น build อาจล้ม"
    }
  }

  # web ฝังที่อยู่ API ไว้ตอน build (next.config.ts) — ชี้ไปที่ IPv4 ตรง ๆ ให้ตรงกับ HOST ของ api
  if (-not $env:API_URL) {
    $apiHost = if ($cfg['HOST'] -and $cfg['HOST'] -notin @('0.0.0.0', '::')) { $cfg['HOST'] } else { '127.0.0.1' }
    $apiPort = if ($cfg['PORT']) { $cfg['PORT'] } else { '4000' }
    $env:API_URL = "http://${apiHost}:$apiPort"
  }
  Write-Ok "web จะส่ง /api ต่อไปที่ $env:API_URL"

  if (-not $SkipInstall) { $null = Invoke-Native -Label 'ติดตั้งแพ็กเกจ api (npm ci)' -Dir $Api -Exe 'npm.cmd' -Arguments @('ci') }
  $null = Invoke-Native -Label 'สร้าง Prisma client (prisma generate)' -Dir $Api -Exe 'npx.cmd' -Arguments @('prisma', 'generate')
  $null = Invoke-Native -Label 'อัปเดตตารางฐานข้อมูล (prisma migrate deploy)' -Dir $Api -Exe 'npx.cmd' -Arguments @('prisma', 'migrate', 'deploy')
  $null = Invoke-Native -Label 'build api' -Dir $Api -Exe 'npm.cmd' -Arguments @('run', 'build')

  if (-not $SkipInstall) { $null = Invoke-Native -Label 'ติดตั้งแพ็กเกจ web (npm ci)' -Dir $Web -Exe 'npm.cmd' -Arguments @('ci') }
  if (-not (Invoke-Native -Label 'build web' -Dir $Web -Exe 'npm.cmd' -Arguments @('run', 'build') -Soft)) {
    Write-Warn 'build web ไม่สำเร็จ — ลองอีกครั้ง (บางครั้งโหลดฟอนต์ Google ไม่ทัน)'
    $null = Invoke-Native -Label 'build web (ครั้งที่ 2)' -Dir $Web -Exe 'npm.cmd' -Arguments @('run', 'build')
  }

  if ($NoRestart) {
    Write-Warn 'ไม่ได้เปิด service (-NoRestart)'
  } elseif ($services.Count -eq 0) {
    Write-Warn 'ยังไม่มี service visitor-api / visitor-web — รัน install\2-services.bat (Run as administrator)'
  } elseif (-not $IsAdmin) {
    Write-Warn 'เปิด service ไม่ได้เพราะไม่ได้ Run as administrator — เปิดเองใน services.msc'
  } else {
    Write-Step 'เปิด service'
    foreach ($s in $services) { Start-Service -Name $s.Name; Write-Ok "เปิด $($s.Name)" }

    # ตรวจว่าตอบจริง: หน้า login (web) และ /api/auth/me ผ่าน web (ต้องได้ 401 = api ทำงาน แค่ยังไม่ login)
    Write-Step 'ตรวจว่าระบบตอบ'
    $webOk = $false; $apiOk = $false
    for ($i = 0; $i -lt 30 -and -not ($webOk -and $apiOk); $i++) {
      if (-not $webOk) {
        try { $null = Invoke-WebRequest 'http://127.0.0.1:3000/login' -UseBasicParsing -TimeoutSec 10; $webOk = $true } catch { }
      }
      if ($webOk -and -not $apiOk) {
        try { $null = Invoke-WebRequest 'http://127.0.0.1:3000/api/auth/me' -UseBasicParsing -TimeoutSec 10; $apiOk = $true }
        catch { if ($_.Exception.Response -and [int]$_.Exception.Response.StatusCode -eq 401) { $apiOk = $true } }
      }
      if (-not ($webOk -and $apiOk)) { Start-Sleep -Seconds 2 }
    }
    if ($webOk) { Write-Ok 'web ตอบที่ http://127.0.0.1:3000' } else { Write-Warn 'web ยังไม่ตอบ — ดู web\service.log' }
    if ($apiOk) { Write-Ok 'api ตอบผ่าน web (/api)' } else { Write-Warn 'api ยังไม่ตอบ — ดู api\service.log (ฐานข้อมูล / api\.env)' }
  }
}

# ---------------------------------------------------------------- 6. IIS
if ($SetupIis -or $IisOnly) {
  Write-Step "ตั้ง IIS: site '$SiteName' → $HostName"
  $inetsrv = Join-Path $env:windir 'System32\inetsrv'
  $appcmd = Join-Path $inetsrv 'appcmd.exe'
  if (-not (Test-Path $appcmd)) { Stop-Build 'ไม่พบ IIS — เปิด Windows feature "Internet Information Services" ก่อน' }
  if (-not (Test-Path (Join-Path $inetsrv 'rewrite.dll'))) {
    Stop-Build 'ไม่พบ URL Rewrite — ติดตั้งจาก https://www.iis.net/downloads/microsoft/url-rewrite แล้วรันใหม่'
  }
  $null = & $appcmd list config -section:system.webServer/proxy
  if ($LASTEXITCODE -ne 0) {
    Stop-Build 'ไม่พบ Application Request Routing (ARR) — ติดตั้งจาก https://www.iis.net/downloads/microsoft/application-request-routing แล้วรันใหม่'
  }
  if (-not (Test-Path (Join-Path $IisDir 'web.config'))) { Stop-Build "ไม่พบ $IisDir\web.config" }

  # ARR proxy ระดับเซิร์ฟเวอร์: ส่ง Host เดิมต่อ (Next.js ตรวจ Origin ของ form), ไม่พักข้อมูล (หน้าเว็บส่งทีละส่วน),
  # รอได้ 5 นาที (อ่านบัตรครั้งแรกช้า)
  $null = Invoke-Native -Label 'เปิด proxy ของ ARR' -Dir $Root -Exe $appcmd -Arguments @(
    'set', 'config', '-section:system.webServer/proxy', '/enabled:True', '/preserveHostHeader:True',
    '/reverseRewriteHostInResponseHeaders:False', '/responseBufferLimit:0', '/timeout:00:05:00', '/commit:apphost')
  # X-Forwarded-For ไม่ต้องมีเลขพอร์ตต่อท้าย IP (ระบบใช้ IP นับการใส่รหัสอบรมผิด และบันทึก log)
  if (-not (Invoke-Native -Label 'ไม่ใส่พอร์ตใน X-Forwarded-For' -Dir $Root -Exe $appcmd -Soft -Arguments @(
        'set', 'config', '-section:system.webServer/proxy', '/includePortInXForwardedFor:False', '/commit:apphost'))) {
    Write-Warn 'ตั้ง includePortInXForwardedFor ไม่ได้ (ARR รุ่นเก่า) — ใช้งานได้ แต่ IP ใน log จะมีพอร์ตต่อท้าย'
  }

  # server variables ที่ web.config ตั้ง ต้องอนุญาตไว้ระดับเซิร์ฟเวอร์ ไม่งั้น IIS ตอบ 500.50
  $allowed = (& $appcmd list config -section:system.webServer/rewrite/allowedServerVariables) -join "`n"
  foreach ($var in 'HTTP_X_FORWARDED_PROTO', 'HTTP_X_FORWARDED_HOST') {
    if ($allowed -match "name=`"$var`"") { Write-Ok "อนุญาต $var อยู่แล้ว"; continue }
    $null = Invoke-Native -Label "อนุญาต server variable $var" -Dir $Root -Exe $appcmd -Arguments @(
      'set', 'config', '-section:system.webServer/rewrite/allowedServerVariables', "/+[name='$var']", '/commit:apphost')
  }

  # app pool แบบ No Managed Code (IIS แค่ส่งต่อ ไม่ได้รัน .NET)
  $pools = @(& $appcmd list apppool /text:name)
  if ($pools -notcontains $SiteName) {
    $null = Invoke-Native -Label "สร้าง app pool $SiteName" -Dir $Root -Exe $appcmd -Arguments @(
      'add', 'apppool', "/name:$SiteName", '/managedRuntimeVersion:""')
  } else { Write-Ok "มี app pool $SiteName อยู่แล้ว" }

  $sites = @(& $appcmd list site /text:name)
  if ($sites -notcontains $SiteName) {
    $null = Invoke-Native -Label "สร้าง site $SiteName (http :80 สำหรับ $HostName)" -Dir $Root -Exe $appcmd -Arguments @(
      'add', 'site', "/name:$SiteName", "/physicalPath:$IisDir", "/bindings:http/*:80:$HostName")
  } else {
    Write-Ok "มี site $SiteName อยู่แล้ว — อัปเดตโฟลเดอร์เป็น $IisDir (binding เดิมไม่แตะ)"
    $null = Invoke-Native -Label "ชี้ site ไปที่ $IisDir" -Dir $Root -Exe $appcmd -Arguments @('set', 'vdir', "$SiteName/", "/physicalPath:$IisDir")
  }
  $null = Invoke-Native -Label "ใช้ app pool $SiteName" -Dir $Root -Exe $appcmd -Arguments @('set', 'app', "$SiteName/", "/applicationPool:$SiteName")

  # IIS ต้องอ่าน web.config ได้ และ IUSR ต้องอ่านไฟล์ยืนยันของ win-acme ได้ (IIS_IUSRS = S-1-5-32-568, IUSR = S-1-5-17)
  & icacls $IisDir /grant '*S-1-5-32-568:(OI)(CI)RX' '*S-1-5-17:(OI)(CI)RX' /Q | Out-Null
  if ($LASTEXITCODE -eq 0) { Write-Ok "ให้ IIS อ่านโฟลเดอร์ $IisDir ได้" } else { Write-Warn "ตั้งสิทธิ์อ่านโฟลเดอร์ $IisDir ไม่ได้ — ให้ IIS_IUSRS และ IUSR อ่านได้เอง" }

  Write-Host @"

  ✔ ตั้ง IIS แล้ว — ขั้นต่อไป:
    1) ขอใบรับรอง HTTPS ด้วย win-acme (https://www.win-acme.com): รัน wacs.exe แบบ administrator
       → N (สร้างใบใหม่) → เลือก site '$SiteName' → ระบบเพิ่ม binding https :443 ให้เองและต่ออายุอัตโนมัติ
       (หรือใช้ใบรับรองของบริษัท: IIS Manager → site '$SiteName' → Bindings → Add https :443, Host name $HostName)
    2) เปิดพอร์ต 80 และ 443 ที่ไฟร์วอลล์ (DEPLOY.md ข้อ 8)
    3) ทดสอบ: เปิด https://$HostName ต้องเห็นกุญแจและหน้า login แล้วรัน install\3-check.bat
"@ -ForegroundColor Green
}

Write-Host "`n✔ เสร็จ`n" -ForegroundColor Green
