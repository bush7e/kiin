'use client';

import { DateInput } from '@/components/date-input';
import { askConfirm } from '@/components/confirm';
import { AlertOctagon, Pencil, Plus, ShieldAlert, Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Alert, Button, Card, cx, Field, Modal } from './ui';
import { api } from '@/lib/api';
import { fmtDate, fmtDateTime } from '@/lib/format';

/**
 * ประวัติพฤติกรรมที่ HR บันทึก (user, 14 ธ.ค. 2569): one row = one incident. Warns only — never blocks a request or entry.
 * Same list as BEHAVIOR_CATEGORIES in api/src/people/behavior.ts; HR may also type another.
 */
export const BEHAVIOR_CATEGORIES = [
  'ขโมยของ / ลักลอบนำของออก',
  'ทะเลาะวิวาท / ก่อความวุ่นวาย',
  'ฝ่าฝืนกฎความปลอดภัย',
  'ไม่ยอมให้ตรวจ / ไม่ทำตามคำสั่ง รปภ.',
  'เมาสุรา / สารเสพติด',
  'เข้าพื้นที่ที่ไม่ได้รับอนุญาต',
  'ทำทรัพย์สินบริษัทเสียหาย',
];

export interface BehaviorNote {
  id: number;
  category: string;
  incidentAt: string | null;
  detail: string | null;
  requestNo: string | null;
  createdAt: string;
  createdBy: string;
}

/** Summary from the API: how many notes, which kinds, the latest date. */
export interface BehaviorHit {
  count: number;
  categories: string[];
  last: string | null;
}

/** Small red tag: "มีประวัติพฤติกรรม N ครั้ง". */
export function BehaviorTag({ count, className }: { count: number; className?: string }) {
  if (!count) return null;
  return (
    <span className={cx('inline-flex items-center gap-1 rounded-full bg-red-600 px-2 py-0.5 text-xs font-bold text-white', className)}>
      <AlertOctagon className="h-3.5 w-3.5" /> มีประวัติพฤติกรรม {count} ครั้ง
    </span>
  );
}

/** Red line used in the gate dialog / request page under a person. */
export function BehaviorLine({ hit }: { hit: BehaviorHit | null | undefined }) {
  if (!hit?.count) return null;
  return (
    <div className="mt-2 flex items-start gap-2 rounded-xl bg-red-50 px-3 py-2 text-sm font-semibold text-red-800 ring-1 ring-red-200">
      <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
      <span>
        HR บันทึกประวัติพฤติกรรมไว้ {hit.count} ครั้ง{hit.categories.length > 0 && <>: {hit.categories.join(', ')}</>}
        {hit.last && <span className="font-normal text-red-700"> · ล่าสุด {fmtDate(hit.last)}</span>}
        <span className="block text-xs font-normal text-red-700">ตรวจสอบเป็นพิเศษ — รายละเอียดดูได้ที่ ค้นหาบุคคล (HR / จป.)</span>
      </span>
    </div>
  );
}

