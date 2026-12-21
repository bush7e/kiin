'use client';

import { CheckCircle2, UserPlus } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { BirthDateInput } from './BirthDateInput';
import { composeName, missingSurname, NameInputs, OTHER_TITLE, TITLES } from './name-input';
import { Alert, Button, Field, Modal } from './ui';
import { ZonePicker } from './zone-card';
import type { Master, RequestDetail, RequestVehicle } from '@/lib/types';
import type { TrainingSetOption } from './training';
import { typeInfo, type TypeValue, VisitorTypeFields } from './visitor-type';
export { NewTag } from './new-tag';
import { api, useApi } from '@/lib/api';

/**
 * "เพิ่มผู้เข้าพื้นที่ (มาเพิ่มหน้างาน)": more people came than the approved list. No new approval — HR is told,
 * and the person must pass the quiz of their own visitor type (or already hold a valid pass) before ป้อม 2 lets them in.
 */
export function AddVisitorButton({ requestId, head, vehicles = [], onAdded }: { requestId: number; /** person 1: the new person starts with the same type */ head?: RequestDetail['visitors'][number]; vehicles?: RequestVehicle[]; onAdded: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}><UserPlus className="h-4 w-4" /> เพิ่มผู้เข้าพื้นที่ (มาเพิ่มหน้างาน)</Button>
      {open && <AddVisitorDialog requestId={requestId} head={head} vehicles={vehicles} onClose={() => setOpen(false)} onAdded={onAdded} />}
    </>
  );
}

