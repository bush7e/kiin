<#
.SYNOPSIS
  ติดตั้ง PostgreSQL + สร้างฐานข้อมูลของระบบ + ย้ายข้อมูลเดิมเข้าไป + เขียนค่าเชื่อมต่อลง api\.env

.DESCRIPTION
  ทำตามลำดับ (รันซ้ำได้ ไม่ลบ ไม่ทับข้อมูลที่มีอยู่):
    1. ยังไม่มี PostgreSQL → ติดตั้งให้ (ดาวน์โหลดตัวติดตั้งของ EnterpriseDB, ตรวจลายเซ็น, ติดตั้งแบบไม่ถาม)
       รหัสผู้ใช้ postgres สุ่มให้และเก็บไว้ใน api\.env (POSTGRES_PASSWORD) — มีอยู่แล้วแต่ไม่รู้รหัส สคริปต์จะถาม
    2. สร้างผู้ใช้ visitor (รหัสสุ่ม) และฐานข้อมูล visitor_permit แบบ UTF-8
    3. ย้ายข้อมูลเดิมเข้าฐานข้อมูลใหม่ (เฉพาะเมื่อฐานข้อมูลใหม่ยังว่าง):
         - จาก -DumpFile (ไฟล์ที่ส่งออกด้วย -Export จากเครื่องอื่น) พร้อมไฟล์แนบ (…-uploads.zip ข้างกัน)
         - หรือจาก DATABASE_URL เดิมใน api\.env เช่น ฐานข้อมูลทดลองพอร์ต 5433 (api\.pgdata — เปิดให้ชั่วคราวแล้วปิด)
    4. แก้ DATABASE_URL ใน api\.env ให้ชี้ฐานข้อมูลใหม่ (สำรองไฟล์เดิมเป็น api\.env.bak-วันที่ ก่อน)
       ใส่ -PublicUrl ด้วยถ้าต้องการตั้ง NODE_ENV=production, HOST=127.0.0.1, PUBLIC_URL และ JWT_SECRET ให้พร้อมใช้งานจริง
    5. login ด้วยค่าใหม่ แล้วนับผู้ใช้/คำขอ เทียบกับต้นทาง

  ไม่แสดงรหัสผ่านใด ๆ บนจอและใน log

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\setup-db.ps1 -PublicUrl https://visitor.surinsugar.com
  บนเซิร์ฟเวอร์ (Run as administrator): ติดตั้ง + สร้างฐานข้อมูล + ย้ายข้อมูลจาก DATABASE_URL เดิม + ตั้ง .env

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\setup-db.ps1 -Export
  บนเครื่องเดิม: ส่งออกข้อมูลเป็น backup\visitor-export-*.dump (+ -uploads.zip) เพื่อนำไปเซิร์ฟเวอร์

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\setup-db.ps1 -DumpFile D:\visitor-export-20261215-140000.dump
  บนเซิร์ฟเวอร์: ติดตั้ง + สร้างฐานข้อมูล + นำเข้าข้อมูลจากไฟล์ที่ส่งออกมา
