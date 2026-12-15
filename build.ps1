<#
.SYNOPSIS
  Build / อัปเดต ระบบขออนุญาตให้บุคคลภายนอกเข้าพื้นที่ บนเซิร์ฟเวอร์ Windows ที่ใช้ IIS เป็น reverse proxy

.DESCRIPTION
  ทำตามลำดับ:
    0. (ถ้าใส่ -SetupDb) รัน setup-db.ps1: ติดตั้ง PostgreSQL ถ้ายังไม่มี, สร้างผู้ใช้ + ฐานข้อมูล, ย้ายข้อมูลเดิม,
       เขียน DATABASE_URL ลง api\.env — ฐานข้อมูลใหม่ที่ว่างจะได้ข้อมูลตั้งต้น (seed + แบบฟอร์ม/ชุดอบรม) หลังสร้างตาราง
    1. ตรวจ Node.js 22+, api\.env (ต้องเป็นค่าสำหรับเซิร์ฟเวอร์) และเชื่อมฐานข้อมูลได้ — ไม่ผ่านจะหยุดก่อนแตะอะไร
    2. หยุดระบบที่รันอยู่ (IIS app pool visitor-permit หรือ service visitor-api / visitor-web แบบเดิม)
       — ไม่งั้น prisma generate และ build web ล้มเพราะไฟล์ถูกล็อก
    3. api: npm ci (เฉพาะเมื่อแพ็กเกจเปลี่ยน) → prisma generate → สำรองฐานข้อมูล → prisma migrate deploy → build
    4. web: npm ci (เฉพาะเมื่อแพ็กเกจเปลี่ยน) → build (ลองซ้ำ 1 ครั้งถ้าโหลดฟอนต์ Google ไม่ทัน)
    5. เปิดระบบกลับ แล้วตรวจว่าหน้าเว็บและ API ตอบ
    6. (ถ้าใส่ -SetupIis / -IisOnly) ให้ IIS รันระบบเอง ไม่ต้องมี service:
       site ของโดเมน (มีอยู่แล้วใช้ตัวนั้น; PUBLIC_URL มี path เช่น /enter = application ย่อยใน site นั้น) → app pool visitor-permit → iis\start.cjs เปิด web + api ให้
       ใช้ ASP.NET Core Module V2 หรือ HttpPlatformHandler ตัวที่มีในเครื่อง · ไม่แตะค่าระดับเซิร์ฟเวอร์ (site อื่นไม่กระทบ)
       สำรองค่า IIS ก่อนแก้ทุกครั้ง (appcmd restore backup <ชื่อ> เพื่อคืนค่า)

  ถ้า build ล้มกลางทาง: คืนไฟล์ build ชุดเดิม (api\dist, web\.next) แล้วเปิด service กลับ — ระบบใช้งานต่อได้ด้วยเวอร์ชันเดิม
  บันทึกการทำงานทุกครั้งอยู่ที่ logs\build-*.log (เก็บ 20 ครั้งล่าสุด) · ไฟล์สำรองฐานข้อมูลอยู่ที่ backup\ (เก็บ 10 ชุดล่าสุด)

  ติดตั้งครั้งแรกให้รัน install\1-setup.bat ก่อน (สร้าง .env, seed, นำเข้าแบบฟอร์ม) และ install\2-services.bat
  สคริปต์นี้ไม่ seed และไม่ลบข้อมูล — ใช้ build ซ้ำ / อัปเดตเวอร์ชันใหม่ได้ทุกเมื่อ

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\build.ps1
  build + เปิด service ใหม่ (รันแบบ Run as administrator ถ้ามี service อยู่แล้ว)

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\build.ps1 -SetupDb -PublicUrl https://visitor.surinsugar.com
  เซิร์ฟเวอร์ใหม่ (Run as administrator): ติดตั้ง PostgreSQL + ย้ายข้อมูลจาก DATABASE_URL เดิม + ตั้ง api\.env แล้ว build

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\build.ps1 -SetupDb -DumpFile D:\visitor-export-20261215-140000.dump -PublicUrl https://visitor.surinsugar.com
  เหมือนข้างบน แต่นำข้อมูลเข้าจากไฟล์ที่ส่งออกด้วย setup-db.ps1 -Export บนเครื่องเดิม

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\build.ps1 -SetupIis
  build แล้วให้ IIS รันระบบ (ต้อง Run as administrator) — โดเมนอ่านจาก PUBLIC_URL, ใช้ site ที่ผูกโดเมนนั้นอยู่แล้ว

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\build.ps1 -IisOnly
  ตั้ง IIS อย่างเดียว ไม่ build (build ไว้แล้ว)
