'use client';

import { BadgeCheck, Camera, Car, CheckCircle2, ClipboardCheck, Clock, LogIn, LogOut, ScanLine, Search, ShieldAlert, Users, XCircle } from 'lucide-react';
import dynamic from 'next/dynamic';
import { useState } from 'react';
import { Alert, Button, Card, cx, Empty, Modal, PageHeader, RiskBadge, Spinner, Table } from '@/components/ui';
import { api, useApi } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fmtDateTime, fmtTime, fmtVisitDate, RESULT_LABEL } from '@/lib/format';
import type { RiskLevel, Visitor } from '@/lib/types';

const QrScanner = dynamic(() => import('@/components/QrScanner').then((m) => m.QrScanner), { ssr: false });

interface GateRequest {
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

interface InsideRow {
  id: number;
  fullName: string;
  vehiclePlate: string | null;
  inFactory?: boolean;
  enteredAt: string | null;
  request: { id: number; requestNo: string; applicantOrg: string; timeTo: string };
}

interface LogRow {
  id: number;
  direction: 'IN' | 'OUT';
  loggedAt: string;
  method: 'QR' | 'MANUAL';
  gateName: string | null;
  visitor: { fullName: string; vehiclePlate: string | null };
  request: { requestNo: string; applicantOrg: string };
  guard: { fullName: string };
}

type GateKind = 'ENTRANCE' | 'FACTORY';
const GATE_KEY = 'svp_gate_kind';
const GATE_NAME: Record<GateKind, string> = { ENTRANCE: 'ป้อม 1 (โซนออฟฟิศ)', FACTORY: 'ป้อม 2 (โซนโรงงาน)' };

export default function GatePage() {
  const { user, hasRole } = useAuth();
  const canRecord = hasRole('SECURITY');
  const [tab, setTab] = useState<'today' | 'inside' | 'logs'>('today');
  const [q, setQ] = useState('');
  const [search, setSearch] = useState('');
  const [scanOpen, setScanOpen] = useState(false);
  const [token, setToken] = useState('');
  const [selected, setSelected] = useState<{ request: GateRequest; highlight?: number } | null>(null);
  const [message, setMessage] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  // The admin may assign each guard a gate; otherwise the guard picks one (remembered on this device).
  const [pickedGate, setPickedGate] = useState<GateKind | null>(() => {
    try {
      const v = localStorage.getItem(GATE_KEY);
      return v === 'ENTRANCE' || v === 'FACTORY' ? v : null;
    } catch {
      return null;
    }
  });
  const assigned = user.gate;
  const gate: GateKind | null = assigned ?? pickedGate;

  const today = useApi<GateRequest[]>(`/gate/today${search ? `?q=${encodeURIComponent(search)}` : ''}`);
  const inside = useApi<InsideRow[]>('/gate/inside');
  const logs = useApi<LogRow[]>(tab === 'logs' ? '/gate/logs' : null);

  async function lookup(raw: string) {
    const t = raw.trim().split('/').pop() ?? '';
    if (!t) return;
    setScanOpen(false);
    setMessage(null);
    try {
      const res = await api<{ visitorId: number; request: GateRequest }>(`/gate/qr/${encodeURIComponent(t)}`);
      setSelected({ request: res.request, highlight: res.visitorId });
      setToken('');
    } catch (e) {
      setMessage({ kind: 'error', text: (e as Error).message });
    }
  }

  async function refreshSelected() {
    void today.reload();
    void inside.reload();
    if (tab === 'logs') void logs.reload();
    if (selected) {
      const list = await api<GateRequest[]>(`/gate/today?q=${encodeURIComponent(selected.request.requestNo)}`);
      const fresh = list.find((r) => r.id === selected.request.id);
      if (fresh) setSelected({ ...selected, request: fresh });
    }
  }

  return (
    <>
      <PageHeader
        title="ตรวจสอบการเข้าพื้นที่ (รปภ.)"
        subtitle="สแกน QR Code หรือค้นหารายชื่อ บันทึกเวลาเข้า-ออก และตรวจทะเบียนรถ"
        actions={
          assigned ? (
            <div className="flex items-center gap-2 rounded-xl bg-brand-50 px-4 py-2 text-sm ring-1 ring-brand-100">
              <span className="text-slate-600">คุณประจำ</span>
              <b className="text-brand-700">{GATE_NAME[assigned]}</b>
            </div>
          ) : canRecord ? (
            <label className="flex items-center gap-2 text-sm text-slate-600">
              ป้อมที่ประจำ
              <select className={cx('input w-52', !gate && 'border-amber-400 ring-2 ring-amber-100')} value={gate ?? ''} onChange={(e) => {
                const v = (e.target.value || null) as GateKind | null;
                setPickedGate(v);
                try { v ? localStorage.setItem(GATE_KEY, v) : localStorage.removeItem(GATE_KEY); } catch {}
              }}>
                <option value="">— เลือกป้อม —</option>
                <option value="ENTRANCE">{GATE_NAME.ENTRANCE}</option>
                <option value="FACTORY">{GATE_NAME.FACTORY}</option>
              </select>
            </label>
          ) : null
        }
      />

      <div className="grid gap-5 lg:grid-cols-[1fr_320px]">
        <div className="min-w-0 space-y-5">
          <Card>
            <div className="grid gap-3 md:grid-cols-[auto_1fr]">
              <Button className="py-3 text-base" onClick={() => setScanOpen(true)}>
                <Camera className="h-5 w-5" /> สแกน QR Code
              </Button>
              <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void lookup(token); }}>
                <input className="input" placeholder="หรือพิมพ์/วางรหัสจากบัตรผ่าน" value={token} onChange={(e) => setToken(e.target.value)} />
                <Button type="submit" variant="outline"><ScanLine className="h-4 w-4" /> ตรวจสอบ</Button>
              </form>
            </div>
            {message && <div className="mt-3"><Alert kind={message.kind}>{message.text}</Alert></div>}
          </Card>