/** Profile section: HR writes / edits / deletes the notes; จป. reads. */
export function BehaviorCard({ notes, personRef, fullName, canEdit, onChanged }: {
  notes: BehaviorNote[];
  personRef: number;
  fullName: string;
  canEdit: boolean;
  onChanged: () => void;
}) {
  const [editing, setEditing] = useState<BehaviorNote | 'new' | null>(null);
  async function remove(n: BehaviorNote) {
    if (!(await askConfirm(`ลบบันทึก "${n.category}"${n.incidentAt ? ` (${fmtDate(n.incidentAt)})` : ''}?\nการลบไม่สามารถกู้คืนได้`))) return;
    await api(`/people/behaviors/${n.id}`, { method: 'DELETE' });
    onChanged();
  }
  return (
    <Card
      className={cx('mb-5', notes.length > 0 && 'ring-1 ring-red-100')}
      title={`บันทึกประวัติพฤติกรรม${notes.length ? ` (${notes.length} ครั้ง)` : ''}`}
      icon={<ShieldAlert className={notes.length ? 'text-red-600' : undefined} />}
      actions={canEdit && <Button size="sm" variant={notes.length ? 'danger' : 'primary'} onClick={() => setEditing('new')}><Plus className="h-4 w-4" /> บันทึกเหตุการณ์</Button>}
    >
      <p className="mb-3 text-sm text-slate-500">
        HR บันทึกว่าคนนี้เคยทำอะไร (หนึ่งรายการ = หนึ่งครั้ง) — เมื่อมีชื่อคนนี้ในคำขอใหม่ ระบบจะแจ้ง HR ตอนส่งคำขอ ขึ้นเตือนในหน้าคำขอและที่ป้อม รปภ.
        และบอกพนักงานผู้พาเข้าว่ามีประวัติ (ไม่บอกรายละเอียด) · ระบบไม่ห้ามเข้า ผู้อนุมัติตัดสินใจเอง
        {!canEdit && ' · คุณดูได้อย่างเดียว (การบันทึกเป็นหน้าที่ของ HR)'}
      </p>
      {!notes.length ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 px-4 py-6 text-center text-sm text-slate-600">
          ยังไม่มีบันทึกพฤติกรรมของ {fullName}
        </div>
      ) : (
        <ul className="space-y-2">
          {notes.map((n, i) => (
            <li key={n.id} className="flex items-start gap-3 rounded-2xl bg-red-50/60 p-3 ring-1 ring-red-100">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-red-600 text-xs font-bold text-white">{notes.length - i}</span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <b className="text-red-900">{n.category}</b>
                  <span className="text-sm text-slate-600">{n.incidentAt ? `เกิดเหตุ ${fmtDate(n.incidentAt)}` : 'ไม่ระบุวันที่'}</span>
                  {n.requestNo && <span className="rounded-md bg-white px-2 py-0.5 text-xs text-slate-600 ring-1 ring-slate-200">คำขอ {n.requestNo}</span>}
                </div>
                {n.detail && <p className="mt-1 whitespace-pre-line text-sm text-slate-700">{n.detail}</p>}
                <p className="mt-1 text-xs text-slate-400">บันทึกโดย {n.createdBy} · {fmtDateTime(n.createdAt)}</p>
              </div>
              {canEdit && (
                <span className="flex shrink-0">
                  <button onClick={() => setEditing(n)} className="rounded p-1.5 text-slate-500 hover:bg-white" aria-label="แก้ไข"><Pencil className="h-4 w-4" /></button>
                  <button onClick={() => remove(n)} className="rounded p-1.5 text-red-500 hover:bg-white" aria-label="ลบ"><Trash2 className="h-4 w-4" /></button>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {editing && <BehaviorModal note={editing} personRef={personRef} fullName={fullName} onClose={() => setEditing(null)} onDone={() => { setEditing(null); onChanged(); }} />}
    </Card>
  );
}

const OTHER = 'อื่นๆ (ระบุเอง)';

function BehaviorModal({ note, personRef, fullName, onClose, onDone }: {
  note: BehaviorNote | 'new';
  personRef: number;
  fullName: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const existing = note === 'new' ? null : note;
  const known = existing ? BEHAVIOR_CATEGORIES.includes(existing.category) : true;
  const [pick, setPick] = useState(existing ? (known ? existing.category : OTHER) : '');
  const [other, setOther] = useState(existing && !known ? existing.category : '');
  const [incidentAt, setIncidentAt] = useState(existing?.incidentAt ?? new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10));
  const [detail, setDetail] = useState(existing?.detail ?? '');
  const [requestNo, setRequestNo] = useState(existing?.requestNo ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const category = pick === OTHER ? other.trim() : pick;
    if (!category) return setError('เลือกหรือพิมพ์เรื่องที่เกิดขึ้น');
    setBusy(true);
    setError(null);
    try {
      const body = { category, incidentAt, detail, requestNo };
      await api(existing ? `/people/behaviors/${existing.id}` : `/people/${personRef}/behaviors`, { method: existing ? 'PUT' : 'POST', body });
      onDone();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <Modal open title={existing ? 'แก้ไขบันทึกพฤติกรรม' : `บันทึกเหตุการณ์ — ${fullName}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <div>
          <span className="mb-1.5 block text-sm font-medium text-slate-700">เรื่องที่เกิดขึ้น <span className="text-red-500">*</span></span>
          <div className="grid gap-1.5 sm:grid-cols-2">
            {[...BEHAVIOR_CATEGORIES, OTHER].map((c) => (
              <label key={c} className={cx('flex min-h-10 cursor-pointer items-center gap-2 rounded-xl border px-3 py-1.5 text-sm', pick === c ? 'border-brand-500 bg-brand-50 ring-1 ring-brand-500' : 'border-slate-200 hover:bg-slate-50')}>
                <input type="radio" name="category" checked={pick === c} onChange={() => setPick(c)} /> {c}
              </label>
            ))}
          </div>
          {pick === OTHER && <input className="input mt-2" placeholder="พิมพ์เรื่องที่เกิดขึ้น" value={other} onChange={(e) => setOther(e.target.value)} maxLength={120} autoFocus />}
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="วันที่เกิดเหตุ"><DateInput className="input" value={incidentAt} onChange={(e) => setIncidentAt(e.target.value)} /></Field>
          <Field label="เลขที่คำขอ (ถ้ารู้)" hint="เช่น 2569/0045"><input className="input" value={requestNo} onChange={(e) => setRequestNo(e.target.value)} maxLength={30} /></Field>
        </div>
        <Field label="รายละเอียด" hint="เกิดอะไรขึ้น ที่ไหน ใครเป็นผู้พบ ผลการดำเนินการ">
          <textarea className="input" rows={4} value={detail} onChange={(e) => setDetail(e.target.value)} maxLength={2000} />
        </Field>
        {error && <Alert>{error}</Alert>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>ยกเลิก</Button>
          <Button type="submit" variant="danger" loading={busy}>บันทึก</Button>
        </div>
      </form>
    </Modal>
  );
}
