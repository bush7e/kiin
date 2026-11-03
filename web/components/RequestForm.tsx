'use client';

import { FileText, Plus, Users, Save, Send, Trash2, UploadCloud, UserCheck } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { api, useApi } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { normalizeIdCard, validIdCard } from '@/lib/idcard';
import { fileSize, RISK_LABEL, todayIso } from '@/lib/format';
import type { Division, Master, RequestDetail } from '@/lib/types';
import { Alert, Button, cx, Field, Modal, Spinner } from './ui';

interface VisitorRow {
  fullName: string;
  position: string;
  idCardNo: string;
  vehiclePlate: string;
  /** ติ๊ก "ไม่ได้นำรถเข้ามา" แทนการกรอกทะเบียน */
  noCar: boolean;
}

interface PendingFile {
  file: File;
  docSubject: string;
  docNo: string;
  docDate: string;
}

const MAX_FILE = 10 * 1024 * 1024;

const emptyVisitor = (): VisitorRow => ({ fullName: '', position: '', idCardNo: '', vehiclePlate: '', noCar: false });

function Section({ no, title, hint, children }: { no: number; title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="overflow-hidden rounded-3xl border border-slate-200/80 bg-white shadow-sm">
      <header className="flex items-start gap-3 border-b border-slate-100 bg-gradient-to-r from-brand-50 to-white px-4 py-3.5 sm:px-6">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-600 text-sm font-bold text-white shadow-sm">{no}</span>
        <div className="min-w-0">
          <h2 className="font-semibold leading-snug text-navy-800">{title}</h2>
          {hint && <p className="mt-0.5 text-xs text-slate-500">{hint}</p>}
        </div>
      </header>
      <div className="space-y-5 p-4 sm:p-6">{children}</div>
    </section>
  );
}

function SubHead({ title, note, right }: { title: string; note?: string; right?: ReactNode }) {
  return (
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
      <h3 className="text-sm font-semibold text-navy-800">
        {title} {note && <span className="font-normal text-slate-500">{note}</span>}
      </h3>
      {right}
    </div>
  );
}