          <Card>
            <div className="mb-4 flex flex-wrap items-center gap-3">
              <div className="flex gap-1 rounded-lg bg-slate-100 p-1 text-sm">
                {([['today', 'ได้รับอนุญาตวันนี้'], ['inside', `อยู่ในพื้นที่ (${inside.data?.length ?? 0})`], ['logs', 'บันทึกเข้า-ออกวันนี้']] as const).map(([k, label]) => (
                  <button key={k} onClick={() => setTab(k)}
                    className={cx('rounded-md px-3 py-1.5 font-medium', tab === k ? 'bg-white text-brand-700 shadow-sm' : 'text-slate-600')}>{label}</button>
                ))}
              </div>
              {tab === 'today' && (
                <form className="relative min-w-52 flex-1" onSubmit={(e) => { e.preventDefault(); setSearch(q.trim()); }}>
                  <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                  <input className="input pl-9" placeholder="ค้นหาชื่อ, ทะเบียนรถ, เลขที่คำขอ, บริษัท" value={q} onChange={(e) => setQ(e.target.value)} />
                </form>
              )}
            </div>

            {tab === 'today' && (today.loading && !today.data ? <Spinner /> : !today.data?.length ? <Empty>ไม่มีรายการ</Empty> : (
              <Table head={['เลขที่', 'บริษัท / หน่วยงาน', 'เวลา', 'ผู้เข้า', 'เข้าแล้ว', '']}>
                {today.data.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50">
                    <td className="px-3 py-2.5 font-medium text-brand-700">{r.requestNo}</td>
                    <td className="px-3 py-2.5">{r.applicantOrg}<div className="text-xs text-slate-500">{r.purpose}</div></td>
                    <td className="whitespace-nowrap px-3 py-2.5">{r.timeFrom}–{r.timeTo}</td>
                    <td className="px-3 py-2.5">{r.visitors.length} คน</td>
                    <td className="px-3 py-2.5">{r.visitors.filter((v) => v.gateStatus === 'INSIDE').length} อยู่ใน / {r.visitors.filter((v) => v.gateStatus === 'LEFT').length} ออก</td>
                    <td className="px-3 py-2.5 text-right"><Button size="sm" variant="outline" onClick={() => setSelected({ request: r })}>เปิด</Button></td>
                  </tr>
                ))}
              </Table>
            ))}

            {tab === 'inside' && (!inside.data?.length ? <Empty>ไม่มีบุคคลภายนอกอยู่ในพื้นที่</Empty> : (
              <Table head={['ชื่อ - สกุล', 'บริษัท', 'ทะเบียนรถ', 'เวลาเข้า', 'กำหนดออก', '']}>
                {inside.data.map((v) => (
                  <tr key={v.id}>
                    <td className="px-3 py-2.5">{v.fullName}<div className={cx('text-xs', v.inFactory ? 'text-violet-600' : 'text-blue-600')}>{v.inFactory ? 'อยู่ในโซนโรงงาน' : 'อยู่โซนออฟฟิศ'}</div></td>
                    <td className="px-3 py-2.5">{v.request.applicantOrg}<div className="text-xs text-slate-500">{v.request.requestNo}</div></td>
                    <td className="px-3 py-2.5">{v.vehiclePlate ?? '-'}</td>
                    <td className="px-3 py-2.5">{fmtTime(v.enteredAt)}</td>
                    <td className="px-3 py-2.5">{v.request.timeTo}</td>
                    <td className="px-3 py-2.5 text-right">
                      {canRecord && (gate === 'ENTRANCE' || (gate === 'FACTORY' && v.inFactory)) && <GateButton visitorId={v.id} direction="out" gate={gate} method="MANUAL" onDone={refreshSelected} />}
                    </td>
                  </tr>
                ))}
              </Table>
            ))}

            {tab === 'logs' && (logs.loading && !logs.data ? <Spinner /> : !logs.data?.length ? <Empty>ยังไม่มีการบันทึกวันนี้</Empty> : (
              <Table head={['เวลา', 'เข้า/ออก', 'ชื่อ', 'บริษัท', 'จุดตรวจ', 'วิธี', 'ผู้บันทึก']}>
                {logs.data.map((l) => (
                  <tr key={l.id}>
                    <td className="px-3 py-2">{fmtTime(l.loggedAt)}</td>
                    <td className={cx('px-3 py-2 font-medium', l.direction === 'IN' ? 'text-blue-600' : 'text-green-600')}>{l.direction === 'IN' ? 'เข้า' : 'ออก'}</td>
                    <td className="px-3 py-2">{l.visitor.fullName}</td>
                    <td className="px-3 py-2">{l.request.applicantOrg}</td>
                    <td className="px-3 py-2">{l.gateName ?? '-'}</td>
                    <td className="px-3 py-2">{l.method === 'QR' ? 'สแกน QR' : 'ค้นหา'}</td>
                    <td className="px-3 py-2">{l.guard.fullName}</td>
                  </tr>
                ))}
              </Table>
            ))}
          </Card>
        </div>

        <div className="space-y-5">
          <div className="rounded-xl bg-gradient-to-br from-brand-600 to-navy-800 p-5 text-white shadow">
            <div className="flex items-center gap-2 text-sm text-blue-100"><Users className="h-4 w-4" /> บุคคลภายนอกในโรงงานตอนนี้</div>
            <div className="mt-1 text-4xl font-bold">{inside.data?.length ?? '–'} <span className="text-lg font-normal">คน</span></div>
          </div>
          <Card title="ได้รับอนุญาตวันนี้">
            <div className="text-3xl font-bold text-leaf-600">{today.data?.reduce((n, r) => n + r.visitors.length, 0) ?? '–'} <span className="text-base font-normal text-slate-500">คน</span></div>
            <p className="text-sm text-slate-500">จาก {today.data?.length ?? 0} คำขอ</p>
          </Card>
        </div>
      </div>

      <Modal open={scanOpen} title="สแกน QR Code บัตรผ่าน" onClose={() => setScanOpen(false)}>
        {scanOpen && <QrScanner onScan={lookup} />}
      </Modal>

      <Modal open={!!selected} title={selected ? `คำขอ ${selected.request.requestNo}` : ''} onClose={() => setSelected(null)} wide>
        {selected && (
          <GateDetail r={selected.request} highlight={selected.highlight} canRecord={canRecord} gate={gate}
            method={selected.highlight ? 'QR' : 'MANUAL'} onDone={refreshSelected} />
        )}
      </Modal>
    </>
  );
}

