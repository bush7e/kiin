'use client';

import { Camera, CameraOff, CheckCircle2, Download, Info, Printer, Share2, Users } from 'lucide-react';
import { toPng } from 'html-to-image';
import { QRCodeSVG } from 'qrcode.react';
import { use, useState, type ReactNode } from 'react';
import { Brand } from '@/components/Brand';
import { zoneCard, ZoneCardChip } from '@/components/zone-card';
import { Alert, Button, cx, Spinner } from '@/components/ui';
import { useApi } from '@/lib/api';
import { fmtDateTime, fmtVisitDate, RISK_LABEL } from '@/lib/format';
import type { RequestDetail } from '@/lib/types';

const RISK_CHIP = {
  LOW: 'bg-green-50 text-green-700 ring-green-200',
  MEDIUM: 'bg-amber-50 text-amber-700 ring-amber-200',
  HIGH: 'bg-red-50 text-red-700 ring-red-200',
};

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex gap-3 py-1 text-[13px]">
      <dt className="w-20 shrink-0 text-slate-500">{label}</dt>
      <dd className="min-w-0 flex-1 font-medium text-slate-800">{children}</dd>
    </div>
  );
}

/** Renders the pass card to a PNG so the host can save it or send it (LINE, email…) to the visitor. */
function PassActions({ cardId, fileName }: { cardId: string; fileName: string }) {
  const [busy, setBusy] = useState<'save' | 'share' | null>(null);
  const [note, setNote] = useState<string | null>(null);

  async function render() {
    const node = document.getElementById(cardId);
    if (!node) throw new Error('ไม่พบบัตร');
    return toPng(node, { pixelRatio: 3, backgroundColor: '#ffffff', cacheBust: true });
  }

  async function save() {
    setBusy('save');
    setNote(null);
    try {
      const a = document.createElement('a');
      a.href = await render();
      a.download = `${fileName}.png`;
      a.click();
    } catch {
      setNote('บันทึกรูปไม่สำเร็จ ลองใช้ปุ่มพิมพ์ → บันทึกเป็น PDF แทน');
    } finally {
      setBusy(null);
    }
  }

  async function share() {
    setBusy('share');
    setNote(null);
    try {
      const blob = await (await fetch(await render())).blob();
      const file = new File([blob], `${fileName}.png`, { type: 'image/png' });
      if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], title: 'บัตรผ่านเข้าพื้นที่' });
      else setNote('อุปกรณ์นี้ยังแชร์ตรงไม่ได้ กด "บันทึกรูป" แล้วส่งไฟล์ให้ผู้เข้าพื้นที่เอง');
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setNote('แชร์ไม่สำเร็จ ลองกด "บันทึกรูป" แทน');
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="no-print w-full max-w-sm">
      <div className="grid grid-cols-2 gap-2">
        <Button variant="outline" loading={busy === 'save'} onClick={save}><Download className="h-4 w-4" /> บันทึกรูป</Button>
        <Button variant="outline" loading={busy === 'share'} onClick={share}><Share2 className="h-4 w-4" /> ส่งต่อ</Button>
      </div>
      {note && <p className="mt-2 text-xs text-amber-700">{note}</p>}
    </div>
  );
}

