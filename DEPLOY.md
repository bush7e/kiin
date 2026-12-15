# คู่มือติดตั้งบนเซิร์ฟเวอร์ (สำหรับฝ่าย IT)

ระบบขออนุญาตให้บุคคลภายนอกเข้าพื้นที่ — บริษัท น้ำตาลสุรินทร์ จำกัด

เอกสารนี้อธิบายการติดตั้งระบบบนเซิร์ฟเวอร์ของบริษัท และเปิดให้ใช้งานผ่านโดเมน (เช่น `https://visitor.surinsugar.com`)
เพื่อให้พนักงาน HR และผู้จัดการฝ่ายใช้งานได้จากนอกบริษัท

> ไฟล์ `README.md` เป็นวิธีรันแบบทดลองบนเครื่องนักพัฒนา — **บนเซิร์ฟเวอร์ให้ทำตามเอกสารนี้แทน**
> (ไม่ใช้ `npm run db` / `npm run dev` / `scripts/https-proxy.mjs` / `scripts/public-tunnel.mjs`)

> ## ⚠️ ต้องมี HTTPS (ใบรับรองจริง) — ไม่งั้นระบบใช้งานไม่ครบ
> - **Login ไม่ได้เลย** เมื่อตั้ง `NODE_ENV=production` (คุกกี้ส่งผ่าน HTTPS เท่านั้น)
> - **กล้องมือถือสแกน QR และ GPS ที่ป้อมเปิดไม่ได้** บนหน้า `http://` และบนใบรับรองแบบ self-signed
> - ต้องเปิดจาก `https://<โดเมน>` ที่มือถือเชื่อถือใบรับรอง (Let's Encrypt หรือ CA ของบริษัทที่ติดตั้งในมือถือแล้ว)
> - ทดสอบก่อนเปิดใช้: มือถือ รปภ. เปิด `https://<โดเมน>/gate` → ต้องเห็นกุญแจ ไม่มีคำเตือน และกล้องเปิดได้
> - ทางสำรองที่ป้อมถ้ากล้องมีปัญหา: ช่อง "พิมพ์เลขที่บนบัตร" (พิมพ์เลขคำขอ เช่น `0044`)

---

## 1. ภาพรวม

```
ผู้ใช้ (มือถือ / คอมพิวเตอร์)
        │  HTTPS :443  (https://<โดเมน>)
        ▼
Reverse proxy (nginx หรือ IIS)  ── ถือใบรับรอง HTTPS
        │  http://127.0.0.1:3000
        ▼
web  — Next.js (หน้าเว็บ)          ── ส่งต่อ /api/* ไปที่ API
        │  http://127.0.0.1:4000
        ▼
api  — NestJS (หลังบ้าน) ──────────► CyberHRM (SQL Server 192.168.20.9:1433) ตรวจรหัสพนักงานตอน login
        │
        ▼
PostgreSQL :5432   +   โฟลเดอร์ไฟล์แนบ (uploads)
```

- เปิดสู่อินเทอร์เน็ต **เฉพาะพอร์ต 443** (และ 80 ไว้ redirect / ขอใบรับรอง) — พอร์ต 3000, 4000, 5432 ต้องเปิดแค่ภายในเครื่อง
- **CyberHRM ห้ามเปิดออกอินเทอร์เน็ต** — เซิร์ฟเวอร์เว็บเป็นตัวกลางตรวจรหัสให้
- ระบบมีงานเบื้องหลัง (ปิดคำขอที่เลยกำหนดทุกชั่วโมง, แจ้งเตือนคนอยู่เกินเวลาทุก 5 นาที) อยู่ใน API — **รัน API ได้ครั้งละ 1 ตัวเท่านั้น**

## 2. สิ่งที่ต้องเตรียม

| รายการ | ข้อกำหนด |
|---|---|
| เครื่องเซิร์ฟเวอร์ | Windows Server หรือ Linux (Ubuntu 22.04/24.04) · 2 CPU · RAM 4 GB · ดิสก์ 50 GB ขึ้นไป (เก็บรูปบัตรประชาชน / รูปถ่ายที่ป้อม) |
| Node.js | 22 LTS ขึ้นไป (ทดสอบกับ 24) |
| PostgreSQL | 16 หรือ 17 — ฐานข้อมูลต้องเป็น **UTF-8** (Windows ภาษาไทยตั้งค่าเริ่มต้นเป็น WIN874 ซึ่งใช้ไม่ได้) |
| โดเมน + HTTPS | ชื่อโดเมนชี้มาที่ IP สาธารณะของบริษัท + ใบรับรอง (Let's Encrypt ฟรีได้) |
| เครือข่าย | เซิร์ฟเวอร์ต้องต่อไปที่ CyberHRM `192.168.20.9:1433` ได้ · ตอนติดตั้งต้องออกอินเทอร์เน็ตได้ (ดาวน์โหลดแพ็กเกจ npm และฟอนต์ Google ตอน build) |
| ข้อมูลจากผู้รับผิดชอบ | ชื่อผู้ใช้ / รหัสผ่านที่ใช้อ่าน CyberHRM (หัวหน้าเป็นผู้ให้ — **ไม่อยู่ในไฟล์ซอร์สโค้ด**) |

## 3. สร้างฐานข้อมูล

ใน `psql` (ผู้ใช้ postgres) — เปลี่ยนรหัสผ่านเป็นค่าที่สุ่มเอง:

```sql
CREATE USER visitor WITH PASSWORD 'ตั้งรหัสยาวๆ';
CREATE DATABASE visitor_permit OWNER visitor ENCODING 'UTF8' TEMPLATE template0;
```

Windows: ข้ามข้อนี้ได้ — `build.ps1 -SetupDb` ติดตั้ง PostgreSQL และสร้างฐานข้อมูลให้ (ดู "ติดตั้งฐานข้อมูล + ย้ายข้อมูลด้วย `setup-db.ps1`" ในข้อ 7)

## ทางลัดบน Windows (แนะนำ) — 3 ไฟล์ในโฟลเดอร์ `install\`

แทนที่จะทำข้อ 4–6 ด้วยมือ ใช้ 3 ไฟล์นี้ตามลำดับ (ดับเบิลคลิก หรือรันใน Command Prompt) — ต้องมี Node.js 22+ และ PostgreSQL (สร้างฐานข้อมูล UTF-8 ไว้แล้วตามข้อ 3) ก่อน

1. `install\1-setup.bat` — ถามค่า (ฐานข้อมูล, https://โดเมน, รหัส CyberHRM) แล้วสร้าง `api/.env` (สุ่ม `JWT_SECRET` ให้เอง; ชุด zip READY ไม่ต้องใส่ค่า CyberHRM เพราะมีให้แล้ว) → ติดตั้ง → สร้างตาราง → seed → นำเข้าแบบฟอร์มและชุดอบรม → build ทำซ้ำได้ ไม่ทับข้อมูลเดิม
2. ให้ IIS รันระบบ: `build.ps1 -IisOnly` (Run as administrator — ข้อ 7) · ไม่มี IIS: `install\2-services.bat` ลงทะเบียน api + web เป็น service ด้วย NSSM แทน
3. ตั้ง HTTPS ที่ IIS ตามข้อ 7 (site เดิมที่มี https แล้วไม่ต้องทำ / site ใหม่ใช้ win-acme) แล้วรัน `install\3-check.bat` — ตรวจ `.env`, ฐานข้อมูล, CyberHRM, service ทั้งสองตัว, HTTPS และบัญชีทดลองที่ยังใช้รหัส 0000 (✔ ผ่าน / ⚠ เตือน / ✖ ต้องแก้)

> สคริปต์ทดสอบบน Windows แล้ว (ติดตั้งจาก zip บนฐานข้อมูลเปล่า) ยกเว้นส่วน service (NSSM) และ HTTPS ซึ่งขึ้นกับเซิร์ฟเวอร์จริง
> ถ้าใช้ Linux ทำตามข้อ 4–6 ด้านล่างแทน

## 4. วางโค้ดและตั้งค่า

แตกไฟล์ zip ซอร์สโค้ดไว้ เช่น `/opt/visitor-permit` (Linux) หรือ `D:\visitor-permit` (Windows) — จะได้โฟลเดอร์ `api/` และ `web/`

คัดลอก `api/.env.example` เป็น `api/.env` แล้วแก้ค่า:

```ini
NODE_ENV=production
HOST=127.0.0.1
PORT=4000
DATABASE_URL="postgresql://visitor:<รหัสฐานข้อมูล>@localhost:5432/visitor_permit?schema=public"
JWT_SECRET="<ค่าสุ่มยาว 96 ตัว — ดูคำสั่งด้านล่าง>"
UPLOAD_DIR="./uploads"

HRM_SERVER=192.168.20.9
HRM_PORT=1433
HRM_DATABASE=CyberHRM
HRM_USER=<จากหัวหน้า>
HRM_PASSWORD=<จากหัวหน้า>

PUBLIC_URL=https://<โดเมน>
```

`PUBLIC_URL` มี path ต่อท้ายได้ เมื่อระบบอยู่ใต้โดเมนที่ใช้ร่วมกับเว็บอื่น เช่น `https://app.surinsugar.com/enter`.
เว็บจะ build ให้อยู่ใต้ `/enter` เอง (`web/next.config.ts` อ่าน path จากค่านี้) และ cookie login จะจำกัดอยู่ที่ `/enter`.
**เปลี่ยน `PUBLIC_URL` แล้วต้อง build เว็บใหม่** (`.\build.ps1`)

สร้าง `JWT_SECRET`:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

- `NODE_ENV=production` → คุกกี้ login ส่งผ่าน HTTPS เท่านั้น (**ถ้าเว็บไม่มี HTTPS จะ login ไม่ได้**)
- `HOST=127.0.0.1` → API รับเฉพาะจากเครื่องตัวเอง
- `api/.env` มีรหัสผ่าน — ตั้งสิทธิ์ให้อ่านได้เฉพาะบัญชีที่รัน service และผู้ดูแล ห้ามส่งต่อ
- `ANTHROPIC_API_KEY` (ไม่บังคับ) — ถ้าใส่ ระบบจะส่งรูปบัตรไปให้ Claude ของ Anthropic อ่านแทนตัวอ่านในเครื่อง แม่นกว่าแต่รูปบัตรออกนอกบริษัท — **ต้องให้ผู้รับผิดชอบ PDPA อนุมัติก่อน** ถ้าไม่ใส่ ตัวอ่านบัตรทำงานในเครื่องทั้งหมด

## 5. ติดตั้งและ build

```bash
cd api
npm ci
npx prisma generate            # สร้างตัวเชื่อมฐานข้อมูล (ต้องทำก่อน seed / build)
npx prisma migrate deploy      # สร้างตารางทั้งหมด
npm run seed                   # ครั้งแรกครั้งเดียว: ข้อมูลตั้งต้น + บัญชีทดลอง (ถ้ามีผู้ใช้แล้วจะข้ามเอง) — ไม่สร้างคำขอตัวอย่าง
npm run handover-data          # ครั้งแรกครั้งเดียว: ไฟล์ PDF แบบฟอร์ม FM-51110-60 / SD-50000-100 + ชุดอบรมและข้อสอบพร้อมรูป (ต้องรันหลัง seed)
npm run build

cd ../web
npm ci
npm run build
```

- ใช้ `npm ci` แบบปกติ (ไม่ใส่ `--omit=dev`) เพราะต้องใช้เครื่องมือ build และ seed
- ถ้า `npm run build` ของ `web` ฟ้อง `An error occurred in next/font` ให้รันซ้ำ (ดาวน์โหลดฟอนต์ Google ไม่สำเร็จชั่วคราว) หรือตรวจว่าเครื่องออกอินเทอร์เน็ตได้
- ถ้า API ไม่ได้อยู่ที่ `http://localhost:4000` ให้ตั้ง `API_URL=<ที่อยู่ API>` ก่อน `npm run build` ของ `web` (ค่านี้ถูกฝังตอน build)
- `npm run handover-data` อ่านจาก `api/prisma/handover-data/` และคัดลอกไฟล์ไปที่ `UPLOAD_DIR` — **รันเฉพาะตอนติดตั้งใหม่** (ถ้าระบบมีคำขอแล้วจะข้ามไฟล์และชุดอบรม เพื่อไม่ทับข้อมูลที่แก้ไว้; ส่วนที่ผูกประเภทบุคคลภายนอกกับชุดอบรมและอายุผลอบรมทำทุกครั้ง) ชุดอบรมทั้ง 5 ชุดเริ่มต้นเป็น "เปิด" และขั้นตอน จป. เป็น "เปิด" (สายอนุมัติ ผู้จัดการฝ่าย → HR → จป.) ตามที่ตกลงกับลูกค้า 12 ธ.ค. 2569 — ปิดได้ในแอป
- `npm run seed` สร้างบัญชีทดลองด้วย (รายชื่อใน `README.md`) — ดูข้อ 9 ต้องเปลี่ยนรหัสหรือปิดก่อนเปิดใช้งานจริง

## 6. รันเป็น service (เปิดเครื่องแล้วทำงานเอง)

ต้องมี 2 service: **api** (โฟลเดอร์ทำงาน = `api/`) และ **web** (โฟลเดอร์ทำงาน = `web/`)
โฟลเดอร์ทำงานของ api สำคัญ — ไฟล์แนบเก็บที่ `api/uploads` และตัวอ่านบัตรสร้าง `api/.tessdata` ไว้ข้างใน (บัญชีที่รัน service ต้องเขียนได้)

### Linux (systemd)

`/etc/systemd/system/visitor-api.service`

```ini
[Unit]
Description=Visitor permit API
After=network.target postgresql.service

[Service]
WorkingDirectory=/opt/visitor-permit/api
ExecStart=/usr/bin/node dist/main.js
Restart=always
User=visitor

[Install]
WantedBy=multi-user.target
```

`/etc/systemd/system/visitor-web.service`

```ini
[Unit]
Description=Visitor permit web
After=visitor-api.service

[Service]
WorkingDirectory=/opt/visitor-permit/web
Environment=NODE_ENV=production
ExecStart=/usr/bin/npx next start -p 3000 -H 127.0.0.1
Restart=always
User=visitor

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now visitor-api visitor-web
```

### Windows — ใช้ IIS รันแทน (แนะนำ, ข้อ 7: `build.ps1 -SetupIis`) หรือ service ด้วย NSSM (https://nssm.cc) แบบเดิม

```bat
nssm install visitor-api "C:\Program Files\nodejs\node.exe" "dist\main.js"
nssm set visitor-api AppDirectory D:\visitor-permit\api
nssm install visitor-web "C:\Program Files\nodejs\node.exe" "node_modules\next\dist\bin\next start -p 3000 -H 127.0.0.1"
nssm set visitor-web AppDirectory D:\visitor-permit\web
nssm set visitor-web AppEnvironmentExtra NODE_ENV=production
nssm start visitor-api
nssm start visitor-web
```

ตรวจว่าทำงาน: เปิด `http://127.0.0.1:3000` บนเซิร์ฟเวอร์ต้องเห็นหน้า login

## 7. โดเมน + HTTPS (reverse proxy)

### nginx (Linux)

```nginx
server {
    listen 80;
    server_name visitor.example.com;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl;
    server_name visitor.example.com;

    ssl_certificate     /etc/letsencrypt/live/visitor.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/visitor.example.com/privkey.pem;

    client_max_body_size 15m;   # รูปบัตร / ไฟล์แนบสูงสุด 10 MB

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

ใบรับรองฟรี: `sudo certbot --nginx -d visitor.example.com`

### IIS (Windows)

**IIS รันระบบเอง — ไม่ต้องมี service (ข้อ 6 / `install\2-services.bat` ไม่ต้องทำ)**
IIS เปิด `iis\start.cjs` ซึ่งเปิด web (Next.js) และ api (NestJS) ให้ — เปิดเองเมื่อมีคำขอแรกและหลังรีสตาร์ทเครื่อง, หลุดก็เปิดใหม่

1. ต้องมีในเครื่อง: **URL Rewrite 2.1** (https://www.iis.net/downloads/microsoft/url-rewrite) และอย่างใดอย่างหนึ่ง —
   **ASP.NET Core Hosting Bundle** (รุ่นไหนก็ได้ — เครื่องที่รันเว็บ .NET มักมีแล้ว) หรือ **HttpPlatformHandler v1.2** (https://www.iis.net/downloads/microsoft/httpplatformhandler)
   · Node.js ต้องติดตั้งแบบทุกผู้ใช้ (`C:\Program Files\nodejs`) · ไม่ต้องใช้ ARR
2. เปิด PowerShell แบบ **Run as administrator** ที่โฟลเดอร์ระบบ แล้วรัน

   ```powershell
   powershell -ExecutionPolicy Bypass -File .\build.ps1 -SetupIis    # build แล้วให้ IIS รัน
   powershell -ExecutionPolicy Bypass -File .\build.ps1 -IisOnly     # build ไว้แล้ว ตั้ง IIS อย่างเดียว
   ```

   สคริปต์จะ: อ่านโดเมนจาก `PUBLIC_URL` (หรือ `-HostName`) → **สำรองค่า IIS ทั้งเครื่อง** (`appcmd restore backup visitor-permit-…` เพื่อคืนค่า)
   → ปิด service NSSM เดิมถ้ามี → สร้าง `iis\site\web.config` → สร้าง app pool `visitor-permit` (No Managed Code, ไม่ปิดเองเมื่อว่าง, ไม่ recycle ตามเวลา)
   → ใช้ **site ที่ผูกโดเมนนั้นอยู่แล้ว** (binding https/ใบรับรองเดิมไม่แตะ) หรือสร้าง site `visitor-permit` ถ้ายังไม่มี
   → ชี้ physical path ไปที่ `iis\site\` + เพิ่ม binding `http :80 <โดเมน>` (เปลี่ยนไป https) และ `http://127.0.0.1:3000` (ทดสอบจากในเครื่องเท่านั้น)
   → อนุญาต server variable 3 ตัว **เฉพาะ site นี้** → ตั้งสิทธิ์ไฟล์ให้ `IIS AppPool\visitor-permit` (อ่าน `iis\ api\ web\`, เขียนเฉพาะ `api\uploads`, `api\.tessdata`, `web\.next`, `logs\iis`)
   → เปิด app pool แล้วตรวจว่า web + api ตอบ
   **ไม่แตะค่าระดับเซิร์ฟเวอร์** — site อื่นในเครื่องเดียวกันไม่กระทบ

   **ถ้า `PUBLIC_URL` มี path** (ปัจจุบันคือ `https://app.surinsugar.com/enter` ซึ่งอยู่ใต้ site **DoPlant**):
   - สคริปต์สร้าง **application ย่อย `/enter`** ใน site ที่ผูกโดเมนนั้น ชี้ไปที่ `iis\site\` และใช้ app pool `visitor-permit`
   - **root, app pool, binding และใบรับรองของ DoPlant ไม่ถูกแตะ** · server variables อนุญาตเฉพาะ `DoPlant/enter`
   - ตรวจผลผ่าน binding http ของ site นั้นที่ `127.0.0.1` พร้อม Host header (ไม่เพิ่ม binding `127.0.0.1:3000`)
   - site เดิมที่ยังใช้ app pool `visitor-permit` (เช่น `kiin`) จะถูก **ปิด** ไว้ เพราะ api ใช้พอร์ตเดียวและเปิดพร้อมกันไม่ได้ เปิดคืนได้ใน IIS Manager
   - `iis\site\web.config` ลบ handler `aspNetCore` และ `httpPlatformHandler` ที่อาจสืบทอดมาจาก site แม่ และล้างกฎ rewrite ที่สืบทอดมา (`<clear />`)
   - ถ้าเปิด `/enter` แล้วได้ error 500.19 หรือ 500.21 แปลว่า `web.config` ของ DoPlant มีค่าที่ application ย่อยใช้ไม่ได้ (เช่น module ของ .NET)
     ให้ IT ครอบส่วนนั้นใน `web.config` ของ DoPlant ด้วย `<location path="." inheritInChildApplications="false">`
3. site ใหม่ที่ยังไม่มี https: ขอใบรับรองด้วย **win-acme** (https://www.win-acme.com): `wacs.exe` แบบ administrator → เลือก site → เพิ่ม binding https :443 และต่ออายุให้เอง
   (หรือใช้ใบรับรองของบริษัท: IIS Manager → Bindings → Add https :443)

กฎใน `iis\site\web.config`: `http://` → `https://` (ยกเว้นจากในเครื่องและ `/.well-known/acme-challenge/`) · ตั้ง `X-Forwarded-Proto/Host/For`
· รับไฟล์สูงสุด 15 MB · ปิดการบีบอัดของ IIS (Next.js บีบอัดเอง) · ส่งหน้า error ของระบบผ่านไปตรง ๆ
api ฟังที่ `127.0.0.1:<PORT ใน api\.env>` (ปกติ 4000) เป็น process ลูกของ web — พอร์ตนั้นต้องว่าง · log: `logs\iis\web_*.log`, `logs\iis\api.log`

> **ห้ามชี้ physical path ของ site ไปที่โฟลเดอร์หลักของระบบ** — ในนั้นมี `api\.env` (รหัสผ่าน) ให้ชี้ไปที่ `iis\site\` ซึ่งมีแค่ `web.config`
> IIS ตอบ **500.50** = ยังไม่ได้อนุญาต server variables (รัน `build.ps1 -IisOnly` ซ้ำ) · **502.5 / 500.30** = เปิด Node.js ไม่ขึ้น (ดู `logs\iis\web_*.log`)
> · **502.3** = รอนานเกิน · หน้า login ขึ้นแต่ login ไม่ได้ = api ไม่ทำงาน (ดู `logs\iis\api.log`)

#### ตรวจฐานข้อมูลด้วย `check-db.ps1`

```powershell
powershell -ExecutionPolicy Bypass -File .\check-db.ps1
```

อ่านอย่างเดียว (ไม่แก้อะไร ไม่แสดงรหัสผ่าน): ติดตั้ง PostgreSQL หรือยัง → service ทำงาน/เปิดเองตอนบูตไหม → เปิดพอร์ตไหน
→ `DATABASE_URL` ใน `api\.env` ชี้ถูกพอร์ตไหม → login ได้ไหม, เป็น UTF8 ไหม, มีตาราง/ผู้ใช้หรือยัง — ท้ายสุดสรุปสิ่งที่ต้องทำตามลำดับ

#### ติดตั้งฐานข้อมูล + ย้ายข้อมูลด้วย `setup-db.ps1`

```powershell
# เซิร์ฟเวอร์ (Run as administrator): ติดตั้ง/ตั้งฐานข้อมูล แล้ว build ต่อในคำสั่งเดียว
powershell -ExecutionPolicy Bypass -File .\build.ps1 -SetupDb -PublicUrl https://visitor.surinsugar.com

# ย้ายข้อมูลจากเครื่องอื่น: บนเครื่องเดิมส่งออกก่อน → ได้ backup\visitor-export-*.dump (+ -uploads.zip)
powershell -ExecutionPolicy Bypass -File .\setup-db.ps1 -Export
# คัดลอกทั้งสองไฟล์ไว้โฟลเดอร์เดียวกันบนเซิร์ฟเวอร์ แล้ว
powershell -ExecutionPolicy Bypass -File .\build.ps1 -SetupDb -DumpFile D:\visitor-export-....dump -PublicUrl https://visitor.surinsugar.com
```

`api\.env` ที่คัดลอกมาจากเครื่องพัฒนา (`DATABASE_URL` ชี้ `localhost:5433` = ฐานข้อมูลทดลอง) — รัน `.\build.ps1` แบบ Run as administrator เฉย ๆ ก็พอ
สคริปต์เปลี่ยนไปใช้ PostgreSQL **พอร์ต 5432** ให้เอง (ทำเหมือน `-SetupDb`) · ใส่ `-DumpFile` หรือ `-PublicUrl` = ทำ `-SetupDb` ด้วยเช่นกัน

ทำ (รันซ้ำได้ — **ไม่ลบและไม่ทับข้อมูลที่มีอยู่**, ไม่แสดงรหัสผ่าน):
1. ยังไม่มี PostgreSQL → ดาวน์โหลดตัวติดตั้งของ EnterpriseDB (รุ่น 17, ~360 MB) ตรวจลายเซ็น แล้วติดตั้งแบบไม่ถาม (ไม่ลง pgAdmin/StackBuilder)
   เครื่องไม่มีอินเทอร์เน็ต: วางไฟล์ `postgresql-*-windows-x64.exe` ไว้ใน `install\` หรือใส่ `-Installer <ไฟล์>` (เรียก `setup-db.ps1` ตรง)
   รหัสผู้ใช้ `postgres` สุ่มให้และเก็บไว้ใน `api\.env` (`POSTGRES_PASSWORD` — ระบบไม่ได้ใช้ เก็บไว้ให้ IT) · มี PostgreSQL อยู่แล้ว = ถามรหัส `postgres`
2. สร้างผู้ใช้ `visitor` (รหัสสุ่ม) + ฐานข้อมูล `visitor_permit` แบบ UTF8
3. ฐานข้อมูลใหม่ยังว่าง → ย้ายข้อมูลเข้ามาจาก `-DumpFile` (พร้อมไฟล์แนบใน `-uploads.zip`) หรือจาก `DATABASE_URL` เดิมใน `api\.env`
   (เช่น ฐานข้อมูลทดลองพอร์ต 5433 ใน `api\.pgdata` — สคริปต์เปิดให้ชั่วคราวแล้วปิด) แล้วนับผู้ใช้/คำขอเทียบกับต้นทาง
   ไม่มีข้อมูลให้ย้าย → `build.ps1` ใส่ข้อมูลตั้งต้นให้ (seed + แบบฟอร์ม PDF + ชุดอบรม) เหมือน `install\1-setup.bat`
4. แก้ `DATABASE_URL` ใน `api\.env` (สำรองไฟล์เดิมเป็น `api\.env.bak-วันที่`) — ใส่ `-PublicUrl` ด้วย จะตั้ง `NODE_ENV=production`, `HOST=127.0.0.1`, `PUBLIC_URL` และสุ่ม `JWT_SECRET` ถ้ายังเป็นค่าตัวอย่าง
5. ค่าอื่นใน `api\.env` (CyberHRM ฯลฯ) ไม่แตะ · บันทึกการทำงาน `logs\setup-db-*.log`

> ไฟล์ `.dump` / `-uploads.zip` มีข้อมูลส่วนบุคคล — ส่งต่อทางที่ปลอดภัยและลบเมื่อนำเข้าเสร็จ · ข้อมูลจากเครื่องทดลองมีบัญชีทดลอง (รหัส 0000) ติดมาด้วย ปิด/ลบก่อนเปิดใช้งาน (ข้อ 9)

#### build / อัปเดตด้วย `build.ps1`

```powershell
powershell -ExecutionPolicy Bypass -File .\build.ps1            # build ใหม่ทั้ง api + web แล้วเปิดระบบกลับ
powershell -ExecutionPolicy Bypass -File .\build.ps1 -SetupIis   # build + ให้ IIS รันระบบ (ครั้งแรก)
```

ทำ:
1. **ตรวจก่อนแตะอะไร** — Node.js 22+, `api\.env` ต้องเป็นค่าเซิร์ฟเวอร์ (`NODE_ENV=production`, `PUBLIC_URL=https://…`, `JWT_SECRET` สุ่มแล้ว) และเชื่อมฐานข้อมูลได้ ไม่ผ่าน = หยุดพร้อมบอกวิธีแก้
2. หยุดระบบ: IIS app pool `visitor-permit` (หรือ service `visitor-api` / `visitor-web` แบบเดิม)
3. `npm ci` (**ข้ามเองถ้า `package-lock.json` ไม่เปลี่ยน**) → `prisma generate` → **สำรองฐานข้อมูลด้วย `pg_dump`** ไปที่ `backup\` → `prisma migrate deploy` → build api → build web
4. เปิดระบบกลับ → ตรวจว่า `http://127.0.0.1:3000/login` และ `/api` ตอบ

- **build ล้มกลางทาง:** คืนไฟล์ build ชุดเดิม (`api\dist`, `web\.next`) แล้วเปิด app pool / service กลับ — ระบบใช้งานต่อด้วยเวอร์ชันเดิม (ตารางที่ migrate แล้วไม่ย้อนกลับ)
- **บันทึกการทำงาน:** `logs\build-*.log` (20 ครั้งล่าสุด, ไม่มีรหัสผ่าน) — มีปัญหาส่งไฟล์นี้ให้ผู้พัฒนา
- **ไฟล์สำรอง:** `backup\visitor-*.dump` (10 ชุดล่าสุด) มีข้อมูลส่วนบุคคล — สคริปต์ตั้งสิทธิ์ให้เฉพาะ Administrators/SYSTEM เปิดได้ · ใช้ `pg_dump` รุ่นใหม่สุดใน `C:\Program Files\PostgreSQL\` (ต้องไม่เก่ากว่า server) ไม่พบ = เตือนแล้วข้าม · ไม่แทนการสำรองรายวันในข้อ 10
- **ไม่ลบข้อมูล** และ seed เฉพาะฐานข้อมูลใหม่ที่ว่างจาก `-SetupDb` — ติดตั้งครั้งแรกใช้ `-SetupDb` หรือ `install\1-setup.bat`
- ต้อง Run as administrator เมื่อระบบรันอยู่แล้ว (ต้องหยุด app pool / service ก่อน build)

| ตัวเลือก | ความหมาย |
|---|---|
| `-CleanInstall` | รัน `npm ci` ใหม่เสมอ (เช่น node_modules เสีย) |
| `-SkipInstall` | ไม่รัน `npm ci` เลย |
| `-NoBackup` | ไม่สำรองฐานข้อมูล (สำรองเองแล้ว / `pg_dump` คนละรุ่นกับ server) |
| `-NoRestart` | build แล้วไม่เปิดระบบกลับ |
| `-Force` | build ต่อแม้ `api\.env` ยังไม่ใช่ค่าเซิร์ฟเวอร์ (เครื่องทดลอง) |
| `-SetupDb` (+ `-DumpFile`, `-PublicUrl`) | ติดตั้ง PostgreSQL / สร้างฐานข้อมูล / ย้ายข้อมูล / เขียน `api\.env` ก่อน build (ดูหัวข้อด้านบน) |
| `-SetupIis` / `-IisOnly` | ให้ IIS รันระบบหลัง build / ตั้ง IIS อย่างเดียว · `-HostName` (ค่าเริ่มต้น: โดเมนใน `PUBLIC_URL`) · `-SiteName` (ค่าเริ่มต้น: site ที่ผูกโดเมนนั้น — ถ้า `PUBLIC_URL` มี path จะสร้างเป็น application ย่อยใน site นี้) · `-PoolName` (`visitor-permit`) · `-LocalPort` (3000) |

## 8. ไฟร์วอลล์

| พอร์ต | เปิดให้ |
|---|---|
| 443, 80 | อินเทอร์เน็ต |
| 3000, 4000 | เฉพาะในเครื่อง (127.0.0.1) |
| 5432 (PostgreSQL) | เฉพาะในเครื่อง |
| ขาออกไป 192.168.20.9:1433 | อนุญาต (CyberHRM) |

ถ้าทำได้ วางเซิร์ฟเวอร์ไว้ใน DMZ แยกจากเครือข่ายภายใน โดยเปิดทางไป CyberHRM ทางเดียว

## 8.1 ฟีเจอร์พื้นที่ป้อม รปภ. (GPS) — ข้อกำหนดเพิ่ม

- หน้า "ตั้งค่าระบบ → ป้อม รปภ." ใช้แผนที่ OpenStreetMap: **เบราว์เซอร์ของแอดมินต้องออกอินเทอร์เน็ตได้** (โหลดภาพแผนที่จาก tile.openstreetmap.org)
- มือถือ รปภ. ต้องเปิดเว็บผ่าน **HTTPS** จึงจะอ่านตำแหน่ง GPS ได้ (ข้อ 7 ครอบคลุมแล้ว)
- ตอนส่งมอบฟีเจอร์ปิดอยู่และยังไม่ปักหมุด — แอดมินไปยืนที่ป้อมจริงแล้วกด "ใช้ตำแหน่งที่ฉันยืนอยู่ตอนนี้" ทั้ง 2 ป้อม แล้วค่อยเปิดสวิตช์
- `npx prisma migrate deploy` จะสร้างคอลัมน์ใหม่ให้เอง (migration `20261209100000_gate_geofence`)

## 9. หลังติดตั้ง — ทำก่อนเปิดให้ใช้งาน

1. เปิด `https://<โดเมน>` ต้องเห็นกุญแจ HTTPS และหน้า login
2. เข้าด้วยบัญชีผู้ดูแลระบบจาก seed → **ตั้งค่าระบบ → ผู้ใช้งานและสิทธิ์**:
   - **เปลี่ยนรหัสผ่านบัญชีทดลองทุกบัญชี** (อย่างน้อย 8 ตัว) หรือปิดการใช้งาน — รหัสเริ่มต้นเปิดเผยอยู่ใน `README.md`
   - ให้สิทธิ์ผู้ใช้จริง: HR (แนะนำ 2 คนขึ้นไป ไว้อนุมัติแทนกันได้), รปภ., **ธุรการ** (รับแจ้งเตือนรถอยู่โซนโรงงานเกิน 60 นาที), หัวหน้าทุกฝ่ายที่แสดงในแท็บ "ผู้จัดการฝ่าย" (ตอนนี้ 10 ฝ่าย — ตามพนักงานที่ทำงานอยู่ใน CyberHRM)
3. ทดสอบ login ด้วยบัญชีพนักงานจริง (ใช้รหัส CyberHRM)
4. ทดสอบยื่นคำขอ 1 ใบให้ผ่านครบ: ผู้ขอ → ผู้จัดการฝ่าย → HR → จป. → รปภ. สแกน QR ด้วยมือถือ แล้วยกเลิกใบนั้น
5. ทดสอบแนบรูปบัตร (ใช้บัตรตัวอย่าง ไม่ใช้บัตรจริงของใคร) — ครั้งแรกจะช้ากว่าปกติ เพราะเตรียมไฟล์ภาษาไทยของตัวอ่าน

## 10. สำรองข้อมูล (ทุกวัน)

ต้องสำรอง **2 อย่าง**: ฐานข้อมูล และโฟลเดอร์ `api/uploads` (รูปบัตร รูปถ่ายที่ป้อม ไฟล์แนบ)

Linux (cron ทุกวัน 02:00):

```bash
pg_dump -U visitor -Fc visitor_permit > /backup/visitor-$(date +%F).dump
tar -czf /backup/uploads-$(date +%F).tgz -C /opt/visitor-permit/api uploads
find /backup -name 'visitor-*' -mtime +30 -delete
find /backup -name 'uploads-*' -mtime +30 -delete
```

Windows: ตั้ง Task Scheduler รัน `pg_dump -U visitor -Fc visitor_permit -f D:\backup\visitor-%date%.dump` และคัดลอก `api\uploads`

กู้คืน: `pg_restore -U visitor -d visitor_permit --clean <ไฟล์.dump>` แล้วคืนโฟลเดอร์ `uploads` — **ควรลองกู้คืนบนเครื่องทดสอบอย่างน้อย 1 ครั้ง**
ไฟล์สำรองมีข้อมูลส่วนบุคคล (เลขบัตร รูปบัตร) — เก็บในที่จำกัดสิทธิ์

## 11. อัปเดตเวอร์ชันใหม่

```bash
# สำรองข้อมูลก่อน (ข้อ 10) แล้วหยุด service ทั้งสอง
# แตกโค้ดใหม่ทับ — ห้ามทับ api/.env, api/uploads, api/.tessdata
cd api && npm ci && npx prisma migrate deploy && npm run build
cd ../web && npm ci && npm run build
# เปิด service ทั้งสอง
```

Windows: หลังแตกโค้ดใหม่ทับ รัน `powershell -ExecutionPolicy Bypass -File .\build.ps1` (Run as administrator) — หยุด app pool (หรือ service), build, เปิดกลับให้เอง

**ห้ามใช้ `prisma migrate reset` หรือ `prisma migrate dev` บนเซิร์ฟเวอร์จริง** — จะลบข้อมูลทั้งหมด

## 12. ข้อควรระวังด้านความปลอดภัย

- **ยังไม่มีระบบล็อกเมื่อใส่รหัสผิดหลายครั้ง** (อยู่ในแผนพัฒนาถัดไป) — ระหว่างนี้แนะนำให้ตั้ง rate limit ที่ reverse proxy สำหรับ `POST /api/auth/login`
  เช่น nginx `limit_req` ประมาณ 10 ครั้ง/นาที ต่อ IP
- บัญชี `CaneAccount` ที่ใช้อ่าน CyberHRM มีสิทธิ์อ่านทั้งฐานข้อมูล — แนะนำให้ทำ view แคบ ๆ ที่มีเฉพาะคอลัมน์ที่ระบบใช้
  (`PersonCode`, `Pws`, ชื่อ, ตำแหน่ง, ฝ่าย, เบอร์โทร, สถานะการทำงาน) — ระบบไม่เคยอ่าน `AccountNO` / `TaxID`
- รหัสผ่านใน CyberHRM เก็บแบบข้อความธรรมดา และมีพนักงานบางส่วนใช้รหัสพนักงานเป็นรหัสผ่าน — ควรให้เปลี่ยนก่อนเปิดใช้งานจากภายนอก
- ระบบเก็บข้อมูลส่วนบุคคลของบุคคลภายนอก (เลขบัตร รูปบัตรประชาชน / พาสปอร์ต) — การเข้าดูถูกบันทึกใน `audit_logs`; ระยะเวลาเก็บข้อมูลให้ผู้รับผิดชอบ PDPA กำหนด

## 13. ปัญหาที่พบบ่อย

| อาการ | สาเหตุ / วิธีแก้ |
|---|---|
| login แล้วเด้งกลับหน้า login | เปิดผ่าน `http://` — ต้องเป็น `https://` (คุกกี้ส่งผ่าน HTTPS เท่านั้นเมื่อ `NODE_ENV=production`) |
| พนักงาน login ไม่ได้ทุกคน แต่บัญชีในระบบเข้าได้ | เซิร์ฟเวอร์ต่อ CyberHRM ไม่ได้ (ไฟร์วอลล์ 1433) หรือ `HRM_USER/HRM_PASSWORD` ผิด — ดู log ของ visitor-api |
| อัปโหลดรูปบัตรไม่ได้ (413) | ค่า `client_max_body_size` / `maxAllowedContentLength` ของ reverse proxy เล็กไป |
| ภาษาไทยเพี้ยนในฐานข้อมูล | ฐานข้อมูลไม่ได้สร้างเป็น UTF-8 — สร้างใหม่ตามข้อ 3 |
| มือถือสแกน QR ไม่ได้ / กล้องไม่เปิด | ต้องเปิดผ่าน HTTPS ที่ใบรับรองถูกต้อง |
| API ไม่ขึ้น: `JWT_SECRET is not set` | ไม่พบ `api/.env` — service ต้องมีโฟลเดอร์ทำงานเป็น `api/` |
