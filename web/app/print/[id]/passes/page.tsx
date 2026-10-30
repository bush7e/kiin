'use client';

import { Leaf, Printer } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { use } from 'react';
import { Alert, Button, Spinner } from '@/components/ui';
import { useApi } from '@/lib/api';
import { fmtVisitDate, RISK_LABEL } from '@/lib/format';
import type { RequestDetail } from '@/lib/types';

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
    <div className="min-h-screen bg-slate-200 py-6 print:bg-white print:py-0">
      <div className="no-print mx-auto mb-4 flex max-w-[210mm] items-center justify-between gap-2 px-4">
        <p className="text-sm text-slate-600">ส่งบัตรให้ผู้เข้าพื้นที่ แสดง QR ที่ป้อม รปภ. ในวันที่ได้รับอนุญาต</p>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => history.back()}>กลับ</Button>
          <Button onClick={() => print()}><Printer className="h-4 w-4" /> พิมพ์</Button>
        </div>
      </div>
      <div className="mx-auto grid max-w-[210mm] grid-cols-1 gap-4 px-4 sm:grid-cols-2 print:grid-cols-2 print:gap-3 print:px-0">
        {visitors.map((v) => (
          <div key={v.id} className="break-inside-avoid overflow-hidden rounded-xl border-2 border-brand-600 bg-white">
            <div className="flex items-center gap-2 bg-brand-600 px-4 py-2 text-white">
              <Leaf className="h-5 w-5" />
              <div className="leading-tight">
                <div className="text-sm font-bold">บัตรผ่านเข้าพื้นที่ (VISITOR PASS)</div>
                <div className="text-[11px] opacity-90">บริษัท น้ำตาลสุรินทร์ จำกัด</div>
              </div>
            </div>
            <div className="flex gap-4 p-4">
              <QRCodeSVG value={v.qrToken!} size={128} level="M" />
              <div className="min-w-0 text-sm">
                <div className="text-lg font-bold text-navy-800">{v.fullName}</div>
                <div className="text-slate-600">{r.applicantOrg}</div>
                <div className="mt-2">วันที่: <b>{fmtVisitDate(r)}</b></div>
                <div>เวลา: <b>{r.timeFrom} – {r.timeTo} น.</b></div>
                {v.vehiclePlate && <div>ทะเบียน: {v.vehiclePlate}</div>}
                <div>ผู้พาเข้า: {r.requester.fullName}{r.requester.phone && ` (${r.requester.phone})`}</div>
                <div className="mt-1 text-xs text-slate-500">เลขที่ {r.requestNo}{risk && ` · ความเสี่ยง${RISK_LABEL[risk]}`}</div>
              </div>
            </div>
            <div className="border-t border-dashed px-4 py-2 text-[11px] text-slate-500">
              พื้นที่: {r.areas.map((a) => a.area.name).join(', ')} · {r.photoRequested ? 'อนุญาตถ่ายภาพ' : 'ห้ามถ่ายภาพ'}
              <div className="mt-0.5 break-all font-mono text-[10px] text-slate-400">รหัส: {v.qrToken}</div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
