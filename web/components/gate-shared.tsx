'use client';

import { BadgeCheck, Car, CheckCircle2, ClipboardCheck, Clock, CreditCard, LogIn, LogOut, Pencil, ShieldAlert, Users, XCircle } from 'lucide-react';
import dynamic from 'next/dynamic';
import { useState } from 'react';
import { Button, cx, RiskBadge, Table } from '@/components/ui';
import { api } from '@/lib/api';
import { fmtDateTime, fmtVisitDate, RESULT_LABEL } from '@/lib/format';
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
  const scanned = r.visitors.find((v) => v.id === highlight);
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

  return (
    <div className="space-y-4">
      {group && (
        <div className="flex items-center gap-3 rounded-2xl bg-violet-50 p-3.5 text-violet-900 ring-1 ring-violet-200">
          <Users className="h-6 w-6 shrink-0 text-violet-600" />
          <div className="text-sm"><b>สแกนบัตรกลุ่มคณะ</b> — {r.visitors.length} คน ตรวจเลขบัตรประชาชนของแต่ละคน ติ๊กคนที่มาจริง แล้วกดบันทึกทีเดียว</div>
        </div>
      )}
      <div className={cx('flex items-center gap-3 rounded-2xl p-4 ring-1', allowed ? 'bg-green-50 text-green-800 ring-green-200' : 'bg-red-50 text-red-800 ring-red-200')}>
        {allowed ? <CheckCircle2 className="h-12 w-12 shrink-0" /> : <XCircle className="h-12 w-12 shrink-0" />}
        <div>
          <div className="text-xl font-bold">{allowed ? 'ได้รับอนุมัติ — อนุญาตให้เข้าพื้นที่ได้' : 'ไม่อนุญาตให้เข้าพื้นที่'}</div>
          <div className="text-sm">{r.denyReason ?? `${fmtVisitDate(r)} เวลา ${r.timeFrom}–${r.timeTo} น.`}</div>
        </div>
      </div>
      {allowed && (
        <div className={cx('flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold ring-1', r.factoryAccess ? 'bg-violet-50 text-violet-800 ring-violet-200' : 'bg-amber-50 text-amber-900 ring-amber-300')}>
          {r.factoryAccess ? 'อนุญาตเข้า: โซนออฟฟิศ + โซนโรงงาน (ผ่านป้อม 1 แล้วเข้าป้อม 2)' : 'อนุญาตเข้า: เฉพาะโซนออฟฟิศ (ป้อม 1) — ห้ามเข้าโซนโรงงาน'}
        </div>
      )}
      {allowed && gate === 'FACTORY' && !r.factoryAccess && (
        <div className="flex items-center gap-3 rounded-2xl bg-red-50 p-4 text-red-800 ring-1 ring-red-200">
          <XCircle className="h-10 w-10 shrink-0" />
          <div><div className="text-lg font-bold">ไม่อนุญาตให้เข้าโซนโรงงาน</div><div className="text-sm">{r.factoryDenyReason}</div></div>
        </div>
      )}
      {allowed && r.timeWarning && (
        <div className="flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-900">
          <Clock className="h-5 w-5 shrink-0" /> {r.timeWarning} — โปรดตรวจสอบกับผู้พาเข้าก่อนอนุญาต
        </div>
      )}

      {scanned && (
        <div className="rounded-2xl border-2 border-brand-500 bg-brand-50 p-4">
          <div className="text-xs font-semibold text-brand-700">ผู้ถือบัตรที่สแกน — ตรวจให้ตรงกับตัวบุคคลและรถ</div>
          <div className="mt-1 text-2xl font-bold text-navy-800">{scanned.fullName}</div>
          <div className="mt-1 flex flex-wrap gap-x-5 gap-y-1 text-sm text-slate-700">
            {scanned.position && <span>ตำแหน่ง {scanned.position}</span>}
            <span className="flex items-center gap-1"><Car className="h-4 w-4" /> ทะเบียนรถ <b>{scanned.vehiclePlate || 'ไม่ได้ระบุ'}</b></span>
            <span className="flex items-center gap-1"><CreditCard className="h-4 w-4" /> เลขบัตรประชาชน <b className="font-mono tracking-wide">{fmtIdCard(scanned.idCardNo) || 'ยังไม่มี'}</b></span>
          </div>
        </div>
      )}

      <ul className="grid gap-2 sm:grid-cols-2">
        <li className={cx('flex items-start gap-2 rounded-xl p-3 text-sm ring-1', r.assessment ? 'bg-white ring-slate-200' : 'bg-red-50 ring-red-200')}>
          <ClipboardCheck className={cx('mt-0.5 h-5 w-5 shrink-0', r.assessment ? 'text-green-600' : 'text-red-500')} />
          <div>
            <div className="font-semibold text-navy-800">{r.assessment ? 'ผ่านการประเมินความเสี่ยงแล้ว' : 'ยังไม่มีผลการประเมินความเสี่ยง'}</div>
            {r.assessment && <div className="text-slate-600">{RESULT_LABEL[r.assessment.result]} · จป. {r.assessment.by}<br />{fmtDateTime(r.assessment.at)}</div>}
          </div>
        </li>
        <li className={cx('flex items-start gap-2 rounded-xl p-3 text-sm ring-1', r.approval ? 'bg-white ring-slate-200' : 'bg-amber-50 ring-amber-200')}>
          <BadgeCheck className={cx('mt-0.5 h-5 w-5 shrink-0', r.approval ? 'text-green-600' : 'text-amber-500')} />
          <div>
            <div className="font-semibold text-navy-800">{r.approval ? 'ผู้จัดการฝ่ายอนุมัติแล้ว' : 'อนุมัติเข้าพื้นที่แล้ว'}</div>
            {r.approval && <div className="text-slate-600">{r.approval.by}{r.approval.position && ` (${r.approval.position})`}{r.approval.at && <><br />{fmtDateTime(r.approval.at)}</>}</div>}
          </div>
        </li>
      </ul>

      <dl className="grid gap-3 rounded-xl border border-slate-200 p-4 text-sm sm:grid-cols-2">
        <div><dt className="text-xs text-slate-500">บริษัท / หน่วยงาน</dt><dd className="font-medium">{r.applicantOrg} ({r.visitorType})</dd></div>
        <div><dt className="text-xs text-slate-500">ผู้ขออนุญาต (หัวหน้าคณะ)</dt><dd className="font-medium">{r.applicantName}</dd></div>
        <div><dt className="text-xs text-slate-500">วัน - เวลาที่อนุญาต</dt><dd className="font-medium">{fmtVisitDate(r)} · {r.timeFrom}–{r.timeTo} น.</dd></div>
        <div><dt className="text-xs text-slate-500">ฝ่ายที่ไปทำงาน</dt><dd className="font-medium">{r.approvalDepartment ?? '-'}</dd></div>
        <div className="sm:col-span-2"><dt className="text-xs text-slate-500">พื้นที่ที่อนุญาตให้เข้า</dt><dd className="mt-1 flex flex-wrap gap-1.5">{r.areas.map((a) => <span key={a} className="rounded-md bg-brand-50 px-2 py-0.5 text-xs font-medium text-brand-700">{a}</span>)}</dd></div>
        <div className="sm:col-span-2"><dt className="text-xs text-slate-500">วัตถุประสงค์</dt><dd>{r.purpose}</dd></div>
        <div className="rounded-lg bg-brand-50 px-3 py-2 sm:col-span-2">
          <dt className="text-xs font-medium text-brand-700">พนักงานผู้พาเข้า (ติดต่อได้ที่)</dt>
          <dd className="font-semibold text-navy-800">{r.host.fullName}{r.host.phone && ` · โทร ${r.host.phone}`}{r.department && <span className="font-normal text-slate-600"> · {r.department}</span>}</dd>
        </div>
      </dl>

      <div className="flex flex-wrap gap-2">
        {r.riskLevel && <RiskBadge level={r.riskLevel} />}
        <span className={cx('rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset', r.photoRequested ? 'bg-amber-50 text-amber-700 ring-amber-200' : 'bg-slate-100 text-slate-600 ring-slate-200')}>
          {r.photoRequested ? 'อนุญาตให้ถ่ายภาพ' : 'ห้ามถ่ายภาพ'}
        </span>
      </div>
      {r.measures.length > 0 && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3">
          <div className="mb-1 flex items-center gap-1.5 text-sm font-semibold text-amber-800"><ShieldAlert className="h-4 w-4" /> มาตรการที่ต้องแจ้งผู้เข้าพื้นที่</div>
          <ul className="list-inside list-disc text-sm text-amber-900">{r.measures.map((m) => <li key={m}>{m}</li>)}</ul>
        </div>
      )}

      {r.riskConditions && (
        <div className="rounded-lg border border-orange-300 bg-orange-50 p-3 text-sm text-orange-900">
          <b>อนุญาตแบบมีเงื่อนไข (จป.): </b>{r.riskConditions}
        </div>
      )}

      <Table head={[...(group ? [''] : []), 'ชื่อ - สกุล', 'เลขบัตรประชาชน', 'ทะเบียนรถ', 'สถานะ', ...(group ? [] : [''])]}>
        {r.visitors.map((v) => (
          <tr key={v.id} className={cx(v.id === highlight && 'bg-blue-50')}>
            {group && (
              <td className="px-3 py-2.5">
                <input type="checkbox" checked={sel.includes(v.id)} onChange={(e) => setSel((s) => (e.target.checked ? [...s, v.id] : s.filter((x) => x !== v.id)))} />
              </td>
            )}
            <td className="px-3 py-2.5">{v.fullName}<div className="text-xs text-slate-500">{v.position}</div></td>
            <td className="px-3 py-2.5"><IdCardCell v={v} canEdit={canRecord} onDone={onDone} /></td>
            <td className="px-3 py-2.5">{v.vehiclePlate ? <span className="flex items-center gap-1"><Car className="h-4 w-4 text-slate-400" />{v.vehiclePlate}</span> : '-'}</td>
            <td className="px-3 py-2.5">{v.gateStatus === 'INSIDE' && v.inFactory ? <span className="font-medium text-violet-600">อยู่ในโซนโรงงาน</span> : { NOT_ARRIVED: 'ยังไม่เข้า', INSIDE: <span className="font-medium text-blue-600">อยู่ในพื้นที่ (โซนออฟฟิศ)</span>, LEFT: <span className="text-green-600">ออกแล้ว</span> }[v.gateStatus]}</td>
            {!group && <td className="px-3 py-2.5 text-right">
              {canRecord && gate === 'ENTRANCE' && allowed && v.gateStatus !== 'INSIDE' && <GateButton visitorId={v.id} direction="in" gate={gate} method={v.id === highlight ? method : 'MANUAL'} plate={v.vehiclePlate} who={v.fullName} onDone={onDone} />}
              {canRecord && gate === 'ENTRANCE' && v.gateStatus === 'INSIDE' && <GateButton visitorId={v.id} direction="out" gate={gate} method={v.id === highlight ? method : 'MANUAL'} who={v.fullName} onDone={onDone} />}
              {canRecord && gate === 'FACTORY' && allowed && r.factoryAccess && v.gateStatus === 'INSIDE' && !v.inFactory && <GateButton visitorId={v.id} direction="in" gate={gate} method={v.id === highlight ? method : 'MANUAL'} plate={v.vehiclePlate} who={v.fullName} onDone={onDone} />}
              {canRecord && gate === 'FACTORY' && v.inFactory && <GateButton visitorId={v.id} direction="out" gate={gate} method={v.id === highlight ? method : 'MANUAL'} who={v.fullName} onDone={onDone} />}
              {canRecord && gate === 'FACTORY' && allowed && r.factoryAccess && v.gateStatus !== 'INSIDE' && <span className="text-xs font-medium text-amber-700">ต้องผ่านป้อม 1 ก่อน</span>}
              {canRecord && !gate && <span className="text-xs font-medium text-amber-700">เลือกป้อมก่อน</span>}
            </td>}
          </tr>
        ))}
      </Table>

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
