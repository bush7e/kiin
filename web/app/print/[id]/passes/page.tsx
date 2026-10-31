'use client';

import { Camera, CameraOff, CheckCircle2, Download, Leaf, Printer, Share2 } from 'lucide-react';
import { toPng } from 'html-to-image';
import { QRCodeSVG } from 'qrcode.react';
import { use, useState, type ReactNode } from 'react';
import { Alert, Button, cx, Spinner } from '@/components/ui';
import { useApi } from '@/lib/api';
import { fmtVisitDate, RISK_LABEL } from '@/lib/format';
import type { RequestDetail } from '@/lib/types';

const RISK_CHIP = {
  LOW: 'bg-green-50 text-green-700 ring-green-200',
  MEDIUM: 'bg-amber-50 text-amber-700 ring-amber-200',
  HIGH: 'bg-red-50 text-red-700 ring-red-200',
};

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex gap-3 py-1.5 text-sm">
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

/** One QR pass per visitor — print, or save as PDF / screenshot and send to the visitor. */
export default function PassesPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { data: r, error } = useApi<RequestDetail>(`/requests/${id}`);
  if (error) return <div className="p-6"><Alert>{error}</Alert></div>;
  if (!r) return <Spinner />;
  const visitors = r.visitors.filter((v) => v.qrToken);
  if (!visitors.length) return <div className="p-6"><Alert kind="warning">คำขอนี้ยังไม่ได้ออกบัตรผ่าน</Alert></div>;
  const risk = r.assessments[0]?.riskLevel;

  return (
    <div className="min-h-screen bg-gradient-to-b from-brand-50 to-slate-200 py-5 print:bg-white print:py-0">
      <div className="no-print mx-auto mb-5 flex max-w-[210mm] flex-wrap items-center justify-between gap-3 px-4">
        <div>
          <h1 className="text-lg font-bold text-navy-800">บัตรผ่านเข้าพื้นที่ · คำขอ {r.requestNo}</h1>
          <p className="text-sm text-slate-600">ส่งบัตรให้ผู้เข้าพื้นที่ แล้วแสดง QR ที่ป้อม รปภ. ในวันที่ได้รับอนุญาต</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => history.back()}>กลับ</Button>
          <Button onClick={() => print()}><Printer className="h-4 w-4" /> พิมพ์ทั้งหมด ({visitors.length})</Button>
        </div>
      </div>

      <div className="mx-auto grid max-w-[210mm] grid-cols-1 justify-items-center gap-5 px-4 sm:grid-cols-2 print:grid-cols-2 print:gap-4 print:px-0">
        {visitors.map((v) => (
          <div key={v.id} className="flex w-full flex-col items-center gap-2 break-inside-avoid">
          <article id={`pass-${v.id}`} className="w-full max-w-sm overflow-hidden rounded-3xl bg-white shadow-lg ring-1 ring-slate-200 print:shadow-none print:ring-slate-400">
            <header className="relative overflow-hidden bg-gradient-to-br from-navy-800 via-brand-700 to-brand-600 px-5 pb-8 pt-5 text-white">
              <div className="absolute -right-8 -top-8 h-28 w-28 rounded-full bg-white/10" />
              <div className="absolute -bottom-10 right-10 h-24 w-24 rounded-full bg-white/10" />
              <div className="relative flex items-center gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-full bg-white/15 ring-1 ring-white/30"><Leaf className="h-5 w-5" /></span>
                <div className="leading-tight">
                  <div className="text-xs font-medium tracking-widest text-blue-100">SURINSUGAR</div>
                  <div className="text-base font-bold">บัตรผ่านเข้าพื้นที่</div>
                </div>
                <span className="ml-auto text-[10px] font-semibold tracking-widest text-blue-100">VISITOR PASS</span>
              </div>
            </header>

            <div className="-mt-5 rounded-t-3xl bg-white px-5 pt-6">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1 rounded-full bg-green-50 px-2.5 py-1 text-xs font-semibold text-green-700 ring-1 ring-inset ring-green-200">
                  <CheckCircle2 className="h-3.5 w-3.5" /> อนุมัติแล้ว
                </span>
                <span className="text-xs text-slate-500">เลขที่ {r.requestNo}</span>
              </div>
              <h2 className="mt-3 break-words text-2xl font-bold leading-tight text-navy-800">{v.fullName}</h2>
              <p className="text-sm text-slate-600">{v.position ? `${v.position} · ` : ''}{r.applicantOrg}</p>

              <div className="my-4 flex justify-center">
                <div className="rounded-2xl border-2 border-dashed border-brand-200 bg-white p-3">
                  <QRCodeSVG value={v.qrToken!} size={168} level="M" />
                </div>
              </div>
              <p className="text-center text-xs text-slate-500">แสดง QR นี้ที่ป้อม รปภ. ตอนเข้าและออกจากพื้นที่</p>

              <dl className="mt-3 divide-y divide-slate-100 border-t border-slate-100">
                <Row label="วันที่">{fmtVisitDate(r)}</Row>
                <Row label="เวลา">{r.timeFrom} – {r.timeTo} น.</Row>
                {v.vehiclePlate && <Row label="ทะเบียนรถ">{v.vehiclePlate}</Row>}
                <Row label="ผู้พาเข้า">{r.requester.fullName}{r.requester.phone && <span className="font-normal text-slate-500"> · โทร {r.requester.phone}</span>}</Row>
                <Row label="พื้นที่">
                  <span className="flex flex-wrap gap-1">
                    {r.areas.map((a) => <span key={a.area.id} className="rounded-md bg-brand-50 px-2 py-0.5 text-xs font-medium text-brand-700">{a.area.name}</span>)}
                    {r.areaOther && <span className="rounded-md bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800">อื่นๆ: {r.areaOther}</span>}
                  </span>
                </Row>
              </dl>
            </div>

            <footer className="mt-3 flex items-center justify-between gap-2 border-t border-dashed border-slate-300 bg-slate-50 px-5 py-3">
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
            <div className="break-all bg-slate-50 px-5 pb-3 font-mono text-[9px] text-slate-400">รหัส: {v.qrToken}</div>
          </article>
          <PassActions cardId={`pass-${v.id}`} fileName={`บัตรผ่าน-${r.requestNo.replace("/", "-")}-${v.fullName}`} />
          </div>
        ))}
      </div>
    </div>
  );
}
