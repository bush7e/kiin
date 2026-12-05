'use client';

import { BadgeCheck, Car, CheckCircle2, ClipboardCheck, Clock, CreditCard, LogIn, LogOut, Pencil, ShieldAlert, Users, XCircle } from 'lucide-react';
import dynamic from 'next/dynamic';
import { useState } from 'react';
import { Button, cx, RiskBadge } from '@/components/ui';
import { TrainingGateInfo } from '@/components/training';
import { ZoneCardBanner } from '@/components/zone-card';
import { api } from '@/lib/api';
import { fmtVisitDate, RESULT_LABEL } from '@/lib/format';
import { fmtIdCard, normalizeIdCard, validIdCard } from '@/lib/idcard';
import type { RiskLevel, Visitor } from '@/lib/types';

/** Pieces shared by the gate page layouts (guard console and the general view). */
export const QrScanner = dynamic(() => import('@/components/QrScanner').then((m) => m.QrScanner), { ssr: false });

export interface GateRequest {
  id: number;
  requestNo: string;
  status: string;
  applicantName: string;
  applicantOrg: string;
  visitDateFrom: string;
  visitDateTo: string;
  timeFrom: string;
  timeTo: string;
  purpose: string;
  photoRequested: boolean;
  visitorType: string;
  department: string | null;
  host: { fullName: string; phone: string | null };
  areas: string[];
  approvalDepartment: string | null;
  factoryAccess: boolean;
  factoryDenyReason: string | null;
  approval: { by: string; position: string | null; at: string | null } | null;
  assessment: { result: keyof typeof RESULT_LABEL; by: string; at: string } | null;
  timeWarning: string | null;
  riskLevel: RiskLevel | null;
  measures: string[];
  riskConditions: string | null;
  visitors: Visitor[];
  denyReason: string | null;
}

export interface InsideRow {
  id: number;
  fullName: string;
  vehiclePlate: string | null;
  inFactory?: boolean;
  enteredAt: string | null;
  request: { id: number; requestNo: string; applicantOrg: string; timeTo: string };
}

export interface LogRow {
  id: number;
  direction: 'IN' | 'OUT';
  loggedAt: string;
  method: 'QR' | 'MANUAL';
  gateName: string | null;
  visitor: { fullName: string; vehiclePlate: string | null };
  request: { requestNo: string; applicantOrg: string };
  guard: { fullName: string };
}

export type GateKind = 'ENTRANCE' | 'FACTORY';
export const GATE_KEY = 'svp_gate_kind';
export const GATE_NAME: Record<GateKind, string> = { ENTRANCE: 'ป้อม 1 (โซนออฟฟิศ)', FACTORY: 'ป้อม 2 (โซนโรงงาน)' };