function GateDetail({ r, highlight, canRecord, gate, method, onDone }: {
  r: GateRequest;
  highlight?: number;
  canRecord: boolean;
  gate: GateKind | null;
  method: 'QR' | 'MANUAL';
  onDone: () => void;
}) {
  const allowed = !r.denyReason;
  const scanned = r.visitors.find((v) => v.id === highlight);
  return (
    <div className="space-y-4">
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

      <Table head={['ชื่อ - สกุล', 'ทะเบียนรถ', 'สถานะ', '']}>
        {r.visitors.map((v) => (
          <tr key={v.id} className={cx(v.id === highlight && 'bg-blue-50')}>
            <td className="px-3 py-2.5">{v.fullName}<div className="text-xs text-slate-500">{v.position}</div></td>
            <td className="px-3 py-2.5">{v.vehiclePlate ? <span className="flex items-center gap-1"><Car className="h-4 w-4 text-slate-400" />{v.vehiclePlate}</span> : '-'}</td>
            <td className="px-3 py-2.5">{v.gateStatus === 'INSIDE' && v.inFactory ? <span className="font-medium text-violet-600">อยู่ในโซนโรงงาน</span> : { NOT_ARRIVED: 'ยังไม่เข้า', INSIDE: <span className="font-medium text-blue-600">อยู่ในพื้นที่ (โซนออฟฟิศ)</span>, LEFT: <span className="text-green-600">ออกแล้ว</span> }[v.gateStatus]}</td>
            <td className="px-3 py-2.5 text-right">
              {canRecord && gate === 'ENTRANCE' && allowed && v.gateStatus !== 'INSIDE' && <GateButton visitorId={v.id} direction="in" gate={gate} method={v.id === highlight ? method : 'MANUAL'} plate={v.vehiclePlate} onDone={onDone} />}
              {canRecord && gate === 'ENTRANCE' && v.gateStatus === 'INSIDE' && <GateButton visitorId={v.id} direction="out" gate={gate} method={v.id === highlight ? method : 'MANUAL'} onDone={onDone} />}
              {canRecord && gate === 'FACTORY' && allowed && r.factoryAccess && v.gateStatus === 'INSIDE' && !v.inFactory && <GateButton visitorId={v.id} direction="in" gate={gate} method={v.id === highlight ? method : 'MANUAL'} plate={v.vehiclePlate} onDone={onDone} />}
              {canRecord && gate === 'FACTORY' && v.inFactory && <GateButton visitorId={v.id} direction="out" gate={gate} method={v.id === highlight ? method : 'MANUAL'} onDone={onDone} />}
              {canRecord && gate === 'FACTORY' && allowed && r.factoryAccess && v.gateStatus !== 'INSIDE' && <span className="text-xs font-medium text-amber-700">ต้องผ่านป้อม 1 ก่อน</span>}
              {canRecord && !gate && <span className="text-xs font-medium text-amber-700">เลือกป้อมก่อน</span>}
            </td>
          </tr>
        ))}
      </Table>
    </div>
  );
}

function GateButton({ visitorId, direction, gate, method, plate, onDone }: {
  visitorId: number;
  direction: 'in' | 'out';
  gate: GateKind | null;
  method: 'QR' | 'MANUAL';
  plate?: string | null;
  onDone: () => void;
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
          onDone();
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
