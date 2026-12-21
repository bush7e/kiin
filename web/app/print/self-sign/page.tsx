'use client';

/**
 * ป้าย QR "ยื่นขอเข้าพื้นที่" ติดที่ป้อม 1 (user, 18 ธ.ค. 2569) — one A4 page. Drivers of the three self-service jobs scan it and land on
 * /self (no login). The address comes from PUBLIC_URL (api/.env) so the sign does not carry the address of the PC that printed it;
 * it can be corrected in the box above the sign before printing.
 */
import { ArrowLeft, Printer } from 'lucide-react';
import Link from 'next/link';
import { QRCodeSVG } from 'qrcode.react';
import { useEffect, useState } from 'react';
import { Brand } from '@/components/Brand';
import { Alert, Button, Spinner } from '@/components/ui';
import { api } from '@/lib/api';
import { withBase } from '@/lib/base-path';

interface Options { sets: { id: number; name: string }[]; publicUrl: string | null }

const STEPS = [
  { title: 'สแกน QR นี้ด้วยมือถือ', text: 'ไม่ต้องสมัคร ไม่ต้องเข้าสู่ระบบ' },
  { title: 'กรอกข้อมูลของตัวเอง', text: 'เลือกประเภทงาน ชื่อ วันเกิด เบอร์โทร ทะเบียนรถ และผู้ร่วมเดินทาง' },
  { title: 'แสดง QR ที่ได้ให้ รปภ. ป้อม 1', text: 'พร้อมบัตรประชาชน (หรือใบขับขี่) ของทุกคนในรถ' },
  { title: 'อบรมความปลอดภัย + รอ จป.', text: 'กด "เริ่มอบรม" ในมือถือ หรืออบรมกับ จป. ที่หน้างาน — ผ่านแล้วจึงเข้าป้อม 2 (โซนโรงงาน) ได้' },
];

export default function SelfSignPage() {
  const [opts, setOpts] = useState<Options | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [url, setUrl] = useState('');

  useEffect(() => {
    api<Options>('/self/options')
      .then((o) => {
        setOpts(o);
        setUrl(o.publicUrl ? `${o.publicUrl}/self` : `${window.location.origin}${withBase('/self')}`);
      })
      .catch((e: Error) => setError(e.message));
  }, []);

  const local = /localhost|127\.0\.0\.1|\/\/(10|192\.168|172\.(1[6-9]|2\d|3[01]))\./.test(url);
  const valid = /^https?:\/\/\S+$/.test(url);

  return (
    <div className="min-h-screen bg-slate-200 py-5 print:bg-white print:py-0">
      <style>{'@page { size: A4 portrait; margin: 0 }'}</style>
      <div className="no-print mx-auto mb-5 max-w-[210mm] space-y-3 px-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link href="/admin" className="inline-flex items-center gap-1 text-sm text-slate-600 hover:text-brand-700"><ArrowLeft className="h-4 w-4" /> กลับ</Link>
          <Button onClick={() => print()} disabled={!valid}><Printer className="h-4 w-4" /> พิมพ์ป้าย (A4)</Button>
        </div>
        <label className="block rounded-2xl bg-white p-4 shadow-sm">
          <span className="mb-1.5 block text-sm font-medium text-slate-700">ที่อยู่เว็บใน QR</span>
          <input className="input font-mono text-sm" value={url} onChange={(e) => setUrl(e.target.value.trim())} />
          <span className="mt-1 block text-xs text-slate-500">มาจาก PUBLIC_URL ของระบบ — แก้ได้ก่อนพิมพ์ · ลองสแกนด้วยมือถือก่อนติดจริง · ในหน้าพิมพ์ เลือก "พื้นหลังกราฟิก" ให้สีขึ้น</span>
        </label>
        {local && <Alert kind="warning">ที่อยู่นี้เป็นเครื่องในวงแลน / เครื่องนี้ — มือถือคนขับที่ใช้เน็ตมือถือจะเปิดไม่ได้ ใช้ที่อยู่เว็บจริงของบริษัท</Alert>}
        {opts && !opts.sets.length && <Alert kind="warning">ยังไม่มีประเภทงานที่เปิดให้ยื่นเอง — สแกนแล้วจะยื่นไม่ได้</Alert>}
      </div>

      {error ? <div className="mx-auto max-w-[210mm] px-4"><Alert>{error}</Alert></div> : !opts ? <Spinner /> : (
        <article
          className="mx-auto flex h-[297mm] w-[210mm] flex-col overflow-hidden bg-white shadow-xl print:shadow-none"
          style={{ WebkitPrintColorAdjust: 'exact', printColorAdjust: 'exact' }}
        >
          <header className="bg-gradient-to-br from-navy-900 via-navy-800 to-brand-700 px-[14mm] pb-[8mm] pt-[9mm] text-white">
            <Brand onDark className="h-[24mm]" />
            <h1 className="mt-[5mm] text-[15mm] font-extrabold leading-[1.1]">ยื่นขอเข้าพื้นที่</h1>
            <p className="mt-[2mm] text-[6.2mm] font-semibold text-blue-100">สำหรับบุคคลภายนอก — สแกนแล้วกรอกเองได้ทันที</p>
          </header>

          <div className="bg-amber-400 px-[14mm] py-[4mm] text-[5.4mm] font-bold leading-snug text-slate-900">
            {opts.sets.map((s) => s.name).join('  ·  ') || 'ส่งของ / พัสดุ · รับ-ส่งน้ำตาล / โมลาส / ไม้สับ · ส่งน้ำมันและสารเคมี'}
          </div>

          <div className="flex flex-1 flex-col items-center px-[14mm] pt-[7mm]">
            <div className="rounded-[6mm] border-[1.2mm] border-navy-800 bg-white p-[5mm]">
              {valid ? <QRCodeSVG value={url} size={300} level="M" style={{ width: '78mm', height: '78mm' }} /> : <div className="flex h-[78mm] w-[78mm] items-center justify-center text-slate-400">ใส่ที่อยู่เว็บ</div>}
            </div>
            <div className="mt-[3mm] break-all text-center font-mono text-[3.6mm] text-slate-500">{url}</div>

            <ol className="mt-[6mm] w-full space-y-[3mm]">
              {STEPS.map((s, i) => (
                <li key={s.title} className="flex items-start gap-[4mm]">
                  <span className="flex h-[10mm] w-[10mm] shrink-0 items-center justify-center rounded-full bg-brand-600 text-[5.5mm] font-extrabold text-white">{i + 1}</span>
                  <div>
                    <div className="text-[5.6mm] font-bold leading-tight text-navy-800">{s.title}</div>
                    <div className="text-[4.2mm] leading-snug text-slate-600">{s.text}</div>
                  </div>
                </li>
              ))}
            </ol>
          </div>

          <footer className="mt-auto border-t-[0.6mm] border-slate-200 px-[14mm] py-[5mm] text-center text-[4.2mm] text-slate-600">
            ไม่มีมือถือ หรือสแกนไม่ได้ — ติดต่อ <b className="text-navy-800">รปภ. ป้อม 1</b>
            <div className="mt-[1mm] text-[3.4mm] font-semibold italic text-slate-400">“ความปลอดภัย เริ่มต้นจากเรา” · บริษัท น้ำตาลสุรินทร์ จำกัด</div>
          </footer>
        </article>
      )}
    </div>
  );
}