export function RequestForm({ existing }: { existing?: RequestDetail }) {
  const router = useRouter();
  const { user, refreshTasks } = useAuth();
  const master = useApi<Master>('/master');
  const divisions = useApi<Division[]>('/master/divisions');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState<'draft' | 'submit' | null>(null);
  const [hostConfirmed, setHostConfirmed] = useState(false);
  // "มาเป็นกลุ่ม": ใส่ทะเบียนให้ผู้เข้าพื้นที่หลายคนพร้อมกัน (รถคันเดียวกัน)
  const [groupOpen, setGroupOpen] = useState(false);
  const [groupPlate, setGroupPlate] = useState('');
  const [groupSel, setGroupSel] = useState<number[]>([]);

  const [f, setF] = useState(() => ({
    applicantName: existing?.applicantName ?? '',
    applicantOrg: existing?.applicantOrg ?? '',
    applicantAddress: existing?.applicantAddress ?? '',
    applicantPhone: existing?.applicantPhone ?? '',
    visitDateFrom: existing?.visitDateFrom.slice(0, 10) ?? todayIso(),
    visitDateTo: existing?.visitDateTo.slice(0, 10) ?? todayIso(),
    timeFrom: existing?.timeFrom ?? '08:30',
    timeTo: existing?.timeTo ?? '16:30',
    purpose: existing?.purpose ?? '',
    photoRequested: existing?.photoRequested ?? false,
    photoReason: existing?.photoReason ?? '',
    visitorTypeId: existing?.visitorTypeId ?? 0,
    approvalDepartmentId: existing?.approvalDepartmentId ?? 0,
    visitorTypeOther: existing?.visitorTypeOther ?? '',
    areaOther: existing?.areaOther ?? '',
    factoryAccess: (existing?.factoryAccess ?? null) as boolean | null,
    hasAttachment: existing?.hasAttachment ?? false,
  }));
  const [areaOtherOn, setAreaOtherOn] = useState(!!existing?.areaOther);
  const [areaIds, setAreaIds] = useState<number[]>(existing?.areas.map((a) => a.area.id) ?? []);
  const [visitors, setVisitors] = useState<VisitorRow[]>(
    existing?.visitors.map((v) => ({ fullName: v.fullName, position: v.position ?? '', idCardNo: v.idCardNo ?? '', vehiclePlate: v.vehiclePlate ?? '', noCar: !v.vehiclePlate })) ?? [
      emptyVisitor(),
    ],
  );
  const [attachments, setAttachments] = useState(existing?.attachments ?? []);
  const [pending, setPending] = useState<PendingFile[]>([]);
  const [dragging, setDragging] = useState(false);
  // Kept apart from `error` so the form-edit effect below doesn't wipe it as the file list changes.
  const [fileError, setFileError] = useState<string | null>(null);
  const fileCount = attachments.length + pending.length;

  function addFiles(files: File[]) {
    const tooBig = files.filter((x) => x.size > MAX_FILE);
    setFileError(tooBig.length ? `ไฟล์ใหญ่เกิน 10 MB: ${tooBig.map((x) => x.name).join(', ')}` : null);
    setPending((ps) => [...ps, ...files.filter((x) => x.size <= MAX_FILE).map((file) => ({ file, docSubject: '', docNo: '', docDate: '' }))]);
  }

  // A message from the last submit attempt is stale once the user edits the form.
  useEffect(() => setError(null), [f, areaIds, visitors, pending, hostConfirmed]);

  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((p) => ({ ...p, [k]: v }));
  const setVisitor = (i: number, k: keyof VisitorRow, v: string | boolean) =>
    setVisitors((rows) => rows.map((r, j) => (j === i ? { ...r, [k]: v } : r)));

  if (!master.data) return <Spinner />;
  const types = master.data.visitorTypes;

  async function save(e: FormEvent, mode: 'draft' | 'submit') {
    e.preventDefault();
    setError(null);
    // A draft only needs the visitor type (the database requires one); everything else is checked when submitting.
    if (!f.visitorTypeId) return setError('กรุณาเลือกประเภทบุคคลภายนอก (ส่วนที่ 3) — บันทึกร่างต้องเลือกประเภทก่อน');
    const rows = visitors.filter((v) => v.fullName.trim());
    if (mode === 'submit') {
      if (!f.applicantName.trim() || !f.applicantOrg.trim()) return setError('กรุณากรอกชื่อผู้ขออนุญาตและชื่อหน่วยงาน/บริษัท (ส่วนที่ 1)');
      if (!f.applicantAddress.trim()) return setError('กรุณากรอกที่อยู่ (ส่วนที่ 1)');
      if (!f.applicantPhone.trim()) return setError('กรุณากรอกเบอร์ติดต่อ (ส่วนที่ 1)');
      if (!rows.length) return setError('กรุณากรอกรายชื่อผู้เข้าพื้นที่อย่างน้อย 1 คน');
      const noId = rows.findIndex((v) => !v.idCardNo.trim());
      if (noId >= 0) return setError(`กรุณากรอกเลขบัตรประชาชนของผู้เข้าพื้นที่คนที่ ${noId + 1} (ชาวต่างชาติกรอกเลขพาสปอร์ต)`);
      const badId = rows.findIndex((v) => !validIdCard(v.idCardNo));
      if (badId >= 0) return setError(`เลขบัตรประชาชนของผู้เข้าพื้นที่คนที่ ${badId + 1} ไม่ถูกต้อง — ตรวจสอบเลข 13 หลักอีกครั้ง`);
      const missing = rows.findIndex((v) => !v.position.trim() || (!v.noCar && !v.vehiclePlate.trim()));
      if (missing >= 0) return setError(`กรุณากรอกตำแหน่งและทะเบียนรถของผู้เข้าพื้นที่คนที่ ${missing + 1} (ถ้าไม่ได้นำรถเข้ามา ให้ติ๊ก "ไม่ได้นำรถเข้ามา")`);
      if (!f.approvalDepartmentId) return setError('กรุณาเลือกฝ่ายที่บุคคลภายนอกจะไปทำงาน เพื่อขออนุมัติจากผู้จัดการฝ่ายนั้น (ส่วนที่ 2)');
      if (!f.purpose.trim()) return setError('กรุณาระบุวัตถุประสงค์ (ส่วนที่ 2)');
      if (areaOtherOn && !f.areaOther.trim()) return setError('กรุณาระบุพื้นที่อื่นๆ ที่ต้องการเข้า (ส่วนที่ 2)');
      if (!areaIds.length && !areaOtherOn) return setError('กรุณาเลือกพื้นที่ที่จะเข้าอย่างน้อย 1 พื้นที่');
      if (f.factoryAccess === null) return setError('กรุณาเลือกโซนที่จะเข้า: เฉพาะโซนออฟฟิศ หรือเข้าโซนโรงงานด้วย (ส่วนที่ 2)');
      if (!hostConfirmed) return setError('กรุณาติ๊กรับรองว่าคุณเป็นผู้พาบุคคลภายนอกเข้าพื้นที่ (ด้านล่าง)');
    }

    setSaving(mode);
    try {
      // "เอกสารแนบ มี/ไม่มี" on the FM form follows the files actually attached.
      const body = { ...f, areaOther: areaOtherOn ? f.areaOther.trim() : '', hasAttachment: attachments.length + pending.length > 0, areaIds, visitors: rows.map((v) => ({ fullName: v.fullName, position: v.position.trim(), idCardNo: v.idCardNo.trim() ? normalizeIdCard(v.idCardNo) : '', vehiclePlate: v.noCar ? '' : v.vehiclePlate.trim() })) };
      const saved = existing
        ? await api<{ id: number }>(`/requests/${existing.id}`, { method: 'PUT', body })
        : await api<{ id: number }>('/requests', { body });
      for (const p of pending) {
        const fd = new FormData();
        fd.append('file', p.file);
        if (p.docSubject) fd.append('docSubject', p.docSubject);
        if (p.docNo) fd.append('docNo', p.docNo);
        if (p.docDate) fd.append('docDate', p.docDate);
        await api(`/requests/${saved.id}/attachments`, { body: fd });
      }
      if (mode === 'submit') await api(`/requests/${saved.id}/submit`, { body: { hostConfirmed: true } });
      refreshTasks();
      router.push(`/requests/${saved.id}`);
    } catch (err) {
      setError((err as Error).message);
      setSaving(null);
    }
  }

  async function removeExisting(id: number) {
    if (!existing || !confirm('ลบไฟล์แนบนี้?')) return;
    try {
      await api(`/requests/${existing.id}/attachments/${id}`, { method: 'DELETE' });
      setAttachments((a) => a.filter((x) => x.id !== id));
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <form onSubmit={(e) => save(e, 'submit')} className="mx-auto max-w-5xl space-y-4 sm:space-y-5">
      <div className="flex flex-wrap items-center gap-3 rounded-3xl border border-brand-100 bg-gradient-to-r from-brand-50 to-white px-4 py-4 shadow-sm sm:gap-4 sm:px-6">
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-brand-600 text-white shadow"><UserCheck className="h-6 w-6" /></span>
        <div className="min-w-0 flex-1">
          <div className="text-xs font-medium text-brand-700">พนักงานผู้พาเข้า (ผู้รับผิดชอบบุคคลภายนอก)</div>
          <div className="font-semibold text-navy-800">
            {user.fullName}
            {user.position && <span className="font-normal text-slate-600"> · {user.position}</span>}
            {user.department && <span className="font-normal text-slate-600"> · {user.department.name}</span>}
            {user.phone && <span className="font-normal text-slate-600"> · โทร {user.phone}</span>}
          </div>
        </div>
        <p className="w-full text-sm text-slate-600 md:w-auto md:max-w-md">
          บุคคลภายนอกเข้าพื้นที่ได้เฉพาะเมื่อมีพนักงานของบริษัทเป็นผู้พาเข้า ผู้ยื่นคำขอนี้จะถูกบันทึกเป็นผู้พาเข้าและผู้ติดต่อของ รปภ.
        </p>
      </div>

      <Section no={1} title="ข้อมูลทั่วไป" hint="วัน เวลา และข้อมูลผู้ขออนุญาต / บุคคลภายนอก">
        <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
          <Field label="วันที่เข้าพื้นที่" required>
            <input type="date" className="input" value={f.visitDateFrom} min={existing ? undefined : todayIso()}
              onChange={(e) => setF((p) => ({ ...p, visitDateFrom: e.target.value, visitDateTo: p.visitDateTo < e.target.value ? e.target.value : p.visitDateTo }))} required />
          </Field>
          <Field label="ถึงวันที่" required>
            <input type="date" className="input" value={f.visitDateTo} min={f.visitDateFrom} onChange={(e) => set('visitDateTo', e.target.value)} required />
          </Field>
          <Field label="เวลาเริ่ม" required>
            <input type="time" className="input" value={f.timeFrom} onChange={(e) => set('timeFrom', e.target.value)} required />
          </Field>
          <Field label="เวลาสิ้นสุด" required>
            <input type="time" className="input" value={f.timeTo} onChange={(e) => set('timeTo', e.target.value)} required />
          </Field>
          <Field label="ชื่อผู้ขออนุญาต (หัวหน้าคณะบุคคลภายนอก)" required className="col-span-2">
            <input className="input" value={f.applicantName} onChange={(e) => set('applicantName', e.target.value)} required />
          </Field>
          <Field label="ชื่อหน่วยงาน / บริษัท" required className="col-span-2">
            <input className="input" value={f.applicantOrg} onChange={(e) => set('applicantOrg', e.target.value)} required />
          </Field>
          <Field label="ที่อยู่" required className="col-span-2 md:col-span-3">
            <input className="input" value={f.applicantAddress} onChange={(e) => set('applicantAddress', e.target.value)} required />
          </Field>
          <Field label="เบอร์ติดต่อ" required className="col-span-2 md:col-span-1">
            <input className="input" inputMode="tel" value={f.applicantPhone} onChange={(e) => set('applicantPhone', e.target.value)} required />
          </Field>
        </div>

        <div className="border-t border-slate-100 pt-5">
          <SubHead
            title="รายชื่อผู้เข้าพื้นที่"
            note={`(${visitors.filter((v) => v.fullName.trim()).length} คน)`}
            right={
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" size="sm" onClick={() => {
                  setGroupPlate('');
                  setGroupSel(visitors.map((v, i) => (!v.vehiclePlate.trim() ? i : -1)).filter((i) => i >= 0));
                  setGroupOpen(true);
                }}>
                  <Users className="h-4 w-4" /> มาเป็นกลุ่ม (ใช้รถคันเดียวกัน)
                </Button>
                <Button type="button" variant="outline" size="sm" onClick={() => setVisitors((v) => [...v, emptyVisitor()])}>
                  <Plus className="h-4 w-4" /> เพิ่มรายชื่อ
                </Button>
              </div>
            }
          />
          <ul className="space-y-3">
            {visitors.map((v, i) => (
              <li key={i} className="relative rounded-xl border border-slate-200 bg-slate-50/60 p-3 sm:p-4">
                <div className="grid gap-3 sm:grid-cols-[2rem_1fr_1fr] sm:items-start">
                  <span className="flex h-8 w-8 items-center justify-center rounded-full bg-white text-sm font-semibold text-brand-700 ring-1 ring-slate-200 sm:row-span-2">{i + 1}</span>
                  <Field label="ชื่อ - สกุล" required><input className="input" value={v.fullName} onChange={(e) => setVisitor(i, 'fullName', e.target.value)} /></Field>
                  <Field label="ตำแหน่ง" required><input className="input" value={v.position} onChange={(e) => setVisitor(i, 'position', e.target.value)} /></Field>
                  <Field label="เลขบัตรประชาชน" required hint="13 หลัก — ชาวต่างชาติกรอกเลขพาสปอร์ต">
                    <input className="input" inputMode="numeric" autoComplete="off" maxLength={20} value={v.idCardNo} placeholder="x-xxxx-xxxxx-xx-x" onChange={(e) => setVisitor(i, 'idCardNo', e.target.value)} />
                  </Field>
                  <Field label="ทะเบียนรถ" required={!v.noCar}>
                    <input className="input" value={v.noCar ? '' : v.vehiclePlate} disabled={v.noCar} placeholder={v.noCar ? 'ไม่ได้นำรถเข้ามา' : 'กข 1234 สุรินทร์'} onChange={(e) => setVisitor(i, 'vehiclePlate', e.target.value)} />
                    <span className="mt-1.5 flex items-center gap-2 text-xs text-slate-600">
                      <input type="checkbox" checked={v.noCar} onChange={(e) => setVisitor(i, 'noCar', e.target.checked)} /> ไม่ได้นำรถเข้ามา
                    </span>
                  </Field>
                </div>
                {visitors.length > 1 && (
                  <button type="button" onClick={() => setVisitors((rows) => rows.filter((_, j) => j !== i))} className="absolute right-2 top-2 rounded-full p-2 text-red-500 hover:bg-red-50 sm:right-3 sm:top-3" aria-label="ลบรายชื่อ">
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>

        <div className="border-t border-slate-100 pt-5">
          <SubHead title="แนบเอกสารประกอบ" note="(ถ้ามี เช่น หนังสือขออนุญาต ใบรับรองพนักงาน แผนงาน)" right={<span className="text-xs text-slate-500">{fileCount ? `แนบแล้ว ${fileCount} ไฟล์` : 'ยังไม่มีไฟล์แนบ'}</span>} />
          <label
            onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => { e.preventDefault(); setDragging(false); addFiles(Array.from(e.dataTransfer.files)); }}
            className={cx(
              'flex cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed px-4 py-6 text-center transition',
              dragging ? 'border-brand-500 bg-brand-50' : 'border-brand-200 bg-slate-50 hover:bg-brand-50',
            )}
          >
            <UploadCloud className="h-9 w-9 text-brand-500" />
            <span className="text-sm font-medium text-brand-700">คลิกหรือลากไฟล์มาวางที่นี่ เพื่อแนบเอกสาร</span>
            <span className="text-xs text-slate-500">รองรับ PDF, JPG, PNG, Word, Excel (ไม่เกิน 10 MB ต่อไฟล์)</span>
            <input type="file" className="hidden" multiple accept=".pdf,.jpg,.jpeg,.png,.webp,.doc,.docx,.xls,.xlsx"
              onChange={(e) => { addFiles(Array.from(e.target.files ?? [])); e.target.value = ''; }} />
          </label>
          {fileError && <p className="mt-2 text-sm text-red-600">{fileError}</p>}

          {fileCount > 0 && (
            <ul className="mt-3 space-y-2">
              {attachments.map((a) => (
                <li key={a.id} className="flex items-center gap-3 rounded-lg bg-white px-3 py-2 text-sm ring-1 ring-slate-200">
                  <FileText className="h-5 w-5 shrink-0 text-red-500" />
                  <span className="min-w-0 flex-1 truncate">{a.fileName}</span>
                  <span className="hidden text-xs text-slate-500 sm:inline">{[a.docSubject, a.docNo && `เลขที่ ${a.docNo}`].filter(Boolean).join(' · ')}</span>
                  <span className="text-xs text-slate-400">{fileSize(a.fileSize)}</span>
                  <button type="button" onClick={() => removeExisting(a.id)} className="rounded p-1 text-red-500 hover:bg-red-50" aria-label="ลบไฟล์"><Trash2 className="h-4 w-4" /></button>
                </li>
              ))}
              {pending.map((p, i) => (
                <li key={i} className="rounded-lg bg-white p-3 ring-1 ring-slate-200">
                  <div className="flex items-center gap-3 text-sm">
                    <FileText className="h-5 w-5 shrink-0 text-red-500" />
                    <span className="min-w-0 flex-1 truncate">{p.file.name}</span>
                    <span className="text-xs text-slate-400">{fileSize(p.file.size)}</span>
                    <button type="button" onClick={() => setPending((ps) => ps.filter((_, j) => j !== i))} className="rounded p-1 text-red-500 hover:bg-red-50" aria-label="ลบไฟล์"><Trash2 className="h-4 w-4" /></button>
                  </div>
                  <div className="mt-2 grid gap-2 sm:grid-cols-[1fr_160px_160px]">
                    <input className="input" placeholder="ระบุเรื่อง (ไม่บังคับ)" value={p.docSubject} onChange={(e) => setPending((ps) => ps.map((x, j) => (j === i ? { ...x, docSubject: e.target.value } : x)))} />
                    <input className="input" placeholder="เลขที่เอกสาร" value={p.docNo} onChange={(e) => setPending((ps) => ps.map((x, j) => (j === i ? { ...x, docNo: e.target.value } : x)))} />
                    <input type="date" className="input" title="ลงวันที่" value={p.docDate} onChange={(e) => setPending((ps) => ps.map((x, j) => (j === i ? { ...x, docDate: e.target.value } : x)))} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Section>

      <Section no={2} title="วัตถุประสงค์ในการเข้าพื้นที่" hint="เลือกฝ่ายที่ไปทำงาน พื้นที่ และการถ่ายภาพ">
        <div className="rounded-xl border border-brand-100 bg-brand-50 p-4">
          <Field label="ฝ่ายที่บุคคลภายนอกจะไปทำงาน (ขออนุมัติจากผู้จัดการฝ่ายนี้)" required>
            <select className="input bg-white" value={f.approvalDepartmentId || ''} onChange={(e) => set('approvalDepartmentId', Number(e.target.value))}>
              <option value="">— เลือกฝ่าย เช่น ฝ่ายผลิต —</option>
              {divisions.data?.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </Field>
          {(() => {
            const d = divisions.data?.find((x) => x.id === f.approvalDepartmentId);
            if (!d) return <p className="mt-2 text-xs text-slate-600">เมื่อผู้จัดการฝ่าย HR อนุมัติแล้ว คำขอจะส่งต่อให้ผู้จัดการของฝ่ายที่เลือกนี้ (ไม่จำเป็นต้องเป็นฝ่ายของคุณ)</p>;
            return d.approvers.length
              ? <p className="mt-2 text-sm text-slate-700">ผู้อนุมัติ: <b>{d.approvers.map((a) => a.fullName).join(' หรือ ')}</b>{d.approvers.length > 1 && ' (คนใดคนหนึ่งอนุมัติได้)'}</p>
              : <p className="mt-2 text-sm text-amber-700">ฝ่ายนี้ยังไม่ได้กำหนดผู้อนุมัติในระบบ — ผู้มีสิทธิ์หัวหน้าฝ่ายทุกคนจะเห็นคำขอนี้ (แจ้งผู้ดูแลระบบให้ตั้งผู้จัดการฝ่ายนี้)</p>;
          })()}
        </div>
        <Field label="โปรดระบุวัตถุประสงค์" required>
          <textarea className="input min-h-24" value={f.purpose} onChange={(e) => set('purpose', e.target.value)} required />
        </Field>
        <div>
          <span className="mb-2 block text-sm font-medium text-slate-700">พื้นที่ที่ต้องการเข้า <span className="text-red-500">*</span></span>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {master.data.areas.map((a) => (
              <label key={a.id} className={cx('flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-sm transition', areaIds.includes(a.id) ? 'border-brand-500 bg-brand-50 ring-1 ring-brand-500' : 'border-slate-200 hover:border-brand-200 hover:bg-slate-50')}>
                <input type="checkbox" checked={areaIds.includes(a.id)}
                  onChange={(e) => setAreaIds((ids) => (e.target.checked ? [...ids, a.id] : ids.filter((x) => x !== a.id)))} />
                <span className="flex-1">{a.name}</span>
                {a.defaultRiskLevel !== 'LOW' && (
                  <span className={cx('text-xs', a.defaultRiskLevel === 'HIGH' ? 'text-red-600' : 'text-amber-600')}>
                    เสี่ยง{RISK_LABEL[a.defaultRiskLevel]}
                  </span>
                )}
              </label>
            ))}
            <label className={cx('flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-sm transition', areaOtherOn ? 'border-brand-500 bg-brand-50 ring-1 ring-brand-500' : 'border-slate-200 hover:border-brand-200 hover:bg-slate-50')}>
              <input type="checkbox" checked={areaOtherOn} onChange={(e) => setAreaOtherOn(e.target.checked)} />
              <span className="flex-1">อื่นๆ (ระบุ)</span>
            </label>
          </div>
          {areaOtherOn && (
            <input className="input mt-2" placeholder="ระบุพื้นที่อื่นๆ ที่ต้องการเข้า" value={f.areaOther} onChange={(e) => set('areaOther', e.target.value)} required />
          )}
        </div>
        <div>
          <span className="mb-2 block text-sm font-medium text-slate-700">โซนที่จะเข้า <span className="text-red-500">*</span></span>
          <div className="grid gap-2 sm:grid-cols-2">
            {([
              [false, 'เฉพาะโซนออฟฟิศ', 'ผ่านป้อม 1 เท่านั้น ไม่เข้าโรงงาน'],
              [true, 'เข้าโซนโรงงานด้วย', 'ผ่านป้อม 1 แล้วเข้าโซนโรงงานที่ป้อม 2'],
            ] as const).map(([value, title, hint]) => (
              <label key={String(value)} className={cx('flex min-h-14 cursor-pointer items-start gap-3 rounded-xl border px-3 py-2.5 text-sm transition', f.factoryAccess === value ? 'border-brand-500 bg-brand-50 ring-1 ring-brand-500' : 'border-slate-200 hover:border-brand-200 hover:bg-slate-50')}>
                <input type="radio" name="zone" className="mt-0.5" checked={f.factoryAccess === value} onChange={() => set('factoryAccess', value)} />
                <span><b className="block text-slate-800">{title}</b><span className="text-xs text-slate-500">{hint}</span></span>
              </label>
            ))}
          </div>
        </div>
        <div>
          <span className="mb-2 block text-sm font-medium text-slate-700">การขออนุญาตถ่ายภาพ</span>
          <div className="flex flex-wrap items-center gap-6 text-sm">
            <label className="flex items-center gap-2"><input type="radio" checked={!f.photoRequested} onChange={() => set('photoRequested', false)} /> ไม่ต้องการ</label>
            <label className="flex items-center gap-2"><input type="radio" checked={f.photoRequested} onChange={() => set('photoRequested', true)} /> ต้องการ</label>
            {f.photoRequested && (
              <input className="input max-w-md flex-1" placeholder="ระบุเหตุผล" value={f.photoReason} onChange={(e) => set('photoReason', e.target.value)} required />
            )}
          </div>
        </div>
      </Section>

      <Section no={3} title="ประเภทบุคคลภายนอก" hint="เลือกได้ 1 ประเภท">
        <div className="grid gap-2 sm:grid-cols-2">
          {types.map((t) => (
            <label key={t.id} className={cx('flex min-h-11 cursor-pointer flex-wrap items-center gap-2 rounded-xl border px-3 py-2 text-sm transition', f.visitorTypeId === t.id ? 'border-brand-500 bg-brand-50 ring-1 ring-brand-500' : 'border-slate-200 hover:bg-slate-50')}>
              <input type="radio" name="visitorType" checked={f.visitorTypeId === t.id}
                onChange={() => setF((p) => ({ ...p, visitorTypeId: t.id, visitorTypeOther: t.requiresOtherText ? p.visitorTypeOther : '' }))} />
              {t.name}
              {t.requiresOtherText && f.visitorTypeId === t.id && (
                <input className="input mt-1 w-full" placeholder="โปรดระบุ" value={f.visitorTypeOther}
                  onChange={(e) => set('visitorTypeOther', e.target.value)} required />
              )}
            </label>
          ))}
        </div>
      </Section>

      <label className={cx('flex cursor-pointer items-start gap-3 rounded-3xl border-2 bg-white p-4 text-sm shadow-sm', hostConfirmed ? 'border-leaf-500' : 'border-amber-300')}>
        <input type="checkbox" className="mt-0.5 h-5 w-5 accent-green-600" checked={hostConfirmed} onChange={(e) => setHostConfirmed(e.target.checked)} />
        <span>
          <b>ข้าพเจ้า {user.fullName} เป็นผู้พาบุคคลภายนอกตามรายชื่อข้างต้นเข้าพื้นที่</b> รับรองว่าข้อมูลเป็นความจริง
          และจะดูแลให้ปฏิบัติตามระเบียบและมาตรการความปลอดภัยของบริษัทตลอดเวลาที่อยู่ในพื้นที่
        </span>
      </label>

      <Modal open={groupOpen} title="มาเป็นกลุ่ม — ใช้ทะเบียนรถคันเดียวกัน" onClose={() => setGroupOpen(false)}>
        <div className="space-y-4">
          <p className="text-sm text-slate-600">เลือกผู้เข้าพื้นที่ที่มาด้วยรถคันเดียวกัน แล้วกรอกทะเบียนครั้งเดียว ระบบจะใส่ให้ทุกคนที่เลือก (ถ้ามีหลายคัน ทำซ้ำทีละคัน)</p>
          <Field label="ทะเบียนรถ" required>
            <input className="input" autoFocus value={groupPlate} placeholder="เช่น กข 1234 สุรินทร์" onChange={(e) => setGroupPlate(e.target.value)} />
          </Field>
          <div>
            <div className="mb-1.5 flex items-center justify-between text-sm">
              <span className="font-medium text-slate-700">คนที่มากับรถคันนี้ ({groupSel.length} คน)</span>
              <span className="flex gap-3 text-xs">
                <button type="button" className="text-brand-600 hover:underline" onClick={() => setGroupSel(visitors.map((_, i) => i))}>เลือกทั้งหมด</button>
                <button type="button" className="text-slate-500 hover:underline" onClick={() => setGroupSel([])}>ล้าง</button>
              </span>
            </div>
            <ul className="max-h-64 space-y-1.5 overflow-y-auto">
              {visitors.map((v, i) => (
                <li key={i}>
                  <label className={cx('flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm', groupSel.includes(i) ? 'border-brand-500 bg-brand-50' : 'border-slate-200')}>
                    <input type="checkbox" checked={groupSel.includes(i)} onChange={(e) => setGroupSel((sel) => (e.target.checked ? [...sel, i] : sel.filter((x) => x !== i)))} />
                    <span className="w-5 text-xs text-slate-400">{i + 1}</span>
                    <span className="min-w-0 flex-1 truncate">{v.fullName || <span className="text-slate-400">(ยังไม่ได้กรอกชื่อ)</span>}</span>
                    {v.vehiclePlate && !v.noCar && <span className="shrink-0 text-xs text-slate-500">{v.vehiclePlate}</span>}
                  </label>
                </li>
              ))}
            </ul>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setGroupOpen(false)}>ยกเลิก</Button>
            <Button type="button" disabled={!groupPlate.trim() || !groupSel.length} onClick={() => {
              const plate = groupPlate.trim();
              setVisitors((rows) => rows.map((r, i) => (groupSel.includes(i) ? { ...r, vehiclePlate: plate, noCar: false } : r)));
              setGroupOpen(false);
            }}>ใส่ทะเบียนให้ {groupSel.length} คน</Button>
          </div>
        </div>
      </Modal>

      {error && <Alert>{error}</Alert>}

      <div className="sticky bottom-0 z-10 -mx-3 flex flex-wrap justify-end gap-2 border-t border-slate-200 bg-white/95 px-3 py-3 backdrop-blur sm:static sm:mx-0 sm:border-0 sm:bg-transparent sm:px-0 sm:pb-6 sm:backdrop-blur-none">
        <Button type="button" variant="outline" onClick={() => router.back()}>ยกเลิก</Button>
        <Button type="button" variant="outline" loading={saving === 'draft'} disabled={!!saving} onClick={(e) => save(e, 'draft')}>
          <Save className="h-4 w-4" /> บันทึกร่าง
        </Button>
        <Button type="submit" loading={saving === 'submit'} disabled={!!saving}>
          <Send className="h-4 w-4" /> ส่งคำขอ
        </Button>
      </div>
    </form>
  );
}