export function GateDetail({ r, highlight, canRecord, gate, method, group = false, onDone }: {
  r: GateRequest;
  highlight?: number;
  /** opened by scanning the group QR: pick who came and record them together */
  group?: boolean;
  canRecord: boolean;
  gate: GateKind | null;
  method: 'QR' | 'MANUAL';
  onDone: (message?: string) => void;
}) {
  const allowed = !r.denyReason;
  const canIn = (v: Visitor) => (gate === 'FACTORY' ? v.gateStatus === 'INSIDE' && !v.inFactory && r.factoryAccess : v.gateStatus !== 'INSIDE');
  const canOut = (v: Visitor) => (gate === 'FACTORY' ? !!v.inFactory : v.gateStatus === 'INSIDE');
  const [sel, setSel] = useState<number[]>(() => r.visitors.filter((v) => (gate === 'FACTORY' ? v.gateStatus === 'INSIDE' && !v.inFactory : v.gateStatus !== 'INSIDE')).map((v) => v.id));
  const [groupBusy, setGroupBusy] = useState<'in' | 'out' | null>(null);
  const [groupErrors, setGroupErrors] = useState<{ name: string; reason: string }[]>([]);
  const inCount = r.visitors.filter((v) => sel.includes(v.id) && canIn(v)).length;
  const outCount = r.visitors.filter((v) => sel.includes(v.id) && canOut(v)).length;

  async function recordGroup(direction: 'in' | 'out') {
    const ids = r.visitors.filter((v) => sel.includes(v.id) && (direction === 'in' ? canIn(v) : canOut(v))).map((v) => v.id);
    setGroupBusy(direction);
    setGroupErrors([]);
    try {
      const res = await api<{ done: number; failed: { name: string; reason: string }[] }>(`/gate/requests/${r.id}/${direction}`, { body: { method: 'QR', gate: gate ?? undefined, visitorIds: ids } });
      setGroupErrors(res.failed);
      onDone(res.done ? `${direction === 'in' ? 'บันทึกเข้า' : 'บันทึกออก'}เรียบร้อย ${res.done} คน` : undefined);
    } catch (e) {
      setGroupErrors([{ name: '', reason: (e as Error).message }]);
    } finally {
      setGroupBusy(null);
    }
  }

  const factoryBlocked = allowed && gate === 'FACTORY' && !r.factoryAccess;
  const verdict = !allowed ? 'deny' : factoryBlocked ? 'deny' : r.timeWarning ? 'warn' : 'ok';
  const people = highlight ? [...r.visitors].sort((a, b) => Number(b.id === highlight) - Number(a.id === highlight)) : r.visitors;
  const statusOf = (v: Visitor) =>
    v.gateStatus === 'INSIDE' && v.inFactory ? { t: 'อยู่ในโซนโรงงาน', c: 'bg-violet-100 text-violet-700' }
      : v.gateStatus === 'INSIDE' ? { t: 'อยู่ในพื้นที่ (ออฟฟิศ)', c: 'bg-blue-100 text-blue-700' }
      : v.gateStatus === 'LEFT' ? { t: 'ออกแล้ว', c: 'bg-green-100 text-green-700' }
      : { t: 'ยังไม่เข้า', c: 'bg-slate-100 text-slate-600' };

  return (
    <div className="space-y-4">
      {/* 1. the answer the guard needs first */}
      <div className={cx('rounded-3xl p-4 ring-1', verdict === 'ok' && 'bg-green-50 text-green-900 ring-green-200', verdict === 'warn' && 'bg-amber-50 text-amber-900 ring-amber-300', verdict === 'deny' && 'bg-red-50 text-red-800 ring-red-200')}>
        <div className="flex items-center gap-3">
          {verdict === 'deny' ? <XCircle className="h-12 w-12 shrink-0" /> : <CheckCircle2 className="h-12 w-12 shrink-0" />}
          <div className="min-w-0">
            <div className="text-2xl font-extrabold leading-tight">
              {!allowed ? 'ไม่อนุญาตให้เข้า' : factoryBlocked ? 'ห้ามเข้าโซนโรงงาน' : 'อนุญาตให้เข้าได้'}
            </div>
            <div className="text-sm">{r.denyReason ?? (factoryBlocked ? r.factoryDenyReason : `${fmtVisitDate(r)} · ${r.timeFrom}–${r.timeTo} น.`)}</div>
          </div>
        </div>
        {allowed && (
          <ZoneCardBanner factoryAccess={r.factoryAccess} className="mt-3" />
        )}
        {allowed && <div className="mt-2"><TrainingGateInfo requestId={r.id} visitorId={group ? null : highlight} /></div>}
        {allowed && r.timeWarning && (
          <div className="mt-2 flex items-start gap-2 text-sm font-semibold"><Clock className="mt-0.5 h-4 w-4 shrink-0" /> {r.timeWarning} — โปรดตรวจสอบกับผู้พาเข้าก่อนอนุญาต</div>
        )}
      </div>

      {/* 2. who */}
      <div>
        <div className="mb-2 flex items-center justify-between gap-2">
          <h3 className="flex items-center gap-1.5 font-bold text-navy-800"><Users className="h-5 w-5 text-brand-600" /> ผู้เข้าพื้นที่ {r.visitors.length} คน</h3>
          {group && <span className="text-xs text-violet-700">ติ๊กคนที่มาจริง แล้วกดบันทึกด้านล่าง</span>}
        </div>
        <ul className="space-y-2.5">
          {people.map((v) => {
            const st = statusOf(v);
            const mine = v.id === highlight;
            return (
              <li key={v.id} className={cx('rounded-2xl p-3.5 ring-1', mine ? 'bg-brand-50 ring-2 ring-brand-500' : 'bg-white ring-slate-200')}>
                <div className="flex items-start gap-3">
                  {group && <input type="checkbox" className="mt-1.5 h-5 w-5 shrink-0 accent-brand-600" checked={sel.includes(v.id)} onChange={(e) => setSel((s) => (e.target.checked ? [...s, v.id] : s.filter((x) => x !== v.id)))} />}
                  <div className="min-w-0 flex-1">
                    {mine && <div className="text-[11px] font-bold text-brand-700">ผู้ถือบัตรที่สแกน — ตรวจให้ตรงกับตัวบุคคล</div>}
                    <div className="text-lg font-bold leading-tight text-navy-800">{v.fullName}</div>
                    {v.position && <div className="text-xs text-slate-500">{v.position}</div>}
                  </div>
                  <span className={cx('shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold', st.c)}>{st.t}</span>
                </div>
                <div className="mt-2.5 grid gap-2 text-sm sm:grid-cols-2">
                  <div className="rounded-xl bg-slate-50 px-3 py-2">
                    <div className="flex items-center gap-1 text-[11px] text-slate-500"><CreditCard className="h-3.5 w-3.5" /> เลขบัตรประชาชน</div>
                    <IdCardCell v={v} canEdit={canRecord} onDone={onDone} />
                  </div>
                  <div className="rounded-xl bg-slate-50 px-3 py-2">
                    <div className="flex items-center gap-1 text-[11px] text-slate-500"><Car className="h-3.5 w-3.5" /> ทะเบียนรถ</div>
                    <div className="font-semibold text-slate-800">{v.vehiclePlate || 'ไม่มีรถ'}</div>
                  </div>
                </div>
                {!group && (
                  <div className="mt-2.5 flex justify-end">
                    {canRecord && gate === 'ENTRANCE' && allowed && v.gateStatus !== 'INSIDE' && <GateButton visitorId={v.id} direction="in" gate={gate} method={mine ? method : 'MANUAL'} plate={v.vehiclePlate} who={v.fullName} onDone={onDone} />}
                    {canRecord && gate === 'ENTRANCE' && v.gateStatus === 'INSIDE' && <GateButton visitorId={v.id} direction="out" gate={gate} method={mine ? method : 'MANUAL'} who={v.fullName} onDone={onDone} />}
                    {canRecord && gate === 'FACTORY' && allowed && r.factoryAccess && v.gateStatus === 'INSIDE' && !v.inFactory && <GateButton visitorId={v.id} direction="in" gate={gate} method={mine ? method : 'MANUAL'} plate={v.vehiclePlate} who={v.fullName} onDone={onDone} />}
                    {canRecord && gate === 'FACTORY' && v.inFactory && <GateButton visitorId={v.id} direction="out" gate={gate} method={mine ? method : 'MANUAL'} who={v.fullName} onDone={onDone} />}
                    {canRecord && gate === 'FACTORY' && allowed && r.factoryAccess && v.gateStatus !== 'INSIDE' && <span className="text-xs font-medium text-amber-700">ต้องผ่านป้อม 1 ก่อน</span>}
                    {canRecord && !gate && <span className="text-xs font-medium text-amber-700">เลือกป้อมก่อน</span>}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </div>

      {/* 3. conditions the guard must relay */}
      {r.riskConditions && (
        <div className="rounded-2xl border border-orange-300 bg-orange-50 p-3 text-sm text-orange-900">
          <b>อนุญาตแบบมีเงื่อนไข (จป.): </b>{r.riskConditions}
        </div>
      )}
      {r.measures.length > 0 && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-3">
          <div className="mb-1 flex items-center gap-1.5 text-sm font-semibold text-amber-800"><ShieldAlert className="h-4 w-4" /> แจ้งผู้เข้าพื้นที่ก่อนเข้า</div>
          <ul className="list-inside list-disc text-sm text-amber-900">{r.measures.map((m) => <li key={m}>{m}</li>)}</ul>
        </div>
      )}

      {/* 4. approval proof + request details */}
      <div className="grid grid-cols-2 gap-2 text-xs">
        <div className={cx('flex items-center gap-1.5 rounded-xl px-3 py-2 font-semibold ring-1', r.assessment ? 'bg-white text-green-700 ring-slate-200' : 'bg-red-50 text-red-700 ring-red-200')}>
          <ClipboardCheck className="h-4 w-4 shrink-0" /> {r.assessment ? 'ประเมินความเสี่ยงแล้ว' : 'ยังไม่ประเมินความเสี่ยง'}
        </div>
        <div className={cx('flex items-center gap-1.5 rounded-xl px-3 py-2 font-semibold ring-1', r.approval ? 'bg-white text-green-700 ring-slate-200' : 'bg-amber-50 text-amber-700 ring-amber-200')}>
          <BadgeCheck className="h-4 w-4 shrink-0" /> {r.approval ? 'ผู้จัดการอนุมัติแล้ว' : 'อนุมัติเข้าพื้นที่แล้ว'}
        </div>
      </div>

      <dl className="grid gap-3 rounded-2xl border border-slate-200 p-4 text-sm sm:grid-cols-2">
        <div><dt className="text-xs text-slate-500">บริษัท / หน่วยงาน</dt><dd className="font-medium">{r.applicantOrg}</dd></div>
        <div><dt className="text-xs text-slate-500">ผู้ขออนุญาต (หัวหน้าคณะ)</dt><dd className="font-medium">{r.applicantName}</dd></div>
        <div className="sm:col-span-2"><dt className="text-xs text-slate-500">พื้นที่ที่อนุญาตให้เข้า</dt><dd className="mt-1 flex flex-wrap gap-1.5">{r.areas.map((a) => <span key={a} className="rounded-md bg-brand-50 px-2 py-0.5 text-xs font-medium text-brand-700">{a}</span>)}</dd></div>
        <div className="sm:col-span-2"><dt className="text-xs text-slate-500">วัตถุประสงค์</dt><dd>{r.purpose}</dd></div>
        <div className="rounded-xl bg-brand-50 px-3 py-2 sm:col-span-2">
          <dt className="text-xs font-medium text-brand-700">พนักงานผู้พาเข้า (โทรยืนยันได้)</dt>
          <dd className="font-semibold text-navy-800">{r.host.fullName}{r.host.phone && ` · โทร ${r.host.phone}`}{r.department && <span className="font-normal text-slate-600"> · {r.department}</span>}</dd>
        </div>
        <div className="flex flex-wrap gap-2 sm:col-span-2">
          {r.riskLevel && <RiskBadge level={r.riskLevel} />}
          <span className={cx('rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset', r.photoRequested ? 'bg-amber-50 text-amber-700 ring-amber-200' : 'bg-slate-100 text-slate-600 ring-slate-200')}>
            {r.photoRequested ? 'อนุญาตให้ถ่ายภาพ' : 'ห้ามถ่ายภาพ'}
          </span>
        </div>
      </dl>


      {group && canRecord && (
        <div className="sticky bottom-0 -mx-5 -mb-5 rounded-b-3xl border-t border-slate-200 bg-white/95 p-4 backdrop-blur">
          {groupErrors.length > 0 && (
            <ul className="mb-3 space-y-1 rounded-xl bg-red-50 p-3 text-sm text-red-700">
              {groupErrors.map((e, i) => <li key={i}>{e.name && <b>{e.name}: </b>}{e.reason}</li>)}
            </ul>
          )}
          <div className="flex flex-wrap items-center justify-end gap-2">
            <span className="mr-auto text-sm text-slate-500">เลือกอยู่ {sel.length} คน</span>
            {!gate ? <span className="text-sm font-medium text-amber-700">เลือกป้อมที่ประจำก่อน</span> : (
              <>
                <Button variant="success" disabled={!outCount} loading={groupBusy === 'out'} onClick={() => recordGroup('out')}><LogOut className="h-4 w-4" /> {gate === 'FACTORY' ? 'ออกจากโซนโรงงาน' : 'บันทึกออก'} ({outCount} คน)</Button>
                <Button disabled={!inCount || !allowed} loading={groupBusy === 'in'} onClick={() => recordGroup('in')}><LogIn className="h-4 w-4" /> {gate === 'FACTORY' ? 'เข้าโซนโรงงาน' : 'บันทึกเข้า'} ({inCount} คน)</Button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/** ID number of one visitor; the guard can fill in or correct it at the gate. */
function IdCardCell({ v, canEdit, onDone }: { v: Visitor; canEdit: boolean; onDone: (message?: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const missing = !v.idCardNo;

  async function save() {
    if (!validIdCard(value)) return setError('เลขไม่ถูกต้อง (13 หลัก หรือพาสปอร์ต)');
    try {
      await api(`/gate/visitors/${v.id}/id-card`, { method: 'PUT', body: { idCardNo: normalizeIdCard(value) } });
      setEditing(false);
      setError(null);
      onDone();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  if ((missing || editing) && canEdit) {
    return (
      <div className="min-w-44">
        <div className="flex gap-1">
          <input className="input !py-1.5 font-mono text-sm" inputMode="numeric" maxLength={20} placeholder="กรอกเลขบัตร" value={value} onChange={(e) => setValue(e.target.value)} />
          <Button size="sm" onClick={save}>บันทึก</Button>
        </div>
        {(error || missing) && <div className={cx('mt-1 text-xs', error ? 'text-red-600' : 'text-amber-700')}>{error ?? 'ยังไม่มีเลขบัตร ต้องกรอกก่อนบันทึกเข้า'}</div>}
      </div>
    );
  }
  if (missing) return <span className="text-slate-400">-</span>;
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="font-mono text-[13px] font-semibold tracking-wide text-navy-800">{fmtIdCard(v.idCardNo)}</span>
      {canEdit && <button type="button" onClick={() => { setValue(v.idCardNo ?? ''); setEditing(true); }} className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-brand-600" aria-label="แก้ไขเลขบัตร"><Pencil className="h-3.5 w-3.5" /></button>}
    </span>
  );
}

export function GateButton({ visitorId, direction, gate, method, plate, who, onDone }: {
  visitorId: number;
  direction: 'in' | 'out';
  gate: GateKind | null;
  method: 'QR' | 'MANUAL';
  plate?: string | null;
  /** visitor's name, used in the confirmation message */
  who?: string;
  onDone: (message?: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <Button
      size="sm"
      variant={direction === 'in' ? 'primary' : 'success'}
      loading={busy}
      onClick={async () => {
        let vehiclePlateChecked: string | undefined;
        if (direction === 'in' && plate) {
          const answer = prompt(`ตรวจทะเบียนรถ (ตามคำขอ: ${plate}) — แก้ไขได้หากไม่ตรง`, plate);
          if (answer === null) return;
          vehiclePlateChecked = answer;
        }
        setBusy(true);
        try {
          await api(`/gate/visitors/${visitorId}/${direction}`, { body: { method, gate: gate ?? undefined, vehiclePlateChecked } });
          const time = new Intl.DateTimeFormat('th-TH', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Bangkok' }).format(new Date());
          const verb = gate === 'FACTORY' ? (direction === 'in' ? 'บันทึกเข้าโซนโรงงาน' : 'บันทึกออกจากโซนโรงงาน') : direction === 'in' ? 'บันทึกเข้า' : 'บันทึกออก';
          onDone(`${verb}เรียบร้อย${who ? ' · ' + who : ''} · ${time} น.`);
        } catch (e) {
          alert((e as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      {direction === 'in'
        ? <><LogIn className="h-4 w-4" /> {gate === 'FACTORY' ? 'เข้าโซนโรงงาน' : 'บันทึกเข้า'}</>
        : <><LogOut className="h-4 w-4" /> {gate === 'FACTORY' ? 'ออกจากโซนโรงงาน' : 'บันทึกออก'}</>}
    </Button>
  );
}
