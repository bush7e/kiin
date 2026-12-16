'use client';

import { AlertTriangle, BadgeCheck, Ban, BookOpen, Briefcase, MoreHorizontal, Package, Building2, Camera, CameraOff, Car, CheckCircle2, ClipboardCheck, Clock, CreditCard, IdCard, LogIn, LogOut, MapPin, Pencil, Phone, ShieldAlert, Users, XCircle } from 'lucide-react';
import dynamic from 'next/dynamic';
import { useEffect, useMemo, useState } from 'react';
import { Button, cx, Modal, RiskBadge, Spinner } from '@/components/ui';
import { TrainingGateInfo } from '@/components/training';
import { zoneCard, ZoneCardChip } from '@/components/zone-card';
import { api } from '@/lib/api';
import { fmtClock, useNow } from '@/lib/clock';
import { geoBody } from '@/lib/geo';
import { ageOf, fmtBirth, nameKey } from '@/lib/person-key';
import { BirthDateInput } from '@/components/BirthDateInput';
import { fmtVisitDate, RESULT_LABEL } from '@/lib/format';
import { CARD_DOC, cardDocName, type CardDoc, fmtIdCard, normalizeIdCard, validIdCard } from '@/lib/idcard';
import { IdCardCopyLink } from './idcard-copy';
import { PhotoLink } from './photo-viewer';
import { NewTag } from './new-tag';
import { BehaviorLine } from './behavior';
import { type GateHold, type RiskLevel, type Visitor, visitorTypeText } from '@/lib/types';
import { withBase } from '@/lib/base-path';

/** Pieces shared by the gate page layouts (guard console and the general view). */
export const QrScanner = dynamic(() => import('@/components/QrScanner').then((m) => m.QrScanner), { ssr: false });

export interface GateRequest {
  id: number;
  requestNo: string;
  status: string;
  applicantName: string;
  applicantOrg: string;
  applicantPhone?: string | null;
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
  /** ป้อม 2 shut for the whole request: จป. has not allowed it (yet) */
  safetyBlock?: string | null;
  approval: { by: string; position: string | null; at: string | null } | null;
  assessment: { result: keyof typeof RESULT_LABEL; by: string; at: string } | null;
  timeWarning: string | null;
  riskLevel: RiskLevel | null;
  measures: string[];
  riskConditions: string | null;
  visitors: Visitor[];
  denyReason: string | null;
  /** รถที่นำเข้ามา: โซนต่อคัน + จับเวลา 60 นาทีในโซนโรงงาน (user, 14 ธ.ค. 2569) */
  vehicles?: GateVehicle[];
  /** บริษัทนี้เคยอยู่โซนโรงงานเกิน 60 นาทีในคำขออื่น (ครั้ง) */
  orgPastOverstays?: number;
  factoryLimitMin?: number;
}

export interface GateVehicle {
  id: number;
  seq: number;
  plate: string;
  factoryAccess: boolean;
  factoryInAt: string | null;
  /** minutes in the factory zone now (null = not in) */
  minutes: number | null;
  pastOverstays: number;
}

export interface InsideRow {
  id: number;
  fullName: string;
  vehiclePlate: string | null;
  inFactory?: boolean;
  addedLateAt?: string | null;
  enteredAt: string | null;
  hold?: GateHold | null;
  /** end of the allowed time for this stay, and minutes past it (0 = on time) */
  deadline?: string;
  overdueMin?: number;
  request: { id: number; requestNo: string; applicantOrg: string; timeTo: string };
}

export interface LogRow {
  id: number;
  direction: 'IN' | 'OUT';
  loggedAt: string;
  method: 'QR' | 'MANUAL';
  gateName: string | null;
  geoChecked?: boolean;
  geoDistanceM?: number | null;
  visitor: { fullName: string; vehiclePlate: string | null };
  request: { requestNo: string; applicantOrg: string };
  guard: { fullName: string };
}

export type GateKind = 'ENTRANCE' | 'FACTORY';
export const GATE_KEY = 'svp_gate_kind';
export const GATE_NAME: Record<GateKind, string> = { ENTRANCE: 'ป้อม 1 (โซนออฟฟิศ)', FACTORY: 'ป้อม 2 (โซนโรงงาน)' };