#>
[CmdletBinding()]
param(
  # ให้ IIS รันระบบหลัง build
  [switch]$SetupIis,
  # ตั้ง IIS อย่างเดียว ไม่ build
  [switch]$IisOnly,
  # โดเมนของเว็บ เช่น app.surinsugar.com (ไม่ใส่ = อ่านจาก PUBLIC_URL ใน api\.env)
  [string]$HostName,
  # ชื่อ site ใน IIS (ไม่ใส่ = site ที่มี binding ของโดเมนนี้, ไม่มีเลยจะสร้าง 'visitor-permit')
  [string]$SiteName,
  # app pool ที่รันระบบ (สร้างใหม่ ไม่ใช้ร่วมกับ site อื่น)
  [string]$PoolName = 'visitor-permit',
  # พอร์ตที่ IIS เปิดให้ทดสอบจากในเครื่องเท่านั้น (http://127.0.0.1:3000)
  [int]$LocalPort = 3000,
  # ไม่รัน npm ci เลย (ใช้ node_modules เดิม)
  [switch]$SkipInstall,
  # รัน npm ci เสมอ (ปกติข้ามเองเมื่อ package-lock.json ไม่เปลี่ยนจากครั้งก่อน)
  [switch]$CleanInstall,
  # ไม่สำรองฐานข้อมูลก่อน migrate (เช่น สำรองเองแล้ว หรือ pg_dump คนละรุ่นกับ server)
  [switch]$NoBackup,
  # build แล้วไม่ต้องเปิด service
  [switch]$NoRestart,
  # build ต่อแม้ api\.env ยังไม่ใช่ค่าสำหรับเซิร์ฟเวอร์ (เช่น เครื่องทดลอง)
  [switch]$Force,
  # ติดตั้ง/ตั้งฐานข้อมูลก่อน build ด้วย setup-db.ps1 (ติดตั้ง PostgreSQL, ย้ายข้อมูล, เขียน api\.env)
  [switch]$SetupDb,
  # ใช้กับ -SetupDb: ไฟล์ .dump จาก setup-db.ps1 -Export ของเครื่องเดิม
  [string]$DumpFile,
  # ใช้กับ -SetupDb: https://<โดเมน> — ตั้ง NODE_ENV=production, HOST, PUBLIC_URL, JWT_SECRET ใน api\.env ให้ด้วย
  [string]$PublicUrl
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8

$Root = $PSScriptRoot
$Api = Join-Path $Root 'api'
$Web = Join-Path $Root 'web'
$IisDir = Join-Path $Root 'iis'
$LogDir = Join-Path $Root 'logs'
$BackupDir = Join-Path $Root 'backup'
$ServiceNames = @('visitor-api', 'visitor-web')
$Clock = [Diagnostics.Stopwatch]::StartNew()

$script:StoppedServices = @()   # service ที่สคริปต์หยุดไว้ — เปิดกลับถ้า build ล้ม
$script:SavedOutputs = @()      # โฟลเดอร์ build ที่ย้ายไปเป็น .prev — คืนถ้า build ล้ม
$script:StoppedPool = $null     # IIS app pool ที่สคริปต์หยุดไว้ — เปิดกลับถ้า build ล้ม
$script:IisManager = $null
$script:LogFile = $null

function Write-Step([string]$Text) { Write-Host "`n▶ $Text" -ForegroundColor Cyan }
function Write-Ok([string]$Text) { Write-Host "  ✔ $Text" -ForegroundColor Green }
function Write-Warn([string]$Text) { Write-Host "  ⚠ $Text" -ForegroundColor Yellow }

function Exit-Build([int]$Code) {
  if ($script:LogFile) {
    Write-Host "บันทึกการทำงาน: $script:LogFile" -ForegroundColor DarkGray
    try { Stop-Transcript | Out-Null } catch { }
  }
  exit $Code
}

function Stop-Build([string]$Text) {
  Write-Host "`n✖ $Text`n" -ForegroundColor Red
  # คืนไฟล์ build ชุดเดิม แล้วเปิด service กลับ — ระบบใช้งานต่อได้ด้วยเวอร์ชันก่อนหน้า
  foreach ($path in $script:SavedOutputs) {
    try {
      if (Test-Path "$path.prev") {
        if (Test-Path $path) { Remove-Item $path -Recurse -Force }
        Rename-Item "$path.prev" (Split-Path $path -Leaf)
        Write-Host "  ↺ คืนไฟล์ build เดิม: $path" -ForegroundColor Yellow
      }
    } catch { Write-Host "  ⚠ คืน $path ไม่ได้: $($_.Exception.Message)" -ForegroundColor Yellow }
  }
  foreach ($name in $script:StoppedServices) {
    try { Start-Service -Name $name; Write-Host "  ↺ เปิด $name กลับแล้ว (เวอร์ชันเดิม)" -ForegroundColor Yellow }
    catch { Write-Host "  ⚠ เปิด $name ไม่ได้: $($_.Exception.Message)" -ForegroundColor Yellow }
  }
  if ($script:StoppedPool) {
    try { $null = (Get-IisManager).ApplicationPools[$script:StoppedPool].Start(); Write-Host "  ↺ เปิด IIS app pool $script:StoppedPool กลับแล้ว (เวอร์ชันเดิม)" -ForegroundColor Yellow }
    catch { Write-Host "  ⚠ เปิด app pool $script:StoppedPool ไม่ได้: $($_.Exception.Message)" -ForegroundColor Yellow }
  }
  Exit-Build 1
}

# รันคำสั่งภายนอก (npm, npx, pg_dump, appcmd) แสดงผลบนจอ + log แล้วคืน $true/$false ตาม exit code
function Invoke-Native {
  param([string]$Label, [string]$Dir, [string]$Exe, [string[]]$Arguments, [switch]$Soft)
  if ($Label) { Write-Step $Label }
  # คำเตือนที่ npm เขียนลง stderr ไม่ใช่ความผิดพลาด — ตัดสินจาก exit code อย่างเดียว
  $ErrorActionPreference = 'Continue'
  $sw = [Diagnostics.Stopwatch]::StartNew()
  Push-Location $Dir
  try {
    & $Exe @Arguments 2>&1 | ForEach-Object { if ($_ -is [Management.Automation.ErrorRecord]) { $_.Exception.Message } else { $_ } } | Out-Host
    $code = $LASTEXITCODE
  } finally { Pop-Location }
  if ($Label -and $sw.Elapsed.TotalSeconds -ge 10) { Write-Host ('  ({0:m\:ss} นาที)' -f $sw.Elapsed) -ForegroundColor DarkGray }
  if ($code -eq 0) { return $true }
  if ($Soft) { return $false }
  Stop-Build "ขั้นตอน `"$Label`" ไม่สำเร็จ (exit $code) — ดูข้อความด้านบน แก้แล้วรัน build.ps1 ซ้ำได้"
}

# npm ci เฉพาะเมื่อ package-lock.json (หรือ Node รุ่นหลัก) เปลี่ยนจากครั้งที่ติดตั้งสำเร็จล่าสุด
function Install-Packages([string]$Dir, [string]$Name) {
  $label = "ติดตั้งแพ็กเกจ $Name (npm ci)"
  if ($SkipInstall) { Write-Step $label; Write-Ok 'ข้าม (-SkipInstall)'; return }
  $stamp = Join-Path $Dir 'node_modules\.build-ps1-lock'
  $want = '{0} node{1}' -f (Get-FileHash (Join-Path $Dir 'package-lock.json') -Algorithm SHA256).Hash, $script:NodeMajor
  if (-not $CleanInstall -and (Test-Path $stamp) -and ((Get-Content $stamp -Raw).Trim() -eq $want)) {
    Write-Step $label; Write-Ok 'แพ็กเกจไม่เปลี่ยนจากครั้งก่อน — ข้าม (ใส่ -CleanInstall ถ้าต้องการติดตั้งใหม่)'; return
  }
  $null = Invoke-Native -Label $label -Dir $Dir -Exe 'npm.cmd' -Arguments @('ci', '--no-audit', '--no-fund')
  New-Item -ItemType Directory -Force (Split-Path $stamp) | Out-Null
  Set-Content -Path $stamp -Value $want -Encoding ASCII
}

# ย้ายไฟล์ build เดิมไปเป็น <โฟลเดอร์>.prev ก่อน build — ถ้า build ล้ม Stop-Build คืนให้
function Save-BuildOutput([string]$Path, [string]$KeepSubdir) {
  if (-not (Test-Path $Path)) { return }
  $prev = "$Path.prev"
  try {
    if (Test-Path $prev) { Remove-Item $prev -Recurse -Force }
    Rename-Item $Path (Split-Path $prev -Leaf)
  } catch { Stop-Build "ย้าย $Path ไปเป็น .prev ไม่ได้ — มีโปรแกรมเปิดไฟล์ในนั้นอยู่ (api/web ที่เปิดด้วยมือ, VS Code?) ปิดแล้วรันใหม่" }
  $script:SavedOutputs += $Path
  # เก็บ cache ไว้ใช้ต่อ (web\.next\cache) ไม่งั้น build ช้าลง
  if ($KeepSubdir -and (Test-Path (Join-Path $prev $KeepSubdir))) {
    New-Item -ItemType Directory -Force $Path | Out-Null
    Move-Item (Join-Path $prev $KeepSubdir) (Join-Path $Path $KeepSubdir)
  }
}
function Confirm-BuildOutput([string]$Path) {
  $script:SavedOutputs = @($script:SavedOutputs | Where-Object { $_ -ne $Path })
  if (Test-Path "$Path.prev") { Remove-Item "$Path.prev" -Recurse -Force -ErrorAction SilentlyContinue }
}

# สำรองฐานข้อมูลด้วย pg_dump ก่อน migrate (เก็บ 10 ชุดล่าสุด)
function Backup-Database {
  $label = 'สำรองฐานข้อมูลก่อนอัปเดตตาราง'
  if ($NoBackup) { Write-Step $label; Write-Warn 'ข้าม (-NoBackup)'; return }
  # pg_dump ต้องเป็นรุ่นเท่ากับหรือใหม่กว่า server — ใช้รุ่นใหม่สุดใน Program Files ก่อน แล้วค่อยดูใน PATH
  $candidates = @(Get-ChildItem "$env:ProgramFiles\PostgreSQL\*\bin\pg_dump.exe" -ErrorAction SilentlyContinue |
      Sort-Object { [int]($_.Directory.Parent.Name -replace '\D.*$', '') } -Descending | ForEach-Object { $_.FullName })
  $inPath = Get-Command pg_dump.exe -ErrorAction SilentlyContinue
  if ($inPath) { $candidates += $inPath.Source }
  if (-not $candidates) {
    Write-Step $label
    Write-Warn 'ไม่พบ pg_dump — ข้ามการสำรอง (ติดตั้ง PostgreSQL บนเครื่องนี้ หรือสำรองเองก่อนอัปเดตทุกครั้ง)'
    return
  }
  if (-not (Test-Path $BackupDir)) {
    New-Item -ItemType Directory -Force $BackupDir | Out-Null
    # ไฟล์สำรองมีข้อมูลส่วนบุคคล (เลขบัตร) — ให้เฉพาะ Administrators (S-1-5-32-544) และ SYSTEM (S-1-5-18) เปิดได้
    if ($script:IsAdmin) { & icacls $BackupDir /inheritance:r /grant:r '*S-1-5-32-544:(OI)(CI)F' '*S-1-5-18:(OI)(CI)F' /Q | Out-Null }
  }
  $file = Join-Path $BackupDir ('visitor-{0:yyyyMMdd-HHmmss}.dump' -f (Get-Date))
  $env:PGPASSWORD = $script:Db.Password
  try {
    $ok = Invoke-Native -Label "$label → backup\$(Split-Path $file -Leaf)" -Dir $Root -Exe $candidates[0] -Soft -Arguments @(
      '-Fc', '-w', '-h', $script:Db.Host, '-p', [string]$script:Db.Port, '-U', $script:Db.User, '-d', $script:Db.Name, '-f', $file)
  } finally { Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue }
  if (-not $ok) {
    Remove-Item $file -ErrorAction SilentlyContinue
    Stop-Build "สำรองฐานข้อมูลไม่สำเร็จ ($($candidates[0])) — pg_dump ต้องเป็นรุ่นเท่ากับหรือใหม่กว่า PostgreSQL server
  ถ้าสำรองเองแล้ว รันใหม่โดยใส่ -NoBackup"
  }
  Write-Ok ('สำรองแล้ว {0:N1} MB' -f ((Get-Item $file).Length / 1MB))
  Get-ChildItem $BackupDir -Filter 'visitor-*.dump' | Sort-Object Name -Descending | Select-Object -Skip 10 | Remove-Item -Force
}

# ---------------------------------------------------------------- IIS (Microsoft.Web.Administration — ต้อง Run as administrator)
function Get-IisManager {
  if ($script:IisManager) { return $script:IisManager }
  $dll = Join-Path $env:windir 'System32\inetsrv\Microsoft.Web.Administration.dll'
  if (-not (Test-Path $dll) -or -not $script:IsAdmin) { return $null }
  Add-Type -Path $dll
  $script:IisManager = New-Object Microsoft.Web.Administration.ServerManager
  $script:IisManager
}

# api ที่ iis\start.cjs เปิดเป็น process ลูก (pid ใน logs\iis\api.pid) — รอให้ปิดตาม app pool, ค้างเกิน 15 วินาทีปิดให้
function Stop-StaleApi {
  $pidFile = Join-Path $LogDir 'iis\api.pid'
  if (-not (Test-Path $pidFile)) { return }
  $p = Get-Process -Id ([int](Get-Content $pidFile -Raw).Trim()) -ErrorAction SilentlyContinue
  if (-not $p -or $p.ProcessName -ne 'node') { return }
  if (-not $p.WaitForExit(15000)) { Stop-Process -Id $p.Id -Force; Write-Warn "ปิด api ที่ค้างอยู่ (pid $($p.Id))" }
}

function Stop-AppPool {
  $pool = (Get-IisManager).ApplicationPools[$PoolName]
  if ($pool.State -ne 'Started') { Stop-StaleApi; return }
  Write-Step "หยุด IIS app pool $PoolName"
  $null = $pool.Stop()
  for ($i = 0; $i -lt 30 -and $pool.State -ne 'Stopped'; $i++) { Start-Sleep -Seconds 1 }
  $script:StoppedPool = $PoolName
  Stop-StaleApi
  Start-Sleep -Seconds 2
  Write-Ok "หยุด $PoolName แล้ว"
}
function Start-AppPool {
  $pool = (Get-IisManager).ApplicationPools[$PoolName]
  if ($pool.State -ne 'Started') { $null = $pool.Start() }
  $script:StoppedPool = $null
  Write-Ok "เปิด IIS app pool $PoolName"
}

# ตรวจว่าระบบตอบจริง: หน้า login (web) และ /api/auth/me ผ่าน web (401 = api ทำงาน แค่ยังไม่ login)
# ผ่าน IIS: คำขอแรกทำให้ IIS เปิด web + api — รอได้ถึง 2 นาที
# HTTP status ของ $Url (0 = ต่อไม่ได้) — $HostHeader ใช้ยิงเข้า site ที่ผูกโดเมนไว้ผ่าน 127.0.0.1 โดยไม่ต้องพึ่ง DNS
function Get-HttpStatus([string]$Url, [string]$HostHeader, [int]$TimeoutSec) {
  try {
    $req = [Net.HttpWebRequest]::Create($Url)
    $req.AllowAutoRedirect = $false
    $req.Timeout = $TimeoutSec * 1000
    if ($HostHeader) { $req.Host = $HostHeader }
    $res = $req.GetResponse(); $code = [int]$res.StatusCode; $res.Close(); return $code
  } catch [Net.WebException] {
    if ($_.Exception.Response) { $code = [int]$_.Exception.Response.StatusCode; $_.Exception.Response.Close(); return $code }
    return 0
  } catch { return 0 }
}

function Test-AppResponds([string]$Base, [string]$HostHeader) {
  Write-Step "ตรวจว่าระบบตอบ ($Base$(if ($HostHeader) { " Host: $HostHeader" }))"
  $webOk = $false; $apiOk = $false; $webCode = $null; $apiCode = $null
  # IIS รอ Node.js เริ่มได้ถึง 180 วินาที (startupTimeLimit ใน web.config) — รอนานกว่านั้นเล็กน้อย
  $until = (Get-Date).AddMinutes(3.5)
  while (-not ($webOk -and $apiOk) -and (Get-Date) -lt $until) {
    if (-not $webOk) { $webCode = Get-HttpStatus "$Base/login" $HostHeader 30; $webOk = $webCode -eq 200 }
    if ($webOk -and -not $apiOk) { $apiCode = Get-HttpStatus "$Base/api/auth/me" $HostHeader 15; $apiOk = $apiCode -in 200, 401 }
    if (-not ($webOk -and $apiOk)) { Start-Sleep -Seconds 3 }
  }
  $said = { param($c) if ($c) { "ได้ HTTP $c" } else { 'ไม่มีคำตอบ' } }
  if ($webOk) { Write-Ok 'web ตอบ' } else {
    Write-Warn "web ยังไม่ตอบ ($(& $said $webCode)) — ดู log ใน $LogDir\iis\ (หรือ web\service.log ถ้าใช้ service)"
    if ($script:IisMode) {
      $pool = (Get-IisManager).ApplicationPools[$PoolName]
      if ($pool) { Write-Warn "app pool $PoolName ตอนนี้: $($pool.State) — ถ้าไม่ใช่ Started ดู Event Viewer → Windows Logs → System (WAS)" }
      if ($webCode -eq 503) { Write-Warn '503 = app pool หยุดอยู่ หรือ IIS ปิด pool เพราะ process ล้มซ้ำ (Rapid-Fail Protection)' }
      elseif ($webCode -ge 500) { Write-Warn "HTTP $webCode จาก IIS — ดู Event Viewer → Windows Logs → Application (IIS AspNetCore Module / HttpPlatformHandler)" }
    }
  }
  if ($apiOk) { Write-Ok 'api ตอบผ่าน web (/api)' }
  elseif ($webOk) { Write-Warn "api ยังไม่ตอบ ($(& $said $apiCode)) — ดู $LogDir\iis\api.log (ฐานข้อมูล / api\.env)" }
}

# ที่อยู่สำหรับตรวจระบบที่ IIS รันจากในเครื่อง:
#  - ใช้โดเมนเอง: binding ทดสอบ http://127.0.0.1:$LocalPort
#  - อยู่ใต้ path ของ site อื่น (เช่น app.surinsugar.com/enter): binding http ของ site นั้นผ่าน 127.0.0.1 + Host header
function Get-ProbeTarget {
  if (-not $BasePath) { return @{ Url = "http://127.0.0.1:$LocalPort"; HostHeader = $null } }
  $s = if ($SiteName) { (Get-IisManager).Sites[$SiteName] } else { Find-IisSite }
  if (-not $s) { return $null }
  $b = @($s.Bindings | Where-Object { $_.Protocol -eq 'http' -and ($_.Host -eq $HostName -or -not $_.Host) }) | Select-Object -First 1
  if (-not $b) { return $null }
  @{ Url = "http://127.0.0.1:$($b.EndPoint.Port)$BasePath"; HostHeader = $HostName }
}

# site ใน IIS ที่ผูกโดเมน $HostName ไว้
function Find-IisSite {
  (Get-IisManager).Sites | Where-Object { @($_.Bindings | Where-Object { $_.Host -eq $HostName }).Count -gt 0 } | Select-Object -First 1
}

# ข้อผิดพลาดที่ไม่คาดคิดตรงไหนก็ตาม: คืนไฟล์ build เดิม + เปิด service กลับ เหมือน build ล้มปกติ
trap { Stop-Build "เกิดข้อผิดพลาด: $($_.Exception.Message)" }

$script:IsAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole(
  [Security.Principal.WindowsBuiltInRole]::Administrator)

# บันทึกทุกอย่างที่แสดงบนจอลง logs\ (ส่งไฟล์นี้ให้ผู้พัฒนาได้เลยเมื่อมีปัญหา — ไม่มีรหัสผ่านในนั้น)
try {
  New-Item -ItemType Directory -Force $LogDir | Out-Null
  $script:LogFile = Join-Path $LogDir ('build-{0:yyyyMMdd-HHmmss}.log' -f (Get-Date))
  Start-Transcript -Path $script:LogFile | Out-Null
  Get-ChildItem $LogDir -Filter 'build-*.log' | Sort-Object Name -Descending | Select-Object -Skip 20 | Remove-Item -Force
} catch { $script:LogFile = $null }

Write-Host '=== Build ระบบขออนุญาตให้บุคคลภายนอกเข้าพื้นที่ (Windows + IIS) ===' -ForegroundColor White
Write-Host "โฟลเดอร์: $Root"

# ---------------------------------------------------------------- 1. ตรวจความพร้อม (ยังไม่แตะอะไร)
Write-Step 'ตรวจความพร้อม'
if ($SkipInstall -and $CleanInstall) { Stop-Build 'ใส่ -SkipInstall กับ -CleanInstall พร้อมกันไม่ได้' }
if (($SetupIis -or $IisOnly) -and -not $script:IsAdmin) { Stop-Build 'การตั้ง IIS ต้องเปิด PowerShell แบบ Run as administrator' }
if ($DumpFile -or $PublicUrl) { $SetupDb = $true }   # สองตัวนี้ทำงานผ่าน setup-db.ps1
if ($SetupDb -and $IisOnly) { Stop-Build 'ใส่ -SetupDb / -DumpFile / -PublicUrl กับ -IisOnly พร้อมกันไม่ได้' }

if (-not $IisOnly) {
  if (-not (Get-Command node -ErrorAction SilentlyContinue)) { Stop-Build 'ไม่พบ node — ติดตั้ง Node.js 22 ขึ้นไป (https://nodejs.org) แล้วเปิด PowerShell ใหม่' }
  $nodeVersion = (& node -v).Trim()
  $script:NodeMajor = [int]($nodeVersion.TrimStart('v').Split('.')[0])
  if ($script:NodeMajor -lt 22) { Stop-Build "ต้องใช้ Node.js 22 ขึ้นไป (เครื่องนี้ $nodeVersion)" }
  Write-Ok "Node.js $nodeVersion"
}

# api\.env ที่ชี้ไปพอร์ต 5433 = ฐานข้อมูลทดลองของเครื่องพัฒนา (คัดลอก .env มา) → ย้ายไปใช้ PostgreSQL พอร์ต 5432 ให้เลย
$envFile = Join-Path $Api '.env'
if (-not $SetupDb -and -not $IisOnly -and (Test-Path $envFile)) {
  $urlLine = @(Get-Content $envFile -Encoding UTF8 | Where-Object { $_ -match '^\s*DATABASE_URL\s*=' }) | Select-Object -First 1
  if ($urlLine -match '@(localhost|127\.0\.0\.1|\[::1\]):5433/') {
    $tcp = New-Object System.Net.Sockets.TcpClient
    try { $devUp = $tcp.ConnectAsync('127.0.0.1', 5433).Wait(3000) -and $tcp.Connected } catch { $devUp = $false } finally { $tcp.Close() }
    if ($script:IsAdmin) {
      Write-Warn 'api\.env ชี้ไปพอร์ต 5433 (ฐานข้อมูลทดลองของเครื่องพัฒนา) — เปลี่ยนไปใช้ PostgreSQL พอร์ต 5432: ติดตั้งถ้ายังไม่มี + ย้ายข้อมูล + แก้ DATABASE_URL'
      $SetupDb = $true
    } elseif (-not $devUp) {
      Stop-Build "api\.env ชี้ไปพอร์ต 5433 (ฐานข้อมูลทดลองของเครื่องพัฒนา) ซึ่งไม่ได้เปิดอยู่
  เปิด PowerShell แบบ Run as administrator แล้วรัน .\build.ps1 อีกครั้ง — สคริปต์จะเปลี่ยนไปใช้ PostgreSQL พอร์ต 5432 ให้
  (ติดตั้ง PostgreSQL ถ้ายังไม่มี, ย้ายข้อมูลเดิม, แก้ DATABASE_URL ใน api\.env)"
    } else {
      Write-Warn 'api\.env ใช้ฐานข้อมูลทดลองพอร์ต 5433 (เครื่องพัฒนา) — บนเซิร์ฟเวอร์ให้รันแบบ Run as administrator เพื่อเปลี่ยนไปพอร์ต 5432'
    }
  }
}

# ติดตั้ง/ตั้งฐานข้อมูลก่อน แล้วค่อยตรวจ api\.env ที่ setup-db.ps1 เขียนให้
$script:DbSetup = $null
if ($SetupDb) {
  $setupArgs = @{ NoLog = $true; PassThru = $true }
  if ($DumpFile) { $setupArgs.DumpFile = $DumpFile }
  if ($PublicUrl) { $setupArgs.PublicUrl = $PublicUrl }
  $script:DbSetup = & (Join-Path $Root 'setup-db.ps1') @setupArgs | Select-Object -Last 1
  if ($LASTEXITCODE -ne 0 -or -not $script:DbSetup) { Stop-Build 'ตั้งฐานข้อมูลไม่สำเร็จ — ดูข้อความด้านบน แก้แล้วรันซ้ำได้ (ไม่ลบข้อมูลที่มีอยู่)' }
  Write-Step 'ตรวจ api\.env'
}

if (-not (Test-Path $envFile)) { Stop-Build 'ไม่พบ api\.env — ติดตั้งครั้งแรกให้รัน install\1-setup.bat ก่อน' }
$cfg = @{}
foreach ($line in Get-Content $envFile -Encoding UTF8) {
  if ($line -match '^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*?)\s*$') { $cfg[$Matches[1]] = $Matches[2] -replace '^"(.*)"$', '$1' }
}
# โดเมนของ IIS: ไม่ใส่ -HostName = ใช้โดเมนใน PUBLIC_URL
if (-not $HostName -and $cfg['PUBLIC_URL'] -match '^https://([^/:\s]+)') { $HostName = $Matches[1] }
if (($SetupIis -or $IisOnly) -and -not $HostName) { Stop-Build 'ระบุโดเมนด้วย -HostName เช่น -HostName app.surinsugar.com (หรือตั้ง PUBLIC_URL ใน api\.env)' }

# แสดงเฉพาะว่าตั้งแล้วหรือยัง — ไม่พิมพ์ค่าในไฟล์ (มีรหัสผ่าน)
$envProblems = @()
$BasePath = ''
if ($cfg['NODE_ENV'] -eq 'production') { Write-Ok 'NODE_ENV=production' } else { $envProblems += 'NODE_ENV ต้องเป็น production' }
if ($cfg['PUBLIC_URL'] -match '^https://([^/\s]+)((/[\w.~-]+)*)/?$') {
  Write-Ok "PUBLIC_URL=$($cfg['PUBLIC_URL'])"
  if ($HostName -and $Matches[1] -ne $HostName) { Write-Warn "PUBLIC_URL ($($Matches[1])) ไม่ตรงกับ -HostName ($HostName) — ลิงก์และ QR จะชี้ไปโดเมนใน PUBLIC_URL" }
  # https://app.surinsugar.com/enter → เว็บอยู่ใต้ /enter (Next.js อ่าน path นี้จาก PUBLIC_URL ตอน build, IIS สร้างเป็น application ย่อย)
  $BasePath = $Matches[2]
  if ($BasePath) { Write-Ok "เว็บอยู่ใต้ path $BasePath" }
} else { $envProblems += 'PUBLIC_URL ต้องเป็น https://<โดเมน> หรือ https://<โดเมน>/<path> (ใช้ในลิงก์และ QR)' }
$jwt = [string]$cfg['JWT_SECRET']
if ($jwt.Length -ge 32 -and $jwt -ne 'change-this-in-production') { Write-Ok 'JWT_SECRET ตั้งแล้ว' } else { $envProblems += 'JWT_SECRET ยังเป็นค่าตัวอย่างหรือสั้นกว่า 32 ตัว' }
if ($cfg['HOST'] -eq '127.0.0.1') { Write-Ok 'HOST=127.0.0.1' } else { Write-Warn 'api\.env ควรตั้ง HOST=127.0.0.1 (ให้ API รับเฉพาะจากเครื่องนี้)' }
if ($envProblems.Count -gt 0) {
  $list = ($envProblems | ForEach-Object { "    - $_" }) -join "`n"
  if ($IisOnly -or $Force) {
    Write-Warn "api\.env ยังไม่ใช่ค่าสำหรับเซิร์ฟเวอร์:`n$list"
    if (-not $IisOnly) { Write-Warn 'build ต่อเพราะใส่ -Force' }
  } else {
    Stop-Build "api\.env ยังไม่ใช่ค่าสำหรับเซิร์ฟเวอร์:`n$list
  วิธีแก้: .\build.ps1 -SetupDb -PublicUrl https://<โดเมน> (ตั้งค่าใน api\.env ให้) หรือรัน install\1-setup.bat
  (ถ้าตั้งใจ build ด้วยค่านี้ เช่นเครื่องทดลอง ใส่ -Force)"
  }
}

# ฐานข้อมูลต้องเชื่อมได้ก่อน (ไม่งั้นไปล้มตอน migrate หลัง npm ci หลายนาที)
if (-not $IisOnly) {
  if ($cfg['DATABASE_URL'] -notmatch '^postgres(?:ql)?://(?:([^:@/]*)(?::([^@/]*))?@)?(\[[^\]]+\]|[^:/?]+)(?::(\d+))?/([^?]+)') {
    Stop-Build 'api\.env ไม่มี DATABASE_URL ที่ถูกต้อง — รัน install\1-setup.bat เพื่อสร้าง api\.env สำหรับเซิร์ฟเวอร์'
  }
  $script:Db = @{
    User     = [Uri]::UnescapeDataString($Matches[1])
    Password = [Uri]::UnescapeDataString($Matches[2])
    Host     = $Matches[3].Trim('[', ']')
    Port     = if ($Matches[4]) { [int]$Matches[4] } else { 5432 }
    Name     = [Uri]::UnescapeDataString($Matches[5])
  }
  $tcp = New-Object System.Net.Sockets.TcpClient
  try { $reach = $tcp.ConnectAsync($script:Db.Host, $script:Db.Port).Wait(3000) -and $tcp.Connected } catch { $reach = $false } finally { $tcp.Close() }
  $dbAt = '{0}:{1}' -f $script:Db.Host, $script:Db.Port
  if ($reach) { Write-Ok "ฐานข้อมูลเชื่อมได้ ($dbAt)" }
  else {
    $hint = if ($script:Db.Port -eq 5433) { 'พอร์ต 5433 คือฐานข้อมูลทดลองของเครื่องพัฒนา (npm run db) — api\.env นี้น่าจะคัดลอกมาจากเครื่องพัฒนา' }
            else { 'ตรวจว่า service PostgreSQL ทำงานอยู่ และ host/port ใน DATABASE_URL ถูกต้อง' }
    Stop-Build "เชื่อมต่อฐานข้อมูลที่ $dbAt ไม่ได้ — $hint
  ตรวจละเอียด: .\check-db.ps1 (ติดตั้งโปรแกรมหรือยัง, service, พอร์ต, login)
  วิธีแก้: ให้สคริปต์ติดตั้ง PostgreSQL + ย้ายข้อมูล + ตั้ง api\.env ให้ (Run as administrator):
    .\build.ps1 -SetupDb -PublicUrl https://<โดเมน>"
  }
}

# ---------------------------------------------------------------- 2-5. build
if (-not $IisOnly) {
  # ระบบรันแบบไหน: IIS (app pool $PoolName จาก -SetupIis) หรือ service แบบเดิม (NSSM)
  $script:IisMode = $false
  $iisSiteConfig = Join-Path $IisDir 'site\web.config'
  if ((Test-Path $iisSiteConfig) -and -not $script:IsAdmin) {
    Stop-Build 'ระบบรันผ่าน IIS — ต้องหยุด app pool ก่อน build: เปิด PowerShell แบบ Run as administrator แล้วรันใหม่'
  }
  $iis = Get-IisManager
  if ($iis -and $iis.ApplicationPools[$PoolName]) { $script:IisMode = $true }
  $services = if ($script:IisMode) { @() } else { @(Get-Service -Name $ServiceNames -ErrorAction SilentlyContinue) }
  $running = @($services | Where-Object { $_.Status -eq 'Running' })
  if ($running.Count -gt 0 -and -not $script:IsAdmin) {
    Stop-Build "service $($running.Name -join ', ') กำลังทำงาน — ต้องหยุดก่อน build: เปิด PowerShell แบบ Run as administrator แล้วรันใหม่"
  }

  # web ฝังที่อยู่ API ไว้ตอน build (next.config.ts) — ชี้ไปที่ IPv4 ตรง ๆ ให้ตรงกับ HOST ของ api
  if (-not $env:API_URL) {
    $apiHost = if ($cfg['HOST'] -and $cfg['HOST'] -notin @('0.0.0.0', '::')) { $cfg['HOST'] } else { '127.0.0.1' }
    $apiPort = if ($cfg['PORT']) { $cfg['PORT'] } else { '4000' }
    $env:API_URL = "http://${apiHost}:$apiPort"
  }
  Write-Ok "web จะส่ง /api ต่อไปที่ $env:API_URL"
  # path ของเว็บ (เช่น /enter) ฝังไว้ตอน build — ตั้งให้ตรงกับ PUBLIC_URL ทับค่าที่อาจค้างใน PowerShell นี้
  $env:BASE_PATH = $BasePath
  if ($BasePath) { Write-Ok "web build สำหรับ path $BasePath" }

  # หยุดระบบก่อน: api ล็อกไฟล์ engine ของ Prisma (EPERM ตอน generate), web ล็อกโฟลเดอร์ .next
  if ($script:IisMode) { Stop-AppPool }
  if ($running.Count -gt 0) {
    Write-Step 'หยุด service'
    foreach ($s in $running) { Stop-Service -Name $s.Name -Force; $script:StoppedServices += $s.Name; Write-Ok "หยุด $($s.Name)" }
    Start-Sleep -Seconds 3
  }
  foreach ($port in 3000, 4000) {
    # PID 4 = IIS (http.sys) ที่ถือ binding ไว้ ไม่ใช่โปรแกรมที่ล็อกไฟล์
    if (Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue | Where-Object { $_.OwningProcess -ne 4 }) {
      Write-Warn "ยังมีโปรแกรมใช้พอร์ต $port อยู่ (api/web ที่เปิดด้วยมือ?) — ปิดก่อน ไม่งั้น build อาจล้ม"
    }
  }

  Install-Packages $Api 'api'
  $null = Invoke-Native -Label 'สร้าง Prisma client (prisma generate)' -Dir $Api -Exe 'npx.cmd' -Arguments @('prisma', 'generate')
  Backup-Database
  $null = Invoke-Native -Label 'อัปเดตตารางฐานข้อมูล (prisma migrate deploy)' -Dir $Api -Exe 'npx.cmd' -Arguments @('prisma', 'migrate', 'deploy')
  # ฐานข้อมูลใหม่ที่ setup-db.ps1 สร้างแล้วไม่มีข้อมูลย้ายมา: ใส่ข้อมูลตั้งต้นแบบเดียวกับ install\1-setup.bat
  if ($script:DbSetup -and $script:DbSetup.Empty) {
    $null = Invoke-Native -Label 'ข้อมูลตั้งต้น + บัญชีทดลอง (seed)' -Dir $Api -Exe 'npm.cmd' -Arguments @('run', 'seed')
    $null = Invoke-Native -Label 'นำเข้าแบบฟอร์ม PDF + ชุดอบรม (handover-data)' -Dir $Api -Exe 'npm.cmd' -Arguments @('run', 'handover-data')
  }
  Save-BuildOutput (Join-Path $Api 'dist')
  $null = Invoke-Native -Label 'build api' -Dir $Api -Exe 'npm.cmd' -Arguments @('run', 'build')

  Install-Packages $Web 'web'
  Save-BuildOutput (Join-Path $Web '.next') 'cache'
  if (-not (Invoke-Native -Label 'build web' -Dir $Web -Exe 'npm.cmd' -Arguments @('run', 'build') -Soft)) {
    Write-Warn 'build web ไม่สำเร็จ — ลองอีกครั้ง (บางครั้งโหลดฟอนต์ Google ไม่ทัน)'
    $null = Invoke-Native -Label 'build web (ครั้งที่ 2)' -Dir $Web -Exe 'npm.cmd' -Arguments @('run', 'build')
  }
  # build ผ่านทั้งคู่ — ลบชุดเดิมทิ้ง
  Confirm-BuildOutput (Join-Path $Api 'dist')
  Confirm-BuildOutput (Join-Path $Web '.next')
  $script:StoppedServices = @()

  if ($script:IisMode) {
    # web\.next ถูกสร้างใหม่ — ให้ app pool เขียน cache ได้อีกครั้ง
    & icacls (Join-Path $Web '.next') /grant "IIS AppPool\${PoolName}:(OI)(CI)M" /Q | Out-Null
    if ($NoRestart) { Write-Warn "ไม่ได้เปิด IIS app pool $PoolName (-NoRestart)"; $script:StoppedPool = $null }
    elseif (-not $SetupIis) {
      Start-AppPool
      $t = Get-ProbeTarget
      if ($t) { Test-AppResponds $t.Url $t.HostHeader } else { Write-Warn 'ไม่มี binding http ให้ตรวจจากในเครื่อง — เปิดหน้าเว็บตรวจเอง' }
    }
  } elseif ($NoRestart) {
    Write-Warn 'ไม่ได้เปิด service (-NoRestart)'
  } elseif ($services.Count -eq 0) {
    if (-not $SetupIis) { Write-Warn 'ระบบยังไม่ได้รัน — ให้ IIS รันระบบ: .\build.ps1 -IisOnly (Run as administrator)' }
  } elseif (-not $script:IsAdmin) {
    Write-Warn 'เปิด service ไม่ได้เพราะไม่ได้ Run as administrator — เปิดเองใน services.msc'
  } elseif (-not $SetupIis) {
    Write-Step 'เปิด service'
    foreach ($s in $services) { Start-Service -Name $s.Name; Write-Ok "เปิด $($s.Name)" }
    Test-AppResponds 'http://127.0.0.1:3000'
  }
}

# ---------------------------------------------------------------- 6. IIS รันระบบเอง (แทน service)
if ($SetupIis -or $IisOnly) {
  Write-Step "ตั้ง IIS ให้รันระบบ: $HostName"
  $iis = Get-IisManager
  if (-not $iis) { Stop-Build 'ไม่พบ IIS — เปิด Windows feature "Internet Information Services" ก่อน' }
  $inetsrv = Join-Path $env:windir 'System32\inetsrv'
  if (-not (Test-Path (Join-Path $inetsrv 'rewrite.dll'))) {
    Stop-Build 'ไม่พบ URL Rewrite — ติดตั้งจาก https://www.iis.net/downloads/microsoft/url-rewrite แล้วรันใหม่'
  }
  # โมดูลที่ให้ IIS เปิดโปรแกรม Node.js เองและส่งคำขอต่อให้ — ใช้ตัวที่มีในเครื่อง
  $apphost = $iis.GetApplicationHostConfiguration()
  $modules = @($apphost.GetSection('system.webServer/globalModules').GetCollection() | ForEach-Object { [string]$_['name'] })
  if ($modules -contains 'AspNetCoreModuleV2') { $module = 'AspNetCoreModuleV2'; $handler = 'aspNetCore' }
  elseif ($modules -contains 'httpPlatformHandler') { $module = 'httpPlatformHandler'; $handler = 'httpPlatformHandler' }
  else {
    Stop-Build "IIS ยังเปิดโปรแกรม Node.js เองไม่ได้ — ติดตั้งอย่างใดอย่างหนึ่ง แล้วรัน iisreset และรันสคริปต์นี้ใหม่:
    - ASP.NET Core Hosting Bundle (รุ่นไหนก็ได้): https://dotnet.microsoft.com/download/dotnet → เลือกรุ่น → Hosting Bundle
    - หรือ HttpPlatformHandler v1.2: https://www.iis.net/downloads/microsoft/httpplatformhandler"
  }
  Write-Ok "IIS เปิด Node.js ผ่าน $module"

  $node = (Get-Command node -ErrorAction SilentlyContinue).Source
  if (-not $node) { Stop-Build 'ไม่พบ node — ติดตั้ง Node.js 22 ขึ้นไป (https://nodejs.org) แล้วเปิด PowerShell ใหม่' }
  if ($node -like "$env:SystemDrive\Users\*") {
    Stop-Build "Node.js อยู่ที่ $node (ติดตั้งเฉพาะผู้ใช้) — IIS เปิดไม่ได้: ติดตั้ง Node.js ใหม่แบบทุกผู้ใช้ (C:\Program Files\nodejs)"
  }
  if (-not (Test-Path (Join-Path $Api 'dist\main.js')) -or -not (Test-Path (Join-Path $Web '.next\BUILD_ID'))) {
    Stop-Build 'ยังไม่ได้ build — รัน .\build.ps1 -SetupIis'
  }
  # เว็บที่ build ไว้ต้องอยู่ใต้ path เดียวกับ PUBLIC_URL (เปลี่ยน PUBLIC_URL แล้วต้อง build ใหม่)
  try { $builtBase = [string](Get-Content (Join-Path $Web '.next\required-server-files.json') -Raw -Encoding UTF8 | ConvertFrom-Json).config.basePath } catch { $builtBase = $BasePath }
  if ($builtBase -ne $BasePath) {
    Stop-Build "เว็บที่ build ไว้อยู่ใต้ path '$builtBase' แต่ PUBLIC_URL ต้องการ '$BasePath' — build ใหม่ด้วย .\build.ps1 -SetupIis"
  }
  $siteUrl = "https://$HostName$BasePath"
  $launcher = Join-Path $IisDir 'start.cjs'
  $apiPort = if ($cfg['PORT']) { [int]$cfg['PORT'] } else { 4000 }

  # สำรองค่า IIS ทั้งเครื่องก่อนแก้ (เครื่องนี้มี site อื่นด้วย)
  $iisBackup = 'visitor-permit-{0:yyyyMMdd-HHmmss}' -f (Get-Date)
  & (Join-Path $inetsrv 'appcmd.exe') add backup $iisBackup | Out-Null
  if ($LASTEXITCODE -ne 0) { Stop-Build 'สำรองค่า IIS ไม่ได้ — ยังไม่ได้แก้อะไร' }
  Write-Ok "สำรองค่า IIS แล้ว — คืนค่าได้ด้วย: $inetsrv\appcmd.exe restore backup $iisBackup"

  # service แบบเดิม (NSSM) ไม่ใช้แล้ว — หยุดและปิดไว้ (ไม่ลบ) ไม่ให้แย่งพอร์ต
  foreach ($s in @(Get-Service -Name $ServiceNames -ErrorAction SilentlyContinue)) {
    if ($s.Status -ne 'Stopped') { Stop-Service -Name $s.Name -Force }
    Set-Service -Name $s.Name -StartupType Disabled
    Write-Ok "ปิด service $($s.Name) (IIS รันแทน)"
  }
  if ($iis.ApplicationPools[$PoolName]) { Stop-AppPool } else { Stop-StaleApi }

  # api ฟังเองที่ 127.0.0.1:<PORT ใน api\.env> — พอร์ตต้องว่าง
  $busy = Get-NetTCPConnection -LocalPort $apiPort -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($busy) {
    $who = if ($busy.OwningProcess -eq 4) { 'IIS (site อื่น)' } else { (Get-Process -Id $busy.OwningProcess -ErrorAction SilentlyContinue).ProcessName }
    Stop-Build "พอร์ต $apiPort ที่ api ใช้ ถูก $who ใช้อยู่ — เปลี่ยน PORT ใน api\.env เป็นพอร์ตว่าง แล้วรัน .\build.ps1 -SetupIis (ต้อง build web ใหม่)"
  }

  # web.config ของ site — สร้างใหม่ทุกครั้ง (มีที่อยู่ไฟล์ของเครื่องนี้) อยู่ใน iis\site\ ที่ไม่มีไฟล์อื่น
  $siteDir = Join-Path $IisDir 'site'
  $iisLogs = Join-Path $LogDir 'iis'
  New-Item -ItemType Directory -Force $siteDir, $iisLogs | Out-Null
  $xNode = [Security.SecurityElement]::Escape($node)
  $xArgs = '&quot;{0}&quot;' -f [Security.SecurityElement]::Escape($launcher)
  $xLog = [Security.SecurityElement]::Escape((Join-Path $iisLogs 'web'))
  if ($module -eq 'AspNetCoreModuleV2') {
    $open = "<aspNetCore processPath=`"$xNode`" arguments=`"$xArgs`" hostingModel=`"outofprocess`" stdoutLogEnabled=`"true`" stdoutLogFile=`"$xLog`" startupTimeLimit=`"180`" shutdownTimeLimit=`"20`" requestTimeout=`"00:05:00`">"
    $close = '</aspNetCore>'
  } else {
    $open = "<httpPlatform processPath=`"$xNode`" arguments=`"$xArgs`" stdoutLogEnabled=`"true`" stdoutLogFile=`"$xLog`" startupTimeLimit=`"180`" startupRetryCount=`"3`" requestTimeout=`"00:05:00`">"
    $close = '</httpPlatform>'
  }
  $webConfig = @"
<?xml version="1.0" encoding="utf-8"?>
<!--
  สร้างโดย build.ps1 -SetupIis / -IisOnly ($(Get-Date -Format 'yyyy-MM-dd HH:mm')) — อย่าแก้ไฟล์นี้ (สร้างใหม่ทุกครั้ง)
  IIS เปิด iis\start.cjs ผ่าน ${module}: web (Next.js) รับทุกคำขอ, api (NestJS) เป็น process ลูกที่ 127.0.0.1:$apiPort
-->
<configuration>
  <system.webServer>
    <handlers>
      <!-- ลบทั้งสองชื่อ: ถ้าอยู่ใต้ site อื่น (เช่น /enter) site แม่อาจตั้ง handler ชื่อนี้ไว้ส่งไปโปรแกรมของมันเอง -->
      <remove name="aspNetCore" />
      <remove name="httpPlatformHandler" />
      <add name="$handler" path="*" verb="*" modules="$module" resourceType="Unspecified" />
    </handlers>
    $open
      <environmentVariables>
        <environmentVariable name="NODE_ENV" value="production" />
        <environmentVariable name="NEXT_TELEMETRY_DISABLED" value="1" />
      </environmentVariables>
    $close
    <rewrite>
      <rules>
        <clear />
        <!-- http:// → https:// (คุกกี้ login ส่งผ่าน HTTPS เท่านั้น) — ยกเว้นการทดสอบจากในเครื่อง และไฟล์ยืนยันใบรับรอง -->
        <rule name="HTTP to HTTPS" stopProcessing="true">
          <match url=".*" />
          <conditions>
            <add input="{HTTPS}" pattern="^OFF$" />
            <add input="{REMOTE_ADDR}" pattern="^(127\.0\.0\.1|::1)$" negate="true" />
            <add input="{URL}" pattern="^/\.well-known/acme-challenge/" negate="true" />
          </conditions>
          <action type="Redirect" url="https://{HTTP_HOST}{UNENCODED_URL}" appendQueryString="false" redirectType="Permanent" />
        </rule>
        <!-- บอกระบบว่าผู้ใช้เข้ามาทาง https ที่โดเมนไหน จาก IP อะไร (ทับค่าที่ผู้ใช้ส่งมาเอง) -->
        <rule name="Forwarded headers">
          <match url=".*" />
          <serverVariables>
            <set name="HTTP_X_FORWARDED_PROTO" value="https" />
            <set name="HTTP_X_FORWARDED_HOST" value="{HTTP_HOST}" />
            <set name="HTTP_X_FORWARDED_FOR" value="{REMOTE_ADDR}" />
          </serverVariables>
          <action type="None" />
        </rule>
      </rules>
    </rewrite>
    <security>
      <!-- รูปบัตร / ไฟล์แนบสูงสุด 10 MB → เผื่อเป็น 15 MB -->
      <requestFiltering allowDoubleEscaping="true">
        <requestLimits maxAllowedContentLength="15728640" maxQueryString="8192" />
      </requestFiltering>
    </security>
    <!-- หน้า error ของระบบ (JSON ภาษาไทย) ผ่านไปถึงผู้ใช้ ไม่ถูกแทนด้วยหน้า error ของ IIS -->
    <httpErrors existingResponse="PassThrough" />
    <!-- Next.js บีบอัดเองแล้ว — IIS บีบอัดซ้ำทำให้หน้าที่ส่งทีละส่วนค้าง -->
    <urlCompression doStaticCompression="false" doDynamicCompression="false" />
    <httpProtocol>
      <customHeaders>
        <remove name="X-Powered-By" />
      </customHeaders>
    </httpProtocol>
  </system.webServer>
  <!-- ไฟล์ยืนยันของ win-acme: ให้ IIS ตอบเป็นไฟล์ ไม่ส่งไปที่ Node.js -->
  <location path=".well-known/acme-challenge">
    <system.webServer>
      <handlers>
        <remove name="$handler" />
      </handlers>
    </system.webServer>
  </location>
</configuration>
"@
  [IO.File]::WriteAllText((Join-Path $siteDir 'web.config'), $webConfig, (New-Object Text.UTF8Encoding $false))
  Write-Ok "สร้าง $siteDir\web.config"

  # app pool ของระบบนี้เท่านั้น — No Managed Code, ไม่ปิดเองเมื่อว่าง, ไม่ recycle ตามเวลา, ไม่เปิดซ้อน (api ใช้พอร์ตเดียว)
  $pool = $iis.ApplicationPools[$PoolName]
  if (-not $pool) { $pool = $iis.ApplicationPools.Add($PoolName); Write-Ok "สร้าง app pool $PoolName" }
  $pool.ManagedRuntimeVersion = ''
  $pool.ManagedPipelineMode = 'Integrated'
  $pool.StartMode = 'AlwaysRunning'
  $pool.AutoStart = $true
  $pool.ProcessModel.IdleTimeout = [TimeSpan]::Zero
  $pool.ProcessModel.LoadUserProfile = $true
  $pool.Recycling.PeriodicRestart.Time = [TimeSpan]::Zero
  $pool.Recycling.DisallowOverlappingRotation = $true

  # site: ใช้ตัวที่ผูกโดเมนนี้อยู่แล้ว — ไม่มีจึงสร้างใหม่ (เฉพาะแบบใช้โดเมนเอง)
  if ($SiteName) { $site = $iis.Sites[$SiteName] } else { $site = Find-IisSite }
  $probe = $null; $probeHost = $null
  if ($BasePath) {
    # ---- อยู่ใต้ path ของ site ที่มีอยู่ (เช่น DoPlant ที่ผูก app.surinsugar.com) → application ย่อย $BasePath
    #      ไม่แตะ root, app pool, binding และใบรับรองของ site นั้น
    if (-not $site) { Stop-Build "ไม่พบ site ใน IIS ที่ผูกโดเมน $HostName — PUBLIC_URL มี path ($BasePath) จึงต้องมี site ของโดเมนนี้อยู่แล้ว (หรือระบุ -SiteName)" }
    $siteRoot = $site.Applications['/']
    if ($siteRoot.ApplicationPoolName -eq $PoolName) {
      Stop-Build "root ของ site '$($site.Name)' ใช้ app pool $PoolName อยู่ (ตั้งไว้แบบใช้โดเมนเอง) — คืนค่า root ของ site นั้นก่อน (IIS Manager หรือ appcmd restore backup) แล้วรันใหม่"
    }
    $app = $site.Applications[$BasePath]
    if (-not $app) {
      $app = $site.Applications.Add($BasePath, $siteDir)
      Write-Ok "สร้าง application $BasePath ใน site '$($site.Name)'"
    } else {
      Write-Ok "ใช้ application $BasePath ใน site '$($site.Name)' ที่มีอยู่ (เดิม: โฟลเดอร์ $($app.VirtualDirectories['/'].PhysicalPath), app pool $($app.ApplicationPoolName))"
    }
    $app.ApplicationPoolName = $PoolName
    $app.VirtualDirectories['/'].PhysicalPath = $siteDir
    try { $app.SetAttributeValue('preloadEnabled', $true) } catch { }
    Write-Ok "root ของ '$($site.Name)' ไม่เปลี่ยน (โฟลเดอร์ $($siteRoot.VirtualDirectories['/'].PhysicalPath), app pool $($siteRoot.ApplicationPoolName))"
    $varsPath = "$($site.Name)$BasePath"
    $t = Get-ProbeTarget
    if ($t) { $probe = $t.Url; $probeHost = $t.HostHeader }
  } else {
    # ---- ใช้โดเมนเอง: root ของ site คือระบบนี้
    if (-not $site) {
      $name = if ($SiteName) { $SiteName } else { 'visitor-permit' }
      $site = $iis.Sites.Add($name, 'http', "*:80:$HostName", $siteDir)
      Write-Ok "สร้าง site $name (http :80 $HostName)"
    } else {
      $old = $site.Applications['/']
      Write-Ok "ใช้ site '$($site.Name)' ที่มีอยู่ (เดิม: โฟลเดอร์ $($old.VirtualDirectories['/'].PhysicalPath), app pool $($old.ApplicationPoolName))"
    }
    $rootApp = $site.Applications['/']
    $rootApp.ApplicationPoolName = $PoolName
    $rootApp.VirtualDirectories['/'].PhysicalPath = $siteDir
    try { $rootApp.SetAttributeValue('preloadEnabled', $true) } catch { }

    $allBindings = @(foreach ($s in $iis.Sites) { foreach ($b in $s.Bindings) { [pscustomobject]@{ Site = $s.Name; Protocol = $b.Protocol; Info = $b.BindingInformation } } })
    # http :80 ของโดเมน → เปลี่ยนไป https ให้ (ถ้ายังไม่มี site ไหนรับ)
    if (-not ($allBindings | Where-Object { $_.Protocol -eq 'http' -and $_.Info -like "*:80:$HostName" })) {
      $null = $site.Bindings.Add("*:80:$HostName", 'http')
      Write-Ok "เพิ่ม binding http :80 $HostName (เปลี่ยนไป https ให้เอง)"
    }
    # binding ทดสอบจากในเครื่องเท่านั้น (เปิดหน้าเว็บจากเครื่องนี้ได้โดยไม่ต้องผ่าน https)
    $localInfo = "127.0.0.1:${LocalPort}:"
    $probe = "http://127.0.0.1:$LocalPort"
    if ($allBindings | Where-Object { $_.Site -eq $site.Name -and $_.Info -eq $localInfo }) { }
    elseif (($allBindings | Where-Object { $_.Info -like "*:${LocalPort}:*" }) -or
            (Get-NetTCPConnection -LocalPort $LocalPort -State Listen -ErrorAction SilentlyContinue | Where-Object { $_.OwningProcess -ne 4 })) {
      Write-Warn "พอร์ต $LocalPort ถูกใช้อยู่ — ไม่เพิ่ม binding ทดสอบ (ใส่ -LocalPort <พอร์ตอื่น> ถ้าต้องการ)"
      $probe = $null
    } else {
      $null = $site.Bindings.Add($localInfo, 'http')
      Write-Ok "เพิ่ม binding ทดสอบ http://127.0.0.1:$LocalPort (เข้าได้จากเครื่องนี้เท่านั้น)"
    }
    $varsPath = $site.Name
  }

  # app pool นี้รันได้ที่เดียว (api ใช้พอร์ตเดียว) — ที่อื่นที่ยังใช้อยู่ (เช่น site kiin เดิมก่อนย้ายมา /enter) ปิดไว้
  $target = if ($BasePath) { $BasePath } else { '/' }
  foreach ($s in @($iis.Sites)) {
    foreach ($a in @($s.Applications | Where-Object { $_.ApplicationPoolName -eq $PoolName })) {
      if ($s.Name -eq $site.Name -and $a.Path -eq $target) { continue }
      if ($a.Path -ne '/') {
        Stop-Build "application $($a.Path) ใน site '$($s.Name)' ใช้ app pool $PoolName อยู่ด้วย — ลบ application นั้นใน IIS Manager ก่อน แล้วรันใหม่"
      }
      if (@($s.Applications).Count -gt 1) {
        Stop-Build "site '$($s.Name)' ใช้ app pool $PoolName อยู่ด้วย (และมี application อื่น) — เปลี่ยน app pool ของ site นั้นใน IIS Manager ก่อน แล้วรันใหม่"
      }
      $s.ServerAutoStart = $false
      try { if ([string]$s.State -eq 'Started') { $null = $s.Stop() } } catch { }
      Write-Warn "ปิด site '$($s.Name)' (ที่อยู่เดิมของระบบนี้ — ใช้ app pool เดียวกัน เปิดพร้อมกันไม่ได้) เปิดคืนได้ใน IIS Manager"
    }
  }

  # server variables ที่ web.config ตั้ง — อนุญาตเฉพาะ site/application นี้ (ไม่แตะค่าระดับเซิร์ฟเวอร์) ไม่งั้น IIS ตอบ 500.50
  $vars = $apphost.GetSection('system.webServer/rewrite/allowedServerVariables', $varsPath).GetCollection()
  $have = @($vars | ForEach-Object { [string]$_['name'] })
  foreach ($v in 'HTTP_X_FORWARDED_PROTO', 'HTTP_X_FORWARDED_HOST', 'HTTP_X_FORWARDED_FOR') {
    if ($have -notcontains $v) { $e = $vars.CreateElement('add'); $e['name'] = $v; $null = $vars.Add($e) }
  }
  $iis.CommitChanges()
  Write-Ok 'บันทึกค่า IIS แล้ว'

  # สิทธิ์ไฟล์ของ app pool: อ่าน iis\ api\ web\, เขียนเฉพาะไฟล์แนบ, ข้อมูลอ่านบัตร, cache ของเว็บ และ log
  Write-Step "ตั้งสิทธิ์ไฟล์ให้ IIS AppPool\$PoolName (อาจใช้เวลา 1-2 นาที)"
  $who = "IIS AppPool\$PoolName"
  $resolve = { param($v, $def) $p = if ($v) { $v } else { $def }; if ([IO.Path]::IsPathRooted($p)) { $p } else { [IO.Path]::GetFullPath((Join-Path $Api $p)) } }
  $uploads = & $resolve $cfg['UPLOAD_DIR'] './uploads'
  $tessdata = & $resolve $cfg['TESSDATA_DIR'] './.tessdata'
  New-Item -ItemType Directory -Force $uploads, $tessdata | Out-Null
  $grants = @(
    @($Root, '(RX)'),                       # โฟลเดอร์หลักเท่านั้น ไม่รวมไฟล์ข้างใน (backup\ logs\ ฯลฯ)
    @($IisDir, '(OI)(CI)RX'),
    @($Api, '(OI)(CI)RX'),
    @($Web, '(OI)(CI)RX'),
    @($uploads, '(OI)(CI)M'),
    @($tessdata, '(OI)(CI)M'),
    @((Join-Path $Web '.next'), '(OI)(CI)M'),
    @($iisLogs, '(OI)(CI)M')
  )
  foreach ($g in $grants) {
    & icacls $g[0] /grant "${who}:$($g[1])" /Q | Out-Null
    if ($LASTEXITCODE -ne 0) { Stop-Build "ตั้งสิทธิ์ $($g[0]) ไม่ได้" }
  }
  # IIS อ่าน web.config และไฟล์ยืนยันของ win-acme (IIS_IUSRS = S-1-5-32-568, IUSR = S-1-5-17)
  & icacls $siteDir /grant '*S-1-5-32-568:(OI)(CI)RX' '*S-1-5-17:(OI)(CI)RX' /Q | Out-Null
  Write-Ok 'ตั้งสิทธิ์แล้ว'

  # เปิด (app pool ที่เพิ่งสร้างอาจต้องรอ IIS รับรู้สักครู่)
  Write-Step 'เปิดระบบผ่าน IIS'
  for ($i = 0; $i -lt 10; $i++) {
    try { Start-AppPool; break } catch { if ($i -eq 9) { Stop-Build "เปิด app pool $PoolName ไม่ได้: $($_.Exception.Message)" }; Start-Sleep -Seconds 1 }
  }
  try { $siteState = [string]$site.State } catch { $siteState = '' }
  if ($siteState -ne 'Started') {
    try { $null = $site.Start(); Write-Ok "เปิด site $($site.Name)" } catch { Write-Warn "เปิด site $($site.Name) ไม่ได้: $($_.Exception.Message) — เปิดเองใน IIS Manager" }
  }
  if ($probe) { Test-AppResponds $probe $probeHost }

  $hasHttps = @($site.Bindings | Where-Object { $_.Protocol -eq 'https' }).Count -gt 0
  $certNote = if ($hasHttps) { '' } else {
    "`n    - site ยังไม่มี https: ขอใบรับรองด้วย win-acme (wacs.exe แบบ administrator → N → เลือก site '$($site.Name)')`n      หรือ IIS Manager → site → Bindings → Add https :443 ใช้ใบรับรองของบริษัท"
  }
  Write-Host @"

  ✔ IIS รันระบบแล้ว — ไม่ต้องใช้ service / install\2-services.bat
    - เปิด $siteUrl ต้องเห็นหน้า login (IIS เปิด web + api ให้เองเมื่อมีคำขอแรก และหลังรีสตาร์ทเครื่อง)$certNote
    - log: $iisLogs\web_*.log (web) และ $iisLogs\api.log (api)
    - อัปเดตเวอร์ชันใหม่: git pull แล้ว .\build.ps1 (Run as administrator) — หยุด/เปิด app pool ให้เอง
    - มีปัญหากับ site อื่น: คืนค่า IIS ทั้งหมดด้วย $inetsrv\appcmd.exe restore backup $iisBackup
"@ -ForegroundColor Green
}

Write-Host ("`n✔ เสร็จ ({0:m\:ss} นาที)`n" -f $Clock.Elapsed) -ForegroundColor Green
Exit-Build 0