/** One QR pass per request (the whole party) — print, or save as an image and send to the group leader. */
export default function PassesPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { data: r, error } = useApi<RequestDetail>(`/requests/${id}`);
  if (error) return <div className="p-6"><Alert>{error}</Alert></div>;
  if (!r) return <Spinner />;
  const visitors = r.visitors.filter((v) => v.qrToken);
  if (!visitors.length || !r.groupToken) return <div className="p-6"><Alert kind="warning">คำขอนี้ยังไม่ได้ออกบัตรผ่าน</Alert></div>;
  const zoneOf = (z: boolean | null | undefined) => z ?? r.factoryAccess ?? false;
  // บัตรผ่าน 1 ใบต่อรถ 1 คัน (user, 14 ธ.ค. 2569) — the QR opens that car's riders at the gate; people without a car keep their own pass.
  const cars = (r.vehicles ?? []).filter((c) => c.passToken);
  const inCar = new Set(visitors.filter((v) => v.vehicleId && cars.some((c) => c.id === v.vehicleId)).map((v) => v.id));
  const passes = [
    ...cars.map((c, i) => {
      const people = visitors.filter((v) => v.vehicleId === c.id);
      return { id: `pass-car-${c.id}`, token: c.passToken!, zone: zoneOf(c.factoryAccess), plate: c.plate, people, note: `รถคันที่ ${i + 1} จาก ${cars.length} · คนในรถ ${people.length} คน`, file: c.plate };
    }),
    ...visitors.filter((v) => !inCar.has(v.id)).map((v) => ({ id: `pass-person-${v.id}`, token: v.qrToken!, zone: zoneOf(v.factoryAccess), plate: null, people: [v], note: 'ไม่ได้นำรถเข้ามา · บัตรรายคน', file: v.fullName })),
  ];
  const card = passes.length === 1 ? zoneCard(passes[0].zone) : null;

  return (
    <div className="min-h-screen bg-gradient-to-b from-brand-50 to-slate-200 py-5 print:bg-white print:py-0">
      <div className="no-print mx-auto mb-5 flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4">
        <div>
          <h1 className="text-lg font-bold text-navy-800">บัตรผ่านเข้าพื้นที่ · คำขอ {r.requestNo}</h1>
          <p className="text-sm text-slate-600">บัตร 1 ใบต่อรถ 1 คัน (สีตามโซนของรถ) — ส่งให้คนขับรถแต่ละคัน · คนที่ไม่ได้นำรถมาได้บัตรรายคน ({passes.length} ใบ)</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => history.back()}>กลับ</Button>
          <Button onClick={() => print()}><Printer className="h-4 w-4" /> พิมพ์บัตร</Button>
        </div>
      </div>

      <div className="mx-auto max-w-5xl px-4 lg:grid lg:grid-cols-[24rem_1fr] lg:items-start lg:gap-8 print:block print:max-w-[210mm] print:px-0">
      <div className="grid grid-cols-1 justify-items-center gap-5 print:grid-cols-2 print:gap-4">
        {passes.map((p) => (
        <div key={p.id} className="flex w-full flex-col items-center gap-2 break-inside-avoid">
          <PassCard cardId={p.id} r={r} token={p.token} zone={p.zone} plate={p.plate} visitors={p.people} note={p.note} />
          <PassActions cardId={p.id} fileName={`บัตรผ่าน-${r.requestNo.replace('/', '-')}-${p.file}`} />
        </div>
        ))}
      </div>

      <aside className="no-print mt-6 space-y-4 lg:sticky lg:top-6 lg:mt-0">
        <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
          <h2 className="flex items-center gap-2 font-semibold text-navy-800"><Share2 className="h-5 w-5 text-brand-600" /> วิธีส่งบัตรให้ผู้เข้าพื้นที่</h2>
          <ol className="mt-3 space-y-3 text-sm text-slate-700">
            {[
              <>กด <b>บันทึกรูป</b> เพื่อเก็บบัตรเป็นรูปภาพ หรือกด <b>ส่งต่อ</b> เพื่อส่งให้บุคคลภายนอกที่จะเข้าบริษัท</>,
              <>ส่ง<b>บัตรของรถแต่ละคันให้คนขับรถคันนั้น</b> (บัตรใช้กับรถทะเบียนนั้นเท่านั้น) — รปภ. สแกนแล้วเห็นคนในรถและบันทึกเข้า-ออกพร้อมกันได้</>,
              <>เปิดรูปบนมือถือหรือพิมพ์บัตร แล้ว <b>แสดง QR ที่ป้อม รปภ.</b> ตอนเข้าและออก</>,
            ].map((t, i) => (
              <li key={i} className="flex gap-3">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-600 text-xs font-bold text-white">{i + 1}</span>
                <span>{t}</span>
              </li>
            ))}
          </ol>
        </section>

        <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
          <h2 className="flex items-center gap-2 font-semibold text-navy-800"><Users className="h-5 w-5 text-brand-600" /> สรุปคำขอ {r.requestNo}</h2>
          <dl className="mt-3 divide-y divide-slate-100 text-sm">
            {[
              ['บริษัท / หน่วยงาน', r.applicantOrg],
              ['วันที่เข้าพื้นที่', `${fmtVisitDate(r)} · ${r.timeFrom}–${r.timeTo} น.`],
              ['รถ / โซน', cars.length ? cars.map((c) => `${c.plate} (${zoneCard(zoneOf(c.factoryAccess))!.name})`).join(', ') : 'ไม่ได้นำรถเข้ามา'],
              ['โซนที่เข้าได้', `${card ? card.name + ' · ' : ''}${r.factoryAccess === false ? 'เฉพาะโซนออฟฟิศ (ป้อม 1)' : 'มีผู้เข้าโซนโรงงาน (ป้อม 2) — ดูสีบัตรของแต่ละคัน'}`],
              ['พื้นที่ที่เข้าได้', [...r.areas.map((a) => a.area.name), ...(r.areaOther ? [`อื่นๆ: ${r.areaOther}`] : [])].join(', ')],
              ['อนุมัติโดย', r.approver ? `${r.approver.fullName}${r.approvedAt ? ' · ' + fmtDateTime(r.approvedAt) : ''}` : '-'],
            ].map(([k, v]) => (
              <div key={k} className="flex gap-3 py-2">
                <dt className="w-28 shrink-0 text-slate-500">{k}</dt>
                <dd className="min-w-0 flex-1 font-medium text-slate-800">{v}</dd>
              </div>
            ))}
          </dl>
          <div className="mt-3 rounded-xl bg-slate-50 p-3">
            <div className="mb-1.5 text-xs font-medium text-slate-500">ผู้เข้าพื้นที่ ({visitors.length} คน)</div>
            <ul className="space-y-1 text-sm">
              {visitors.map((v, i) => (
                <li key={v.id} className="flex items-center gap-2">
                  <span className="flex h-5 w-5 items-center justify-center rounded-full bg-white text-[11px] font-semibold text-brand-700 ring-1 ring-slate-200">{i + 1}</span>
                  <span className="min-w-0 flex-1 truncate font-medium">{v.fullName}</span>
                  {v.position && <span className="truncate text-xs text-slate-500">{v.position}</span>}
                </li>
              ))}
            </ul>
          </div>
        </section>

        {passes.some((p) => p.zone) && (
          <section className="flex gap-3 rounded-2xl border border-yellow-300 bg-yellow-50 p-4 text-sm text-yellow-900">
            <Info className="mt-0.5 h-5 w-5 shrink-0 text-yellow-600" />
            <p><b>บัตรเหลืองเข้าป้อม 1 ได้ทันที</b> แต่จะผ่านป้อม 2 ได้ต่อเมื่อคนนั้นอบรมผ่าน{r.safetyState ? 'และ จป. อนุญาตแล้ว' : 'แล้ว'} (ใช้ QR ใบเดิม ไม่ต้องออกใหม่)</p>
          </section>
        )}
        <section className="flex gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <Info className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
          <p>ผู้เข้าพื้นที่ต้องมาตามวันและเวลาที่อนุญาต รปภ. จะตรวจรายชื่อ ทะเบียนรถ และพื้นที่ให้ตรงกับที่ขออนุญาต หากไม่ตรงอาจไม่อนุญาตให้เข้า</p>
        </section>
      </aside>
      </div>
    </div>
  );
}