export function GateDetail({ r, highlight, canRecord, gate, method, group = false, vehicleId = null, onDone }: {
  r: GateRequest;
  highlight?: number;
  /** opened by scanning the group QR: pick who came and record them together */
  group?: boolean;
  /** opened by scanning a car's pass: that car's riders are ticked */
  vehicleId?: number | null;
  canRecord: boolean;
  gate: GateKind | null;
  method: 'QR' | 'MANUAL';
  onDone: (message?: string) => void;
}) {
  const allowed = !r.denyReason;
  // zone per person (by the car they ride in) since 14 ธ.ค. 2569
  const zoneOf = (v: Visitor) => v.factoryAccess ?? r.factoryAccess;
  const canIn = (v: Visitor) => (gate === 'FACTORY' ? v.gateStatus === 'INSIDE' && !v.inFactory && zoneOf(v) && !v.factoryBlock : v.gateStatus !== 'INSIDE');
  const car = vehicleId ? r.vehicles?.find((c) => c.id === vehicleId) ?? null : null;
  const canOut = (v: Visitor) => (gate === 'FACTORY' ? !!v.inFactory : v.gateStatus === 'INSIDE');
  const [sel, setSel] = useState<number[]>(() => r.visitors.filter((v) => (!vehicleId || v.vehicleId === vehicleId) && (gate === 'FACTORY' ? v.gateStatus === 'INSIDE' && !v.inFactory : v.gateStatus !== 'INSIDE')).map((v) => v.id));
  const [groupBusy, setGroupBusy] = useState<'in' | 'out' | null>(null);
  const [groupErrors, setGroupErrors] = useState<{ name: string; reason: string }[]>([]);
  const [groupCheck, setGroupCheck] = useState(false);
  // ป้อม 2: people entering the factory zone for the first time get the safety handbook from the guard.
  const [groupHandbook, setGroupHandbook] = useState<Visitor[] | null>(null);
  const inCount = r.visitors.filter((v) => sel.includes(v.id) && canIn(v)).length;
  const outCount = r.visitors.filter((v) => sel.includes(v.id) && canOut(v)).length;
  // Everyone has left on the last day (or the request was closed): nothing more to record here.
  const closed = ['COMPLETED', 'EXPIRED', 'CANCELLED', 'REJECTED'].includes(r.status) && !r.visitors.some(canOut);
  const allPicked = r.visitors.length > 0 && r.visitors.every((v) => sel.includes(v.id));

  async function recordGroup(direction: 'in' | 'out', handbook = false) {
    const ids = r.visitors.filter((v) => sel.includes(v.id) && (direction === 'in' ? canIn(v) : canOut(v))).map((v) => v.id);
    setGroupBusy(direction);
    setGroupErrors([]);
    try {
      const res = await api<{ done: number; failed: { name: string; reason: string }[] }>(`/gate/requests/${r.id}/${direction}`, { body: { method: 'QR', gate: gate ?? undefined, visitorIds: ids, ...(handbook && { handbook: true }), ...geoBody() } });
      setGroupErrors(res.failed);
      onDone(res.done ? `${direction === 'in' ? 'บันทึกเข้า' : 'บันทึกออก'}เรียบร้อย ${res.done} คน` : undefined);
    } catch (e) {
      setGroupErrors([{ name: '', reason: (e as Error).message }]);
    } finally {
      setGroupBusy(null);
    }
  }

  const one = highlight ? r.visitors.find((v) => v.id === highlight) : undefined;
  const scopeZone = car ? car.factoryAccess : one ? zoneOf(one) : r.factoryAccess;
  // ป้อม 2: also shut while จป. has not allowed it, or when nobody on this pass has passed the training (user, 16 ธ.ค. 2569)
  const scope = (one ? [one] : car ? r.visitors.filter((v) => v.vehicleId === car.id) : r.visitors).filter((v) => zoneOf(v) && !v.inFactory);
  const notReady = scopeZone && scope.length > 0 && scope.every((v) => v.factoryBlock) ? r.safetyBlock ?? (scope.length === 1 ? scope[0].factoryBlock! : 'ทุกคนในบัตรนี้ยังอบรมไม่ผ่าน') : null;
  const factoryBlocked = allowed && gate === 'FACTORY' && (!scopeZone || !!notReady);
  const verdict = !allowed ? 'deny' : factoryBlocked ? 'deny' : r.timeWarning ? 'warn' : 'ok';
  const people = highlight ? [...r.visitors].sort((a, b) => Number(b.id === highlight) - Number(a.id === highlight)) : r.visitors;
  const statusOf = (v: Visitor) =>
    v.gateStatus === 'INSIDE' && v.inFactory ? { t: 'อยู่ในโซนโรงงาน', c: 'bg-violet-50 text-violet-700 ring-1 ring-violet-200', dot: 'bg-violet-500', avatar: 'bg-violet-100 text-violet-700' }
      : v.gateStatus === 'INSIDE' ? { t: 'อยู่ในพื้นที่ (ออฟฟิศ)', c: 'bg-blue-50 text-blue-700 ring-1 ring-blue-200', dot: 'bg-blue-500', avatar: 'bg-blue-100 text-blue-700' }
      : v.gateStatus === 'LEFT' ? { t: 'ออกแล้ว', c: 'bg-green-50 text-green-700 ring-1 ring-green-200', dot: 'bg-green-500', avatar: 'bg-green-100 text-green-700' }
      : { t: 'ยังไม่เข้า', c: 'bg-slate-50 text-slate-600 ring-1 ring-slate-200', dot: 'bg-slate-400', avatar: 'bg-slate-100 text-slate-600' };

  const manyTypes = new Set(r.visitors.map(visitorTypeText)).size > 1;
  const plates = [...new Set(r.visitors.map((v) => v.vehiclePlate?.trim()).filter(Boolean))] as string[];
  const insideCount = r.visitors.filter((v) => v.gateStatus === 'INSIDE').length;
  const leftCount = r.visitors.filter((v) => v.gateStatus === 'LEFT').length;
  const hero = verdict === 'ok' ? 'bg-gradient-to-br from-green-500 to-green-700 shadow-green-700/20' : verdict === 'warn' ? 'bg-gradient-to-br from-amber-400 to-amber-600 shadow-amber-600/20' : 'bg-gradient-to-br from-red-500 to-red-700 shadow-red-700/20';
  const zc = zoneCard(scopeZone);

  return (
    <div className="space-y-4">
      {/* 1. the answer first: one coloured header — verdict on the left, the pass card the guard hands out on the right */}
      <div className={cx('relative overflow-hidden rounded-3xl p-4 text-white shadow-lg sm:p-5', hero)}>
        <div className="pointer-events-none absolute -right-16 -top-20 h-56 w-56 rounded-full bg-white/10" />
        <div className="relative flex flex-wrap items-center gap-4">
          <div className="flex min-w-[15rem] flex-1 items-center gap-3.5">
            <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-white/20 ring-1 ring-white/40">
              {verdict === 'deny' ? <XCircle className="h-9 w-9" /> : verdict === 'warn' ? <Clock className="h-9 w-9" /> : <CheckCircle2 className="h-9 w-9" />}
            </span>
            <div className="min-w-0">
              <div className="text-[1.65rem] font-extrabold leading-tight">
                {!allowed ? 'ไม่อนุญาตให้เข้า' : factoryBlocked ? 'ห้ามเข้าโซนโรงงาน' : 'อนุญาตให้เข้าได้'}
              </div>
              <div className="mt-1 inline-flex items-center gap-1.5 rounded-full bg-black/15 px-3 py-1 text-sm font-semibold">
                {verdict === 'deny' ? <XCircle className="h-4 w-4" /> : <Clock className="h-4 w-4" />}
                {r.denyReason ?? (factoryBlocked ? notReady ?? r.factoryDenyReason ?? 'บัตรนี้เข้าได้เฉพาะโซนออฟฟิศ' : `${fmtVisitDate(r)} · ${r.timeFrom}–${r.timeTo} น.`)}
              </div>
            </div>
          </div>
          {allowed && zc && (
            <div className="flex items-center gap-3 rounded-2xl bg-white px-3 py-2.5 text-slate-900 shadow-md">
              <span className={cx('flex h-14 w-11 shrink-0 flex-col items-center justify-center rounded-lg shadow-inner ring-1', zc.swatch)}>
                <span className="h-1.5 w-5 rounded-full bg-white/70" />
                <CreditCard className={cx('mt-1.5 h-5 w-5', r.factoryAccess ? 'text-slate-900' : 'text-white')} />
              </span>
              <div className="min-w-0">
                <div className="text-[11px] font-semibold text-slate-500">ให้บัตร</div>
                <div className="text-lg font-extrabold leading-tight">{zc.name} · {zc.zone}</div>
                <div className="text-xs font-medium text-slate-600">{scopeZone ? (notReady ? 'เข้าป้อม 1 ได้ — ป้อม 2 ยังเข้าไม่ได้' : 'ป้อม 1 แล้วเข้าป้อม 2 ได้') : 'เฉพาะป้อม 1 — ห้ามเข้าโรงงาน'}</div>
              </div>
            </div>
          )}
        </div>
      </div>
      {allowed && r.timeWarning && (
        <div className="flex items-start gap-2 rounded-2xl bg-amber-50 px-4 py-2.5 text-sm font-semibold text-amber-900 ring-1 ring-amber-300"><Clock className="mt-0.5 h-4 w-4 shrink-0" /> {r.timeWarning} — โปรดตรวจสอบกับผู้พาเข้าก่อนอนุญาต</div>
      )}
      {allowed && gate !== 'FACTORY' && scopeZone && r.safetyBlock && (
        <div className="flex items-start gap-2 rounded-2xl bg-yellow-50 px-4 py-2.5 text-sm font-semibold text-yellow-900 ring-1 ring-yellow-300"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> บัตรเหลือง: {r.safetyBlock}</div>
      )}
      {allowed && scopeZone && <TrainingGateInfo requestId={r.id} visitorId={group ? null : highlight} />}

      {/* 2. three facts the guard checks at the barrier, in one card */}
      <div className="overflow-hidden rounded-2xl bg-white ring-1 ring-slate-200">
      <div className="grid sm:grid-cols-[1.15fr_1fr_1.1fr] sm:divide-x sm:divide-slate-100 max-sm:divide-y max-sm:divide-slate-100">
        <div className="flex gap-3 p-4">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-600"><Building2 className="h-5 w-5" /></span>
          <div className="min-w-0">
            <div className="text-xs font-medium text-slate-500">บริษัท / หน่วยงาน</div>
            <div className="font-bold leading-snug text-navy-800">{r.applicantOrg}</div>
            <div className="mt-0.5 text-xs text-slate-500">หัวหน้าคณะ {r.applicantName}</div>
          </div>
        </div>
        <div className="flex flex-col justify-center gap-2 p-4">
          <div className="flex items-center gap-1 text-xs font-medium text-slate-500"><Car className="h-4 w-4" /> ทะเบียนรถ</div>
          {plates.length
            ? <div className="flex flex-wrap gap-2">{plates.map((p) => <ThaiPlate key={p} plate={p} />)}</div>
            : <div className="text-base font-bold text-slate-400">ไม่มีรถ (เดินเท้า)</div>}
        </div>
        <div className="flex gap-3 p-4">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-navy-800 text-base font-bold text-white">{r.host.fullName.replace(/^(นาย|นางสาว|นาง|น\.ส\.)\s*/, '').charAt(0)}</span>
          <div className="min-w-0">
            <div className="text-xs font-medium text-slate-500">พนักงานผู้พาเข้า</div>
            <div className="font-bold leading-snug text-navy-800">{r.host.fullName}</div>
            {r.host.phone
              ? <a href={`tel:${r.host.phone}`} className="mt-1 inline-flex items-center gap-1 rounded-full bg-green-600 px-3 py-1 text-sm font-semibold text-white hover:bg-green-700"><Phone className="h-3.5 w-3.5" /> โทร {r.host.phone}</a>
              : r.department && <div className="mt-0.5 text-xs text-slate-500">{r.department}</div>}
          </div>
        </div>
      </div>
        {/* what they came to do — the guard asks "มาทำอะไร" first */}
        <div className="flex gap-3 border-t border-slate-100 px-4 py-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-violet-50 text-violet-600"><Briefcase className="h-5 w-5" /></span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-slate-500">
              มาทำอะไร
              {r.visitorType && <span className="rounded-full bg-violet-50 px-2 py-0.5 font-semibold text-violet-700 ring-1 ring-violet-200">{r.visitorType}</span>}
            </div>
            <div className="text-base font-bold leading-snug text-navy-800">{r.purpose || '-'}</div>
          </div>
        </div>
        {r.areas.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 bg-brand-50/40 px-4 py-3">
            <span className="mr-1 inline-flex items-center gap-1.5 text-sm font-semibold text-slate-600"><MapPin className="h-4 w-4 text-brand-600" /> พื้นที่ที่อนุญาตให้เข้า</span>
            {r.areas.map((a) => <span key={a} className="rounded-full bg-white px-3 py-1 text-sm font-bold text-brand-700 ring-1 ring-brand-200">{a}</span>)}
          </div>
        )}
      </div>

      {/* 3. what must be told / enforced */}
      {(r.riskConditions || r.measures.length > 0 || !r.photoRequested) && (
        <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-amber-50 px-4 py-3 ring-1 ring-amber-200">
          <span className="mr-1 inline-flex items-center gap-1.5 text-sm font-bold text-amber-900"><ShieldAlert className="h-4 w-4" /> แจ้งผู้เข้าพื้นที่</span>
          {!r.photoRequested && <span className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1 text-sm font-semibold text-red-700 ring-1 ring-red-200"><CameraOff className="h-4 w-4" /> ห้ามถ่ายภาพ</span>}
          {r.measures.map((m) => <span key={m} className="rounded-full bg-white px-3 py-1 text-sm font-medium text-amber-900 ring-1 ring-amber-200">{m}</span>)}
          {r.riskConditions && <div className="w-full text-sm text-amber-900"><b>เงื่อนไข:</b> {r.riskConditions}</div>}
        </div>
      )}

      {/* 4. people — one row each, record button on the right */}
      <CarsBox r={r} current={vehicleId} timer={gate === 'FACTORY'} />

      <div>
        <div className="mb-2 flex flex-wrap items-end gap-x-3 gap-y-1">
          <h3 className="flex items-center gap-2 text-lg font-bold text-navy-800"><Users className="h-5 w-5 text-brand-600" /> ผู้เข้าพื้นที่ {r.visitors.length} คน</h3>
          <div className="flex gap-1.5 text-xs font-semibold">
            <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-slate-600">ยังไม่เข้า {r.visitors.length - insideCount - leftCount}</span>
            <span className="rounded-full bg-blue-100 px-2.5 py-0.5 text-blue-700">อยู่ข้างใน {insideCount}</span>
            {leftCount > 0 && <span className="rounded-full bg-green-100 px-2.5 py-0.5 text-green-700">ออกแล้ว {leftCount}</span>}
          </div>
          {group && canRecord && !closed && (
            <div className="ml-auto flex items-center gap-2">
              <span className="text-sm font-medium text-violet-700">ติ๊กคนที่มาจริง แล้วกดบันทึกด้านล่าง</span>
              <button type="button" className="rounded-full bg-violet-100 px-3 py-1.5 text-sm font-bold text-violet-800 ring-1 ring-violet-200 hover:bg-violet-200" onClick={() => setSel(allPicked ? [] : r.visitors.map((v) => v.id))}>
                {allPicked ? 'ไม่เลือกเลย' : `เลือกทั้งหมด (${r.visitors.length})`}
              </button>
            </div>
          )}
        </div>
        <ul className="space-y-2">
          {people.map((v, idx) => {
            const st = statusOf(v);
            const mine = v.id === highlight && method === 'QR';
            return (
              <li key={v.id} className={cx('rounded-2xl bg-white px-3.5 py-3 ring-1 transition', mine ? 'ring-2 ring-brand-500 shadow-md shadow-brand-500/10' : 'ring-slate-200')}>
                <div className="flex flex-wrap items-center gap-x-3.5 gap-y-2.5">
                  {group && !closed && <input type="checkbox" className="h-6 w-6 shrink-0 accent-brand-600" checked={sel.includes(v.id)} onChange={(e) => setSel((s) => (e.target.checked ? [...s, v.id] : s.filter((x) => x !== v.id)))} />}
                  <span className={cx('flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-base font-bold', st.avatar)}>{idx + 1}</span>
                  <div className="min-w-[9rem] flex-1">
                    {mine && <div className="text-[11px] font-bold text-brand-700">▶ ผู้ถือบัตรที่สแกน — ดูให้ตรงตัว</div>}
                    <div className="text-[1.05rem] font-bold leading-tight text-navy-800">{v.fullName}{nameKey(v.fullName) === nameKey(r.applicantName) && <span className="ml-2 whitespace-nowrap rounded-full bg-violet-50 px-2 py-0.5 text-xs font-semibold text-violet-700 ring-1 ring-inset ring-violet-200">หัวหน้าคณะ</span>}<NewTag at={v.addedLateAt} /></div>
                    {v.addedLateAt && <div className="text-xs font-semibold text-rose-600">พนักงานเพิ่มหน้างาน{zoneOf(v) && ' — ต้องอบรมผ่านก่อนเข้าป้อม 2'}</div>}
                    <div className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
                      {v.position && <span>{v.position}</span>}
                      {manyTypes && visitorTypeText(v) && <span className="rounded-full bg-violet-50 px-2 py-0.5 font-medium text-violet-700 ring-1 ring-violet-200">{visitorTypeText(v)}</span>}
                      {v.birthDate ? <span>เกิด {fmtBirth(v.birthDate)}{v.age != null && ` (อายุ ${v.age} ปี)`} — ตรวจกับบัตร</span> : v.age != null && <span>อายุ {v.age} ปี</span>}
                      {plates.length > 1 && v.vehiclePlate && <span className="inline-flex items-center gap-0.5"><Car className="h-3 w-3" />{v.vehiclePlate}</span>}
                    </div>
                  </div>
                  <div className="rounded-xl bg-slate-50 px-3 py-1.5">
                    <div className="flex items-center gap-1 text-[11px] text-slate-500"><CreditCard className="h-3.5 w-3.5" /> เลขบัตรประชาชน</div>
                    <IdCardCell v={v} canEdit={canRecord} onDone={onDone} />
                    {v.idCardCopyId && (
                      <IdCardCopyLink copyId={v.idCardCopyId} className="mt-0.5 inline-flex items-center gap-1 text-xs font-medium text-brand-700 hover:underline">
                        <IdCard className="h-3.5 w-3.5" /> ดูสำเนาบัตร
                      </IdCardCopyLink>
                    )}
                  </div>
                  <span className={cx('inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold', st.c)}><span className={cx('h-2 w-2 rounded-full', st.dot)} />{st.t}</span>
                  <ZoneCardChip factoryAccess={zoneOf(v)} />
                  {zoneOf(v) && <HandbookChip at={v.handbookAt} />}
                  {!group && (
                    <div className="ml-auto flex shrink-0 justify-end">
                      {canRecord && gate === 'ENTRANCE' && allowed && v.gateStatus !== 'INSIDE' && <GateButton visitorId={v.id} direction="in" gate={gate} method={mine ? method : 'MANUAL'} plate={v.vehiclePlate} who={v.fullName} onDone={onDone} />}
                      {canRecord && gate === 'ENTRANCE' && v.gateStatus === 'INSIDE' && <GateButton visitorId={v.id} direction="out" gate={gate} method={mine ? method : 'MANUAL'} who={v.fullName} plate={v.vehiclePlate} hold={v.hold} onDone={onDone} />}
                      {canRecord && gate === 'FACTORY' && allowed && canIn(v) && <GateButton visitorId={v.id} direction="in" gate={gate} method={mine ? method : 'MANUAL'} plate={v.vehiclePlate} who={v.fullName} handbookAt={v.handbookAt ?? null} onDone={onDone} />}
                      {canRecord && gate === 'FACTORY' && allowed && v.factoryBlock && v.gateStatus === 'INSIDE' && !v.inFactory && <span className="text-sm font-bold text-red-700">{r.safetyBlock ? 'จป. ยังไม่อนุญาต' : 'ยังอบรมไม่ผ่าน'} — เข้าป้อม 2 ไม่ได้</span>}
                      {canRecord && gate === 'FACTORY' && v.inFactory && <GateButton visitorId={v.id} direction="out" gate={gate} method={mine ? method : 'MANUAL'} who={v.fullName} plate={v.vehiclePlate} hold={v.hold} onDone={onDone} />}
                      {canRecord && gate === 'FACTORY' && allowed && zoneOf(v) && v.gateStatus !== 'INSIDE' && <span className="text-xs font-medium text-amber-700">ต้องผ่านป้อม 1 ก่อน</span>}
                      {canRecord && !gate && <span className="text-xs font-medium text-amber-700">เลือกป้อมก่อน</span>}
                    </div>
                  )}
                </div>
                {v.hold && v.gateStatus === 'INSIDE' && <HoldBox hold={v.hold} />}
                <BehaviorLine hit={v.behavior} />
                {!!v.pastIssues && !v.hold && (
                  <div className="mt-2 flex items-center gap-1.5 rounded-xl bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-800 ring-1 ring-amber-200">
                    <AlertTriangle className="h-4 w-4 shrink-0" /> มาครั้งก่อนเคยตรวจขาออกไม่ผ่าน {v.pastIssues} ครั้ง — ตรวจละเอียดเป็นพิเศษ
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </div>

      {/* 5. the rest, folded away */}
      <details className="group rounded-2xl bg-slate-50 px-4 py-3 text-sm ring-1 ring-slate-200">
        <summary className="cursor-pointer select-none font-semibold text-slate-700">รายละเอียดเพิ่มเติม (ผู้อนุมัติ)</summary>
        <dl className="mt-3 grid gap-3 sm:grid-cols-2">
          {r.department && <div><dt className="text-xs text-slate-500">หน่วยงานผู้พาเข้า</dt><dd>{r.department}</dd></div>}
          {r.approval && <div><dt className="text-xs text-slate-500">อนุมัติโดย</dt><dd className="flex items-center gap-1"><BadgeCheck className="h-4 w-4 text-green-600" /> {r.approval.by}{r.approval.position && ` (${r.approval.position})`}</dd></div>}
          {r.assessment && <div><dt className="text-xs text-slate-500">ประเมินความเสี่ยง (จป.)</dt><dd className="flex items-center gap-1"><ClipboardCheck className="h-4 w-4 text-green-600" /> {r.assessment.by} {r.riskLevel && <RiskBadge level={r.riskLevel} />}</dd></div>}
        </dl>
      </details>

      {groupHandbook && (
        <HandbookDialog
          people={groupHandbook}
          onClose={() => setGroupHandbook(null)}
          onConfirm={async () => { setGroupHandbook(null); await recordGroup('in', true); }}
        />
      )}

      {groupCheck && gate && (
        <ExitCheckDialog
          people={r.visitors.filter((v) => sel.includes(v.id) && canOut(v))}
          gate={gate}
          method="QR"
          requestId={r.id}
          onClose={() => setGroupCheck(false)}
          onDone={(m) => { setGroupCheck(false); onDone(m); }}
        />
      )}

      {group && canRecord && (
        <div className="sticky bottom-0 -mx-4 -mb-4 sm:-mx-5 sm:-mb-5 rounded-b-3xl border-t border-slate-200 bg-white/95 p-4 backdrop-blur">
          {groupErrors.length > 0 && (
            <ul className="mb-3 space-y-1 rounded-xl bg-red-50 p-3 text-sm text-red-700">
              {groupErrors.map((e, i) => <li key={i}>{e.name && <b>{e.name}: </b>}{e.reason}</li>)}
            </ul>
          )}
          <div className="flex flex-wrap items-center justify-end gap-2">
            {closed ? (
              <div className="flex w-full items-center justify-center gap-2 rounded-xl bg-green-50 px-4 py-3 text-base font-bold text-green-700 ring-1 ring-green-200">
                <CheckCircle2 className="h-5 w-5" /> {r.status === 'COMPLETED' ? 'ทุกคนออกจากพื้นที่ครบแล้ว — คำขอนี้ปิดแล้ว' : 'คำขอนี้ปิดแล้ว ไม่ต้องบันทึกเพิ่ม'}
              </div>
            ) : <span className="mr-auto text-sm text-slate-500">เลือกอยู่ {sel.length} คน</span>}
            {closed ? null : !gate ? <span className="text-sm font-medium text-amber-700">เลือกป้อมที่ประจำก่อน</span> : (
              <>
                <Button variant="success" disabled={!outCount} loading={groupBusy === 'out'} onClick={() => (gate === 'FACTORY' ? recordGroup('out') : setGroupCheck(true))}><LogOut className="h-4 w-4" /> {gate === 'FACTORY' ? 'ออกจากโซนโรงงาน' : 'บันทึกออก'} ({outCount} คน)</Button>
                {allowed && <Button disabled={!inCount} loading={groupBusy === 'in'} onClick={() => {
                  const need = r.visitors.filter((v) => sel.includes(v.id) && canIn(v) && !v.handbookAt);
                  if (gate === 'FACTORY' && need.length) setGroupHandbook(need);
                  else void recordGroup('in');
                }}><LogIn className="h-4 w-4" /> {gate === 'FACTORY' ? 'เข้าโซนโรงงาน' : 'บันทึกเข้า'} ({inCount} คน)</Button>}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * ID card of one visitor (since 12 ธ.ค. 2569 the form no longer asks for it): the guard either types the number or presses
 * "สแกนบัตร" and photographs the card — name, ID number, birth date and expiry are read, checked by the guard, then saved.
 * The data goes to HR's ค้นหาบุคคล / Excel.
 */
function IdCardCell({ v, canEdit, onDone }: { v: Visitor; canEdit: boolean; onDone: (message?: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [scan, setScan] = useState(false);
  const missing = !v.idCardNo;
  const expired = !!v.idCardExpiry && v.idCardExpiry.slice(0, 10) < new Date().toISOString().slice(0, 10);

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

  const scanDialog = scan && <IdCardScanDialog v={v} onClose={() => setScan(false)} onSaved={() => { setScan(false); setEditing(false); onDone('บันทึกข้อมูลบัตรแล้ว'); }} />;
  const scanButton = (
    <Button size="sm" variant="outline" onClick={() => setScan(true)}><Camera className="h-4 w-4" /> สแกนบัตร</Button>
  );

  if ((missing || editing) && canEdit) {
    return (
      <div className="min-w-44 space-y-1">
        <div className="flex gap-1">
          <input className="input !py-1.5 font-mono text-sm" inputMode="numeric" maxLength={20} placeholder="กรอกเลขบัตร" value={value} onChange={(e) => setValue(e.target.value)} />
          <Button size="sm" onClick={save}>บันทึก</Button>
        </div>
        <div className="flex items-center gap-2">{scanButton}<span className="text-xs text-slate-500">หรือถ่ายรูปบัตร / ใบขับขี่</span></div>
        {(error || missing) && <div className={cx('text-xs', error ? 'text-red-600' : 'text-amber-700')}>{error ?? 'ยังไม่มีเลขบัตร ต้องกรอกก่อนบันทึกเข้า'}</div>}
        {scanDialog}
      </div>
    );
  }
  if (missing) return <span className="text-slate-400">-</span>;
  return (
    <span className="inline-flex flex-col gap-0.5">
      <span className="inline-flex items-center gap-1.5">
        <span className="font-mono text-[13px] font-semibold tracking-wide text-navy-800">{fmtIdCard(v.idCardNo)}</span>
        {canEdit && <button type="button" onClick={() => { setValue(v.idCardNo && !/x/i.test(v.idCardNo) ? v.idCardNo : ''); setEditing(true); }} className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-brand-600" aria-label="แก้ไขเลขบัตร"><Pencil className="h-3.5 w-3.5" /></button>}
      </span>
      {v.idCardExpiry && <span className={cx('text-xs', expired ? 'font-semibold text-red-600' : 'text-slate-500')}>{cardDocName(v.idCardDocType)}หมดอายุ {fmtBirth(v.idCardExpiry)}{expired && ' — หมดอายุแล้ว'}</span>}
    </span>
  );
}

interface CardRead { docType: CardDoc | null; idCardNo: string | null; fullName: string | null; birthDate: string | null; expiryDate?: string | null; age: number | null; numberUncertain?: boolean }

/** Photograph the card → the server reads it → the guard checks/corrects the 4 fields → save. */
function IdCardScanDialog({ v, onClose, onSaved }: { v: Visitor; onClose: () => void; onSaved: () => void }) {
  const [busy, setBusy] = useState<'read' | 'save' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copyId, setCopyId] = useState<number | null>(null);
  const [f, setF] = useState({ idCardName: '', idCardNo: '', birthDate: '', idCardExpiry: '' });
  const [doc, setDoc] = useState<CardDoc>('thai_id');
  const [note, setNote] = useState<string | null>(null);

  async function upload(file: File) {
    setBusy('read');
    setError(null);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const r = await api<{ copyId: number; read: CardRead | null }>(`/gate/visitors/${v.id}/id-card-scan`, { body: fd });
      setCopyId(r.copyId);
      const rd = r.read;
      if (rd?.docType) setDoc(rd.docType);
      setF({ idCardName: rd?.fullName ?? '', idCardNo: rd?.idCardNo ? fmtIdCard(rd.idCardNo) : '', birthDate: rd?.birthDate ?? '', idCardExpiry: rd?.expiryDate ?? '' });
      const got = [rd?.fullName && 'ชื่อ', rd?.idCardNo && 'เลขบัตร', rd?.birthDate && 'วันเกิด', rd?.expiryDate && 'วันหมดอายุ'].filter(Boolean);
      setNote(got.length ? `อ่านได้${rd?.docType ? `จาก${CARD_DOC[rd.docType]}` : ''}: ${got.join(', ')} — ตรวจกับบัตรจริงอีกครั้ง${rd?.numberUncertain ? ' (เลขพาสปอร์ตอาจอ่านผิด เช่น O กับ 0)' : ''}` : 'อ่านจากรูปไม่ได้ — ถ่ายใหม่ให้ชัด หรือพิมพ์เอง');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function save() {
    if (!validIdCard(f.idCardNo)) return setError('เลขบัตรไม่ถูกต้อง (13 หลัก หรือเลขพาสปอร์ต)');
    if (licenceNo) return setError('นี่คือเลขที่ใบขับขี่ — ให้ใช้เลขประจำตัวประชาชน 13 หลักที่อยู่บนใบขับขี่');
    setBusy('save');
    setError(null);
    try {
      await api(`/gate/visitors/${v.id}/id-card`, {
        method: 'PUT',
        body: { idCardNo: normalizeIdCard(f.idCardNo), idCardName: f.idCardName.trim() || null, idCardExpiry: f.idCardExpiry || null, birthDate: f.birthDate || null, idCardCopyId: copyId, idCardDocType: doc },
      });
      onSaved();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  // an 8-digit licence number would pass as a passport number
  const licenceNo = doc === 'driving_licence' && /^\d{1,12}$/.test(normalizeIdCard(f.idCardNo));
  const today = new Date().toISOString().slice(0, 10);
  const norm = (n: string) => n.replace(/^(นาย|นางสาว|นาง|น\.ส\.|mr\.?|mrs\.?|ms\.?|miss)\s*/i, '').replace(/\s+/g, '').toLowerCase();
  const nameDiff = !!f.idCardName && norm(f.idCardName) !== norm(v.fullName);
  const birthDiff = !!f.birthDate && !!v.birthDate && f.birthDate !== v.birthDate.slice(0, 10);
  const expired = !!f.idCardExpiry && f.idCardExpiry < today;

  return (
    <Modal open title={`บัตรของ ${v.fullName}`} onClose={() => !busy && onClose()}>
      <div className="space-y-4">
        <label className={cx('flex cursor-pointer flex-col items-center gap-2 rounded-2xl border-2 border-dashed px-4 py-5 text-center', copyId ? 'border-green-300 bg-green-50' : 'border-brand-300 bg-brand-50')}>
          {busy === 'read' ? <Spinner label="กำลังอ่านบัตร…" /> : <>
            <Camera className="h-8 w-8 text-brand-600" />
            <span className="text-base font-bold text-navy-800">{copyId ? 'ถ่ายใหม่' : 'ถ่ายรูปบัตรประชาชน / ใบขับขี่ / พาสปอร์ต'}</span>
            <span className="text-xs text-slate-500">ลืมบัตรประชาชน ใช้ใบขับขี่แทนได้ · วางบนพื้นเรียบ ให้เห็นทั้งใบ ไม่มีแสงสะท้อน</span>
          </>}
          <input type="file" accept="image/*" capture="environment" className="hidden" disabled={!!busy} onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) void upload(file); }} />
        </label>
        {note && <div className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900 ring-1 ring-amber-200">{note}</div>}
        <div>
          <span className="mb-1 block text-sm font-medium text-slate-700">เอกสารที่ใช้</span>
          <div className="grid grid-cols-3 gap-2">
            {(Object.keys(CARD_DOC) as CardDoc[]).map((k) => (
              <button key={k} type="button" aria-pressed={doc === k} onClick={() => setDoc(k)} className={cx('min-h-11 rounded-xl px-2 text-sm font-semibold ring-1', doc === k ? 'bg-brand-600 text-white ring-brand-600' : 'bg-white text-slate-700 ring-slate-200')}>{CARD_DOC[k]}</button>
            ))}
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block sm:col-span-2"><span className="mb-1 block text-sm font-medium text-slate-700">ชื่อตามบัตร</span>
            <input className="input" value={f.idCardName} onChange={(e) => setF({ ...f, idCardName: e.target.value })} />
            {nameDiff && <span className="mt-1 block text-xs font-semibold text-red-600">ไม่ตรงกับชื่อในคำขอ ({v.fullName}) — ตรวจว่าเป็นคนเดียวกัน</span>}
          </label>
          <label className="block sm:col-span-2"><span className="mb-1 block text-sm font-medium text-slate-700">{doc === 'passport' ? 'เลขพาสปอร์ต *' : 'เลขประจำตัวประชาชน 13 หลัก *'}</span>
            <input className="input font-mono text-lg" inputMode="numeric" maxLength={20} value={f.idCardNo} onChange={(e) => setF({ ...f, idCardNo: e.target.value })} />
            {doc === 'driving_licence' && <span className={cx('mt-1 block text-xs', licenceNo ? 'font-semibold text-red-600' : 'text-slate-500')}>ใช้เลขประจำตัวประชาชนบนใบขับขี่ ไม่ใช่เลขที่ใบขับขี่ (8 หลัก)</span>}
          </label>
          <label className="block sm:col-span-2"><span className="mb-1 block text-sm font-medium text-slate-700">วันเกิด</span>
            <BirthDateInput value={f.birthDate} onChange={(birthDate) => setF((p) => ({ ...p, birthDate }))} />
            {f.birthDate && <span className="mt-1 block text-xs text-slate-500">อายุ {ageOf(f.birthDate)} ปี</span>}
            {birthDiff && <span className="mt-1 block text-xs font-semibold text-red-600">ไม่ตรงกับวันเกิดในคำขอ ({fmtBirth(v.birthDate)})</span>}
          </label>
          <label className="block sm:col-span-2"><span className="mb-1 block text-sm font-medium text-slate-700">วัน{CARD_DOC[doc]}หมดอายุ</span>
            <input type="date" className="input" value={f.idCardExpiry} onChange={(e) => setF({ ...f, idCardExpiry: e.target.value })} />
            {expired && <span className="mt-1 block text-xs font-semibold text-red-600">{CARD_DOC[doc]}หมดอายุแล้ว{doc === 'driving_licence' && ' — ขอดูเอกสารอื่นที่มีรูปเพิ่ม'}</span>}
          </label>
        </div>
        {error && <div className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700 ring-1 ring-red-200">{error}</div>}
        <Button type="button" variant="success" className="w-full py-3 text-base" loading={busy === 'save'} disabled={!!busy} onClick={() => void save()}>
          <CheckCircle2 className="h-5 w-5" /> บันทึกข้อมูลบัตร
        </Button>
        <Button type="button" variant="outline" className="w-full" disabled={!!busy} onClick={onClose}>ยกเลิก</Button>
      </div>
    </Modal>
  );
}

export function GateButton({ visitorId, direction, gate, method, plate, who, hold, handbookAt, onDone }: {
  visitorId: number;
  direction: 'in' | 'out';
  gate: GateKind | null;
  method: 'QR' | 'MANUAL';
  plate?: string | null;
  /** visitor's name, used in the confirmation message */
  who?: string;
  /** open exit problem (exit only) — shown in the check dialog */
  hold?: GateHold | null;
  /** ป้อม 2 entry: when the person already got the safety handbook (null = hand it over first) */
  handbookAt?: string | null;
  onDone: (message?: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);
  const [handbookAsk, setHandbookAsk] = useState(false);
  // ป้อม 1 entry with a car: the guard checks the plate in a page dialog (the browser's prompt() does not work everywhere, e.g. in-app browsers).
  const [plateAsk, setPlateAsk] = useState<{ handbook: boolean } | null>(null);
  // ป้อม 1 exit = car/bag check first; ป้อม 2 exit only marks 'left the factory zone' and records straight away.
  if (direction === 'out' && gate !== 'FACTORY') {
    return (
      <>
        <Button size="sm" variant={hold ? 'danger' : 'success'} onClick={() => (gate ? setChecking(true) : alert('เลือกป้อมที่ประจำก่อน'))}>
          {hold ? <AlertTriangle className="h-4 w-4" /> : <LogOut className="h-4 w-4" />} {hold ? 'รอ HR · ตรวจอีกครั้ง' : 'บันทึกออก'}
        </Button>
        {checking && gate && (
          <ExitCheckDialog
            people={[{ id: visitorId, fullName: who ?? '', vehiclePlate: plate ?? null, hold }]}
            gate={gate}
            method={method}
            onClose={() => setChecking(false)}
            onDone={(m) => { setChecking(false); onDone(m); }}
          />
        )}
      </>
    );
  }
  // ป้อม 2: the car was already checked at ป้อม 1, so no plate question there.
  const start = (handbook = false) => (direction === 'in' && plate && gate !== 'FACTORY' ? setPlateAsk({ handbook }) : void record(handbook));
  async function record(handbook = false, vehiclePlateChecked?: string) {
        setBusy(true);
        try {
          await api(`/gate/visitors/${visitorId}/${direction}`, { body: { method, gate: gate ?? undefined, vehiclePlateChecked, ...(handbook && { handbook: true }), ...geoBody() } });
          const time = new Intl.DateTimeFormat('th-TH', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Bangkok' }).format(new Date());
          const verb = gate === 'FACTORY' ? (direction === 'in' ? 'บันทึกเข้าโซนโรงงาน' : 'บันทึกออกจากโซนโรงงาน') : direction === 'in' ? 'บันทึกเข้า' : 'บันทึกออก';
          onDone(`${verb}เรียบร้อย${who ? ' · ' + who : ''} · ${time} น.`);
        } catch (e) {
          alert((e as Error).message);
        } finally {
          setBusy(false);
        }
  }
  const needHandbook = direction === 'in' && gate === 'FACTORY' && handbookAt === null;
  return (
    <>
    <Button
      size="sm"
      variant={direction === 'in' ? 'primary' : 'success'}
      loading={busy}
      onClick={() => (needHandbook ? setHandbookAsk(true) : start())}
    >
      {direction === 'in'
        ? <><LogIn className="h-4 w-4" /> {gate === 'FACTORY' ? 'เข้าโซนโรงงาน' : 'บันทึกเข้า'}</>
        : <><LogOut className="h-4 w-4" /> {gate === 'FACTORY' ? 'ออกจากโซนโรงงาน' : 'บันทึกออก'}</>}
    </Button>
    {handbookAsk && (
      <HandbookDialog
        people={[{ id: visitorId, fullName: who ?? '' }]}
        onClose={() => setHandbookAsk(false)}
        onConfirm={async () => { setHandbookAsk(false); start(true); }}
      />
    )}
    {plateAsk && plate && (
      <PlateCheckDialog
        plate={plate}
        who={who}
        onClose={() => setPlateAsk(null)}
        onConfirm={async (checked) => { const hb = plateAsk.handbook; setPlateAsk(null); await record(hb, checked); }}
      />
    )}
    </>
  );
}

/** ป้อม 1 entry: check the car plate against the request — big text, one green button, editable when it differs. */
export function PlateCheckDialog({ plate, who, onClose, onConfirm }: { plate: string; who?: string; onClose: () => void; onConfirm: (checked: string) => Promise<void> }) {
  const [value, setValue] = useState(plate);
  const [busy, setBusy] = useState(false);
  const changed = value.trim() !== plate.trim();
  return (
    <Modal open title="ตรวจทะเบียนรถ" onClose={() => !busy && onClose()}>
      <div className="space-y-4">
        {who && <div className="text-base font-semibold text-navy-800">{who}</div>}
        <div className="rounded-2xl bg-slate-50 p-4 text-center ring-1 ring-slate-200">
          <div className="text-sm text-slate-500">ทะเบียนตามคำขอ</div>
          <div className="mt-1 inline-block rounded-xl border-2 border-slate-800 bg-white px-5 py-1.5 text-2xl font-bold tracking-wide text-slate-900">{plate}</div>
        </div>
        <label className="block text-sm text-slate-600">
          ถ้ารถที่มาจริงไม่ตรง แก้ทะเบียนที่นี่
          <input className="input mt-1 text-lg" value={value} onChange={(e) => setValue(e.target.value)} aria-label="ทะเบียนรถที่มาจริง" />
        </label>
        <Button type="button" variant="success" className="w-full py-4 text-lg" loading={busy} disabled={!value.trim()} onClick={async () => { setBusy(true); try { await onConfirm(value.trim()); } finally { setBusy(false); } }}>
          <Car className="h-6 w-6" /> {changed ? 'บันทึกเข้า (ทะเบียนที่แก้)' : 'ทะเบียนตรง — บันทึกเข้า'}
        </Button>
        <Button type="button" variant="outline" className="w-full" disabled={busy} onClick={onClose}>ยกเลิก</Button>
      </div>
    </Modal>
  );
}

/** "รับคู่มือแล้ว" / "ยังไม่รับคู่มือ" — for people allowed into the factory zone. */
export function HandbookChip({ at }: { at?: string | null }) {
  return at ? (
    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-green-50 px-2.5 py-1 text-xs font-semibold text-green-800 ring-1 ring-green-200"><BookOpen className="h-3.5 w-3.5" /> รับคู่มือแล้ว</span>
  ) : (
    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800 ring-1 ring-amber-200"><BookOpen className="h-3.5 w-3.5" /> ยังไม่รับคู่มือ</span>
  );
}

/**
 * ป้อม 2: บุคคลภายนอกต้องมีคู่มือความปลอดภัยก่อนเข้าโซนโรงงาน — the guard hands it over, then presses one big button.
 * Only people who have not received it yet are listed; once given it counts for the whole request (every day of the visit).
 */
export function HandbookDialog({ people, onClose, onConfirm }: { people: { id: number; fullName: string }[]; onClose: () => void; onConfirm: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  return (
    <Modal open title="มอบคู่มือความปลอดภัย" onClose={() => !busy && onClose()}>
      <div className="space-y-4">
        <div className="flex items-start gap-3 rounded-2xl bg-amber-50 p-4 text-amber-900 ring-1 ring-amber-200">
          <BookOpen className="mt-0.5 h-8 w-8 shrink-0 text-amber-600" />
          <div>
            <div className="text-lg font-bold">มอบคู่มือความปลอดภัยก่อนเข้าโซนโรงงาน</div>
            <div className="text-sm">ยื่นคู่มือให้ทุกคนในรายชื่อนี้ แล้วกดปุ่มสีเขียว</div>
          </div>
        </div>
        <ul className="space-y-1.5">
          {people.map((p, i) => (
            <li key={p.id} className="flex items-center gap-3 rounded-xl bg-slate-50 px-3 py-2.5 text-base font-semibold text-navy-800 ring-1 ring-slate-200">
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-amber-100 text-sm text-amber-800">{i + 1}</span>{p.fullName}
            </li>
          ))}
        </ul>
        <Button type="button" variant="success" className="w-full py-4 text-lg" loading={busy} onClick={async () => { setBusy(true); try { await onConfirm(); } finally { setBusy(false); } }}>
          <BookOpen className="h-6 w-6" /> มอบคู่มือแล้ว — ให้เข้าโซนโรงงาน
        </Button>
        <Button type="button" variant="outline" className="w-full" disabled={busy} onClick={onClose}>ยกเลิก</Button>
      </div>
    </Modal>
  );
}

const ISSUE_REASONS = [
  { label: 'พบของบริษัทในรถ', icon: <Car className="h-5 w-5" /> },
  { label: 'พบของในกระเป๋า / สัมภาระ', icon: <Briefcase className="h-5 w-5" /> },
  { label: 'ไม่ยอมให้ตรวจ', icon: <Ban className="h-5 w-5" /> },
  { label: 'อื่นๆ', icon: <MoreHorizontal className="h-5 w-5" /> },
];
const timeOf = (d: string | Date) => new Intl.DateTimeFormat('th-TH', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Bangkok' }).format(new Date(d));

/** Red box: this person was stopped on the way out and is waiting for HR. */
export function HoldBox({ hold }: { hold: GateHold }) {
  return (
    <div className="mt-2 rounded-xl bg-red-50 px-3 py-2 text-left text-sm text-red-800 ring-1 ring-red-200">
      <div className="flex items-center gap-1.5 font-bold"><AlertTriangle className="h-4 w-4 shrink-0" /> รอ HR ตรวจสอบ — ยังไม่ให้ออก</div>
      <div className="mt-0.5">{hold.reason}{hold.note && ` — ${hold.note}`}</div>
      <div className="mt-0.5 text-xs text-red-600">แจ้งโดย {hold.by} · {timeOf(hold.at)} น.{hold.hasPhoto && <> · <PhotoLink src={withBase(`/api/gate/issues/${hold.id}/photo`)} title="รูปที่ รปภ. ถ่าย" className="font-semibold underline">ดูรูป</PhotoLink></>}</div>
    </div>
  );
}

/**
 * ตรวจก่อนออก — made for guards who are not used to apps: one question, two big buttons.
 *  ✅ ตรวจแล้ว ปกติ → records the exit (exitCheck PASS; clears an earlier problem).
 *  ⚠️ พบปัญหา → tap a reason (+ optional note / photo) → HR and the host employee are notified, the person stays inside.
 * Works for one person or for the group picked with the group QR (requestId given).
 */
export function ExitCheckDialog({ people, gate, method, requestId, onClose, onDone }: {
  people: { id: number; fullName: string; vehiclePlate: string | null; hold?: GateHold | null }[];
  gate: GateKind;
  method: 'QR' | 'MANUAL';
  requestId?: number;
  onClose: () => void;
  onDone: (message?: string) => void;
}) {
  const [step, setStep] = useState<'ask' | 'problem'>('ask');
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [photo, setPhoto] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const plates = [...new Set(people.map((p) => p.vehiclePlate?.trim()).filter(Boolean))] as string[];
  const holds = people.filter((p) => p.hold);
  const many = people.length > 1;
  const who = many ? `${people.length} คน` : people[0]?.fullName;
  const zone = gate === 'FACTORY' ? 'ออกจากโซนโรงงาน' : 'ออก';

  async function pass() {
    setBusy(true); setError('');
    try {
      if (requestId) {
        const res = await api<{ done: number; failed: { name: string; reason: string }[] }>(`/gate/requests/${requestId}/out`, { body: { method, gate, exitCheck: 'PASS', visitorIds: people.map((p) => p.id), ...geoBody() } });
        if (res.failed.length) { setError(res.failed.map((f) => `${f.name}: ${f.reason}`).join('\n')); if (!res.done) return; }
        onDone(`ตรวจแล้ว ปกติ · บันทึก${zone}เรียบร้อย ${res.done} คน · ${timeOf(new Date())} น.`);
      } else {
        await api(`/gate/visitors/${people[0].id}/out`, { body: { method, gate, exitCheck: 'PASS', ...geoBody() } });
        onDone(`ตรวจแล้ว ปกติ · บันทึก${zone}เรียบร้อย · ${who} · ${timeOf(new Date())} น.`);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function report() {
    if (!reason) return setError('แตะเลือกปัญหาที่พบก่อน');
    if (reason === 'อื่นๆ' && !note.trim()) return setError('พิมพ์สั้นๆ ว่าพบอะไร');
    setBusy(true); setError('');
    try {
      for (const p of people) {
        const fd = new FormData();
        fd.append('reason', reason);
        if (note.trim()) fd.append('note', note.trim());
        fd.append('gate', gate);
        for (const [k, val] of Object.entries(geoBody())) fd.append(k, String(val));
        if (photo) fd.append('photo', photo);
        await api(`/gate/visitors/${p.id}/issue`, { body: fd });
      }
      onDone(`แจ้ง HR แล้ว · ${who} ยังไม่ให้ออก — รอ HR / พนักงานผู้พาเข้ามาตรวจสอบ`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const initial = (n: string) => n.replace(/^(นาย|นางสาว|นาง|น\.ส\.)\s*/, '').charAt(0);
  const checks = [
    ...(plates.length ? [{ icon: <Car className="h-6 w-6" />, label: 'รถ / ท้ายรถ' }] : []),
    { icon: <Briefcase className="h-6 w-6" />, label: 'กระเป๋า' },
    { icon: <Package className="h-6 w-6" />, label: 'สัมภาระ / ของที่ถือ' },
  ];
  const photoUrl = useMemo(() => (photo ? URL.createObjectURL(photo) : null), [photo]);
  useEffect(() => () => { if (photoUrl) URL.revokeObjectURL(photoUrl); }, [photoUrl]);

  return (
    <Modal open title={step === 'ask' ? `ตรวจก่อนให้ออก · ${GATE_NAME[gate]}` : 'พบปัญหาอะไร?'} onClose={onClose}>
      <div className="space-y-4 text-left">
        {/* who is leaving — same card style as the visitor detail */}
        <div className="overflow-hidden rounded-2xl bg-white ring-1 ring-slate-200">
          <div className="flex flex-wrap items-center gap-3.5 p-4">
            <span className={cx('flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-lg font-bold', holds.length ? 'bg-red-100 text-red-700' : 'bg-blue-100 text-blue-700')}>
              {many ? people.length : initial(people[0]?.fullName ?? '')}
            </span>
            <div className="min-w-[9rem] flex-1">
              <div className="text-xs font-medium text-slate-500">{many ? 'ออกพร้อมกัน' : 'ผู้ที่จะออก'}</div>
              <div className="text-xl font-bold leading-tight text-navy-800">{who}</div>
              {many && <div className="mt-0.5 text-sm text-slate-600">{people.map((p) => p.fullName).join(', ')}</div>}
            </div>
            {plates.length
              ? <div className="flex flex-wrap gap-2">{plates.map((p) => <ThaiPlate key={p} plate={p} />)}</div>
              : <span className="inline-flex items-center gap-1.5 rounded-xl bg-slate-50 px-3 py-2 font-semibold text-slate-500 ring-1 ring-slate-200"><Car className="h-5 w-5" /> ไม่มีรถ</span>}
          </div>
          {holds.map((p) => (
            <div key={p.id} className="border-t border-red-100 px-4 pb-3">
              {many && <div className="pt-2 text-sm font-semibold text-red-800">{p.fullName}</div>}
              <HoldBox hold={p.hold!} />
            </div>
          ))}
        </div>

        {step === 'ask' ? (
          <>
            {/* what to check */}
            <div className="rounded-2xl bg-amber-50 p-4 ring-1 ring-amber-200">
              <div className="mb-3 flex items-center gap-1.5 font-bold text-amber-900"><ShieldAlert className="h-5 w-5" /> ตรวจให้ครบก่อนให้ออก</div>
              <div className={cx('grid gap-2', checks.length === 3 ? 'grid-cols-3' : 'grid-cols-2')}>
                {checks.map((c) => (
                  <div key={c.label} className="flex flex-col items-center gap-1.5 rounded-xl bg-white px-2 py-3 text-center text-sm font-semibold text-slate-700 ring-1 ring-amber-200">
                    <span className="flex h-10 w-10 items-center justify-center rounded-full bg-amber-100 text-amber-700">{c.icon}</span>
                    {c.label}
                  </div>
                ))}
              </div>
            </div>

            {error && <p className="whitespace-pre-line rounded-xl bg-red-50 p-3 text-center font-semibold text-red-700">{error}</p>}

            <div className="grid gap-3 sm:grid-cols-2">
              <button disabled={busy} onClick={pass} className="flex flex-col items-center justify-center gap-1 rounded-2xl bg-gradient-to-br from-green-500 to-green-700 px-4 py-5 text-white shadow-lg shadow-green-700/20 active:scale-[.98] disabled:opacity-60">
                <CheckCircle2 className="h-10 w-10" />
                <span className="text-2xl font-extrabold">{busy ? 'กำลังบันทึก…' : 'ปกติ — ให้ออก'}</span>
                <span className="text-sm text-green-50">ไม่พบสิ่งผิดปกติ · บันทึกออกทันที</span>
              </button>
              <button disabled={busy} onClick={() => { setStep('problem'); setError(''); }} className="flex flex-col items-center justify-center gap-1 rounded-2xl bg-gradient-to-br from-red-500 to-red-700 px-4 py-5 text-white shadow-lg shadow-red-700/20 active:scale-[.98] disabled:opacity-60">
                <AlertTriangle className="h-10 w-10" />
                <span className="text-2xl font-extrabold">พบปัญหา</span>
                <span className="text-sm text-red-50">ยังไม่ให้ออก · แจ้ง HR</span>
              </button>
            </div>
          </>
        ) : (
          <>
            <div>
              <div className="mb-2 text-sm font-bold text-slate-700">1. แตะเลือกปัญหาที่พบ</div>
              <div className="grid grid-cols-2 gap-2.5">
                {ISSUE_REASONS.map(({ label, icon }) => (
                  <button key={label} onClick={() => { setReason(label); setError(''); }}
                    className={cx('flex min-h-[5.5rem] flex-col items-center justify-center gap-1.5 rounded-2xl px-3 py-3 text-base font-bold ring-2 transition active:scale-[.98]', reason === label ? 'bg-red-600 text-white ring-red-600 shadow-lg shadow-red-600/20' : 'bg-white text-slate-800 ring-slate-200 hover:ring-red-300')}>
                    <span className={cx('flex h-9 w-9 items-center justify-center rounded-full', reason === label ? 'bg-white/20' : 'bg-red-50 text-red-600')}>{icon}</span>
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <div className="mb-2 text-sm font-bold text-slate-700">2. รายละเอียด / รูป <span className="font-normal text-slate-500">{reason === 'อื่นๆ' ? '(ต้องพิมพ์)' : '(ไม่ใส่ก็ได้)'}</span></div>
              <div className="flex gap-2.5">
                <textarea className="input min-h-24 flex-1 text-base" maxLength={1000} placeholder={reason === 'อื่นๆ' ? 'พิมพ์สั้นๆ ว่าพบอะไร' : 'เช่น สายไฟ 2 ม้วนท้ายรถ'} value={note} onChange={(e) => setNote(e.target.value)} />
                <label className={cx('relative flex w-28 shrink-0 cursor-pointer flex-col items-center justify-center gap-1 overflow-hidden rounded-2xl text-sm font-semibold', photoUrl ? 'ring-2 ring-green-500' : 'border-2 border-dashed border-slate-300 text-slate-600 hover:border-brand-400')}>
                  {photoUrl ? (
                    <>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={photoUrl} alt="" className="absolute inset-0 h-full w-full object-cover" />
                      <span className="absolute bottom-1 rounded-full bg-black/60 px-2 py-0.5 text-[11px] text-white">ถ่ายใหม่</span>
                    </>
                  ) : (<><Camera className="h-8 w-8" /> ถ่ายรูป</>)}
                  <input type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} />
                </label>
              </div>
            </div>
            {error && <p className="rounded-xl bg-red-50 p-3 text-center font-semibold text-red-700">{error}</p>}
            <button disabled={busy} onClick={report} className="flex w-full items-center justify-center gap-3 rounded-2xl bg-gradient-to-br from-red-500 to-red-700 px-4 py-5 text-xl font-extrabold text-white shadow-lg shadow-red-700/20 active:scale-[.98] disabled:opacity-60">
              <AlertTriangle className="h-8 w-8" /> {busy ? 'กำลังแจ้ง…' : 'แจ้ง HR — ยังไม่ให้ออก'}
            </button>
            <button disabled={busy} onClick={() => setStep('ask')} className="w-full py-1.5 text-base font-medium text-slate-500 underline">ย้อนกลับ</button>
          </>
        )}
      </div>
    </Modal>
  );
}

/** Small red tag for lists: stopped on the way out, waiting for HR. */
export function HoldTag() {
  return <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-red-600 px-2 py-0.5 text-xs font-bold text-white"><AlertTriangle className="h-3.5 w-3.5" /> รอ HR ตรวจสอบ</span>;
}

/** Car plate drawn like a Thai plate: white, dark border, number big, province small. */
export function ThaiPlate({ plate }: { plate: string }) {
  const parts = plate.trim().split(/\s+/);
  const lastNum = parts.reduce((k, p, i) => (/\d/.test(p) ? i : k), -1);
  const number = lastNum >= 0 ? parts.slice(0, lastNum + 1).join(' ') : plate;
  const province = lastNum >= 0 ? parts.slice(lastNum + 1).join(' ') : '';
  return (
    <span className="inline-flex min-w-[8.5rem] flex-col items-center rounded-lg border-2 border-slate-800 bg-white px-3 py-1 leading-none shadow-sm">
      <span className="text-xl font-extrabold tracking-wide text-slate-900">{number}</span>
      {province && <span className="mt-1 text-[11px] font-semibold text-slate-600">{province}</span>}
    </span>
  );
}

/** 95 → "1 ชม. 35 นาที" (same wording as the API). */
export function fmtOver(min: number) {
  const d = Math.floor(min / 1440), h = Math.floor((min % 1440) / 60), m = min % 60;
  return [d && `${d} วัน`, h && `${h} ชม.`, (m || (!d && !h)) && `${m} นาที`].filter(Boolean).join(' ');
}

/** Red tag for lists: still inside after the allowed time. */
export function OverdueTag({ min }: { min: number }) {
  return <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-orange-500 px-2 py-0.5 text-xs font-bold text-white"><Clock className="h-3.5 w-3.5" /> เกินเวลา {fmtOver(min)}</span>;
}

/**
 * ป้อม 2 live countdown of a car, every second (user, 15 ธ.ค. 2569): 60 minutes from its first rider's entry, then counts up in red.
 * `big` = large digits + a bar (the "รถในโซนโรงงาน" cards); otherwise a chip.
 */
export function CarClock({ since, limit = 60, big, className }: { since: string | null; limit?: number; big?: boolean; className?: string }) {
  const now = useNow(!!since);
  if (!since) return null;
  const left = Math.ceil((new Date(since).getTime() + limit * 60_000 - now) / 1000);
  const over = left <= 0, soon = !over && left <= 600;
  const digits = over ? `+${fmtClock(-left)}` : fmtClock(Math.min(left, limit * 60));
  if (!big)
    return (
      <span className={cx('inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-bold', over ? 'bg-red-600 text-white' : soon ? 'bg-orange-100 text-orange-800 ring-1 ring-orange-300' : 'bg-violet-100 text-violet-800 ring-1 ring-violet-200', className)}>
        <Clock className="h-3.5 w-3.5" /> {over ? `เกิน ${limit} นาที` : 'ในโซนโรงงาน · เหลือ'} <span className="text-sm tabular-nums">{digits}</span>
      </span>
    );
  return (
    <div className={cx('rounded-xl px-3 py-2', over ? 'bg-red-600 text-white' : soon ? 'bg-orange-100 text-orange-900 ring-1 ring-orange-300' : 'bg-violet-100 text-violet-900 ring-1 ring-violet-200', className)}>
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-sm font-bold"><Clock className="h-4 w-4 shrink-0" /> {over ? `เกิน ${limit} นาทีแล้ว` : 'เหลือเวลา'}</span>
        <span className="text-3xl font-extrabold leading-none tabular-nums">{digits}</span>
      </div>
      {over ? (
        <div className="mt-1 text-xs font-semibold">ต้องออกจากโซนโรงงานทันที</div>
      ) : (
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white">
          <div className={cx('h-full rounded-full transition-[width] duration-1000 ease-linear', soon ? 'bg-orange-500' : 'bg-violet-500')} style={{ width: `${Math.min(100, (left / (limit * 60)) * 100)}%` }} />
        </div>
      )}
    </div>
  );
}

/**
 * Who to call about a car (user, 15 ธ.ค. 2569): the visiting party and the host employee, shown from the last 10 minutes
 * on and while the car is over its 60 minutes.
 */
export function CarContacts({ since, limit = 60, visitor, host, className }: {
  since: string | null;
  limit?: number;
  visitor: { name: string; phone?: string | null };
  host: { fullName: string; phone: string | null };
  className?: string;
}) {
  const now = useNow(!!since);
  if (!since || new Date(since).getTime() + (limit - 10) * 60_000 > now) return null;
  const over = new Date(since).getTime() + limit * 60_000 <= now;
  return (
    <div className={cx('space-y-1.5 rounded-xl bg-white p-2 ring-1', over ? 'ring-red-200' : 'ring-orange-200', className)}>
      <div className={cx('text-xs font-bold', over ? 'text-red-700' : 'text-orange-700')}>{over ? 'รถอยู่เกินเวลา — โทรตามให้ออก' : 'ใกล้ครบเวลา — โทรแจ้งล่วงหน้าได้'}</div>
      {[{ role: 'ผู้มาติดต่อ', name: visitor.name, phone: visitor.phone }, { role: 'พนักงานผู้พาเข้า', name: host.fullName, phone: host.phone }].map((c) => (
        <div key={c.role} className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[11px] leading-tight text-slate-500">{c.role}</div>
            <div className="truncate text-sm font-semibold text-slate-800">{c.name}</div>
          </div>
          {c.phone
            ? <a href={`tel:${c.phone.replace(/[^\d+]/g, '')}`} className="inline-flex min-h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-green-600 px-3.5 text-sm font-bold text-white hover:bg-green-700"><Phone className="h-4 w-4" /> {c.phone}</a>
            : <span className="shrink-0 text-xs text-slate-400">ไม่มีเบอร์ในระบบ</span>}
        </div>
      ))}
    </div>
  );
}

/** Cars of this request at the gate: zone colour per car, the ป้อม 2 clock, and repeat-offence warnings (plate / company).
 *  `timer` = at ป้อม 2 only: ป้อม 1 sees the cars but nothing about the 60 minutes (user, 15 ธ.ค. 2569). */
function CarsBox({ r, current, timer }: { r: GateRequest; current: number | null; timer: boolean }) {
  const cars = r.vehicles ?? [];
  const orgPast = timer ? r.orgPastOverstays : 0;
  if (!cars.length && !orgPast) return null;
  return (
    <div className="space-y-2">
      {!!orgPast && (
        <div className="flex items-center gap-1.5 rounded-xl bg-red-50 px-3 py-2 text-sm font-semibold text-red-800 ring-1 ring-red-200">
          <AlertTriangle className="h-4 w-4 shrink-0" /> บริษัทนี้เคยอยู่โซนโรงงานเกิน {r.factoryLimitMin ?? 60} นาที {orgPast} ครั้ง — ย้ำให้ออกตามเวลา
        </div>
      )}
      {!!cars.length && (
        <ul className="grid gap-2 sm:grid-cols-2">
          {cars.map((c) => {
            const riders = r.visitors.filter((v) => v.vehicleId === c.id);
            return (
              <li key={c.id} className={cx('rounded-2xl bg-white px-3.5 py-2.5 ring-1', current === c.id ? 'ring-2 ring-brand-500' : 'ring-slate-200')}>
                <div className="flex flex-wrap items-center gap-2">
                  <Car className="h-5 w-5 text-slate-500" />
                  <b className="text-lg text-navy-800">{c.plate}</b>
                  <ZoneCardChip factoryAccess={c.factoryAccess} />
                  {current === c.id && <span className="text-[11px] font-bold text-brand-700">▶ บัตรที่สแกน</span>}
                </div>
                <div className="mt-1 text-xs text-slate-500">คนในรถ {riders.length} คน{riders.length ? `: ${riders.map((v) => v.fullName).join(', ')}` : ''}</div>
                {timer && <CarClock since={c.factoryInAt} limit={r.factoryLimitMin} className="mt-1.5" />}
                {timer && <CarContacts since={c.factoryInAt} limit={r.factoryLimitMin} visitor={{ name: r.applicantName, phone: r.applicantPhone }} host={r.host} className="mt-2" />}
                {timer && !!c.pastOverstays && (
                  <div className="mt-1.5 flex items-center gap-1 text-xs font-semibold text-red-700"><AlertTriangle className="h-3.5 w-3.5" /> รถคันนี้เคยอยู่โซนโรงงานเกินเวลา {c.pastOverstays} ครั้ง</div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
