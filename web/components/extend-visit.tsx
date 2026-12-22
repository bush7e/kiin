'use client';

import { CalendarPlus } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { DateInput } from './date-input';
import { TimeInput } from './time-input';
import { Alert, Button, Field, Modal } from './ui';
import { api } from '@/lib/api';
import { fmtDate, fmtWindow, todayIso } from '@/lib/format';

type Req = { id: number; visitDateTo: string; timeFrom: string; timeTo: string; status: string };

/**
 * "ขยายวัน/เวลา" (user, 22 ธ.ค. 2569): the host (or HR) gives the party more days or other hours.
 * No approval, takes effect at once; a closed request opens again with the same QR. HR and the manager are told.
 */
export function ExtendVisitButton({ r, onDone }: { r: Req; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}><CalendarPlus className="h-4 w-4" /> ขยายวัน/เวลา</Button>
      {open && <ExtendDialog r={r} onClose={() => setOpen(false)} onDone={onDone} />}
    </>
  );
}

function ExtendDialog({ r, onClose, onDone }: { r: Req; onClose: () => void; onDone: () => void }) {
  const oldTo = r.visitDateTo.slice(0, 10);
  const today = todayIso();
  const minDate = oldTo > today ? oldTo : today;
  const [f, setF] = useState({ visitDateTo: minDate, timeFrom: r.timeFrom, timeTo: r.timeTo, reason: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const closed = ['COMPLETED', 'EXPIRED'].includes(r.status);

  async function save(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!f.visitDateTo) return setError('กรุณาเลือกวันสิ้นสุดใหม่');
    if (f.timeTo <= f.timeFrom) return setError('เวลาสิ้นสุดต้องหลังเวลาเริ่ม');
    if (f.visitDateTo === oldTo && f.timeFrom === r.timeFrom && f.timeTo === r.timeTo) return setError('วันและเวลาเหมือนเดิม — ยังไม่ได้เปลี่ยนอะไร');
    setBusy(true);
    try {
      await api(`/requests/${r.id}/extend`, { body: f });
      onDone();
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open title="ขยายวัน/เวลาเข้าพื้นที่" onClose={onClose}>
      <form onSubmit={save} className="space-y-4">
        <p className="rounded-xl bg-slate-50 px-3 py-2 text-sm text-slate-600">
          เดิม: ถึง <b className="text-navy-800">{fmtDate(oldTo)}</b> เวลา <b className="text-navy-800">{fmtWindow(r)}</b>
        </p>
        <Field label="เข้าพื้นที่ได้ถึงวันที่" required>
          <DateInput className="input" value={f.visitDateTo} min={minDate} clearable={false} onChange={(e) => setF((p) => ({ ...p, visitDateTo: e.target.value }))} required />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="เวลาเริ่ม (ทุกวัน)" required>
            <TimeInput value={f.timeFrom} onChange={(e) => setF((p) => ({ ...p, timeFrom: e.target.value }))} required />
          </Field>
          <Field label="เวลาสิ้นสุด (ทุกวัน)" required>
            <TimeInput value={f.timeTo} onChange={(e) => setF((p) => ({ ...p, timeTo: e.target.value }))} required />
          </Field>
        </div>
        <Field label="เหตุผล (ถ้ามี)">
          <input className="input" maxLength={500} value={f.reason} placeholder="เช่น งานซ่อมยังไม่เสร็จ" onChange={(e) => setF((p) => ({ ...p, reason: e.target.value }))} />
        </Field>
        <Alert kind="info">
          มีผลทันที ไม่ต้องรออนุมัติ — ใช้บัตรและ QR เดิม ระบบจะแจ้ง HR และผู้จัดการฝ่ายให้ทราบ
          {closed && ' · คำขอนี้ปิดไปแล้ว จะเปิดใช้ได้อีกครั้ง'}
        </Alert>
        {error && <Alert kind="error">{error}</Alert>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>ยกเลิก</Button>
          <Button type="submit" disabled={busy}><CalendarPlus className="h-4 w-4" /> {busy ? 'กำลังบันทึก…' : 'บันทึกการขยาย'}</Button>
        </div>
      </form>
    </Modal>
  );
}
