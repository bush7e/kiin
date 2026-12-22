'use client';

import { askConfirm, showBringId, showMessage } from '@/components/confirm';
import { IdNumber } from '@/components/id-number';
import {
  ArrowLeft,
  Ban,
  Camera,
  CheckCircle2,
  Circle,
  IdCard,
  MapPin,
  Clock,
  Paperclip,
  Pencil,
  Printer,
  QrCode,
  RotateCcw,
  Send,
  ShieldCheck,
  Trash2,
  XCircle,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { use, useState, type ReactNode } from 'react';
import { Alert, Button, Card, cx, LinkButton, Modal, RiskBadge, Spinner, StatusBadge, Table, HeroDecor } from '@/components/ui';
import { TrainingPanel } from '@/components/training';
import { AddVisitorButton, NewTag } from '@/components/add-visitor';
import { ExtendVisitButton } from '@/components/extend-visit';
import { canDeleteRequest, DeleteRequestModal } from '@/components/delete-request';
import { isAssessable, SafetyChip } from '@/components/safety-state';
import { ZoneCardChip, ZoneCardInfo } from '@/components/zone-card';
import { api, useApi } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fmtBirth, nameKey } from '@/lib/person-key';
import { ACTION_LABEL, fileSize, fmtDate, fmtDateTime, fmtVisitDate, fmtWindow, RESULT_LABEL, STEP_LABEL } from '@/lib/format';
import { GATE_SHORT } from '@/lib/geo';
import { IdCardCopyLink } from '@/components/idcard-copy';
import { PhotoLink } from '@/components/photo-viewer';
import { fmtOver } from '@/components/gate-shared';
import { ShieldAlert as BehaviorIcon } from 'lucide-react';
import { type AssessmentResult, type Master, type RequestDetail, type RequestStatus, type SafetyState, visitorTypeText } from '@/lib/types';
import { withBase } from '@/lib/base-path';

const RESULT_STYLE: Record<AssessmentResult, string> = {
  PASS: 'bg-green-50 text-green-700 ring-green-200',
  CONDITIONAL: 'bg-amber-50 text-amber-700 ring-amber-200',
  REJECT: 'bg-red-50 text-red-700 ring-red-200',
  RETURN: 'bg-orange-50 text-orange-700 ring-orange-200',
};

const GATE_LABEL = { NOT_ARRIVED: 'ยังไม่เข้า', INSIDE: 'อยู่ในพื้นที่', LEFT: 'ออกแล้ว' };
const GATE_STYLE = { NOT_ARRIVED: 'text-slate-500', INSIDE: 'text-blue-600 font-medium', LEFT: 'text-green-600' };

