<#
.SYNOPSIS
  ตรวจฐานข้อมูล PostgreSQL บนเซิร์ฟเวอร์: ติดตั้งโปรแกรมหรือยัง, service ทำงานไหม, เปิดพอร์ตไหน,
  api\.env ชี้ถูกที่ไหม และ login เข้าฐานข้อมูลได้จริงหรือไม่

.DESCRIPTION
  อ่านอย่างเดียว — ไม่ติดตั้ง ไม่เปิด/ปิด service ไม่แก้ไฟล์ ไม่เขียนฐานข้อมูล
  ไม่แสดงรหัสผ่าน (อ่านจาก api\.env แล้วส่งให้ psql ทาง PGPASSWORD เท่านั้น)

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\check-db.ps1
#>
[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8

$Root = $PSScriptRoot
$Api = Join-Path $Root 'api'
$script:Bad = 0
$script:Todo = New-Object System.Collections.Generic.List[string]

function Write-Head([string]$Text) { Write-Host "`n▶ $Text" -ForegroundColor Cyan }
function Write-Ok([string]$Text) { Write-Host "  ✔ $Text" -ForegroundColor Green }
function Write-Warn([string]$Text) { Write-Host "  ⚠ $Text" -ForegroundColor Yellow }
function Write-Bad([string]$Text, [string]$Fix) {
  $script:Bad++
  Write-Host "  ✖ $Text" -ForegroundColor Red
  if ($Fix -and -not $script:Todo.Contains($Fix)) { $script:Todo.Add($Fix) }
}
function Write-Info([string]$Text) { Write-Host "    $Text" -ForegroundColor Gray }

Write-Host '=== ตรวจฐานข้อมูล PostgreSQL ===' -ForegroundColor White
Write-Host "เครื่อง: $env:COMPUTERNAME   โฟลเดอร์ระบบ: $Root"

# ---------------------------------------------------------------- 1. โปรแกรม
Write-Head '1. โปรแกรม PostgreSQL ติดตั้งหรือยัง'
$installs = @()
foreach ($key in Get-ChildItem 'HKLM:\SOFTWARE\PostgreSQL\Installations' -ErrorAction SilentlyContinue) {
  $p = Get-ItemProperty $key.PSPath
  $installs += [pscustomobject]@{ Version = $p.Version; Bin = Join-Path $p.'Base Directory' 'bin'; Data = $p.'Data Directory'; Service = $p.'Service ID' }
}
# ติดตั้งแบบไม่ลง registry (zip) — ดูใน Program Files
foreach ($dir in Get-ChildItem "$env:ProgramFiles\PostgreSQL\*\bin" -Directory -ErrorAction SilentlyContinue) {
  if (-not ($installs | Where-Object { $_.Bin -eq $dir.FullName })) {
    $installs += [pscustomobject]@{ Version = $dir.Parent.Name; Bin = $dir.FullName; Data = Join-Path $dir.Parent.FullName 'data'; Service = $null }
  }
}
$installs = @($installs | Sort-Object { [int](([string]$_.Version) -replace '\D.*$', '') } -Descending)

if ($installs.Count -gt 0) {
  foreach ($i in $installs) {
    Write-Ok "PostgreSQL $($i.Version)  ($($i.Bin))"
    if ($i.Data) { Write-Info "โฟลเดอร์ข้อมูล: $($i.Data)" }
  }
  $major = [int](([string]$installs[0].Version) -replace '\D.*$', '')
  if ($major -lt 16) { Write-Warn "รุ่น $($installs[0].Version) เก่ากว่าที่แนะนำ (16 หรือ 17)" }
} else {
  Write-Bad 'ไม่พบโปรแกรม PostgreSQL บนเครื่องนี้' `
    'ติดตั้ง PostgreSQL 17 (https://www.enterprisedb.com/downloads/postgres-postgresql-downloads) — ตอนติดตั้งใช้พอร์ต 5432, จดรหัสผ่านผู้ใช้ postgres, Locale เลือก "C" หรือ "Thai, Thailand" ได้ (ฐานข้อมูลจะสร้างเป็น UTF8 ในขั้นต่อไป)'
}

$psql = $null
foreach ($i in $installs) { $c = Join-Path $i.Bin 'psql.exe'; if (Test-Path $c) { $psql = $c; break } }
if (-not $psql) { $c = Get-Command psql.exe -ErrorAction SilentlyContinue; if ($c) { $psql = $c.Source } }
if ($psql) { Write-Ok "psql: $psql" } elseif ($installs.Count -gt 0) { Write-Warn 'ไม่พบ psql.exe (ติดตั้งแบบไม่มี Command Line Tools?) — ข้ามการทดสอบ login' }

$devData = Join-Path $Api '.pgdata'
if (Test-Path (Join-Path $devData 'PG_VERSION')) {
  Write-Warn "พบฐานข้อมูลทดลองของนักพัฒนา ($devData) — ใช้กับ npm run db (พอร์ต 5433) เท่านั้น ไม่ใช่สำหรับใช้งานจริง"
}

# ---------------------------------------------------------------- 2. service
Write-Head '2. Windows service ของ PostgreSQL'
$services = @(Get-CimInstance Win32_Service -ErrorAction SilentlyContinue |
    Where-Object { $_.Name -like 'postgresql*' -or $_.PathName -match 'pg_ctl' })
if ($services.Count -eq 0) {
  if ($installs.Count -gt 0) {
    Write-Bad 'มีโปรแกรม แต่ไม่มี service ของ PostgreSQL' 'ลงทะเบียน service: ติดตั้ง PostgreSQL ใหม่ด้วยตัวติดตั้งของ EDB (สร้าง service ให้เอง) หรือใช้ pg_ctl register'
  } else { Write-Info '(ไม่มี — เพราะยังไม่ได้ติดตั้งโปรแกรม)' }
}
foreach ($s in $services) {
  $line = "$($s.Name)  สถานะ: $($s.State)  เริ่มเอง: $($s.StartMode)"
  if ($s.State -eq 'Running') { Write-Ok $line } else {
    Write-Bad $line "เปิด service: PowerShell แบบ Run as administrator → Start-Service $($s.Name)"
  }
  if ($s.StartMode -ne 'Auto') {
    Write-Warn "$($s.Name) ไม่ได้ตั้งให้เปิดเองตอนเปิดเครื่อง"
    $script:Todo.Add("ตั้งให้เปิดเอง: Set-Service $($s.Name) -StartupType Automatic (Run as administrator)")
  }
}

# ---------------------------------------------------------------- 3. พอร์ต
Write-Head '3. พอร์ตที่ PostgreSQL เปิดรับอยู่'
$pgPids = @(Get-Process -Name postgres -ErrorAction SilentlyContinue | ForEach-Object { $_.Id })
$listen = @()
if ($pgPids.Count -gt 0) {
  $listen = @(Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Where-Object { $pgPids -contains $_.OwningProcess } |
      Sort-Object LocalPort, LocalAddress -Unique)
}
$ports = @($listen | ForEach-Object { $_.LocalPort } | Sort-Object -Unique)
if ($listen.Count -gt 0) {
  foreach ($l in $listen) { Write-Ok "$($l.LocalAddress):$($l.LocalPort)" }
} else {
  Write-Bad 'ไม่มีโปรแกรม PostgreSQL เปิดรับการเชื่อมต่ออยู่เลย' 'ให้ PostgreSQL ทำงาน (ติดตั้ง / เปิด service ตามข้อด้านบน)'
}
# พอร์ตที่ตั้งไว้ใน postgresql.conf (กรณี service ยังไม่ทำงาน)
foreach ($i in $installs) {
  $conf = if ($i.Data) { Join-Path $i.Data 'postgresql.conf' } else { $null }
  if ($conf -and (Test-Path $conf)) {
    $m = Select-String -Path $conf -Pattern '^\s*port\s*=\s*(\d+)' | Select-Object -First 1
    $p = if ($m) { $m.Matches[0].Groups[1].Value } else { '5432 (ค่าเริ่มต้น)' }
    Write-Info "PostgreSQL $($i.Version) ตั้งพอร์ตไว้: $p"
  }
}

# ---------------------------------------------------------------- 4. api\.env
Write-Head '4. ค่าใน api\.env (DATABASE_URL)'
$envFile = Join-Path $Api '.env'
$db = $null
if (-not (Test-Path $envFile)) {
  Write-Bad 'ไม่พบ api\.env' 'สร้าง api\.env ด้วย install\1-setup.bat'
} else {
  $url = $null
  foreach ($line in Get-Content $envFile -Encoding UTF8) {
    if ($line -match '^\s*DATABASE_URL\s*=\s*(.*?)\s*$') { $url = $Matches[1] -replace '^"(.*)"$', '$1' }
  }
  if (-not $url -or $url -notmatch '^postgres(?:ql)?://(?:([^:@/]*)(?::([^@/]*))?@)?(\[[^\]]+\]|[^:/?]+)(?::(\d+))?/([^?]+)') {
    Write-Bad 'api\.env ไม่มี DATABASE_URL ที่อ่านได้' 'สร้าง api\.env ใหม่ด้วย install\1-setup.bat'
  } else {
    $db = @{
      User     = [Uri]::UnescapeDataString($Matches[1])
      Password = [Uri]::UnescapeDataString($Matches[2])
      Host     = $Matches[3].Trim('[', ']')
      Port     = if ($Matches[4]) { [int]$Matches[4] } else { 5432 }
      Name     = [Uri]::UnescapeDataString($Matches[5])
    }
    # ไม่แสดงรหัสผ่าน
    Write-Info "host: $($db.Host)   port: $($db.Port)   ฐานข้อมูล: $($db.Name)   ผู้ใช้: $($db.User)   รหัสผ่าน: $(if ($db.Password) { '(ตั้งแล้ว)' } else { '(ว่าง)' })"
    $local = $db.Host -in @('localhost', '127.0.0.1', '::1', $env:COMPUTERNAME)
    if ($db.Port -eq 5433 -and $local) {
      Write-Bad 'DATABASE_URL ชี้ไปที่ localhost:5433 = ฐานข้อมูลทดลองของเครื่องพัฒนา (npm run db) — api\.env นี้คัดลอกมาจากเครื่องพัฒนา' `
        'สร้าง api\.env ของเซิร์ฟเวอร์ใหม่ด้วย install\1-setup.bat (ตอบ host localhost, port ตามข้อ 3, ชื่อฐานข้อมูล/ผู้ใช้/รหัสที่สร้างตาม DEPLOY.md ข้อ 3)'
    }
    if ($local -and $ports.Count -gt 0 -and $ports -notcontains $db.Port) {
      Write-Bad "PostgreSQL บนเครื่องนี้เปิดที่พอร์ต $($ports -join ', ') แต่ DATABASE_URL ใช้พอร์ต $($db.Port)" `
        "แก้พอร์ตใน DATABASE_URL ให้เป็น $($ports[0]) (หรือรัน install\1-setup.bat ใหม่)"
    }
    $tcp = New-Object System.Net.Sockets.TcpClient
    try { $reach = $tcp.ConnectAsync($db.Host, $db.Port).Wait(3000) -and $tcp.Connected } catch { $reach = $false } finally { $tcp.Close() }
    if ($reach) { Write-Ok "เชื่อมต่อ $($db.Host):$($db.Port) ได้" } else { Write-Bad "เชื่อมต่อ $($db.Host):$($db.Port) ไม่ได้" $null }
  }
}

# ---------------------------------------------------------------- 5. login + ฐานข้อมูล
Write-Head '5. login เข้าฐานข้อมูลด้วยค่าใน api\.env'
function Invoke-Psql([string]$Sql) {
  $ErrorActionPreference = 'Continue'
  $out = & $psql -X -A -t -w -h $db.Host -p ([string]$db.Port) -U $db.User -d $db.Name -c $Sql 2>&1 |
    ForEach-Object { if ($_ -is [Management.Automation.ErrorRecord]) { $_.Exception.Message } else { [string]$_ } }
  [pscustomobject]@{ Ok = ($LASTEXITCODE -eq 0); Text = (($out | Where-Object { $_ }) -join "`n").Trim() }
}
if (-not $db) {
  Write-Info '(ข้าม — ไม่มี DATABASE_URL)'
} elseif (-not $psql) {
  Write-Info '(ข้าม — ไม่พบ psql.exe)'
} elseif (-not $reach) {
  Write-Info '(ข้าม — เชื่อมต่อพอร์ตไม่ได้)'
} else {
  $env:PGPASSWORD = $db.Password
  $env:PGCONNECT_TIMEOUT = '5'
  try {
    $r = Invoke-Psql 'select version()'
    if ($r.Ok) {
      Write-Ok "login ได้ — $(($r.Text -split ',')[0])"
      $enc = (Invoke-Psql 'show server_encoding').Text
      if ($enc -eq 'UTF8') { Write-Ok 'ฐานข้อมูลเป็น UTF8' }
      else { Write-Bad "ฐานข้อมูลเป็น $enc — ต้องเป็น UTF8 (ภาษาไทยจะเพี้ยน)" "สร้างฐานข้อมูลใหม่แบบ UTF8: CREATE DATABASE $($db.Name) OWNER $($db.User) ENCODING 'UTF8' TEMPLATE template0;" }

      $mig = Invoke-Psql 'select count(*) from _prisma_migrations where finished_at is not null'
      if ($mig.Ok) { Write-Ok "สร้างตารางแล้ว (migration สำเร็จ $($mig.Text) รายการ)" }
      else { Write-Warn 'ยังไม่มีตาราง — ฐานข้อมูลว่าง (ปกติสำหรับติดตั้งใหม่: install\1-setup.bat จะสร้างตาราง + ข้อมูลตั้งต้นให้)' }
      if ($mig.Ok) {
        $users = Invoke-Psql 'select count(*) from users'
        $reqs = Invoke-Psql 'select count(*) from requests'
        if ($users.Ok -and [int]$users.Text -gt 0) { Write-Ok "มีผู้ใช้ $($users.Text) บัญชี, คำขอ $($reqs.Text) รายการ" }
        else { Write-Warn 'มีตารางแต่ยังไม่มีผู้ใช้ — ยังไม่ได้ seed (รัน install\1-setup.bat)' }
      }
    } else {
      $t = $r.Text
      Write-Bad 'login ไม่ได้' $null
      Write-Info ((($t -split "`n") | Select-Object -First 2) -join ' ')
      if ($t -match 'password authentication failed') {
        $script:Todo.Add("ผู้ใช้หรือรหัสผ่านใน DATABASE_URL ไม่ตรงกับใน PostgreSQL — ตั้งรหัสใหม่ใน psql (ผู้ใช้ postgres): ALTER USER $($db.User) WITH PASSWORD '...'; แล้วรัน install\1-setup.bat ใส่รหัสเดียวกัน")
      } elseif ($t -match 'role ".*" does not exist') {
        $script:Todo.Add("ยังไม่มีผู้ใช้ $($db.User) ในฐานข้อมูล — สร้างตาม DEPLOY.md ข้อ 3: CREATE USER $($db.User) WITH PASSWORD '...';")
      } elseif ($t -match 'database ".*" does not exist') {
        $script:Todo.Add("ยังไม่มีฐานข้อมูล $($db.Name) — สร้างตาม DEPLOY.md ข้อ 3: CREATE DATABASE $($db.Name) OWNER $($db.User) ENCODING 'UTF8' TEMPLATE template0;")
      } elseif ($t -match 'pg_hba\.conf') {
        $script:Todo.Add('PostgreSQL ไม่อนุญาตให้เชื่อมจากที่อยู่นี้ — เพิ่มบรรทัดใน pg_hba.conf (เช่น host all all 127.0.0.1/32 scram-sha-256) แล้ว restart service')
      } else {
        $script:Todo.Add('ดูข้อความ error ของ psql ด้านบน')
      }
    }
  } finally {
    Remove-Item Env:PGPASSWORD, Env:PGCONNECT_TIMEOUT -ErrorAction SilentlyContinue
  }
}

# ---------------------------------------------------------------- สรุป
Write-Host ''
if ($script:Bad -eq 0) {
  Write-Host '✔ ฐานข้อมูลพร้อมใช้งาน — รัน .\build.ps1 ต่อได้' -ForegroundColor Green
} else {
  Write-Host "✖ พบปัญหา $($script:Bad) ข้อ — สิ่งที่ต้องทำ (ตามลำดับ):" -ForegroundColor Red
}
$n = 0
foreach ($t in $script:Todo) { $n++; Write-Host "  $n) $t" -ForegroundColor Yellow }
if ($script:Bad -gt 0 -and ($installs.Count -eq 0 -or -not $db -or $db.Port -eq 5433)) {
  Write-Host @"

  ทางลัด — ให้สคริปต์ทำให้ทั้งหมด (PowerShell แบบ Run as administrator):
    .\build.ps1 -SetupDb -PublicUrl https://<โดเมน>
    (ติดตั้ง PostgreSQL ถ้ายังไม่มี, สร้างผู้ใช้ + ฐานข้อมูล, ย้ายข้อมูลเดิม, เขียน api\.env แล้ว build)

  หรือทำเอง:
    ก) ติดตั้ง PostgreSQL 16/17 (พอร์ต 5432) → ข) เปิด SQL Shell (psql) เข้าด้วยผู้ใช้ postgres แล้วรัน
         CREATE USER visitor WITH PASSWORD 'ตั้งรหัสยาวๆ';
         CREATE DATABASE visitor_permit OWNER visitor ENCODING 'UTF8' TEMPLATE template0;
    ค) รัน install\1-setup.bat (ใส่ host localhost, port 5432, visitor_permit, visitor, รหัสที่ตั้ง) → ง) รัน .\check-db.ps1 อีกครั้ง
"@ -ForegroundColor Yellow
}
Write-Host ''
exit ([int]($script:Bad -gt 0))
