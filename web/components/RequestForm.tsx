'use client';

import { Paperclip, Plus, Save, Send, Trash2, UserCheck } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { api, useApi } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fileSize, RISK_LABEL, todayIso } from '@/lib/format';
import type { Master, RequestDetail } from '@/lib/types';
import { Alert, Button, Card, cx, Field, Spinner } from './ui';

interface VisitorRow {
  fullName: string;
  position: string;
  vehiclePlate: string;
}

interface PendingFile {
  file: File;
  docSubject: string;
  docNo: string;
  docDate: string;
}

const emptyVisitor = (): VisitorRow => ({ fullName: '', position: '', vehiclePlate: '' });

function Section({ no, title, children }: { no: number; title: string; children: ReactNode }) {
  return (
    <Card
      title={
        <span>
          <span className="mr-2 rounded bg-brand-600 px-2 py-0.5 text-xs text-white">ส่วนที่ {no}</span>
          {title}
        </span>
      }
    >
      {children}
    </Card>
  );
}

export function RequestForm({ existing }: { existing?: RequestDetail }) {
  const router = useRouter();
  const { user, refreshTasks } = useAuth();
  const master = useApi<Master>('/master');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState<'draft' | 'submit' | null>(null);
  const [hostConfirmed, setHostConfirmed] = useState(false);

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
    visitorTypeOther: existing?.visitorTypeOther ?? '',
    hasAttachment: existing?.hasAttachment ?? false,
  }));
  const [areaIds, setAreaIds] = useState<number[]>(existing?.areas.map((a) => a.area.id) ?? []);
  const [visitors, setVisitors] = useState<VisitorRow[]>(
    existing?.visitors.map((v) => ({ fullName: v.fullName, position: v.position ?? '', vehiclePlate: v.vehiclePlate ?? '' })) ?? [
      emptyVisitor(),
    ],
  );
  const [attachments, setAttachments] = useState(existing?.attachments ?? []);
  const [pending, setPending] = useState<PendingFile[]>([]);

  // A message from the last submit attempt is stale once the user edits the form.
  useEffect(() => setError(null), [f, areaIds, visitors, pending, hostConfirmed]);

  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((p) => ({ ...p, [k]: v }));
  const setVisitor = (i: number, k: keyof VisitorRow, v: string) =>
    setVisitors((rows) => rows.map((r, j) => (j === i ? { ...r, [k]: v } : r)));

  if (!master.data) return <Spinner />;
  const types = master.data.visitorTypes;

  async function save(e: FormEvent, mode: 'draft' | 'submit') {
    e.preventDefault();
    setError(null);
    if (!f.visitorTypeId) return setError('กรุณาเลือกประเภทบุคคลภายนอก (ส่วนที่ 3)');
    if (mode === 'submit' && !hostConfirmed) return setError('กรุณาติ๊กรับรองว่าคุณเป็นผู้พาบุคคลภายนอกเข้าพื้นที่ (ด้านล่าง)');
    if (mode === 'submit' && !areaIds.length) return setError('กรุณาเลือกพื้นที่ที่จะเข้าอย่างน้อย 1 พื้นที่');
    if (mode === 'submit' && f.hasAttachment && !attachments.length && !pending.length) {
      return setError('ระบุว่ามีเอกสารแนบ กรุณาแนบไฟล์');
    }
    const rows = visitors.filter((v) => v.fullName.trim());
    if (!rows.length) return setError('กรุณากรอกรายชื่อผู้เข้าพื้นที่อย่างน้อย 1 คน');

    setSaving(mode);
    try {
      const body = { ...f, areaIds, visitors: rows };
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
    <form onSubmit={(e) => save(e, 'submit')} className="space-y-5">
      <div className="flex flex-wrap items-center gap-4 rounded-xl border border-brand-100 bg-brand-50 px-5 py-4">
        <UserCheck className="h-8 w-8 shrink-0 text-brand-600" />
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

      <Section no={1} title="ข้อมูลทั่วไป สำหรับผู้ขออนุญาต / บุคคลภายนอก">
        <div className="grid gap-4 md:grid-cols-4">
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
          <Field label="ชื่อผู้ขออนุญาต (หัวหน้าคณะบุคคลภายนอก)" required className="md:col-span-2">
            <input className="input" value={f.applicantName} onChange={(e) => set('applicantName', e.target.value)} required />
          </Field>
          <Field label="ชื่อหน่วยงาน / บริษัท" required className="md:col-span-2">
            <input className="input" value={f.applicantOrg} onChange={(e) => set('applicantOrg', e.target.value)} required />
          </Field>
          <Field label="ที่อยู่" className="md:col-span-3">
            <input className="input" value={f.applicantAddress} onChange={(e) => set('applicantAddress', e.target.value)} />
          </Field>
          <Field label="เบอร์ติดต่อ">
            <input className="input" value={f.applicantPhone} onChange={(e) => set('applicantPhone', e.target.value)} />
          </Field>
        </div>

        <div className="mt-6">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="font-semibold text-navy-800">
              รายชื่อผู้เข้าพื้นที่ <span className="text-sm font-normal text-slate-500">(จำนวน {visitors.filter((v) => v.fullName.trim()).length} คน)</span>
            </h3>
            <Button type="button" variant="outline" size="sm" onClick={() => setVisitors((v) => [...v, emptyVisitor()])}>
              <Plus className="h-4 w-4" /> เพิ่มรายชื่อ
            </Button>
          </div>
          <div className="overflow-x-auto rounded-lg border border-slate-200">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-left text-slate-600">
                <tr>
                  <th className="w-14 px-3 py-2">ลำดับ</th>
                  <th className="px-3 py-2">ชื่อ - สกุล *</th>
                  <th className="px-3 py-2">ตำแหน่ง</th>
                  <th className="px-3 py-2">ทะเบียนรถ</th>
                  <th className="w-12" />
                </tr>
              </thead>
              <tbody>
                {visitors.map((v, i) => (
                  <tr key={i} className="border-t border-slate-100">
                    <td className="px-3 py-1.5 text-center text-slate-500">{i + 1}</td>
                    <td className="px-2 py-1.5"><input className="input" value={v.fullName} onChange={(e) => setVisitor(i, 'fullName', e.target.value)} /></td>
                    <td className="px-2 py-1.5"><input className="input" value={v.position} onChange={(e) => setVisitor(i, 'position', e.target.value)} /></td>
                    <td className="px-2 py-1.5"><input className="input" value={v.vehiclePlate} placeholder="เช่น กข 1234 สุรินทร์" onChange={(e) => setVisitor(i, 'vehiclePlate', e.target.value)} /></td>
                    <td className="px-2 text-center">
                      {visitors.length > 1 && (
                        <button type="button" onClick={() => setVisitors((rows) => rows.filter((_, j) => j !== i))} className="rounded p-1.5 text-red-500 hover:bg-red-50" aria-label="ลบแถว">
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="mt-6">
          <span className="mb-2 block text-sm font-medium text-slate-700">เอกสารแนบ</span>
          <div className="flex gap-6 text-sm">
            <label className="flex items-center gap-2"><input type="radio" checked={!f.hasAttachment} onChange={() => set('hasAttachment', false)} /> ไม่มี</label>
            <label className="flex items-center gap-2"><input type="radio" checked={f.hasAttachment} onChange={() => set('hasAttachment', true)} /> มี</label>
          </div>
          {f.hasAttachment && (
            <div className="mt-3 space-y-2 rounded-lg border border-dashed border-slate-300 bg-slate-50 p-4">
              {attachments.map((a) => (
                <div key={a.id} className="flex items-center gap-3 rounded-md bg-white px-3 py-2 text-sm ring-1 ring-slate-200">
                  <Paperclip className="h-4 w-4 text-slate-400" />
                  <span className="flex-1 truncate">{a.fileName} <span className="text-slate-400">({fileSize(a.fileSize)})</span></span>
                  <span className="text-xs text-slate-500">{[a.docSubject, a.docNo && `เลขที่ ${a.docNo}`].filter(Boolean).join(' · ')}</span>
                  <button type="button" onClick={() => removeExisting(a.id)} className="text-red-500"><Trash2 className="h-4 w-4" /></button>
                </div>
              ))}
              {pending.map((p, i) => (
                <div key={i} className="grid items-end gap-2 rounded-md bg-white p-3 ring-1 ring-slate-200 md:grid-cols-[1fr_1fr_140px_150px_auto]">
                  <div className="truncate text-sm"><Paperclip className="mr-1 inline h-4 w-4 text-slate-400" />{p.file.name}</div>
                  <input className="input" placeholder="ระบุเรื่อง" value={p.docSubject} onChange={(e) => setPending((ps) => ps.map((x, j) => (j === i ? { ...x, docSubject: e.target.value } : x)))} />
                  <input className="input" placeholder="เลขที่เอกสาร" value={p.docNo} onChange={(e) => setPending((ps) => ps.map((x, j) => (j === i ? { ...x, docNo: e.target.value } : x)))} />
                  <input type="date" className="input" title="ลงวันที่" value={p.docDate} onChange={(e) => setPending((ps) => ps.map((x, j) => (j === i ? { ...x, docDate: e.target.value } : x)))} />
                  <button type="button" onClick={() => setPending((ps) => ps.filter((_, j) => j !== i))} className="p-2 text-red-500"><Trash2 className="h-4 w-4" /></button>
                </div>
              ))}
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm hover:bg-slate-50">
                <Plus className="h-4 w-4" /> เลือกไฟล์ (PDF, รูปภาพ, Word, Excel ไม่เกิน 10 MB)
                <input type="file" className="hidden" multiple accept=".pdf,.jpg,.jpeg,.png,.webp,.doc,.docx,.xls,.xlsx"
                  onChange={(e) => {
                    const files = Array.from(e.target.files ?? []);
                    const tooBig = files.find((x) => x.size > 10 * 1024 * 1024);
                    if (tooBig) setError(`ไฟล์ ${tooBig.name} ใหญ่เกิน 10 MB`);
                    setPending((ps) => [...ps, ...files.filter((x) => x.size <= 10 * 1024 * 1024).map((file) => ({ file, docSubject: '', docNo: '', docDate: '' }))]);
                    e.target.value = '';
                  }} />
              </label>
            </div>
          )}
        </div>
      </Section>

      <Section no={2} title="วัตถุประสงค์ในการเข้าพื้นที่">
        <Field label="โปรดระบุวัตถุประสงค์" required>
          <textarea className="input min-h-24" value={f.purpose} onChange={(e) => set('purpose', e.target.value)} required />
        </Field>
        <div className="mt-4">
          <span className="mb-2 block text-sm font-medium text-slate-700">พื้นที่ที่ต้องการเข้า *</span>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {master.data.areas.map((a) => (
              <label key={a.id} className={cx('flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm', areaIds.includes(a.id) ? 'border-brand-500 bg-brand-50' : 'border-slate-200')}>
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
          </div>
        </div>
        <div className="mt-4">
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

      <Section no={3} title="ประเภทบุคคลภายนอก">
        <div className="space-y-2">
          {types.map((t) => (
            <label key={t.id} className="flex items-center gap-2 text-sm">
              <input type="radio" name="visitorType" checked={f.visitorTypeId === t.id}
                onChange={() => setF((p) => ({ ...p, visitorTypeId: t.id, visitorTypeOther: t.requiresOtherText ? p.visitorTypeOther : '' }))} />
              {t.name}
              {t.requiresOtherText && f.visitorTypeId === t.id && (
                <input className="input ml-2 max-w-md" placeholder="โปรดระบุ" value={f.visitorTypeOther}
                  onChange={(e) => set('visitorTypeOther', e.target.value)} required />
              )}
            </label>
          ))}
        </div>
      </Section>

      <label className={cx('flex cursor-pointer items-start gap-3 rounded-xl border-2 bg-white p-4 text-sm', hostConfirmed ? 'border-leaf-500' : 'border-amber-300')}>
        <input type="checkbox" className="mt-0.5 h-5 w-5 accent-green-600" checked={hostConfirmed} onChange={(e) => setHostConfirmed(e.target.checked)} />
        <span>
          <b>ข้าพเจ้า {user.fullName} เป็นผู้พาบุคคลภายนอกตามรายชื่อข้างต้นเข้าพื้นที่</b> รับรองว่าข้อมูลเป็นความจริง
          และจะดูแลให้ปฏิบัติตามระเบียบและมาตรการความปลอดภัยของบริษัทตลอดเวลาที่อยู่ในพื้นที่
        </span>
      </label>

      {error && <Alert>{error}</Alert>}

      <div className="flex flex-wrap justify-end gap-2 pb-6">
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
