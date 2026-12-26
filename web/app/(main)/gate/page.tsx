'use client';

import { BadgeCheck, Camera, Car, CheckCircle2, ClipboardCheck, Clock, LogIn, LogOut, ScanLine, Search, ShieldAlert, Users, XCircle } from 'lucide-react';
import { useState } from 'react';
import { GuardConsole } from '@/components/GuardConsole';
import { carOf, GATE_KEY, GATE_NAME, GateButton, GateDetail, HoldTag, okToCloseGate, OverdueTag, QrScanner, type GateKind, type GateRequest, type InsideRow, type LogRow } from '@/components/gate-shared';
import { NewTag } from '@/components/new-tag';
import { Alert, Button, Card, cx, Empty, Modal, PageHeader, RiskBadge, Spinner, Table, Tabs } from '@/components/ui';
import { api, useApi } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fmtDateTime, fmtTime, fmtVisitDate, fmtWindow, RESULT_LABEL } from '@/lib/format';

function GeneralGate() {
  const { user, hasRole } = useAuth();
  const canRecord = hasRole('SECURITY');
  const [tab, setTab] = useState<'today' | 'inside' | 'logs'>('today');
  const [q, setQ] = useState('');
  const [search, setSearch] = useState('');
  const [scanOpen, setScanOpen] = useState(false);
  const [token, setToken] = useState('');
  const [selected, setSelected] = useState<{ request: GateRequest; highlight?: number; group?: boolean } | null>(null);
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
      const res = await api<{ visitorId: number | null; group: boolean; request: GateRequest }>(`/gate/qr/${encodeURIComponent(t)}`);
      setSelected({ request: res.request, highlight: res.visitorId ?? undefined, group: res.group });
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
      // by id, not via /gate/today: after the last person leaves the request is COMPLETED and drops out of that list
      const fresh = await api<GateRequest>(`/gate/requests/${selected.request.id}`).catch(() => null);
      if (fresh) setSelected((cur) => (cur && cur.request.id === fresh.id ? { ...cur, request: fresh } : cur));
    }
  }

  return (
    <>
      <PageHeader icon={ScanLine}
        title="ตรวจสอบการเข้าพื้นที่ (รปภ.)"
        subtitle="สแกน QR Code หรือค้นหารายชื่อ บันทึกเวลาเข้า-ออก และตรวจทะเบียนรถ"
        actions={
          assigned ? (
            <div className="flex items-center gap-2 rounded-xl bg-brand-50 px-4 py-2 text-sm ring-1 ring-brand-100">
              <span className="text-slate-600">คุณประจำ</span>
              <b className="text-brand-700">{GATE_NAME[assigned]}</b>
            </div>
          ) : canRecord ? (
            <label className="flex items-center gap-2 text-sm text-blue-100">
              ป้อมที่ประจำ
              <select className={cx('input w-52', !gate && 'border-brand-400 ring-4 ring-brand-100')} value={gate ?? ''} onChange={(e) => {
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
                <input className="input" placeholder="หรือพิมพ์เลขตรวจสอบบนบัตร เช่น 44-2" inputMode="decimal" value={token} onChange={(e) => setToken(e.target.value)} />
                <Button type="submit" variant="outline"><ScanLine className="h-4 w-4" /> ตรวจสอบ</Button>
              </form>
            </div>
            {message && <div className="mt-3"><Alert kind={message.kind}>{message.text}</Alert></div>}
          </Card>

          <Card>
            <div className="mb-4 flex flex-wrap items-center gap-3">
              <Tabs value={tab} onChange={setTab} items={[
                { key: 'today', label: 'ได้รับอนุญาตวันนี้' },
                { key: 'inside', label: 'อยู่ในพื้นที่', count: inside.data?.length ?? 0 },
                { key: 'logs', label: 'บันทึกเข้า-ออกวันนี้' },
              ]} />
              {tab === 'today' && (
                <form className="relative min-w-52 flex-1" onSubmit={(e) => { e.preventDefault(); setSearch(q.trim()); }}>
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input className="input pl-9" placeholder="ค้นหาชื่อ, ทะเบียนรถ, เลขที่คำขอ, บริษัท" value={q} onChange={(e) => setQ(e.target.value)} />
                </form>
              )}
            </div>

            {tab === 'today' && (today.loading && !today.data ? <Spinner /> : !today.data?.length ? <Empty>ไม่มีรายการ</Empty> : (
              <Table head={['เลขที่', 'บริษัท / หน่วยงาน', 'เวลา', 'ผู้เข้า', 'เข้าแล้ว', '']}>
                {today.data.map((r) => (
                  <tr key={r.id}>
                    <td className="px-3 py-2.5 font-medium text-brand-700">{r.requestNo}</td>
                    <td className="px-3 py-2.5">{r.applicantOrg}<div className="text-xs text-slate-500">{r.purpose}</div></td>
                    <td className="whitespace-nowrap px-3 py-2.5">{fmtWindow(r)}</td>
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
                    <td className="px-3 py-2.5">{v.fullName}<NewTag at={v.addedLateAt} /><div className={cx('text-xs', v.inFactory ? 'text-violet-600' : 'text-blue-600')}>{v.inFactory ? 'อยู่ในโซนโรงงาน' : 'อยู่โซนออฟฟิศ'}</div>{v.hold && <HoldTag />}</td>
                    <td className="px-3 py-2.5">{v.request.applicantOrg}<div className="text-xs text-slate-500">{v.request.requestNo}</div></td>
                    <td className="px-3 py-2.5">{carOf(v) ?? '-'}{v.cameWith?.changed && <div className="text-xs text-amber-700">ในคำขอ: {v.cameWith.requested ?? 'ไม่มีรถ'}</div>}</td>
                    <td className="px-3 py-2.5">{fmtTime(v.enteredAt)}</td>
                    <td className="px-3 py-2.5">{v.request.timeTo}{!!v.overdueMin && <div><OverdueTag min={v.overdueMin} /></div>}</td>
                    <td className="px-3 py-2.5 text-right">
                      {canRecord && (gate === 'ENTRANCE' || (gate === 'FACTORY' && v.inFactory)) && <GateButton visitorId={v.id} direction="out" gate={gate} method="MANUAL" who={v.fullName} plate={carOf(v)} hold={v.hold} onDone={refreshSelected} />}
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

      <Modal open={!!selected} title={selected ? `คำขอ ${selected.request.requestNo}` : ''} onClose={async () => { if (!selected || !canRecord || (await okToCloseGate(selected.request, gate, selected.highlight))) setSelected(null); }} wide>
        {selected && (
          <GateDetail key={`${selected.request.id}-${selected.group ? "g" : "p"}`} group={selected.group} r={selected.request} highlight={selected.highlight} canRecord={canRecord} gate={gate}
            method={selected.highlight ? 'QR' : 'MANUAL'} onDone={refreshSelected} />
        )}
      </Modal>
    </>
  );
}

/** Guards and admins get the console layout (with the live scan feed); HR keeps the general view. */
export default function GatePage() {
  const { user } = useAuth();
  return user.roles.includes('SECURITY') || user.roles.includes('ADMIN') ? <GuardConsole /> : <GeneralGate />;
}