/** One pass: a car (บัตร 1 ใบต่อรถ 1 คัน, user 14 ธ.ค. 2569) or one person who came without a car. Colour = that car's / person's zone. */
function PassCard({ cardId, r, token, zone, plate, visitors, note }: { cardId: string; r: RequestDetail; token: string; zone: boolean; plate: string | null; visitors: RequestDetail['visitors']; note: string }) {
  const card = zoneCard(zone);
  const risk = r.assessments[0]?.riskLevel;
  return (
    <article id={cardId} className={cx('w-full max-w-sm overflow-hidden rounded-3xl bg-white print:shadow-none', card ? card.frame : 'shadow-lg ring-1 ring-slate-200 print:ring-slate-400')}>
      <header className={cx('relative overflow-hidden px-4 pb-7 pt-3.5', card ? card.header : 'bg-gradient-to-br from-navy-800 via-brand-700 to-brand-600 text-white')}>
        {/* decoration: soft circles + fine diagonal lines */}
        <div className="absolute -right-10 -top-12 h-36 w-36 rounded-full bg-white/15" />
        <div className="absolute -bottom-12 right-16 h-28 w-28 rounded-full bg-white/10" />
        <div className="absolute -left-6 bottom-2 h-16 w-16 rounded-full bg-white/10" />
        <div className="absolute inset-0 opacity-[0.07]" style={{ backgroundImage: 'repeating-linear-gradient(135deg, currentColor 0 1px, transparent 1px 12px)' }} />
        <div className="relative flex items-center gap-3">
          <span className="rounded-xl bg-white p-1 shadow-md"><Brand className="h-9" nameFrom="none" /></span>
          <div className="leading-tight">
            <div className="whitespace-nowrap text-base font-bold">บัตรผ่านเข้าพื้นที่</div>
            <div className={cx('text-[11px]', card?.solidSub ?? 'text-blue-100')}>บริษัท น้ำตาลสุรินทร์ จำกัด</div>
          </div>
          <span className={cx('ml-auto whitespace-nowrap text-[10px] font-semibold tracking-[0.2em] max-[400px]:hidden', card?.solidSub ?? 'text-blue-100')}>VISITOR PASS</span>
        </div>
        {card && (
          <div className="relative mt-3 flex items-end justify-between gap-3">
            <div className="leading-none">
              <div className="text-[2.2rem] font-black leading-none tracking-tight drop-shadow-sm">{card.name}</div>
              <div className={cx('mt-1.5 text-[11px] font-bold tracking-[0.3em]', card.solidSub)}>{card.en}</div>
            </div>
            <div className="flex flex-col items-end gap-1.5">
              <span className={cx('rounded-full px-3 py-1 text-sm font-extrabold backdrop-blur-sm', card.pill)}>{card.zone}</span>
              <span className={cx('text-[11px] font-semibold', card.solidSub)}>{zone ? 'ป้อม 1 · ป้อม 2 เมื่ออบรมผ่าน + จป. อนุญาต' : 'ป้อม 1 เท่านั้น'}</span>
            </div>
          </div>
        )}
      </header>

      <div className="-mt-4 rounded-t-3xl bg-white px-4 pt-4">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1 rounded-full bg-green-50 px-2.5 py-1 text-xs font-semibold text-green-700 ring-1 ring-inset ring-green-200">
            <CheckCircle2 className="h-3.5 w-3.5" /> อนุมัติแล้ว
          </span>
          <span className="text-xs text-slate-500">เลขที่ {r.requestNo}</span>
        </div>
        {plate ? (
          <div className="mt-2 rounded-2xl bg-navy-900 px-3 py-2 text-center text-white">
            <div className="text-[11px] font-semibold text-slate-300">บัตรสำหรับรถทะเบียน · ใช้กับรถคันนี้เท่านั้น</div>
            <div className="text-2xl font-black tracking-wide">{plate}</div>
          </div>
        ) : null}
        <h2 className="mt-2 break-words text-lg font-bold leading-snug text-navy-800">{r.applicantOrg}</h2>
        <p className="text-xs text-slate-600">{note}</p>

        <div className="my-2.5 flex justify-center">
          <div className={cx('rounded-2xl border-2 border-dashed p-2', card ? card.qr : 'border-brand-200 bg-white')}>
            <div className="rounded-lg bg-white p-1.5">
            <QRCodeSVG value={token} size={148} level="M" />
            </div>
          </div>
        </div>
        <div className="mx-auto max-w-[16rem] rounded-2xl border-2 border-navy-800 bg-slate-50 px-3 py-1 text-center">
          <div className="text-[11px] font-semibold text-slate-500">เลขที่บัตร · สแกนไม่ได้ ให้บอก รปภ. เลขนี้</div>
          <div className="text-3xl font-black leading-tight tracking-wider text-navy-800 tabular-nums">{r.requestNo}</div>
        </div>
        <p className="mt-1 text-center text-[11px] text-slate-500">แสดง QR นี้ที่ป้อม รปภ. ตอนเข้าและออกจากพื้นที่</p>

        <div className="mt-2 border-t border-slate-100 pt-1.5">
          <div className="mb-0.5 text-[11px] font-medium text-slate-500">{plate ? 'คนในรถคันนี้' : 'ผู้ถือบัตร'}</div>
          <ol className="divide-y divide-slate-100 text-sm">
            {visitors.map((v, i) => (
              <li key={v.id} className="flex items-start gap-2 py-1">
                <span className="w-5 shrink-0 pt-0.5 text-xs text-slate-400">{i + 1}</span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] font-medium leading-tight text-slate-800">{v.fullName}{v.position && <span className="text-[11px] font-normal text-slate-500"> · {v.position}</span>}</span>
                </span>
              </li>
            ))}
          </ol>
        </div>

        <dl className="mt-1 divide-y divide-slate-100 border-t border-slate-100">
          <Row label="วัน-เวลา">{fmtVisitDate(r)} · {r.timeFrom}–{r.timeTo} น.</Row>
          <Row label="ผู้พาเข้า">{r.requester.fullName}{r.requester.phone && <span className="font-normal text-slate-500"> · โทร {r.requester.phone}</span>}</Row>
                          <Row label="พื้นที่">
            <span className="flex flex-wrap gap-1">
              {r.areas.map((a) => <span key={a.area.id} className="rounded-md bg-brand-50 px-2 py-0.5 text-xs font-medium text-brand-700">{a.area.name}</span>)}
              {r.areaOther && <span className="rounded-md bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800">อื่นๆ: {r.areaOther}</span>}
            </span>
          </Row>
        </dl>
      </div>

      <footer className="mt-3 flex items-center justify-between gap-2 border-t border-dashed border-slate-300 bg-slate-50 px-4 py-2">
        <span className={cx('inline-flex items-center gap-1 text-xs font-medium', r.photoRequested ? 'text-green-700' : 'text-red-600')}>
          {r.photoRequested ? <Camera className="h-4 w-4" /> : <CameraOff className="h-4 w-4" />}
          {r.photoRequested ? 'อนุญาตถ่ายภาพ' : 'ห้ามถ่ายภาพ'}
        </span>
        {risk && (
          <span className={cx('rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset', RISK_CHIP[risk])}>
            ความเสี่ยง{RISK_LABEL[risk]}
          </span>
        )}
      </footer>
      {card && <div className={cx('h-2.5', card.band)} />}
    </article>
  );
}
