'use client';

import { Camera, Car, CheckCircle2, LogIn, LogOut, ScanLine, Search, ShieldAlert, Users, XCircle } from 'lucide-react';
import dynamic from 'next/dynamic';
import { useState } from 'react';
import { Alert, Button, Card, cx, Empty, Modal, PageHeader, RiskBadge, Spinner, Table } from '@/components/ui';
import { api, useApi } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fmtTime, fmtVisitDate } from '@/lib/format';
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

const GATE_KEY = 'svp_gate_name';

export default function GatePage() {
  const { hasRole } = useAuth();
  const canRecord = hasRole('SECURITY');
  const [tab, setTab] = useState<'today' | 'inside' | 'logs'>('today');
  const [q, setQ] = useState('');
  const [search, setSearch] = useState('');
  const [scanOpen, setScanOpen] = useState(false);
  const [token, setToken] = useState('');
  const [selected, setSelected] = useState<{ request: GateRequest; highlight?: number } | null>(null);
  const [message, setMessage] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [gateName, setGateName] = useState(() => {
    try {
      return localStorage.getItem(GATE_KEY) ?? 'ป้อม 1';
    } catch {
      return 'ป้อม 1';
    }
  });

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
          <label className="flex items-center gap-2 text-sm text-slate-600">
            จุดตรวจ
            <input className="input w-32" value={gateName} onChange={(e) => {
              setGateName(e.target.value);
              try { localStorage.setItem(GATE_KEY, e.target.value); } catch {}
            }} />
          </label>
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
                    <td className="px-3 py-2.5">{v.fullName}</td>
                    <td className="px-3 py-2.5">{v.request.applicantOrg}<div className="text-xs text-slate-500">{v.request.requestNo}</div></td>
                    <td className="px-3 py-2.5">{v.vehiclePlate ?? '-'}</td>
                    <td className="px-3 py-2.5">{fmtTime(v.enteredAt)}</td>
                    <td className="px-3 py-2.5">{v.request.timeTo}</td>
                    <td className="px-3 py-2.5 text-right">
                      {canRecord && <GateButton visitorId={v.id} direction="out" gateName={gateName} method="MANUAL" onDone={refreshSelected} />}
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
          <GateDetail r={selected.request} highlight={selected.highlight} canRecord={canRecord} gateName={gateName}
            method={selected.highlight ? 'QR' : 'MANUAL'} onDone={refreshSelected} />
        )}
      </Modal>
    </>
  );
}

function GateDetail({ r, highlight, canRecord, gateName, method, onDone }: {
  r: GateRequest;
  highlight?: number;
  canRecord: boolean;
  gateName: string;
  method: 'QR' | 'MANUAL';
  onDone: () => void;
}) {
  const allowed = !r.denyReason;
  return (
    <div className="space-y-4">
      <div className={cx('flex items-center gap-3 rounded-xl p-4', allowed ? 'bg-green-50 text-green-800' : 'bg-red-50 text-red-800')}>
        {allowed ? <CheckCircle2 className="h-10 w-10" /> : <XCircle className="h-10 w-10" />}
        <div>
          <div className="text-xl font-bold">{allowed ? 'อนุญาตให้เข้าพื้นที่' : 'ไม่อนุญาตให้เข้าพื้นที่'}</div>
          <div className="text-sm">{r.denyReason ?? `${fmtVisitDate(r)} เวลา ${r.timeFrom}–${r.timeTo} น.`}</div>
        </div>
      </div>

      <dl className="grid gap-3 text-sm sm:grid-cols-2">
        <div><dt className="text-xs text-slate-500">บริษัท / หน่วยงาน</dt><dd>{r.applicantOrg} ({r.visitorType})</dd></div>
        <div className="rounded-lg bg-brand-50 px-3 py-2">
          <dt className="text-xs font-medium text-brand-700">พนักงานผู้พาเข้า (ติดต่อได้ที่)</dt>
          <dd className="font-semibold text-navy-800">{r.host.fullName}{r.host.phone && ` · โทร ${r.host.phone}`}{r.department && <span className="font-normal text-slate-600"> · {r.department}</span>}</dd>
        </div>
        <div><dt className="text-xs text-slate-500">วัตถุประสงค์</dt><dd>{r.purpose}</dd></div>
        <div><dt className="text-xs text-slate-500">พื้นที่ที่อนุญาต</dt><dd>{r.areas.join(', ')}</dd></div>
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
            <td className="px-3 py-2.5">{{ NOT_ARRIVED: 'ยังไม่เข้า', INSIDE: <span className="font-medium text-blue-600">อยู่ในพื้นที่</span>, LEFT: <span className="text-green-600">ออกแล้ว</span> }[v.gateStatus]}</td>
            <td className="px-3 py-2.5 text-right">
              {canRecord && allowed && v.gateStatus !== 'INSIDE' && <GateButton visitorId={v.id} direction="in" gateName={gateName} method={v.id === highlight ? method : 'MANUAL'} plate={v.vehiclePlate} onDone={onDone} />}
              {canRecord && v.gateStatus === 'INSIDE' && <GateButton visitorId={v.id} direction="out" gateName={gateName} method={v.id === highlight ? method : 'MANUAL'} onDone={onDone} />}
            </td>
          </tr>
        ))}
      </Table>
    </div>
  );
}

function GateButton({ visitorId, direction, gateName, method, plate, onDone }: {
  visitorId: number;
  direction: 'in' | 'out';
  gateName: string;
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
          await api(`/gate/visitors/${visitorId}/${direction}`, { body: { method, gateName, vehiclePlateChecked } });
          onDone();
        } catch (e) {
          alert((e as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      {direction === 'in' ? <><LogIn className="h-4 w-4" /> บันทึกเข้า</> : <><LogOut className="h-4 w-4" /> บันทึกออก</>}
    </Button>
  );
}