function AddVisitorDialog({ requestId, head, vehicles, onClose, onAdded }: { requestId: number; head?: RequestDetail['visitors'][number]; vehicles: RequestVehicle[]; onClose: () => void; onAdded: () => void }) {
  const [f, setF] = useState({ title: '', titleOther: '', name: '', position: '', birthDate: '', vehiclePlate: '' });
  // car: one already on the request (rides with it, takes its zone) / a new car / none — new car or none needs a zone
  const [car, setCar] = useState<string>(vehicles.length ? String(vehicles[0].id) : 'none');
  const [zone, setZone] = useState<boolean | null>(null);
  const known = vehicles.find((c) => String(c.id) === car);
  const master = useApi<Master>('/master');
  const trainingSets = useApi<TrainingSetOption[]>('/training/sets');
  const [type, setType] = useState<TypeValue>({ visitorTypeId: head?.visitorTypeId ?? 0, visitorTypeOther: head?.visitorTypeOther ?? '', otherCustom: false, trainingSetId: head?.trainingSetId ?? 0 });
  const types = master.data?.visitorTypes ?? [];
  const sets = trainingSets.data ?? [];
  const info = typeInfo(types, sets, type);
  // office zone only (บัตรเขียว) = no training
  const office = (known ? known.factoryAccess : zone) === false;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ fullName: string; trainingCode: string | null } | null>(null);
  const up = (k: keyof typeof f, v: string) => setF((p) => ({ ...p, [k]: v }));

  async function save(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!f.title || (f.title === OTHER_TITLE && !f.titleOther.trim())) return setError('กรุณาเลือกคำนำหน้า');
    if (!f.name.trim()) return setError('กรุณากรอกชื่อ-สกุล');
    if (missingSurname(f.title, f.name)) return setError('กรุณากรอกทั้งชื่อและนามสกุล');
    if (!info.done) return setError('กรุณาเลือกประเภทบุคคลภายนอก');
    if (info.needsBirth && !f.birthDate) return setError('กรุณาเลือกวันเกิดให้ครบ (วัน / เดือน / ปี)');
    if (car === 'new' && !f.vehiclePlate.trim()) return setError('กรุณากรอกทะเบียนรถคันใหม่');
    if (!known && zone === null) return setError(car === 'new' ? 'กรุณาเลือกโซนของรถคันใหม่' : 'กรุณาเลือกโซนที่จะเข้า');
    setBusy(true);
    try {
      const r = await api<{ fullName: string; trainingCode: string | null }>(`/requests/${requestId}/visitors`, {
        body: { fullName: composeName(f.title, f.titleOther, f.name), position: f.position, birthDate: info.needsBirth ? f.birthDate : null, visitorTypeId: type.visitorTypeId, visitorTypeOther: type.visitorTypeOther.trim(), trainingSetId: type.trainingSetId || null, vehiclePlate: known ? known.plate : car === 'new' ? f.vehiclePlate : '', ...(!known && { factoryAccess: zone }) },
      });
      setDone(r);
      onAdded();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open title="เพิ่มผู้เข้าพื้นที่ (มาเพิ่มหน้างาน)" onClose={onClose}>
      {done ? (
        <div className="space-y-4 text-sm">
          <div className="flex items-start gap-3 rounded-2xl bg-green-50 p-4 ring-1 ring-green-200">
            <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-leaf-600" />
            <div>
              <b className="text-green-800">เพิ่ม {done.fullName} แล้ว</b>
              <p className="mt-1 text-slate-600">แจ้ง HR แล้ว · รายชื่อขึ้นป้าย <b className="text-rose-600">NEW</b> ให้ทุกคนเห็น</p>
            </div>
          </div>
          {done.trainingCode && !office && (
            <div className="rounded-2xl border-2 border-brand-200 bg-brand-50 p-4 text-center">
              <div className="text-xs text-slate-600">รหัสอบรมของ {done.fullName}</div>
              <div className="mt-1 font-mono text-3xl font-extrabold tracking-[0.25em] text-brand-800">{done.trainingCode}</div>
            </div>
          )}
          {office ? <Alert kind="success">เข้าป้อม 1 ได้เลย · อยู่เฉพาะโซนออฟฟิศ ไม่ต้องอบรม</Alert> : <Alert kind="warning">
            เข้าป้อม 1 ได้เลย · ถ้าเข้าโซนโรงงาน <b>ต้องทำแบบทดสอบให้ผ่านก่อนเข้าป้อม 2</b> — ส่งลิงก์อบรม (การ์ด &quot;อบรมความปลอดภัย&quot; ในหน้านี้) พร้อมรหัสด้านบนให้เขาทำบนมือถือ
            · ถ้าเคยผ่านชุดนี้มาแล้วและยังไม่หมดอายุ ระบบนับว่าผ่านให้เอง
          </Alert>}
          <div className="flex justify-end"><Button onClick={onClose}>ปิด</Button></div>
        </div>
      ) : (
        <form onSubmit={save} className="space-y-4">
          <p className="text-sm text-slate-600">
            สำหรับคนที่มากับคณะแต่ไม่อยู่ในรายชื่อที่อนุมัติไว้ — ไม่ต้องขออนุมัติใหม่ ระบบแจ้ง HR ให้ทราบ และ
            <b> ถ้าเข้าโซนโรงงาน คนนี้ต้องผ่านแบบทดสอบความปลอดภัยก่อนเข้าป้อม 2</b>
          </p>
          <Field label="คำนำหน้า / ชื่อ / นามสกุล" required>
            <div className="flex flex-wrap gap-2">
              <select className="input w-32 shrink-0" value={f.title} onChange={(e) => up('title', e.target.value)} aria-label="คำนำหน้า">
                <option value="">คำนำหน้า</option>
                {TITLES.map((t) => <option key={t} value={t}>{t}</option>)}
                <option value={OTHER_TITLE}>{OTHER_TITLE}</option>
              </select>
              {f.title === OTHER_TITLE && <input className="input w-28 shrink-0" placeholder="ระบุ" value={f.titleOther} onChange={(e) => up('titleOther', e.target.value)} />}
              <NameInputs value={f.name} onChange={(name) => up('name', name)} />
            </div>
          </Field>
          {master.data && trainingSets.data && <VisitorTypeFields types={types} sets={sets} value={type} office={office && !info.pickSet} onChange={setType} />}
          {info.needsBirth && <Field label="วันเดือนปีเกิด" required><BirthDateInput value={f.birthDate} onChange={(v) => up('birthDate', v)} /></Field>}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="ตำแหน่ง"><input className="input" value={f.position} onChange={(e) => up('position', e.target.value)} /></Field>
            <Field label="นั่งรถคัน" required>
              <select className="input" value={car} onChange={(e) => setCar(e.target.value)}>
                {vehicles.map((c) => <option key={c.id} value={String(c.id)}>{c.plate}{c.factoryAccess === true ? ' (บัตรเหลือง)' : c.factoryAccess === false ? ' (บัตรเขียว)' : ''}</option>)}
                <option value="new">รถคันใหม่ (ได้บัตรผ่านเพิ่ม 1 ใบ)</option>
                <option value="none">ไม่ได้นำรถเข้ามา</option>
              </select>
            </Field>
          </div>
          {car === 'new' && <Field label="ทะเบียนรถคันใหม่" required><input className="input" value={f.vehiclePlate} onChange={(e) => up('vehiclePlate', e.target.value)} placeholder="กข 1234 สุรินทร์" /></Field>}
          {!known && (
            <Field label={car === 'new' ? 'โซนของรถคันใหม่ / สีบัตร' : 'โซนของคนนี้'} required>
              <ZonePicker value={zone} onChange={setZone} />
            </Field>
          )}
          {error && <Alert>{error}</Alert>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>ยกเลิก</Button>
            <Button type="submit" loading={busy}><UserPlus className="h-4 w-4" /> เพิ่มและแจ้ง HR</Button>
          </div>
        </form>
      )}
    </Modal>
  );
}