#>
[CmdletBinding()]
param(
  # ส่งออกข้อมูลจาก DATABASE_URL ปัจจุบันเป็นไฟล์ แล้วจบ (ไม่ติดตั้ง ไม่แก้ .env)
  [switch]$Export,
  # ไฟล์ .dump ที่ได้จาก -Export (ย้ายข้อมูลจากเครื่องอื่น)
  [string]$DumpFile,
  # ที่อยู่เว็บ เช่น https://visitor.surinsugar.com — ตั้ง NODE_ENV/HOST/PUBLIC_URL/JWT_SECRET ใน .env ให้ด้วย
  [string]$PublicUrl,
  # ตัวติดตั้ง PostgreSQL ที่ดาวน์โหลดไว้แล้ว (เครื่องที่ไม่มีอินเทอร์เน็ต) — หรือวางไว้ใน install\postgresql-*-windows-x64.exe
  [string]$Installer,
  # รุ่นที่ดาวน์โหลดเมื่อยังไม่มี PostgreSQL
  [string]$PgVersion = '17.11-2',
  # พอร์ตของ PostgreSQL (ปกติใช้พอร์ตของตัวที่ติดตั้งอยู่แล้ว)
  [int]$Port = 5432,
  [string]$DbName = 'visitor_permit',
  [string]$DbUser = 'visitor',
  # ไฟล์ .env ที่จะแก้ (ปกติ api\.env)
  [string]$EnvFile,
  # ใช้โดย build.ps1: ไม่เขียน log แยก, คืนผลเป็น object
  [switch]$NoLog,
  [switch]$PassThru
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
# SQL ที่ส่งเข้า psql ทาง stdin ต้องไม่มี BOM (psql อ่าน BOM เป็นส่วนหนึ่งของคำสั่ง → syntax error)
# PowerShell 5.1 ใส่ BOM ตาม [Console]::InputEncoding — ตั้งเป็น UTF-8 ไม่มี BOM แล้วคืนค่าเดิมตอนจบ
$script:OldInputEncoding = [Console]::InputEncoding
[Console]::InputEncoding = New-Object Text.UTF8Encoding $false
$OutputEncoding = New-Object Text.UTF8Encoding $false
$ProgressPreference = 'SilentlyContinue'

$Root = $PSScriptRoot
$Api = Join-Path $Root 'api'
$LogDir = Join-Path $Root 'logs'
$BackupDir = Join-Path $Root 'backup'
if (-not $EnvFile) { $EnvFile = Join-Path $Api '.env' }
$Stamp = '{0:yyyyMMdd-HHmmss}' -f (Get-Date)

$script:DevDb = $null        # ฐานข้อมูลเดิมที่สคริปต์เปิดชั่วคราว — ปิดให้ก่อนจบเสมอ
$script:LogFile = $null
$script:IsAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole(
  [Security.Principal.WindowsBuiltInRole]::Administrator)

function Write-Step([string]$Text) { Write-Host "`n▶ $Text" -ForegroundColor Cyan }
function Write-Ok([string]$Text) { Write-Host "  ✔ $Text" -ForegroundColor Green }
function Write-Warn([string]$Text) { Write-Host "  ⚠ $Text" -ForegroundColor Yellow }

function Exit-Setup([int]$Code) {
  Stop-DevDb
  try { [Console]::InputEncoding = $script:OldInputEncoding } catch { }
  if ($script:LogFile) {
    Write-Host "บันทึกการทำงาน: $script:LogFile" -ForegroundColor DarkGray
    try { Stop-Transcript | Out-Null } catch { }
  }
  exit $Code
}
function Stop-Setup([string]$Text) {
  Write-Host "`n✖ $Text`n" -ForegroundColor Red
  Exit-Setup 1
}
trap { Stop-Setup "เกิดข้อผิดพลาด: $($_.Exception.Message)" }

# รันโปรแกรมภายนอก (psql, pg_dump, pg_restore, pg_ctl) คืน Ok + ข้อความ — รหัสผ่านส่งทาง PGPASSWORD เท่านั้น
function Invoke-Tool {
  param([string]$Exe, [string[]]$Arguments, [string]$Password, [string]$InputText)
  $ErrorActionPreference = 'Continue'
  $env:PGPASSWORD = $Password
  $env:PGCONNECT_TIMEOUT = '5'
  try {
    if ($InputText) { $lines = $InputText | & $Exe @Arguments 2>&1 } else { $lines = & $Exe @Arguments 2>&1 }
    $code = $LASTEXITCODE
  } finally { Remove-Item Env:PGPASSWORD, Env:PGCONNECT_TIMEOUT -ErrorAction SilentlyContinue }
  $text = @($lines | ForEach-Object { if ($_ -is [Management.Automation.ErrorRecord]) { $_.Exception.Message } else { [string]$_ } } |
      Where-Object { $_ -ne '' })
  [pscustomobject]@{ Ok = ($code -eq 0); Text = ($text -join "`n").Trim() }
}

# SQL ส่งทาง stdin (ไม่ให้รหัสผ่านใน CREATE ROLE ไปโผล่ใน command line ของ process)
function Invoke-Sql([hashtable]$Db, [string]$Sql, [string]$Database) {
  $name = if ($Database) { $Database } else { $Db.Name }
  Invoke-Tool -Exe $script:Psql -Password $Db.Password -InputText $Sql -Arguments @(
    '-X', '-A', '-t', '-q', '-w', '-v', 'ON_ERROR_STOP=1', '-h', $Db.Host, '-p', [string]$Db.Port, '-U', $Db.User, '-d', $name, '-f', '-')
}

function New-Secret([int]$Bytes) {
  $b = New-Object byte[] $Bytes
  [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b)
  -join ($b | ForEach-Object { $_.ToString('x2') })
}

function ConvertFrom-DbUrl([string]$Url) {
  $m = [regex]::Match([string]$Url, '^postgres(?:ql)?://(?:([^:@/]*)(?::([^@/]*))?@)?(\[[^\]]+\]|[^:/?]+)(?::(\d+))?/([^?]+)')
  if (-not $m.Success) { return $null }
  @{
    User     = [Uri]::UnescapeDataString($m.Groups[1].Value)
    Password = [Uri]::UnescapeDataString($m.Groups[2].Value)
    Host     = $m.Groups[3].Value.Trim('[', ']')
    Port     = if ($m.Groups[4].Success) { [int]$m.Groups[4].Value } else { 5432 }
    Name     = [Uri]::UnescapeDataString($m.Groups[5].Value)
  }
}
function Test-LocalDb([hashtable]$Db) { $Db.Host -in @('localhost', '127.0.0.1', '::1') }
function Test-Port([string]$HostName, [int]$PortNo) {
  $tcp = New-Object System.Net.Sockets.TcpClient
  try { return ($tcp.ConnectAsync($HostName, $PortNo).Wait(3000) -and $tcp.Connected) } catch { return $false } finally { $tcp.Close() }
}

# PostgreSQL ที่ติดตั้งในเครื่อง (รุ่นใหม่สุดก่อน) — ต้องมี psql, pg_dump, pg_restore
function Find-Postgres {
  $bins = @()
  foreach ($k in @(Get-ChildItem 'HKLM:\SOFTWARE\PostgreSQL\Installations' -ErrorAction SilentlyContinue)) {
    $base = (Get-ItemProperty $k.PSPath -ErrorAction SilentlyContinue).'Base Directory'
    if ($base) { $bins += (Join-Path $base 'bin') }
  }
  $bins += @(Get-ChildItem "$env:ProgramFiles\PostgreSQL\*\bin" -Directory -ErrorAction SilentlyContinue | ForEach-Object { $_.FullName })
  $found = foreach ($b in ($bins | Select-Object -Unique)) {
    $dump = Join-Path $b 'pg_dump.exe'
    if ((Test-Path $dump) -and (Test-Path (Join-Path $b 'psql.exe')) -and (Test-Path (Join-Path $b 'pg_restore.exe'))) {
      $v = ((& $dump --version) | Select-Object -First 1) -replace '^.*\)\s*', ''   # "pg_dump (PostgreSQL) 17.11" → 17.11
      [pscustomobject]@{ Bin = $b; Version = $v; Major = [int]($v -replace '\D.*$', '') }
    }
  }
  @($found | Sort-Object Major -Descending)
}

# service ของ PostgreSQL + พอร์ตที่ตัวติดตั้ง EnterpriseDB บันทึกไว้ใน registry
function Get-PgService {
  $all = @(Get-CimInstance Win32_Service -Filter "Name LIKE 'postgresql%'" -ErrorAction SilentlyContinue | Sort-Object Name -Descending)
  $pick = @($all | Where-Object { $_.State -eq 'Running' }) + @($all | Where-Object { $_.State -ne 'Running' }) | Select-Object -First 1
  if (-not $pick) { return $null }
  $reg = Get-ItemProperty "HKLM:\SOFTWARE\PostgreSQL\Services\$($pick.Name)" -ErrorAction SilentlyContinue
  [pscustomobject]@{ Name = $pick.Name; State = $pick.State; Port = if ($reg -and $reg.Port) { [int]$reg.Port } else { $null } }
}

function New-BackupDir {
  if (Test-Path $BackupDir) { return }
  New-Item -ItemType Directory -Force $BackupDir | Out-Null
  # ไฟล์สำรองมีข้อมูลส่วนบุคคล (เลขบัตร) — ให้เฉพาะ Administrators และ SYSTEM เปิดได้
  if ($script:IsAdmin) { & icacls $BackupDir /inheritance:r /grant:r '*S-1-5-32-544:(OI)(CI)F' '*S-1-5-18:(OI)(CI)F' /Q | Out-Null }
}

function Get-DataSummary([hashtable]$Db) {
  $r = Invoke-Sql $Db "select (select count(*) from users) || '|' || (select count(*) from requests)"
  if ($r.Ok -and $r.Text -match '^(\d+)\|(\d+)$') { return "ผู้ใช้ $($Matches[1]) บัญชี, คำขอ $($Matches[2]) รายการ" }
  $null
}

# ---------------------------------------------------------------- ฐานข้อมูลเดิม (api\.pgdata) เปิดชั่วคราว
function Start-DevDb([hashtable]$Src) {
  $data = Join-Path $Api '.pgdata'
  if (-not (Test-LocalDb $Src) -or -not (Test-Path (Join-Path $data 'PG_VERSION'))) { return $false }
  $major = [int]((Get-Content (Join-Path $data 'PG_VERSION') -TotalCount 1).Trim())
  # ใช้ pg_ctl รุ่นหลักเดียวกับข้อมูล: ของ PostgreSQL ที่ติดตั้ง หรือของ embedded-postgres ใน api\node_modules
  $ctl = $null
  if ($script:Pg -and $script:Pg.Major -eq $major) { $ctl = Join-Path $script:Pg.Bin 'pg_ctl.exe' }
  if (-not $ctl -or -not (Test-Path $ctl)) {
    $ctl = Join-Path $Api 'node_modules\@embedded-postgres\windows-x64\native\bin\pg_ctl.exe'
    if (-not (Test-Path $ctl)) {
      Stop-Setup "พบข้อมูลเดิมใน api\.pgdata (PostgreSQL $major) แต่ไม่มีโปรแกรมเปิด — รัน 'cd api; npm ci' ก่อน แล้วรันสคริปต์นี้ใหม่"
    }
  }
  Write-Step "เปิดฐานข้อมูลเดิม (api\.pgdata) ชั่วคราวที่พอร์ต $($Src.Port)"
  New-Item -ItemType Directory -Force $LogDir | Out-Null
  $log = Join-Path $LogDir "dev-db-$Stamp.log"
  # เรียกตรง ๆ ไม่ดักผลลัพธ์: postgres ที่ pg_ctl เปิดจะถือ pipe ไว้ ทำให้ PowerShell ค้างรอ
  $psi = New-Object Diagnostics.ProcessStartInfo $ctl, ('start -D "{0}" -o "-p {1}" -w -t 60 -l "{2}"' -f $data, $Src.Port, $log)
  $psi.UseShellExecute = $false
  $psi.CreateNoWindow = $true
  $p = [Diagnostics.Process]::Start($psi)
  if (-not $p.WaitForExit(90000) -or $p.ExitCode -ne 0) { Stop-Setup "เปิดฐานข้อมูลเดิมไม่ได้ — ดู $log" }
  $script:DevDb = @{ Ctl = $ctl; Data = $data }
  Write-Ok 'เปิดแล้ว (ปิดให้เมื่อสำรองเสร็จ)'
  $true
}
function Stop-DevDb {
  if (-not $script:DevDb) { return }
  $r = Invoke-Tool -Exe $script:DevDb.Ctl -Arguments @('stop', '-D', $script:DevDb.Data, '-m', 'fast', '-w')
  if ($r.Ok) { Write-Ok 'ปิดฐานข้อมูลเดิมแล้ว' } else { Write-Warn "ปิดฐานข้อมูลเดิมไม่ได้: $($r.Text)" }
  $script:DevDb = $null
}

# สำรองฐานข้อมูลต้นทางเป็นไฟล์ — คืน $false ถ้าไม่มีต้นทางให้สำรอง (และไม่ได้บังคับ)
function Export-Database([hashtable]$Src, [string]$File, [switch]$Required) {
  $at = '{0}:{1}/{2}' -f $Src.Host, $Src.Port, $Src.Name
  Write-Step "สำรองข้อมูลเดิมจาก $at"
  if (-not (Test-Port $Src.Host $Src.Port)) {
    if (-not (Start-DevDb $Src)) {
      if ($Required) { Stop-Setup "เชื่อมต่อ $at ไม่ได้ และไม่พบข้อมูลใน api\.pgdata — เปิดฐานข้อมูลเดิมก่อน (npm run db) แล้วรันใหม่" }
      Write-Warn "ไม่มีข้อมูลเดิมให้ย้าย (เชื่อมต่อ $at ไม่ได้ และไม่พบ api\.pgdata) — เริ่มด้วยฐานข้อมูลว่าง"
      return $false
    }
  }
  New-BackupDir
  $r = Invoke-Tool -Exe (Join-Path $script:Pg.Bin 'pg_dump.exe') -Password $Src.Password -Arguments @(
    '-Fc', '--no-owner', '--no-privileges', '-w', '-h', $Src.Host, '-p', [string]$Src.Port, '-U', $Src.User, '-d', $Src.Name, '-f', $File)
  if (-not $r.Ok) {
    Remove-Item $File -ErrorAction SilentlyContinue
    Stop-Setup "สำรองข้อมูลเดิมไม่สำเร็จ:`n$($r.Text)`n  (pg_dump $($script:Pg.Version) ต้องเป็นรุ่นเท่ากับหรือใหม่กว่าฐานข้อมูลต้นทาง)"
  }
  $script:SourceSummary = Get-DataSummary $Src
  Stop-DevDb
  Write-Ok ('สำรองแล้ว → {0} ({1:N1} MB){2}' -f $File, ((Get-Item $File).Length / 1MB), $(if ($script:SourceSummary) { " — $script:SourceSummary" }))
  $true
}

function Get-UploadDir {
  $rel = if ($script:Cfg['UPLOAD_DIR']) { $script:Cfg['UPLOAD_DIR'] } else { './uploads' }
  if ([IO.Path]::IsPathRooted($rel)) { return $rel }
  [IO.Path]::GetFullPath((Join-Path $Api $rel))
}

# ---------------------------------------------------------------- api\.env
function Read-EnvFile {
  $script:EnvLines = [IO.File]::ReadAllLines($EnvFile, [Text.Encoding]::UTF8)
  $script:Cfg = @{}
  foreach ($line in $script:EnvLines) {
    if ($line -match '^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*?)\s*$') { $script:Cfg[$Matches[1]] = $Matches[2] -replace '^"(.*)"$', '$1' }
  }
}
# แก้เฉพาะคีย์ที่ระบุ บรรทัดอื่น (ค่า CyberHRM ฯลฯ) คงเดิม — คีย์ที่ยังไม่มีต่อท้ายไฟล์
function Write-EnvValues([Collections.Specialized.OrderedDictionary]$Values, [hashtable]$Comments) {
  $out = New-Object Collections.Generic.List[string]
  $seen = @{}
  foreach ($line in $script:EnvLines) {
    if ($line -match '^\s*([A-Z_][A-Z0-9_]*)\s*=' -and $Values.Contains($Matches[1])) {
      $k = $Matches[1]
      if (-not $seen[$k]) { $out.Add("$k=$($Values[$k])"); $seen[$k] = $true }
    } else { $out.Add($line) }
  }
  foreach ($k in $Values.Keys) {
    if ($seen[$k]) { continue }
    if ($Comments -and $Comments[$k]) { $out.Add(''); $out.Add("# $($Comments[$k])") }
    $out.Add("$k=$($Values[$k])")
  }
  $bak = "$EnvFile.bak-$Stamp"
  Copy-Item $EnvFile $bak
  [IO.File]::WriteAllLines($EnvFile, $out.ToArray(), (New-Object Text.UTF8Encoding $false))
  Write-Ok "แก้ $EnvFile แล้ว: $(@($Values.Keys) -join ', ') (ไฟล์เดิมสำรองไว้ที่ $(Split-Path $bak -Leaf))"
}

# ================================================================= เริ่ม
if (-not $NoLog) {
  try {
    New-Item -ItemType Directory -Force $LogDir | Out-Null
    $script:LogFile = Join-Path $LogDir "setup-db-$Stamp.log"
    Start-Transcript -Path $script:LogFile | Out-Null
  } catch { $script:LogFile = $null }
}

Write-Host '=== ตั้งฐานข้อมูล PostgreSQL ของระบบขออนุญาตให้บุคคลภายนอกเข้าพื้นที่ ===' -ForegroundColor White
if ($Export -and $DumpFile) { Stop-Setup 'ใส่ -Export กับ -DumpFile พร้อมกันไม่ได้' }
if ($DbName -notmatch '^[a-z_][a-z0-9_]*$' -or $DbUser -notmatch '^[a-z_][a-z0-9_]*$') { Stop-Setup '-DbName / -DbUser ใช้ได้เฉพาะ a-z 0-9 _' }
if ($PublicUrl) {
  $PublicUrl = $PublicUrl.TrimEnd('/')
  if ($PublicUrl -notmatch '^https://[^/\s]+(/[\w.~-]+)*$') { Stop-Setup '-PublicUrl ต้องเป็น https://<โดเมน> หรือ https://<โดเมน>/<path> เช่น https://app.surinsugar.com/enter' }
}
if ($DumpFile) {
  if (-not (Test-Path $DumpFile)) { Stop-Setup "ไม่พบไฟล์ $DumpFile" }
  $DumpFile = (Resolve-Path $DumpFile).Path
}

if (-not (Test-Path $EnvFile)) {
  $example = Join-Path $Api '.env.example'
  if ($Export -or -not (Test-Path $example)) { Stop-Setup "ไม่พบ $EnvFile" }
  Copy-Item $example $EnvFile
  Write-Warn 'ยังไม่มี api\.env — สร้างจาก api\.env.example (ค่า CyberHRM ต้องใส่เองภายหลัง)'
}
Read-EnvFile
$oldDb = ConvertFrom-DbUrl $script:Cfg['DATABASE_URL']

# ---------------------------------------------------------------- ส่งออก (เครื่องเดิม)
if ($Export) {
  if (-not $oldDb) { Stop-Setup 'api\.env ไม่มี DATABASE_URL ที่อ่านได้' }
  $script:Pg = Find-Postgres | Select-Object -First 1
  if (-not $script:Pg) {
    Stop-Setup "ส่งออกต้องใช้ pg_dump แต่เครื่องนี้ยังไม่มี PostgreSQL
  ทางเลือก: ติดตั้ง PostgreSQL 17 บนเครื่องนี้ (ไม่ต้องใช้งาน แค่ให้มีโปรแกรม) แล้วรันใหม่
            หรือคัดลอกโฟลเดอร์ api\.pgdata (ตอนปิดฐานข้อมูลแล้ว) กับ api\uploads ไปไว้ที่เดียวกันบนเซิร์ฟเวอร์ แล้วรัน setup-db.ps1 ที่นั่น"
  }
  $script:Psql = Join-Path $script:Pg.Bin 'psql.exe'
  $file = Join-Path $BackupDir "visitor-export-$Stamp.dump"
  $null = Export-Database $oldDb $file -Required
  $uploads = Get-UploadDir
  $zip = $file -replace '\.dump$', '-uploads.zip'
  if ((Test-Path $uploads) -and (Get-ChildItem $uploads -Recurse -File | Select-Object -First 1)) {
    Write-Step 'รวมไฟล์แนบ (แบบฟอร์ม PDF, รูป, วิดีโออบรม)'
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    [IO.Compression.ZipFile]::CreateFromDirectory($uploads, $zip, [IO.Compression.CompressionLevel]::Fastest, $false)
    Write-Ok ('{0} ({1:N1} MB)' -f $zip, ((Get-Item $zip).Length / 1MB))
  } else { Write-Warn "ไม่มีไฟล์แนบใน $uploads" }
  Write-Host @"

  ✔ ส่งออกแล้ว — ไฟล์มีข้อมูลส่วนบุคคล ส่งต่อทางที่ปลอดภัยเท่านั้น แล้วลบทิ้งเมื่อนำเข้าเสร็จ
    คัดลอกไฟล์ .dump (และ -uploads.zip ถ้ามี) ไปไว้โฟลเดอร์เดียวกันบนเซิร์ฟเวอร์ แล้วรันแบบ Run as administrator:
      .\build.ps1 -SetupDb -DumpFile <ที่อยู่ไฟล์ .dump> -PublicUrl https://<โดเมน>
"@ -ForegroundColor Green
  Exit-Setup 0
}

# ---------------------------------------------------------------- 1. PostgreSQL
Write-Step 'PostgreSQL บนเครื่องนี้'
$script:Pg = Find-Postgres | Select-Object -First 1
$svc = Get-PgService
$superPwNew = $null
$tport = if ($PSBoundParameters.ContainsKey('Port')) { $Port } elseif ($svc -and $svc.Port) { $svc.Port } else { $Port }

if (-not $script:Pg -or -not $svc) {
  if (-not $script:IsAdmin) { Stop-Setup 'ยังไม่ได้ติดตั้ง PostgreSQL — การติดตั้งต้องเปิด PowerShell แบบ Run as administrator แล้วรันใหม่' }
  $exe = $Installer
  if (-not $exe) {
    $exe = Get-ChildItem (Join-Path $Root 'install') -Filter 'postgresql-*-windows-x64.exe' -ErrorAction SilentlyContinue |
      Sort-Object Name -Descending | Select-Object -First 1 | ForEach-Object { $_.FullName }
  }
  if (-not $exe) {
    $url = "https://get.enterprisedb.com/postgresql/postgresql-$PgVersion-windows-x64.exe"
    $exe = Join-Path $env:TEMP (Split-Path $url -Leaf)
    if (-not (Test-Path $exe) -or (Get-Item $exe).Length -lt 100MB) {
      Write-Step "ดาวน์โหลด PostgreSQL $PgVersion (ประมาณ 360 MB)"
      Write-Host "    $url" -ForegroundColor DarkGray
      [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
      try { (New-Object Net.WebClient).DownloadFile($url, "$exe.part") }
      catch {
        Stop-Setup "ดาวน์โหลดไม่ได้: $($_.Exception.Message)
  ดาวน์โหลดตัวติดตั้ง Windows x64 เองจาก https://www.enterprisedb.com/downloads/postgres-postgresql-downloads
  แล้วรันใหม่โดยใส่ -Installer <ไฟล์ .exe> (หรือวางไฟล์ไว้ในโฟลเดอร์ install\)"
      }
      Move-Item "$exe.part" $exe -Force
    }
  }
  if (-not (Test-Path $exe)) { Stop-Setup "ไม่พบไฟล์ติดตั้ง $exe" }
  # ติดตั้งเฉพาะไฟล์ที่ลงลายเซ็นโดย EnterpriseDB เท่านั้น
  $sig = Get-AuthenticodeSignature $exe
  if ($sig.Status -ne 'Valid' -or $sig.SignerCertificate.Subject -notmatch 'EnterpriseDB') {
    Stop-Setup "ไฟล์ $exe ไม่มีลายเซ็นที่ถูกต้องของ EnterpriseDB ($($sig.Status)) — ไม่ติดตั้ง"
  }
  Write-Step "ติดตั้ง PostgreSQL ($(Split-Path $exe -Leaf)) พอร์ต $tport — ใช้เวลา 3-10 นาที อย่าปิดหน้าต่างนี้"
  $superPwNew = New-Secret 24
  $p = Start-Process -FilePath $exe -PassThru -ArgumentList @(
    '--mode', 'unattended', '--unattendedmodeui', 'none', '--superpassword', $superPwNew, '--serverport', "$tport",
    '--disable-components', 'pgAdmin,stackbuilder')
  $null = $p.Handle
  $p.WaitForExit()
  if ($p.ExitCode -ne 0) { Stop-Setup "ติดตั้ง PostgreSQL ไม่สำเร็จ (exit $($p.ExitCode)) — ดู log ของตัวติดตั้งใน $env:TEMP (install-postgresql.log)" }
  $script:Pg = Find-Postgres | Select-Object -First 1
  $svc = Get-PgService
  if (-not $script:Pg -or -not $svc) { Stop-Setup 'ติดตั้งเสร็จแต่ไม่พบโปรแกรมหรือ service ของ PostgreSQL — ดู log ของตัวติดตั้งใน %TEMP%' }
  Write-Ok "ติดตั้ง PostgreSQL $($script:Pg.Version) แล้ว"
}
$script:Psql = Join-Path $script:Pg.Bin 'psql.exe'
Write-Ok "PostgreSQL $($script:Pg.Version) ($($script:Pg.Bin))"

if ($svc.State -ne 'Running') {
  if (-not $script:IsAdmin) { Stop-Setup "service $($svc.Name) หยุดอยู่ — เปิด PowerShell แบบ Run as administrator แล้วรันใหม่ (หรือเปิด service ใน services.msc)" }
  Start-Service -Name $svc.Name
}
Set-Service -Name $svc.Name -StartupType Automatic -ErrorAction SilentlyContinue
$up = $false
for ($i = 0; $i -lt 30 -and -not $up; $i++) { $up = Test-Port '127.0.0.1' $tport; if (-not $up) { Start-Sleep -Seconds 2 } }
if (-not $up) { Stop-Setup "service $($svc.Name) ทำงาน แต่ไม่มีใครรับที่พอร์ต $tport — ถ้าตั้งพอร์ตอื่นไว้ ใส่ -Port <พอร์ต>" }
Write-Ok "service $($svc.Name) ทำงาน, พอร์ต $tport"

# ---------------------------------------------------------------- 2. login ผู้ดูแล (postgres)
$super = @{ Host = '127.0.0.1'; Port = $tport; User = 'postgres'; Password = $null; Name = 'postgres' }
$saveSuperPw = $false
foreach ($pw in @($superPwNew, $script:Cfg['POSTGRES_PASSWORD'])) {
  if (-not $pw) { continue }
  $super.Password = $pw
  $r = Invoke-Sql $super 'select 1'
  if ($r.Ok) { $saveSuperPw = [bool]$superPwNew; break }
  $super.Password = $null
  Write-Warn "login ผู้ใช้ postgres ด้วยรหัสที่เก็บไว้ไม่ได้: $(($r.Text -split "`n")[0])"
}
for ($try = 1; -not $super.Password -and $try -le 3; $try++) {
  $sec = Read-Host -AsSecureString 'รหัสผ่านของผู้ใช้ postgres (ที่ตั้งไว้ตอนติดตั้ง PostgreSQL)'
  $plain = [Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec))
  $super.Password = $plain
  $r = Invoke-Sql $super 'select 1'
  if (-not $r.Ok) {
    $super.Password = $null
    if ($r.Text -match 'pg_hba') { Stop-Setup "PostgreSQL ไม่อนุญาตให้เชื่อมจาก 127.0.0.1 — เพิ่มใน pg_hba.conf: host all all 127.0.0.1/32 scram-sha-256 แล้ว restart service" }
    Write-Warn 'รหัสผ่านไม่ถูกต้อง'
  }
}
if (-not $super.Password) { Stop-Setup 'login ผู้ใช้ postgres ไม่ได้ — ถ้าลืมรหัส ให้ IT ตั้งใหม่ (pg_hba.conf ชั่วคราวเป็น trust) แล้วรันใหม่' }
Write-Ok 'login ผู้ใช้ postgres ได้'

# ---------------------------------------------------------------- 3. ผู้ใช้ + ฐานข้อมูลของระบบ
Write-Step "ผู้ใช้ $DbUser และฐานข้อมูล $DbName"
$target = @{ Host = '127.0.0.1'; Port = $tport; User = $DbUser; Password = $null; Name = $DbName }
$roleExists = (Invoke-Sql $super "select count(*) from pg_roles where rolname = '$DbUser'").Text -eq '1'
# DATABASE_URL เดิมชี้มาที่นี่และ login ได้อยู่แล้ว → ใช้รหัสเดิม ไม่เปลี่ยน
if ($roleExists -and $oldDb -and (Test-LocalDb $oldDb) -and $oldDb.Port -eq $tport -and $oldDb.User -eq $DbUser -and $oldDb.Password) {
  $probe = $target.Clone(); $probe.Password = $oldDb.Password
  if ((Invoke-Sql $probe 'select 1' 'postgres').Ok) { $target.Password = $oldDb.Password; Write-Ok "มีผู้ใช้ $DbUser อยู่แล้ว ใช้รหัสเดิมใน api\.env" }
}
if (-not $target.Password) {
  $target.Password = New-Secret 24
  $verb = if ($roleExists) { 'ALTER' } else { 'CREATE' }
  $r = Invoke-Sql $super "$verb ROLE $DbUser WITH LOGIN PASSWORD '$($target.Password)';"
  if (-not $r.Ok) { Stop-Setup "สร้างผู้ใช้ $DbUser ไม่ได้: $($r.Text)" }
  if ($roleExists) { Write-Ok "ตั้งรหัสใหม่ให้ผู้ใช้ $DbUser (รหัสสุ่ม เก็บใน api\.env)" } else { Write-Ok "สร้างผู้ใช้ $DbUser (รหัสสุ่ม เก็บใน api\.env)" }
}

$dbInfo = (Invoke-Sql $super "select pg_encoding_to_char(encoding) from pg_database where datname = '$DbName'").Text
if (-not $dbInfo) {
  # LC 'C' ใช้ได้กับ UTF8 เสมอ — locale ของ Windows ภาษาไทย (874) ใช้กับ UTF8 ไม่ได้
  $r = Invoke-Sql $super "CREATE DATABASE $DbName OWNER $DbUser ENCODING 'UTF8' LC_COLLATE 'C' LC_CTYPE 'C' TEMPLATE template0;"
  if (-not $r.Ok) { Stop-Setup "สร้างฐานข้อมูล $DbName ไม่ได้: $($r.Text)" }
  Write-Ok "สร้างฐานข้อมูล $DbName (UTF8)"
} elseif ($dbInfo -ne 'UTF8') {
  Stop-Setup "มีฐานข้อมูล $DbName อยู่แล้วแต่เป็น $dbInfo (ต้องเป็น UTF8) — สคริปต์ไม่ลบให้: ตรวจว่าไม่มีข้อมูลสำคัญ แล้วลบเอง (DROP DATABASE $DbName;) จากนั้นรันใหม่"
} else { Write-Ok "มีฐานข้อมูล $DbName (UTF8) อยู่แล้ว" }
$r = Invoke-Sql $super "GRANT ALL ON DATABASE $DbName TO $DbUser; GRANT ALL ON SCHEMA public TO $DbUser;" $DbName
if (-not $r.Ok) { Stop-Setup "ให้สิทธิ์ $DbUser ไม่ได้: $($r.Text)" }

# ---------------------------------------------------------------- 4. ย้ายข้อมูล (เฉพาะเมื่อปลายทางยังว่าง)
$tables = [int](Invoke-Sql $super "select count(*) from pg_tables where schemaname = 'public'" $DbName).Text
$sameAsTarget = $oldDb -and (Test-LocalDb $oldDb) -and $oldDb.Port -eq $tport -and $oldDb.Name -eq $DbName
$moved = $false
$script:SourceSummary = $null
if ($tables -gt 0) {
  Write-Step 'ย้ายข้อมูล'
  Write-Ok "ฐานข้อมูล $DbName มีตารางแล้ว $tables ตาราง — ไม่นำข้อมูลอื่นเข้ามาทับ"
  if ($DumpFile) { Write-Warn "ไม่ได้นำเข้า $DumpFile เพราะฐานข้อมูลมีข้อมูลแล้ว (สคริปต์ไม่ลบข้อมูลเดิมให้)" }
} else {
  $dump = $null
  if ($DumpFile) { $dump = $DumpFile }
  elseif ($oldDb -and -not $sameAsTarget) {
    $file = Join-Path $BackupDir "visitor-move-$Stamp.dump"
    if (Export-Database $oldDb $file) { $dump = $file }
  }
  if ($dump) {
    Write-Step "นำข้อมูลเข้า $DbName ← $(Split-Path $dump -Leaf)"
    $r = Invoke-Tool -Exe (Join-Path $script:Pg.Bin 'pg_restore.exe') -Password $target.Password -Arguments @(
      '--no-owner', '--no-privileges', '--no-comments', '--exit-on-error', '--single-transaction', '-w',
      '-h', $target.Host, '-p', [string]$target.Port, '-U', $target.User, '-d', $target.Name, $dump)
    if (-not $r.Ok) {
      Stop-Setup "นำข้อมูลเข้าไม่สำเร็จ (ทำในรายการเดียว ฐานข้อมูลจึงยังว่างเหมือนเดิม — แก้แล้วรันซ้ำได้):`n$($r.Text)"
    }
    $moved = $true
    Write-Ok 'นำข้อมูลเข้าแล้ว'

    # ไฟล์แนบที่ส่งออกมาพร้อมกัน (…-uploads.zip) — ไม่ทับไฟล์ที่มีอยู่
    $zip = $dump -replace '\.dump$', '-uploads.zip'
    if ($DumpFile -and (Test-Path $zip)) {
      $uploads = Get-UploadDir
      Add-Type -AssemblyName System.IO.Compression.FileSystem
      $added = 0; $kept = 0
      $z = [IO.Compression.ZipFile]::OpenRead($zip)
      try {
        foreach ($e in $z.Entries) {
          if (-not $e.Name) { continue }
          $dest = [IO.Path]::GetFullPath((Join-Path $uploads $e.FullName))
          if (-not $dest.StartsWith($uploads.TrimEnd('\') + '\', [StringComparison]::OrdinalIgnoreCase)) { continue }
          if (Test-Path $dest) { $kept++; continue }
          New-Item -ItemType Directory -Force (Split-Path $dest) | Out-Null
          [IO.Compression.ZipFileExtensions]::ExtractToFile($e, $dest)
          $added++
        }
      } finally { $z.Dispose() }
      Write-Ok "ไฟล์แนบ → $uploads (เพิ่ม $added ไฟล์$(if ($kept) { ", มีอยู่แล้ว $kept ไฟล์" }))"
    } elseif ($DumpFile) { Write-Warn "ไม่พบ $(Split-Path $zip -Leaf) ข้างไฟล์ .dump — ไฟล์แนบ (PDF, รูป, วิดีโอ) ต้องคัดลอกไปที่ api\uploads เอง" }
  } elseif (-not $sameAsTarget) {
    Write-Ok 'ฐานข้อมูลใหม่ว่าง — build.ps1 จะสร้างตาราง + ข้อมูลตั้งต้นให้'
  }
}

# ---------------------------------------------------------------- 5. api\.env
Write-Step "เขียนค่าลง $EnvFile"
$values = [ordered]@{}
$comments = @{}
$url = 'postgresql://{0}:{1}@127.0.0.1:{2}/{3}?schema=public' -f [Uri]::EscapeDataString($DbUser), [Uri]::EscapeDataString($target.Password), $tport, $DbName
if ($script:Cfg['DATABASE_URL'] -ne $url) { $values['DATABASE_URL'] = "`"$url`"" }
if ($saveSuperPw) {
  $values['POSTGRES_PASSWORD'] = $super.Password
  $comments['POSTGRES_PASSWORD'] = 'รหัสผู้ใช้ postgres (ผู้ดูแลฐานข้อมูล) — setup-db.ps1 สุ่มให้ตอนติดตั้ง ระบบไม่ได้ใช้ค่านี้ เก็บไว้ให้ IT'
}
if ($PublicUrl) {
  if ($script:Cfg['NODE_ENV'] -ne 'production') { $values['NODE_ENV'] = 'production' }
  if ($script:Cfg['HOST'] -ne '127.0.0.1') { $values['HOST'] = '127.0.0.1' }
  if ($script:Cfg['PUBLIC_URL'] -ne $PublicUrl) { $values['PUBLIC_URL'] = $PublicUrl }
  $jwt = [string]$script:Cfg['JWT_SECRET']
  if ($jwt.Length -lt 32 -or $jwt -eq 'change-this-in-production') { $values['JWT_SECRET'] = "`"$(New-Secret 48)`"" }
}
if ($values.Count -gt 0) { Write-EnvValues $values $comments } else { Write-Ok 'ค่าใน api\.env ตรงอยู่แล้ว ไม่ต้องแก้' }
if (-not $PublicUrl -and $script:Cfg['NODE_ENV'] -ne 'production') {
  Write-Warn 'api\.env ยังไม่ใช่ค่าสำหรับเซิร์ฟเวอร์ (NODE_ENV/PUBLIC_URL) — รันซ้ำโดยใส่ -PublicUrl https://<โดเมน>'
}

# ---------------------------------------------------------------- 6. ตรวจด้วยค่าใหม่
Write-Step 'ตรวจ login ด้วยค่าใหม่ใน api\.env'
$r = Invoke-Sql $target 'select 1'
if (-not $r.Ok) { Stop-Setup "login ด้วยค่าใหม่ไม่ได้: $($r.Text)" }
Write-Ok "login $DbUser@127.0.0.1:$tport/$DbName ได้"
$summary = Get-DataSummary $target
if ($summary) {
  Write-Ok "ข้อมูลในฐานข้อมูลใหม่: $summary"
  if ($moved -and $script:SourceSummary -and $script:SourceSummary -ne $summary) {
    Write-Warn "จำนวนไม่ตรงกับต้นทาง ($script:SourceSummary) — ตรวจก่อนใช้งาน"
  } elseif ($moved -and $script:SourceSummary) { Write-Ok 'จำนวนตรงกับต้นทาง' }
}

Write-Host "`n✔ ฐานข้อมูลพร้อม — ขั้นต่อไป: .\build.ps1 (สร้าง/อัปเดตตาราง แล้ว build)`n" -ForegroundColor Green
$empty = -not $summary -or $summary -match '^ผู้ใช้ 0 '
if ($PassThru) { [pscustomobject]@{ Moved = $moved; Empty = $empty } }
Exit-Setup 0