export default function RequestDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { user, hasRole, refreshTasks } = useAuth();
  const { data: r, error, reload } = useApi<RequestDetail>(`/requests/${id}`);
  const master = useApi<Master>('/master');
  const flow = useApi<{ safetyStep: boolean }>('/master/workflow');
  const [showCancel, setShowCancel] = useState(false);
  const [showDelete, setShowDelete] = useState(false);
  const router = useRouter();

  if (error) return <Alert>{error}</Alert>;
  if (!r) return <Spinner />;
  const hasCopies = r.visitors.some((v) => v.idCardCopyId);
  // ID numbers: only HR sees them (user, 12 ธ.ค. 2569) — the column is not shown to anyone else (ADMIN passes hasRole).
  const showId = hasRole('HR');
  const hasCodes = r.visitors.some((v) => v.trainingCode && (v.factoryAccess ?? r.factoryAccess) !== false);

  const isOwner = r.requesterId === user.id;
  const editable = isOwner && ['DRAFT', 'RETURNED'].includes(r.status);
  const cancellable =
    (isOwner || hasRole('HR')) &&
    ['DRAFT', 'RETURNED', 'PENDING_SAFETY', 'PENDING_APPROVAL', 'PENDING_HR', 'APPROVED'].includes(r.status);
  const hasPasses = ['APPROVED', 'IN_PROGRESS'].includes(r.status) && (isOwner || hasRole('HR'));
  // มาเพิ่มหน้างาน (user, 14 ธ.ค. 2569): host/admin, approved and not yet over, only when the request has a training set that is on.
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Bangkok' });
  const canAddLate = (isOwner || hasRole('HR')) && ['APPROVED', 'IN_PROGRESS'].includes(r.status) && today <= r.visitDateTo.slice(0, 10);
  // ขยายวัน/เวลา (user, 22 ธ.ค. 2569): host/HR, approved or already closed, no approval, no limit.
  const canExtend = (isOwner || hasRole('HR')) && !r.selfSubmitted && ['APPROVED', 'IN_PROGRESS', 'COMPLETED', 'EXPIRED'].includes(r.status);
  const assessment = r.assessments[0];
  const anyFactory = r.visitors.some((v) => v.factoryAccess ?? r.factoryAccess);
  const criteria = master.data?.riskCriteria;
  const after = () => {
    void reload();
    refreshTasks();
  };

  return (
    <div className="space-y-5">
      <div className="relative overflow-hidden rounded-[2rem] bg-gradient-to-br from-navy-900 via-navy-800 to-brand-600 text-white shadow-xl shadow-brand-600/20 flex flex-wrap items-center gap-3 p-5 sm:p-6">
        <HeroDecor />
        <Link href="/requests" className="relative rounded-xl p-2 text-white hover:bg-white/10"><ArrowLeft className="h-5 w-5" /></Link>
        <div className="relative flex-1">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-extrabold sm:text-3xl">คำขอเลขที่ {r.requestNo}</h1>
            <StatusBadge status={r.status} />
            {assessment && <RiskBadge level={assessment.riskLevel} />}
          </div>
          {r.selfSubmitted ? (
            <p className="mt-1 text-sm text-blue-100">
              <span className="mr-1 rounded-full bg-orange-500 px-2 py-0.5 text-xs font-bold text-white">ยื่นเองที่ป้อม</span>
              {r.applicantName} กรอกเองที่ป้อม 1 · ไม่มีพนักงานพาเข้า (ไม่ผ่านผู้จัดการฝ่ายและ HR){r.applicantPhone && ` · โทร ${r.applicantPhone}`} · ยื่นเมื่อ {fmtDateTime(r.createdAt)}
            </p>
          ) : (
          <p className="mt-1 text-sm text-blue-100">
            พนักงานผู้พาเข้า <b className="text-white">{r.requester.fullName}</b> {r.department && `· ${r.department.name}`}
            {r.requester.phone && ` · โทร ${r.requester.phone}`} · สร้างเมื่อ {fmtDateTime(r.createdAt)}
          </p>
          )}
        </div>
        <div className="relative grid grid-cols-2 gap-2 sm:flex sm:flex-wrap [&>*]:w-full sm:[&>*]:w-auto [&_.bg-brand-600]:bg-white [&_.bg-brand-600]:text-brand-700 [&_.bg-brand-600]:hover:bg-blue-50">
          {editable && <LinkButton href={`/requests/${r.id}/edit`} variant="outline"><Pencil className="h-4 w-4" /> แก้ไข</LinkButton>}
          {editable && <SubmitButton id={r.id} returned={r.status === 'RETURNED'} onDone={after} />}
          {hasPasses && <LinkButton href={`/print/${r.id}/passes`} variant="success"><QrCode className="h-4 w-4" /> บัตรผ่าน QR</LinkButton>}
          <a href={withBase(`/api/requests/${r.id}/pdf`)} target="_blank" rel="noreferrer" className="inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50 sm:py-2"><Printer className="h-4 w-4 shrink-0" /> พิมพ์<span className="max-sm:hidden">แบบ</span>ฟอร์ม (PDF)</a>
          {cancellable && <Button variant="ghost" className="bg-white text-red-600 hover:bg-red-50" onClick={() => setShowCancel(true)}><Ban className="h-4 w-4" /> ยกเลิกคำขอ</Button>}
          {canDeleteRequest(user, r) && <Button variant="ghost" className="bg-white text-red-600 hover:bg-red-50" onClick={() => setShowDelete(true)}><Trash2 className="h-4 w-4" /> ลบคำขอ</Button>}
        </div>
      </div>

      {['APPROVED', 'IN_PROGRESS', 'COMPLETED'].includes(r.status) && (
        // phones: icon + title on one line, text full width, button full width underneath; wider screens: one row
        <div className="flex flex-col gap-3 rounded-2xl border border-green-200 bg-gradient-to-r from-green-50 to-white p-4 shadow-sm sm:flex-row sm:items-center sm:gap-4 sm:p-5">
          <span className="hidden h-14 w-14 shrink-0 items-center justify-center rounded-full bg-leaf-600 text-white shadow sm:flex">
            <CheckCircle2 className="h-8 w-8" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 text-lg font-bold text-green-800 sm:text-xl">
              <CheckCircle2 className="h-6 w-6 shrink-0 text-leaf-600 sm:hidden" /> คำขอได้รับการอนุมัติแล้ว <SafetyChip r={r} />
            </div>
            <p className="mt-0.5 text-sm text-slate-600">
              {r.approver && <>อนุมัติโดย <b className="text-slate-800">{r.approver.fullName}</b>{r.approver.position && ` (${r.approver.position})`}</>}
              {r.approvedAt && <> เมื่อ {fmtDateTime(r.approvedAt)}</>}
            </p>
            <p className="text-sm text-slate-600">
              เข้าพื้นที่ได้ {fmtVisitDate(r)} เวลา {fmtWindow(r)}
              {r.status === 'IN_PROGRESS' && ' · ขณะนี้มีผู้อยู่ในพื้นที่'}
              {r.status === 'COMPLETED' && ' · เสร็จสิ้นแล้ว'}
            </p>
            {r.status === 'APPROVED' && <p className="mt-1 text-sm font-medium text-green-700">ส่งบัตรผ่าน QR ให้บุคคลภายนอก ใช้เข้าป้อม 1 ได้เลย</p>}
            {r.status !== 'COMPLETED' && anyFactory && (
              <p className={cx('mt-1 text-sm font-medium', r.safetyState === 'REJECT' ? 'text-red-700' : r.safetyState === 'WAIT' ? 'text-amber-800' : 'text-slate-600')}>
                โซนโรงงาน (ป้อม 2): {r.safetyState === 'REJECT' ? 'จป. ไม่อนุญาต — เข้าได้เฉพาะป้อม 1' : r.safetyState === 'WAIT' ? 'ยังเข้าไม่ได้ — รอ จป. อนุญาต และทุกคนที่จะเข้าต้องอบรมผ่าน' : 'เข้าได้เฉพาะคนที่อบรมผ่านแล้ว'}
              </p>
            )}
          </div>
          {hasPasses && <LinkButton href={`/print/${r.id}/passes`} variant="success" className="w-full py-3 sm:w-auto sm:py-2"><QrCode className="h-4 w-4" /> เปิดบัตรผ่าน QR</LinkButton>}
        </div>
      )}
      {r.status === 'RETURNED' && isOwner && (
        <Alert kind="warning">
          คำขอถูกส่งกลับให้แก้ไข: <b>{r.actions.filter((a) => a.action === 'RETURN').at(-1)?.comment}</b>
        </Alert>
      )}
      {r.status === 'REJECTED' && <Alert>ไม่อนุมัติ: {r.actions.filter((a) => a.action === 'REJECT').at(-1)?.comment}</Alert>}
      {r.status === 'CANCELLED' && <Alert kind="info">ยกเลิกแล้ว: {r.cancelReason}</Alert>}
      {!!r.factoryRepeat && (r.factoryRepeat.plates.length > 0 || r.factoryRepeat.org > 0) && hasRole('CLERK', 'SECURITY', 'HR', 'APPROVER', 'SAFETY') && (
        <Alert kind="warning">
          <b>เคยอยู่โซนโรงงานเกิน 60 นาที:</b>{' '}
          {[...r.factoryRepeat.plates.map((p) => `รถ ${p.plate} ${p.count} ครั้ง`), ...(r.factoryRepeat.org ? [`บริษัท ${r.applicantOrg} ${r.factoryRepeat.org} ครั้ง`] : [])].join(' · ')}
        </Alert>
      )}
      {!!r.behavior?.length && (
        <div className="rounded-2xl border border-red-100 bg-red-50 p-4 text-sm text-red-900">
          <div className="mb-1.5 flex items-center gap-2 font-bold"><BehaviorIcon className="h-5 w-5" /> มีผู้เข้าพื้นที่ที่ HR บันทึกประวัติพฤติกรรมไว้ — ตรวจสอบก่อนอนุมัติ</div>
          <ul className="space-y-1">
            {r.behavior.map((b) => (
              <li key={b.visitorId}>
                <b>{b.fullName}</b> — {b.count} ครั้ง{b.categories.length > 0 && `: ${b.categories.join(', ')}`}{b.last && <span className="text-red-700"> · ล่าสุด {fmtDate(b.last)}</span>}
                {hasRole('HR', 'SAFETY') && <Link href={`/people/${b.visitorId}`} className="ml-2 text-xs font-semibold text-red-700 underline">ดูรายละเอียด</Link>}
              </li>
            ))}
          </ul>
          <p className="mt-1.5 text-xs text-red-700">ระบบไม่ห้ามเข้า — ผู้อนุมัติพิจารณาเอง</p>
        </div>
      )}
      {!!r.gateIssues?.length && <GateIssues issues={r.gateIssues} />}
      {!!r.overtime?.length && <Overtime rows={r.overtime} timeTo={r.timeTo} />}

      <div className="grid gap-5 xl:grid-cols-[1fr_360px]">
        <div className="min-w-0 space-y-5">
          <Card title="ส่วนที่ 1: ข้อมูลทั่วไป" actions={canExtend && <ExtendVisitButton r={r} onDone={() => void reload()} />}>
            <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
              <Info label="วันที่เข้าพื้นที่">{fmtVisitDate(r)}</Info>
              <Info label="เวลา">{fmtWindow(r)}</Info>
              <Info label="ชื่อผู้ขออนุญาต">{r.applicantName}</Info>
              <Info label="หน่วยงาน / บริษัท">{r.applicantOrg}</Info>
              <Info label="ที่อยู่">{r.applicantAddress || '-'}</Info>
              <Info label="เบอร์ติดต่อ">{r.applicantPhone || '-'}</Info>
            </dl>
            <div className="mb-2 mt-5 flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-semibold text-navy-800">
                รายชื่อผู้เข้าพื้นที่ ({r.visitors.length} คน)
                {r.visitors.some((v) => v.addedLateAt) && <span className="ml-2 text-xs font-medium text-rose-600">· เพิ่มหน้างาน {r.visitors.filter((v) => v.addedLateAt).length} คน</span>}
              </h3>
              {canAddLate && (r.visitors.some((v) => v.trainingSet?.isActive)
                ? <AddVisitorButton requestId={r.id} head={r.visitors[0]} vehicles={r.vehicles ?? []} onAdded={() => void reload()} />
                : <span className="text-xs text-slate-500">มาเพิ่มหน้างานไม่ได้ — คำขอนี้ไม่มีชุดอบรมความปลอดภัย (ยื่นคำขอใหม่)</span>)}
            </div>
            {/* Since 12 ธ.ค. 2569: birth date on the form, ID number recorded by the guard at ป้อม 1, a training code per person (host only). */}
            <Table head={['ลำดับ', 'ชื่อ - สกุล', 'ประเภท', 'วันเกิด / อายุ', ...(showId ? ['เลขบัตร (ป้อม 1)'] : []), ...(hasCopies ? ['สำเนาบัตร'] : []), ...(hasCodes ? ['รหัสอบรม'] : []), 'ตำแหน่ง', 'ทะเบียนรถ', 'สถานะที่ป้อม']}>
              {r.visitors.map((v) => (
                <tr key={v.id}>
                  <td className="px-3 py-2">{v.seq}</td>
                  <td className="px-3 py-2">
                    {v.fullName}
                    {nameKey(v.fullName) === nameKey(r.applicantName) && <span className="ml-2 whitespace-nowrap rounded-full bg-violet-50 px-2 py-0.5 text-xs font-semibold text-violet-700 ring-1 ring-inset ring-violet-200">หัวหน้าคณะ</span>}
                    <NewTag at={v.addedLateAt} />
                    {v.priorVisitChecked && <span className="ml-2 whitespace-nowrap rounded-full bg-blue-50 px-2 py-0.5 text-xs font-medium text-blue-700 ring-1 ring-inset ring-blue-200">จป. ยืนยัน: เคยมาแล้ว</span>}
                    {(v.factoryAccess ?? r.factoryAccess) && v.handbookAt && <span className="ml-2 whitespace-nowrap rounded-full bg-green-50 px-2 py-0.5 text-xs font-medium text-green-800 ring-1 ring-inset ring-green-200">รับคู่มือแล้ว {fmtDateTime(v.handbookAt)}</span>}
                  </td>
                  <td className="min-w-36 px-3 py-2 text-[13px]">{visitorTypeText(v) ?? '-'}</td>
                  <td className="whitespace-nowrap px-3 py-2">{v.birthDate ? <>{fmtBirth(v.birthDate)}<div className="text-xs text-slate-500">{v.age != null && `${v.age} ปี`}</div></> : v.age != null ? `${v.age} ปี` : '-'}</td>
                  {showId && <td className="whitespace-nowrap px-3 py-2 text-[13px]"><IdNumber value={v.idCardNo} empty={<span className="text-xs text-slate-400">รปภ. บันทึกตอนเข้า</span>} /></td>}
                  {hasCopies && <td className="whitespace-nowrap px-3 py-2">
                    {v.idCardCopyId ? (
                      <IdCardCopyLink copyId={v.idCardCopyId} className="inline-flex items-center gap-1 text-brand-700 hover:underline">
                        <IdCard className="h-4 w-4" /> ดูสำเนา
                      </IdCardCopyLink>
                    ) : '-'}
                  </td>}
                  {hasCodes && <td className="whitespace-nowrap px-3 py-2 font-mono text-base font-bold tracking-[0.15em] text-brand-800">{(v.factoryAccess ?? r.factoryAccess) === false ? <span className="font-sans text-xs font-normal tracking-normal text-slate-500">ไม่ต้องอบรม</span> : v.trainingCode ?? '-'}</td>}
                  <td className="px-3 py-2">{v.position || '-'}</td>
                  <td className="px-3 py-2">{v.vehiclePlate || '-'}{v.cameWith?.changed && <div className="whitespace-nowrap text-xs font-semibold text-amber-700">มาจริง: {v.cameWith.plates.join(', ') || 'ไม่ได้นำรถมา'}</div>}<div className="mt-0.5"><ZoneCardChip factoryAccess={v.factoryAccess ?? r.factoryAccess} /></div></td>
                  <td className={cx('px-3 py-2', GATE_STYLE[v.gateStatus])}>{GATE_LABEL[v.gateStatus]}</td>
                </tr>
              ))}
            </Table>
            <h3 className="mb-2 mt-5 font-semibold text-navy-800">เอกสารแนบ</h3>
            {!r.attachments.length ? (
              <p className="text-sm text-slate-500">ไม่มี</p>
            ) : (
              <ul className="space-y-2">
                {r.attachments.map((a) => (
                  <li key={a.id}>
                    <a href={withBase(`/api/requests/${r.id}/attachments/${a.id}`)} target="_blank" className="flex items-center gap-2 text-sm text-brand-700 hover:underline">
                      <Paperclip className="h-4 w-4" /> {a.fileName}
                      <span className="text-xs text-slate-500">
                        ({fileSize(a.fileSize)}){a.docSubject && ` · เรื่อง ${a.docSubject}`}{a.docNo && ` · เลขที่ ${a.docNo}`}{a.docDate && ` · ลงวันที่ ${fmtDate(a.docDate)}`}
                      </span>
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card title="ส่วนที่ 2–3: วัตถุประสงค์และประเภทบุคคลภายนอก">
            <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
              <Info label="วัตถุประสงค์" wide>{r.purpose}</Info>
              <Info label="พื้นที่ที่เข้า" wide>
                <div className="flex flex-wrap gap-1.5">
                  {r.areas.map((a) => (
                    <span key={a.area.id} className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs">{a.area.name}</span>
                  ))}
                  {r.areaOther && <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-xs ring-1 ring-amber-200">อื่นๆ: {r.areaOther}</span>}
                </div>
              </Info>
              <Info label="โซนที่เข้า / สีบัตร" wide>
                {r.vehicles?.length ? (
                  // zone + pass per car since 14 ธ.ค. 2569
                  <div className="flex flex-wrap gap-2">
                    {r.vehicles.map((c) => (
                      <span key={c.id} className="inline-flex items-center gap-1.5 rounded-xl bg-slate-50 px-2.5 py-1 ring-1 ring-slate-200">
                        <b>{c.plate}</b> <ZoneCardChip factoryAccess={c.factoryAccess} />
                      </span>
                    ))}
                    {r.visitors.some((v) => !v.vehicleId) && <span className="self-center text-xs text-slate-500">คนที่ไม่ได้นำรถมา: ดูโซนในรายชื่อ</span>}
                  </div>
                ) : <ZoneCardInfo factoryAccess={r.factoryAccess} />}
              </Info>
              <Info label="การขออนุญาตถ่ายภาพ">
                {r.photoRequested ? <span className="flex items-center gap-1 text-amber-700"><Camera className="h-4 w-4" /> ต้องการ — {r.photoReason}</span> : 'ไม่ต้องการ'}
              </Info>
              <Info label="หน่วยงานต้นสังกัดของผู้ขออนุญาต" wide>{r.approvalDepartment?.name ?? '-'}{r.approver && ` — ผู้อนุมัติ ${r.approver.fullName}`}{!r.approver && r.pendingApprovers.length > 0 && ` — ผู้อนุมัติ ${r.pendingApprovers.map((p) => p.fullName).join(' หรือ ')}`}</Info>
              <Info label="ประเภทบุคคลภายนอก">{[...new Set(r.visitors.map(visitorTypeText).filter(Boolean))].join(' · ') || r.visitorTypeOther || r.visitorType.name}</Info>
            </dl>
          </Card>

          <TrainingPanel requestId={r.id} variant="detail" />

          {assessment && (
            <Card title="ผลการประเมินความเสี่ยง (จป.)" icon={<ShieldCheck className="h-5 w-5 text-cyan-600" />}>
              <div className="flex flex-wrap items-center gap-3 text-sm">
                <RiskBadge level={assessment.riskLevel} />
                <span className={cx('rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset', RESULT_STYLE[assessment.result])}>
                  {RESULT_LABEL[assessment.result]}
                </span>
                <span className="text-slate-500">โดย {assessment.assessor.fullName} · {fmtDateTime(assessment.assessedAt)}</span>
              </div>
              {assessment.items && assessment.items.length > 0 && (
                <div className="mt-3">
                  <Table head={['หัวข้อประเมิน', 'ระดับความเสี่ยง', 'หมายเหตุ']}>
                    {assessment.items.map((it) => (
                      <tr key={it.key}>
                        <td className="px-3 py-2">{it.label ?? criteria?.find((c) => c.key === it.key)?.label ?? it.key}</td>
                        <td className="px-3 py-2"><RiskBadge level={it.level} /></td>
                        <td className="px-3 py-2 text-slate-600">{it.note || '-'}</td>
                      </tr>
                    ))}
                  </Table>
                </div>
              )}
              {assessment.conditions && (
                <div className={cx('mt-3 rounded-lg border p-3 text-sm', assessment.result === 'CONDITIONAL' ? 'border-amber-200 bg-amber-50 text-amber-900' : 'border-slate-200 bg-slate-50')}>
                  <b>{assessment.result === 'CONDITIONAL' ? 'เงื่อนไข: ' : 'หมายเหตุ: '}</b>{assessment.conditions}
                </div>
              )}
              {assessment.measures.length > 0 && (
                <>
                  <h4 className="mb-1 mt-3 text-sm font-medium text-slate-700">มาตรการควบคุม</h4>
                  <ul className="list-inside list-disc space-y-0.5 text-sm text-slate-700">
                    {assessment.measures.map((m) => <li key={m.measure.id}>{m.measure.name}</li>)}
                  </ul>
                </>
              )}
              {assessment.summary && <p className="mt-3 rounded-lg bg-slate-50 p-3 text-sm"><b>ความเห็น จป.: </b>{assessment.summary}</p>}
            </Card>
          )}
        </div>

        <div className="space-y-5">
          {isAssessable(r) && hasRole('SAFETY') && (
            <Card title="ประเมินความเสี่ยง" icon={<ShieldCheck className="h-5 w-5 text-cyan-600" />} className="ring-2 ring-cyan-200">
              <p className="mb-3 text-sm text-slate-600">{r.safetyState === 'REJECT' ? 'จป. ไม่อนุญาตไว้ — ถ้าแก้ไขเรียบร้อยแล้ว ประเมินใหม่ได้' : 'QR ออกแล้วและใช้เข้าป้อม 1 ได้ — ป้อม 2 จะเปิดเมื่อ จป. อนุญาตและคนนั้นอบรมผ่าน'}</p>
              <LinkButton href={`/requests/${r.id}/assess`} className="w-full"><ShieldCheck className="h-4 w-4" /> {r.safetyState === 'REJECT' ? 'ประเมินใหม่' : 'เริ่มประเมินความเสี่ยง'}</LinkButton>
            </Card>
          )}
          {r.status === 'PENDING_HR' && hasRole('HR') && (
            <DecisionPanel
              title="ผู้จัดการฝ่าย HR พิจารณา"
              hint={`เมื่ออนุมัติ ระบบออก QR Code ให้ผู้พาเข้าทันที ใช้เข้าป้อม 1 ได้เลย${anyFactory ? ` · คำขอนี้มีคนเข้าโซนโรงงาน — ป้อม 2 เข้าได้เมื่ออบรมผ่าน${flow.data?.safetyStep === false ? '' : 'และ จป. อนุญาต'}` : ''}`}
              path={`/requests/${r.id}/hr-review`}
              options={DECISIONS}
              onDone={after}
            />
          )}
          {r.status === 'PENDING_APPROVAL' && r.canApprove && (
            <DecisionPanel
              title="ผู้จัดการฝ่ายพิจารณา"
              hint="เมื่ออนุมัติ คำขอจะส่งต่อให้ผู้จัดการฝ่าย HR"
              path={`/requests/${r.id}/approve`}
              options={DECISIONS}
              onDone={after}
            />
          )}
          {r.status === 'PENDING_APPROVAL' && r.pendingApprovers.length > 0 && (
            <Alert kind="info">
              รอ <b>{r.pendingApprovers.map((p) => p.fullName).join(' หรือ ')}</b> อนุมัติ
              {r.pendingApprovers.length > 1 && ' (คนใดคนหนึ่งอนุมัติก็ได้)'}
            </Alert>
          )}
          {/* The จป. row: only when somebody goes into the factory zone, and not while that step is switched off. */}
          <Progress status={r.status} safety={r.safetyState ?? null} showSafety={!!r.safetyState || (anyFactory && !r.approvedAt && flow.data?.safetyStep !== false)} />
          {!!r.gateLogs?.length && <GateLogs rows={r.gateLogs} />}
          <Card title="ประวัติการดำเนินการ" icon={<Clock className="h-5 w-5 text-brand-600" />}>
            <ol className="relative space-y-4 border-l border-slate-200 pl-5">
              {r.actions.map((a) => (
                <li key={a.id} className="relative">
                  <span className={cx('absolute -left-[27px] top-1 h-3 w-3 rounded-full ring-4 ring-white',
                    ['REJECT', 'CANCEL'].includes(a.action) ? 'bg-red-500' : a.action === 'RETURN' ? 'bg-orange-400' : 'bg-brand-500')} />
                  <div className="text-sm font-medium text-slate-800">{ACTION_LABEL[a.action] ?? a.action}</div>
                  <div className="text-xs text-slate-500">
                    {STEP_LABEL[a.step]}{a.actor && ` · ${a.actor.fullName}`} · {fmtDateTime(a.createdAt)}
                  </div>
                  {a.comment && <div className="mt-1 rounded bg-slate-50 px-2 py-1 text-xs text-slate-600">{a.comment}</div>}
                </li>
              ))}
            </ol>
          </Card>
        </div>
      </div>

      <CancelModal open={showCancel} id={r.id} onClose={() => setShowCancel(false)} onDone={after} />
      <DeleteRequestModal
        request={showDelete ? r : null}
        onClose={() => setShowDelete(false)}
        onDeleted={() => {
          refreshTasks();
          router.replace('/requests');
        }}
      />
    </div>
  );
}

function Info({ label, wide, children }: { label: string; wide?: boolean; children: ReactNode }) {
  return (
    <div className={wide ? 'sm:col-span-2' : ''}>
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="mt-0.5 text-slate-800">{children}</dd>
    </div>
  );
}

const DECISIONS: DecisionOption[] = [
  { decision: 'APPROVE', label: 'อนุมัติ', variant: 'success', icon: CheckCircle2 },
  { decision: 'REJECT', label: 'ไม่อนุมัติ', variant: 'danger', icon: XCircle, needsComment: true },
  { decision: 'RETURN', label: 'ส่งกลับแก้ไข', variant: 'warning', icon: RotateCcw, needsComment: true },
];

// REJECTED is left out of "done" for later steps; the timeline shows who rejected it.
const PROGRESS: { label: string; done: RequestStatus[]; current: RequestStatus[] }[] = [
  { label: 'พนักงานยื่นคำขอ', done: ['PENDING_SAFETY', 'PENDING_HR', 'PENDING_APPROVAL', 'APPROVED', 'IN_PROGRESS', 'COMPLETED', 'REJECTED', 'EXPIRED'], current: ['DRAFT', 'RETURNED'] },
  { label: 'ผู้จัดการฝ่ายอนุมัติ', done: ['PENDING_HR', 'PENDING_SAFETY', 'APPROVED', 'IN_PROGRESS', 'COMPLETED', 'EXPIRED'], current: ['PENDING_APPROVAL'] },
  { label: 'ผู้จัดการฝ่าย HR อนุมัติ → ได้ QR เข้าป้อม 1', done: ['PENDING_SAFETY', 'APPROVED', 'IN_PROGRESS', 'COMPLETED', 'EXPIRED'], current: ['PENDING_HR'] },
  { label: 'รปภ. ควบคุมการเข้า-ออก', done: ['COMPLETED'], current: ['APPROVED', 'IN_PROGRESS'] },
];

function Progress({ status, safety, showSafety }: { status: RequestStatus; safety: SafetyState | null; showSafety: boolean }) {
  const rows = PROGRESS.map((p) => ({ label: p.label, state: p.done.includes(status) ? 'done' : p.current.includes(status) ? 'now' : 'next' }));
  if (showSafety) {
    const state = safety === 'PASS' ? 'done' : safety === 'REJECT' ? 'no' : safety === 'WAIT' && ['APPROVED', 'IN_PROGRESS'].includes(status) ? 'now' : 'next';
    rows.splice(3, 0, { label: safety === 'REJECT' ? 'จป. ไม่อนุญาตโซนโรงงาน (ป้อม 2)' : 'จป. อนุญาตโซนโรงงาน (ป้อม 2)', state });
  }
  return (
    <Card title="ขั้นตอน">
      <ol className="space-y-3">
        {rows.map((p) => {
          const done = p.state === 'done';
          const current = p.state === 'now';
          return (
            <li key={p.label} className="flex items-center gap-3 text-sm">
              {done ? <CheckCircle2 className="h-5 w-5 text-leaf-600" /> : p.state === 'no' ? <XCircle className="h-5 w-5 text-red-500" /> : current ? <Clock className="h-5 w-5 text-amber-500" /> : <Circle className="h-5 w-5 text-slate-300" />}
              <span className={cx(done ? 'text-slate-700' : current ? 'font-semibold text-amber-700' : 'text-slate-400')}>{p.label}</span>
            </li>
          );
        })}
      </ol>
    </Card>
  );
}

function SubmitButton({ id, returned, onDone }: { id: number; returned: boolean; onDone: () => void }) {
  const [loading, setLoading] = useState(false);
  return (
    <Button
      loading={loading}
      onClick={async () => {
        const ok = await askConfirm(
          `${returned ? 'ส่งคำขออีกครั้ง' : 'ยืนยันส่งคำขอ'}

ข้าพเจ้าเป็นผู้พาบุคคลภายนอกตามรายชื่อเข้าพื้นที่ รับรองว่าข้อมูลเป็นความจริง และจะดูแลให้ปฏิบัติตามระเบียบของบริษัทตลอดเวลา`,
        );
        if (!ok) return;
        setLoading(true);
        try {
          await api(`/requests/${id}/submit`, { body: { hostConfirmed: true } });
          onDone();
          void showBringId('ส่งคำขอเรียบร้อยแล้ว กรุณาแจ้งผู้เข้าพื้นที่ทุกคนด้วย');
        } catch (e) {
          void showMessage((e as Error).message);
        } finally {
          setLoading(false);
        }
      }}
    >
      <Send className="h-4 w-4" /> {returned ? 'ส่งอีกครั้ง' : 'ส่งคำขอ'}
    </Button>
  );
}

interface DecisionOption {
  decision: string;
  label: string;
  variant: 'success' | 'danger' | 'warning';
  icon: typeof CheckCircle2;
  needsComment?: boolean;
}

function DecisionPanel({ title, hint, path, options, onDone }: {
  title: string;
  hint?: string;
  path: string;
  options: DecisionOption[];
  onDone: () => void;
}) {
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function send(o: DecisionOption) {
    if (o.needsComment && !comment.trim()) return setError(`กรุณาระบุเหตุผลที่${o.label}`);
    if (!(await askConfirm(`ยืนยัน "${o.label}"?`, { danger: o.variant === 'danger', ok: o.label }))) return;
    setBusy(o.decision);
    setError(null);
    try {
      await api(path, { body: { decision: o.decision, comment } });
      onDone();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card title={title} icon={<CheckCircle2 className="h-5 w-5 text-leaf-600" />} className="ring-2 ring-green-200">
      <div className="space-y-3">
        {hint && <p className="text-sm text-slate-500">{hint}</p>}
        <label className="block">
          <span className="mb-1 block text-sm font-medium text-slate-700">ความเห็น</span>
          <textarea className="input min-h-20" value={comment} onChange={(e) => setComment(e.target.value)} placeholder="จำเป็นเมื่อไม่อนุมัติ หรือส่งกลับแก้ไข" />
        </label>
        {error && <Alert>{error}</Alert>}
        <div className="flex flex-col gap-2">
          {options.map((o) => (
            <Button key={o.decision} variant={o.variant} loading={busy === o.decision} disabled={!!busy} onClick={() => send(o)}>
              <o.icon className="h-4 w-4" /> {o.label}
            </Button>
          ))}
        </div>
      </div>
    </Card>
  );
}

function CancelModal({ open, id, onClose, onDone }: { open: boolean; id: number; onClose: () => void; onDone: () => void }) {
  const router = useRouter();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Modal open={open} title="ยกเลิกคำขอ" onClose={onClose}>
      <label className="block">
        <span className="mb-1 block text-sm font-medium text-slate-700">เหตุผลที่ยกเลิก *</span>
        <textarea className="input min-h-20" value={reason} onChange={(e) => setReason(e.target.value)} />
      </label>
      {error && <div className="mt-3"><Alert>{error}</Alert></div>}
      <div className="mt-4 flex justify-end gap-2">
        <Button variant="outline" onClick={onClose}>ปิด</Button>
        <Button
          variant="danger"
          loading={busy}
          onClick={async () => {
            if (!reason.trim()) return setError('กรุณาระบุเหตุผล');
            setBusy(true);
            try {
              await api(`/requests/${id}/cancel`, { body: { reason } });
              onClose();
              onDone();
              router.refresh();
            } catch (e) {
              setError((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          ยืนยันยกเลิก
        </Button>
      </div>
    </Modal>
  );
}

const HR_RESULT_LABEL: Record<string, string> = { NO_PROBLEM: 'ตรวจแล้ว ไม่พบความผิด', RECOVERED: 'ยึด/เรียกของคืนแล้ว', POLICE: 'แจ้งความ / ส่งเจ้าหน้าที่', OTHER: 'อื่นๆ' };

/** รปภ. ตรวจขาออกแล้วพบปัญหา — shown to everyone who can open the request (HR is notified at once). */
function GateIssues({ issues }: { issues: NonNullable<RequestDetail['gateIssues']> }) {
  const canPhoto = useAuth().hasRole('HR', 'SECURITY');
  const open = issues.filter((i) => !i.releasedAt).length;
  return (
    <div className={cx('rounded-2xl p-4 ring-1', open ? 'bg-red-50 ring-red-100' : 'bg-slate-50 ring-slate-200')}>
      <div className={cx('font-bold', open ? 'text-red-700' : 'text-slate-700')}>
        ⚠️ รปภ. ตรวจขาออกพบปัญหา{open ? ` — ยังไม่ให้ออก ${open} คน (ติดต่อป้อม รปภ.)` : ' (ปล่อยออกแล้ว)'}
      </div>
      <ul className="mt-2 space-y-2 text-sm">
        {issues.map((i) => (
          <li key={i.id} className="rounded-xl bg-white p-3 ring-1 ring-slate-200">
            <div className="flex flex-wrap items-center gap-2">
              <b>{i.visitor.fullName}</b>
              {i.visitor.vehiclePlate && <span className="text-slate-500">· {i.visitor.vehiclePlate}</span>}
              <span className={cx('ml-auto rounded-full px-2 py-0.5 text-xs font-semibold', i.releasedAt ? 'bg-green-100 text-green-700' : 'bg-red-600 text-white')}>
                {i.releasedAt ? `ตรวจซ้ำแล้ว ให้ออก ${fmtDateTime(i.releasedAt)}` : 'ยังไม่ให้ออก'}
              </span>
            </div>
            <div className="mt-1 text-red-800">{i.reason}{i.note && ` — ${i.note}`}</div>
            <div className="mt-1 text-xs text-slate-500">
              {i.gate === 'FACTORY' ? 'ป้อม 2' : 'ป้อม 1'} · {i.guard.fullName} · {fmtDateTime(i.createdAt)}
              {i.photo && canPhoto && <> · <PhotoLink src={withBase(`/api/gate/issues/${i.id}/photo`)} title="รูปที่ รปภ. ถ่าย" className="font-medium text-brand-700 underline">ดูรูป</PhotoLink></>}
            </div>
            {i.hrResult && (
              <div className="mt-1.5 rounded-lg bg-slate-50 px-2.5 py-1.5 text-xs text-slate-700">
                <b>ผลตรวจสอบ HR:</b> {HR_RESULT_LABEL[i.hrResult] ?? i.hrResult}{i.hrNote && ` — ${i.hrNote}`} · {i.hrBy?.fullName}{i.hrAt && ` · ${fmtDateTime(i.hrAt)}`}
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** บันทึกเข้า-ออก — every gate record: which gate, who scanned, how far the guard's phone was from that gate. */
function GateLogs({ rows }: { rows: NonNullable<RequestDetail['gateLogs']> }) {
  return (
    <Card title="บันทึกเข้า-ออกที่ป้อม" icon={<MapPin className="h-5 w-5 text-brand-600" />}>
      <ul className="divide-y divide-slate-100 text-sm">
        {rows.map((l) => (
          <li key={l.id} className="py-2">
            <div className="flex flex-wrap items-baseline justify-between gap-x-2">
              <span><b className={l.direction === 'IN' ? 'text-blue-700' : 'text-green-700'}>{l.direction === 'IN' ? 'เข้า' : 'ออก'}</b> {l.gate ? GATE_SHORT[l.gate] : l.gateName ?? '-'} · {l.visitor.fullName}</span>
              <span className="text-xs text-slate-500">{fmtDateTime(l.loggedAt)}</span>
            </div>
            <div className="text-xs text-slate-500">
              โดย {l.guard.fullName}
              {l.geoChecked ? ` · ตรวจตำแหน่งแล้ว ห่างป้อม ${l.geoDistanceM ?? '-'} ม.` : ''}
              {l.direction === 'OUT' && l.exitChecked ? ' · ตรวจก่อนออก: ปกติ' : ''}
              {l.direction === 'IN' && l.vehiclePlateChecked != null ? ` · รถที่มา: ${l.vehiclePlateChecked || 'ไม่ได้นำรถมา'}` : ''}
              {l.note ? ` · ${l.note}` : ''}
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** อยู่เกินเวลา — who is still inside past the allowed time, and who left late (ป้อม 1). */
function Overtime({ rows, timeTo }: { rows: NonNullable<RequestDetail['overtime']>; timeTo: string }) {
  const inside = rows.filter((o) => o.inside).length;
  return (
    <div className={cx('rounded-2xl p-4 ring-1', inside ? 'bg-orange-50 ring-orange-100' : 'bg-slate-50 ring-slate-200')}>
      <div className={cx('flex items-center gap-2 font-bold', inside ? 'text-orange-800' : 'text-slate-700')}>
        <Clock className="h-5 w-5" /> {inside ? `มีผู้อยู่เกินเวลา ${inside} คน — อนุญาตถึง ${timeTo} น. กรุณาพาออกที่ป้อม 1` : `มีผู้ออกเกินเวลาที่อนุญาต (${timeTo} น.)`}
      </div>
      <ul className="mt-2 flex flex-wrap gap-2 text-sm">
        {rows.map((o, i) => (
          <li key={i} className={cx('rounded-xl px-3 py-1.5 ring-1', o.inside ? 'bg-white ring-slate-200' : 'bg-white ring-slate-200')}>
            <b>{o.fullName}</b> · {o.inside ? <span className="font-semibold text-orange-700">ยังอยู่ข้างใน เกิน {fmtOver(o.minutes)}</span> : <span className="text-slate-600">ออกเกิน {fmtOver(o.minutes)} ({fmtDateTime(o.at!)})</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}
