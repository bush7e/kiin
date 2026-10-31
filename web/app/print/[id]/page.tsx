'use client';

import { Printer } from 'lucide-react';
import { use, type ReactNode } from 'react';
import { Alert, Button, Spinner } from '@/components/ui';
import { useApi } from '@/lib/api';
import { RESULT_LABEL, RISK_LABEL } from '@/lib/format';
import type { Master, RequestDetail } from '@/lib/types';

const slashDate = (v?: string | null, dateOnly = false) =>
  v
    ? new Intl.DateTimeFormat('th-TH', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: dateOnly ? 'UTC' : 'Asia/Bangkok' }).format(new Date(v))
    : '........./......../........';

const Box = ({ on }: { on: boolean }) => <span className="mr-1 inline-block w-4 text-center font-bold">{on ? '☑' : '☐'}</span>;
const Line = ({ children }: { children: ReactNode }) => <span className="border-b border-dotted border-black px-1">{children || ' '}</span>;

/** Printable replica of FM-51110-60, signed with the names/dates recorded in the workflow. */
export default function PrintFormPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { data: r, error } = useApi<RequestDetail>(`/requests/${id}`);
  const master = useApi<Master>('/master');
  if (error) return <div className="p-6"><Alert>{error}</Alert></div>;
  if (!r || !master.data) return <Spinner />;

  const last = (step: string, actions: string[]) =>
    [...r.actions].reverse().find((a) => a.step === step && actions.includes(a.action));
  const sign = {
    requester: last('REQUESTER', ['SUBMIT', 'RESUBMIT']),
    safety: last('SAFETY', ['PASS']),
    approver: last('APPROVER', ['APPROVE']),
    hr: last('HR', ['APPROVE']),
  };
  const assessment = r.assessments[0];

  return (
    <div className="min-h-screen bg-slate-200 py-6 print:bg-white print:py-0">
      <div className="no-print mx-auto mb-4 flex max-w-[210mm] justify-end gap-2">
        <Button variant="outline" onClick={() => history.back()}>กลับ</Button>
        <Button onClick={() => print()}><Printer className="h-4 w-4" /> พิมพ์ / บันทึก PDF</Button>
      </div>
      <article className="mx-auto w-[210mm] min-h-[297mm] bg-white p-[14mm] text-[13px] leading-relaxed text-black shadow print:shadow-none">
        <header className="text-center">
          <h1 className="text-base font-bold">แบบคำขออนุญาตเข้าพื้นที่บริษัทฯ สำหรับบุคคลภายนอก</h1>
          <h2 className="font-bold">บริษัท น้ำตาลสุรินทร์ จำกัด</h2>
          <p className="mt-1 text-right">เลขที่คำขอ <b>{r.requestNo}</b></p>
        </header>

        <h3 className="mt-3 font-bold">ส่วนที่ 1: ข้อมูลทั่วไป สำหรับผู้ขออนุญาต / บุคคลภายนอก</h3>
        <div className="space-y-1.5 pl-2">
          <p>วันที่ขอเข้าพื้นที่ <Line>{slashDate(r.visitDateFrom, true)}{r.visitDateTo !== r.visitDateFrom && ` ถึง ${slashDate(r.visitDateTo, true)}`}</Line> เวลา <Line>{r.timeFrom} – {r.timeTo} น.</Line></p>
          <p>ชื่อผู้ขออนุญาต <Line>{r.applicantName}</Line> ชื่อหน่วยงาน <Line>{r.applicantOrg}</Line></p>
          <p>ที่อยู่ <Line>{r.applicantAddress}</Line> เบอร์ติดต่อ <Line>{r.applicantPhone}</Line></p>
          <p>จำนวนผู้เข้าพื้นที่ : <Line>{r.visitorCount}</Line> คน พนักงานผู้พาเข้า (ผู้รับผิดชอบ) <Line>{r.requester.fullName}{r.department && ` ${r.department.name}`}{r.requester.phone && ` โทร ${r.requester.phone}`}</Line></p>
        </div>
        <table className="mt-2 w-full border-collapse text-center">
          <thead>
            <tr>{['ลำดับ', 'ชื่อ - สกุล', 'ตำแหน่ง', 'ทะเบียนรถ'].map((h) => <th key={h} className="border border-black px-2 py-1">{h}</th>)}</tr>
          </thead>
          <tbody>
            {r.visitors.map((v) => (
              <tr key={v.id}>
                <td className="border border-black px-2 py-0.5">{v.seq}</td>
                <td className="border border-black px-2 py-0.5 text-left">{v.fullName}</td>
                <td className="border border-black px-2 py-0.5">{v.position}</td>
                <td className="border border-black px-2 py-0.5">{v.vehiclePlate}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="mt-2 pl-2">
          <p>* เอกสารแนบ <Box on={!r.attachments.length} />ไม่มี</p>
          {r.attachments.length === 0 ? (
            <p className="pl-[5.3rem]"><Box on={false} />มี ระบุเรื่อง........................ เลขที่เอกสาร.................. ลงวันที่..................</p>
          ) : r.attachments.map((a) => (
            <p key={a.id} className="pl-[5.3rem]"><Box on />มี ระบุเรื่อง <Line>{a.docSubject ?? a.fileName}</Line> เลขที่เอกสาร <Line>{a.docNo}</Line> ลงวันที่ <Line>{a.docDate ? slashDate(a.docDate, true) : ''}</Line></p>
          ))}
        </div>

        <h3 className="mt-3 font-bold">ส่วนที่ 2: วัตถุประสงค์ในการเข้าพื้นที่</h3>
        <div className="space-y-1.5 pl-2">
          <p>โปรดระบุ <Line>{r.purpose}</Line></p>
          <p>พื้นที่ที่เข้า <Line>{[...r.areas.map((a) => a.area.name), ...(r.areaOther ? [`อื่นๆ: ${r.areaOther}`] : [])].join(', ')}</Line></p>
          <p>โซนที่เข้า <Box on={r.factoryAccess === false} />เฉพาะโซนออฟฟิศ <Box on={r.factoryAccess !== false} />เข้าโซนโรงงานด้วย</p>
          <p>ขออนุมัติจากผู้จัดการฝ่าย <Line>{r.approvalDepartment?.name}</Line></p>
          <p>* การขออนุญาตถ่ายภาพ <Box on={!r.photoRequested} />ไม่ต้องการ <Box on={r.photoRequested} />ต้องการ ระบุเหตุผล <Line>{r.photoReason}</Line></p>
        </div>

        <h3 className="mt-3 font-bold">ส่วนที่ 3: ประเภทบุคคลภายนอก</h3>
        <div className="space-y-0.5 pl-6">
          {master.data.visitorTypes.map((t) => (
            <p key={t.id}><Box on={t.id === r.visitorTypeId} />{t.name}{t.requiresOtherText && <> โปรดระบุ <Line>{t.id === r.visitorTypeId ? r.visitorTypeOther : ''}</Line></>}</p>
          ))}
        </div>

        {assessment && (
          <p className="mt-2 pl-2">ผลการประเมินความเสี่ยง: ระดับ<b>{RISK_LABEL[assessment.riskLevel]}</b> · <b>{RESULT_LABEL[assessment.result]}</b>
            {assessment.result === 'CONDITIONAL' && assessment.conditions && <> · เงื่อนไข: {assessment.conditions}</>}
            {assessment.measures.length > 0 && <> · มาตรการ: {assessment.measures.map((m) => m.measure.name).join(', ')}</>}
          </p>
        )}

        <h3 className="mt-3 font-bold">ส่วนที่ 4: การรับรองและการอนุญาต</h3>
        <div className="mt-2 grid grid-cols-4 gap-2 text-center">
          {[
            { title: 'ผู้ขออนุญาต', a: sign.requester, role: 'หน่วยงานที่ขออนุญาต' },
            { title: 'ผู้ประเมินความเสี่ยง', a: sign.safety, role: 'จป.' },
            { title: 'ผู้อนุมัติ', a: sign.approver, role: 'หัวหน้าฝ่าย' },
            { title: 'ฝ่ายบริหารทรัพยากรมนุษย์', a: sign.hr, role: 'ผู้จัดการฝ่าย' },
          ].map((s) => (
            <div key={s.title} className="border border-black p-2">
              <div className="font-bold">{s.title}</div>
              <div className="mt-5 italic text-slate-700">{s.a ? 'ลงนามในระบบ' : ''}</div>
              <div className="border-t border-dotted border-black" />
              <div>({s.a?.actor?.fullName ?? '......................................'})</div>
              {s.role && <div>{s.role}</div>}
              <div>วันที่ {slashDate(s.a?.createdAt)}</div>
            </div>
          ))}
        </div>

        <footer className="mt-6 flex justify-between text-[11px] text-slate-600">
          <span>พิมพ์จากระบบขออนุญาตเข้าพื้นที่ · {slashDate(new Date().toISOString())}</span>
          <span>FM-51110-60 Rev.00 วันที่บังคับใช้ 25/06/2569</span>
        </footer>
      </article>
    </div>
  );
}
