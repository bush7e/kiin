'use client';

import { AlertTriangle, Camera, Car, CheckCircle2, ChevronRight, Clock, DoorOpen, LogOut, QrCode, ScanLine, Search, ShieldCheck, UserCheck, Users, XCircle } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { api, useApi } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fmtTime } from '@/lib/format';
import type { Visitor } from '@/lib/types';
import { carOf, GATE_KEY, GATE_NAME, GateButton, GateDetail, HoldTag, okToCloseGate, OverdueTag, QrScanner, type GateKind, type GateRequest, type InsideRow, type LogRow } from './gate-shared';
import { Alert, Avatar, Button, cx, Empty, Modal, Spinner, HeroDecor, Tabs } from './ui';
import { ZoneCardChip } from './zone-card';
import { NewTag } from './new-tag';
import { FactoryCarsPanel } from './factory-cars';
import { GateHereBanner, useGateHere } from './gate-geo';
import { geoBody } from '@/lib/geo';

type Tab = 'wait' | 'inside' | 'left';
interface Row { visitor: Visitor; req: GateRequest }

const thaiNow = (d: Date) =>
  new Intl.DateTimeFormat('th-TH', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Bangkok' }).format(d);

/** A count box; when it has onClick it is a button that opens the matching list (active = that list is showing). */
function Kpi({ icon, label, value, tone, tint, onClick, alert, active, hint }: {
  icon: ReactNode; label: string; value: number | string; tone?: string; tint?: string; onClick?: () => void; alert?: boolean; active?: boolean; hint?: string;
}) {
  const body = (
    <>
      <span className={cx('flex h-10 w-10 shrink-0 items-center justify-center rounded-xl sm:h-12 sm:w-12', tint ?? 'bg-white/80')}>{icon}</span>
      <div className="min-w-0 flex-1">
        <div className={cx('text-xs leading-snug sm:truncate font-medium', alert ? 'text-orange-50' : 'text-slate-600')}>{label}</div>
        <div className={cx('whitespace-nowrap text-2xl sm:text-3xl font-extrabold leading-tight', alert ? 'text-white' : 'text-navy-800')}>{value} <span className={cx('text-sm font-medium', alert ? 'text-orange-50' : 'text-slate-500')}>คน</span></div>
        {hint && <div className={cx('leading-snug sm:truncate text-[11px]', alert ? 'text-orange-50' : 'text-slate-500')}>{hint}</div>}
      </div>
      {onClick && <ChevronRight className={cx('h-5 w-5 shrink-0 max-sm:hidden transition group-hover:translate-x-0.5', alert ? 'text-white/80' : 'text-slate-400')} />}
    </>
  );
  const cls = cx('group flex items-center gap-2.5 rounded-3xl p-3.5 sm:gap-3 sm:p-4 text-left shadow-sm transition', active ? 'ring-2 ring-brand-500 shadow-md' : 'ring-1', !active && !alert && 'ring-slate-200', !alert && 'bg-white', tone);
  return onClick
    ? <button type="button" onClick={onClick} aria-pressed={active} className={cx(cls, 'hover:-translate-y-0.5 hover:shadow-md')}>{body}</button>
    : <div className={cls}>{body}</div>;
}

/** Home screen for security guards: today's arrivals, who is inside, QR scan and the latest gate records. */
export function GuardConsole() {
  const { user } = useAuth();
  const assigned = user.gate;
  const [pickedGate, setPickedGate] = useState<GateKind | null>(() => {
    try {
      const v = localStorage.getItem(GATE_KEY);
      return v === 'ENTRANCE' || v === 'FACTORY' ? v : null;
    } catch {
      return null;
    }
  });
  // พื้นที่ป้อม on: the gate is wherever the phone is (any guard may work either gate); off: assigned / picked as before.
  const here = useGateHere();
  // พื้นที่ป้อม on and the phone is not inside a gate's circle: no scanning, no typing (the server refuses too).
  const locked = here.checked && !here.gate;
  const gate: GateKind | null = here.checked ? here.gate : assigned ?? pickedGate;

  const today = useApi<GateRequest[]>('/gate/today');
  const inside = useApi<InsideRow[]>('/gate/inside');
  const logs = useApi<LogRow[]>('/gate/logs');
  const [tab, setTab] = useState<Tab>('wait');
  // tapping a count box switches the list and brings it into view (on a phone the list is below the fold)
  const listRef = useRef<HTMLElement>(null);
  const openList = (t: Tab) => {
    setTab(t);
    listRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  const [q, setQ] = useState('');
  const [plateQ, setPlateQ] = useState('');
  const [token, setToken] = useState('');
  const [scanOpen, setScanOpen] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [selected, setSelected] = useState<{ request: GateRequest; highlight?: number; group?: boolean; vehicleId?: number | null; scanned?: boolean } | null>(null);
  const [now, setNow] = useState(() => new Date());
  const [flash, setFlash] = useState<{ text: string; id: number } | null>(null);
  // Identifies this screen, so a scan made here is not echoed back to it.
  const clientId = useRef(Math.random().toString(36).slice(2));
  const feedSince = useRef<number | null>(null);
  // the feed loop reads the gate through a ref, so switching gate takes effect without restarting it
  const gateRef = useRef(gate);
  gateRef.current = gate;
  useEffect(() => {
    if (!flash) return;
    const t = setTimeout(() => setFlash(null), 5000);
    return () => clearTimeout(t);
  }, [flash]);

  const reloadToday = today.reload;
  const reloadInside = inside.reload;
  const reloadLogs = logs.reload;
  useEffect(() => {
    const t = setInterval(() => {
      void reloadToday();
      void reloadInside();
      void reloadLogs();
      setNow(new Date());
    }, 20_000);
    return () => clearInterval(t);
  }, [reloadToday, reloadInside, reloadLogs]);

  // A scan made on another device (e.g. the guard's phone) opens the same result here, within a couple of seconds.
  useEffect(() => {
    let stop = false;
    const tick = async () => {
      try {
        const feed = await api<{ last: number; scans: { seq: number; token: string; client: string; by: string }[] }>(`/gate/scan-feed?since=${feedSince.current ?? 0}${gateRef.current ? `&gate=${gateRef.current}` : ''}`);
        if (stop) return;
        const first = feedSince.current === null;
        feedSince.current = feed.last;
        if (first) return; // do not replay scans from before this screen was opened
        const fresh = feed.scans.filter((x) => x.client !== clientId.current).pop();
        if (!fresh) return;
        const res = await api<{ visitorId: number | null; group: boolean; vehicleId?: number | null; request: GateRequest }>(`/gate/qr/${encodeURIComponent(fresh.token)}?echo=1`);
        if (stop) return;
        setSelected({ request: res.request, highlight: res.visitorId ?? undefined, group: res.group, vehicleId: res.vehicleId ?? null, scanned: true });
        setFlash({ text: `สแกนจากอุปกรณ์อื่น · ${fresh.by}`, id: Date.now() });
      } catch {
        /* transient; try again on the next tick */
      }
    };
    void tick();
    const t = setInterval(tick, 2000);
    return () => { stop = true; clearInterval(t); };
  }, []);

  const factory = gate === 'FACTORY';
  const rows: Row[] = (today.data ?? []).flatMap((req) => req.visitors.map((visitor) => ({ visitor, req })));
  const waiting = rows.filter((r) => (factory ? r.visitor.gateStatus === 'INSIDE' && !r.visitor.inFactory : r.visitor.gateStatus === 'NOT_ARRIVED'));
  const notArrived = rows.filter((r) => r.visitor.gateStatus === 'NOT_ARRIVED').length;
  const insideAll = inside.data ?? [];
  // overdue people first (longest over on top), then the rest in arrival order
  const insideHere = (factory ? insideAll.filter((v) => v.inFactory) : insideAll).slice().sort((a, b) => (b.overdueMin ?? 0) - (a.overdueMin ?? 0));
  const overdueCount = insideAll.filter((v) => (v.overdueMin ?? 0) > 0).length;
  const outLogs = (logs.data ?? []).filter((l) => l.direction === 'OUT' && (factory ? l.gateName?.includes('ป้อม 2') : !l.gateName?.includes('ป้อม 2')));
  const leftToday = new Set(outLogs.map((l) => `${l.request.requestNo}|${l.visitor.fullName}`)).size;
  const leftOffice = new Set((logs.data ?? []).filter((l) => l.direction === 'OUT' && !l.gateName?.includes('ป้อม 2')).map((l) => `${l.request.requestNo}|${l.visitor.fullName}`)).size;
  const total = notArrived + insideAll.length + leftOffice;

  const term = q.trim().toLowerCase();
  const match = (...vals: (string | null | undefined)[]) => !term || vals.some((v) => v?.toLowerCase().includes(term));

  async function lookup(raw: string) {
    const t = raw.trim().split('/').pop() ?? '';
    if (!t) return;
    setScanOpen(false);
    setMessage(null);
    if (locked) {
      setMessage('อยู่นอกพื้นที่ป้อม — สแกนและพิมพ์ค้นหาไม่ได้ ให้เดินไปที่ป้อม 1 หรือป้อม 2 ก่อน');
      return;
    }
    try {
      const geo = new URLSearchParams(Object.entries(geoBody()).map(([k, v]) => [k, String(v)])).toString();
      const res = await api<{ visitorId: number | null; group: boolean; vehicleId?: number | null; request: GateRequest }>(`/gate/qr/${encodeURIComponent(t)}?client=${clientId.current}${gate ? `&gate=${gate}` : ''}${geo ? `&${geo}` : ''}`);
      setSelected({ request: res.request, highlight: res.visitorId ?? undefined, group: res.group, vehicleId: res.vehicleId ?? null, scanned: true });
      setToken('');
    } catch (e) {
      setMessage((e as Error).message);
    }
  }

  async function refreshAll(message?: string) {
    if (message) setFlash({ text: message, id: Date.now() });
    void today.reload();
    void inside.reload();
    void logs.reload();
    if (selected) {
      // by id, not via /gate/today: after the last person leaves the request is COMPLETED and drops out of that list
      const fresh = await api<GateRequest>(`/gate/requests/${selected.request.id}`).catch(() => null);
      if (fresh) setSelected((cur) => (cur && cur.request.id === fresh.id ? { ...cur, request: fresh } : cur));
    }
  }

  const open = (req: GateRequest, highlight?: number) => setSelected({ request: req, highlight });
  // Someone still inside from an earlier day (e.g. forgot to check out yesterday): their request is not in today's list — load it.
  const openInside = async (requestId: number, highlight: number) => {
    const req = today.data?.find((x) => x.id === requestId) ?? (await api<GateRequest>(`/gate/requests/${requestId}`).catch(() => null));
    if (req) open(req, highlight);
  };

  const plateMatches = plateQ.trim()
    ? rows.filter((r) => r.visitor.vehiclePlate?.toLowerCase().replace(/\s/g, '').includes(plateQ.trim().toLowerCase().replace(/\s/g, '')))
    : [];

  const tabs: { key: Tab; label: string; count: number }[] = [
    { key: 'wait', label: factory ? 'รอเข้าโซนโรงงาน' : 'รอเข้าพื้นที่', count: waiting.length },
    { key: 'inside', label: factory ? 'อยู่ในโซนโรงงาน' : 'อยู่ในพื้นที่', count: insideHere.length },
    { key: 'left', label: 'ออกแล้ววันนี้', count: leftToday },
  ];

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* header strip */}
      <div className="relative overflow-hidden rounded-[2rem] bg-gradient-to-br from-navy-900 via-navy-800 to-brand-600 p-5 text-white shadow-xl shadow-brand-600/20 sm:p-7">
        <HeroDecor />
        <div className="relative flex flex-wrap items-center gap-4">
          <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-white/15 ring-1 ring-white/30"><ShieldCheck className="h-8 w-8" /></span>
          <div className="min-w-[13rem] flex-1">
            <h1 className="text-xl font-bold sm:text-2xl">ตรวจสอบการเข้าพื้นที่</h1>
            <p className="text-sm text-blue-100">สำหรับเจ้าหน้าที่รักษาความปลอดภัย (รปภ.)</p>
          </div>
          <div className="hidden max-w-xs rounded-xl bg-white/15 px-4 py-2 text-sm italic ring-1 ring-white/20 2xl:block">
            “ตรวจสอบทุกครั้ง เพื่อความปลอดภัยของทุกคนในโรงงาน”
          </div>
          <div className="flex w-full flex-wrap items-center justify-between gap-x-3 gap-y-1.5 text-sm lg:w-auto lg:flex-col lg:items-end lg:justify-start">
            {here.checked ? (
              <span className={cx('rounded-full px-3.5 py-1 font-semibold shadow', gate ? 'bg-white text-brand-700' : 'bg-red-100 text-red-700')}>{gate ? GATE_NAME[gate] : 'นอกพื้นที่ป้อม'}</span>
            ) : assigned ? (
              <span className="rounded-full bg-white px-3.5 py-1 font-semibold text-brand-700 shadow">{GATE_NAME[assigned]}</span>
            ) : (
              <select
                className={cx('pick rounded-lg border-0 bg-white px-3 py-1.5 text-sm font-medium text-slate-800 shadow', !gate && 'ring-2 ring-brand-300')}
                value={gate ?? ''}
                onChange={(e) => {
                  const v = (e.target.value || null) as GateKind | null;
                  setPickedGate(v);
                  try { v ? localStorage.setItem(GATE_KEY, v) : localStorage.removeItem(GATE_KEY); } catch {}
                }}
              >
                <option value="">— เลือกป้อมที่ประจำ —</option>
                <option value="ENTRANCE">{GATE_NAME.ENTRANCE}</option>
                <option value="FACTORY">{GATE_NAME.FACTORY}</option>
              </select>
            )}
            <span className="flex items-center gap-1.5 text-blue-100"><Clock className="h-4 w-4" /> {thaiNow(now)} น.</span>
          </div>
        </div>
      </div>

      <GateHereBanner here={here} />

      {/* phones: the scanner comes first, right under the header */}
      <section className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-sm sm:hidden">
        <Button className="w-full py-4 text-lg" disabled={locked} onClick={() => setScanOpen(true)}><ScanLine className="h-6 w-6" /> สแกน QR Code</Button>
        <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); void lookup(token); }}>
          <input className="input disabled:bg-slate-100" disabled={locked} placeholder="หรือพิมพ์เลขตรวจสอบบนบัตร เช่น 44-2" inputMode="decimal" value={token} onChange={(e) => setToken(e.target.value)} />
          <Button type="submit" variant="outline" disabled={locked}>ตรวจสอบ</Button>
        </form>
      </section>

      {/* KPIs */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        {/* colours follow the app's meaning: amber = waiting, blue = inside, green = done/left, orange = needs attention */}
        <Kpi tint="bg-amber-50" icon={<UserCheck className="h-6 w-6 text-amber-600" />} label="รอเข้าพื้นที่" value={notArrived} onClick={() => openList('wait')} active={tab === 'wait'} />
        <Kpi tint="bg-blue-50" icon={<Users className="h-6 w-6 text-blue-600" />} label="อยู่ในพื้นที่" value={insideAll.length} onClick={() => openList('inside')} active={tab === 'inside'} />
        <Kpi tint="bg-green-50" icon={<DoorOpen className="h-6 w-6 text-green-600" />} label="ออกจากพื้นที่วันนี้" value={leftToday} onClick={() => openList('left')} active={tab === 'left'} />
        <Kpi tint="bg-slate-100" icon={<Users className="h-6 w-6 text-slate-600" />} label="รวมทั้งหมด" value={total} hint="รอเข้า + อยู่ใน + ออกแล้ว" />
        <Kpi alert={overdueCount > 0} tone={overdueCount ? 'bg-orange-500 ring-orange-500 col-span-2 lg:col-span-1' : 'col-span-2 lg:col-span-1'} icon={<Clock className={cx('h-6 w-6', overdueCount ? 'text-orange-600' : 'text-slate-400')} />} label="อยู่เกินเวลา" value={overdueCount} onClick={overdueCount ? () => openList('inside') : undefined} />
      </div>

      {message && <Alert>{message}</Alert>}
      {/* the 60-minute clock is ป้อม 2's job: not shown at ป้อม 1 (user, 15 ธ.ค. 2569) */}
      {factory && <FactoryCarsPanel refreshKey={flash?.id ?? 0} onOpen={async (id) => setSelected({ request: await api<GateRequest>(`/gate/requests/${id}`) })} />}
      {!here.checked && !gate && <Alert kind="warning">กรุณาเลือกป้อมที่ประจำอยู่ (มุมขวาบนของหัวหน้านี้) ก่อนบันทึกเข้า-ออก</Alert>}

      <div className="grid gap-4 sm:gap-5 xl:grid-cols-[1fr_340px]">
        {/* main table */}
        <section ref={listRef} className="min-w-0 scroll-mt-20 overflow-hidden rounded-3xl border border-slate-200/80 bg-white shadow-sm">
          <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 p-3 sm:p-4">
            <Tabs value={tab} onChange={setTab} items={tabs} />
            <div className="relative min-w-48 flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input className="input pl-9" placeholder="ค้นหาชื่อ, บริษัท, ทะเบียนรถ, เลขบัตร" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
          </div>

          {!today.data || !inside.data || !logs.data ? <Spinner /> : (
            <div>
              {tab === 'wait' && (() => {
                const list = waiting.filter((r) => match(r.visitor.fullName, r.req.applicantOrg, r.req.requestNo, r.visitor.vehiclePlate, r.req.purpose, r.visitor.idCardNo));
                if (!list.length) return <Empty>{factory ? 'ไม่มีผู้ที่รอเข้าโซนโรงงาน' : 'ไม่มีผู้ที่รอเข้าพื้นที่'}</Empty>;
                return (
                  <>
                  <ul className="divide-y divide-slate-100 sm:hidden">
                    {list.map((r) => {
                      const blocked = factory && !(r.visitor.factoryAccess ?? r.req.factoryAccess);
                      return (
                        <li key={r.visitor.id} onClick={() => open(r.req, r.visitor.id)} className="cursor-pointer space-y-2 p-3.5 hover:bg-slate-50">
                          <button className="block w-full text-left">
                            <div className="text-base font-bold text-brand-700">{r.visitor.fullName}<NewTag at={r.visitor.addedLateAt} /></div>
                            {r.visitor.position && <div className="text-xs text-slate-500">{r.visitor.position}</div>}
                            <div className="mt-1 text-sm font-medium text-slate-800">{r.req.applicantOrg}</div>
                            <ZoneCardChip factoryAccess={r.visitor.factoryAccess ?? r.req.factoryAccess} className="mt-1" />
                            <div className="text-xs text-slate-500"><span className="font-medium text-brand-700">{r.req.requestNo}</span> · นัด {r.req.timeFrom} น.</div>
                          </button>
                          <div className="flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1 text-sm text-slate-700"><Car className="h-4 w-4 text-slate-400" />{r.visitor.vehiclePlate || 'ไม่มีรถ'}</span>
                            <span onClick={(e) => e.stopPropagation()}>{blocked
                              ? <span className="rounded-lg bg-red-50 px-2.5 py-1.5 text-xs font-medium text-red-700 ring-1 ring-inset ring-red-200">ไม่ได้รับอนุญาตเข้าโรงงาน</span>
                              : gate && <GateButton visitorId={r.visitor.id} direction="in" gate={gate} method="MANUAL" plate={r.visitor.vehiclePlate} who={r.visitor.fullName} handbookAt={r.visitor.handbookAt ?? null} onDone={refreshAll} />}</span>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                  <table className="tbl hidden sm:table">
                    <thead><tr>
                      {["#","ชื่อ - สกุล","บริษัท / วัตถุประสงค์","เวลานัด","ทะเบียนรถ",""].map((h, i) => <th key={i}>{h}</th>)}
                    </tr></thead>
                    <tbody>
                      {list.map((r, i) => {
                        const blocked = factory && !(r.visitor.factoryAccess ?? r.req.factoryAccess);
                        return (
                          <tr key={r.visitor.id} onClick={() => open(r.req, r.visitor.id)} className="cursor-pointer align-top">
                            <td className="text-slate-500">{i + 1}</td>
                            <td className="whitespace-nowrap"><button className="flex items-center gap-2.5 text-left"><Avatar name={r.visitor.fullName} className="max-lg:hidden" /><span><span className="block font-semibold text-navy-800 hover:text-brand-700 hover:underline">{r.visitor.fullName}<NewTag at={r.visitor.addedLateAt} /></span><span className="block text-xs text-slate-500">{r.visitor.position}</span></span></button></td>
                            <td>
                              <div className="font-medium text-slate-800">{r.req.applicantOrg}</div>
                              <div className="text-xs text-slate-500"><span className="font-medium text-brand-700">{r.req.requestNo}</span> · {r.req.purpose}</div>
                              <ZoneCardChip factoryAccess={r.visitor.factoryAccess ?? r.req.factoryAccess} className="mt-1" />
                            </td>
                            <td className="whitespace-nowrap">{r.req.timeFrom}</td>
                            <td>{r.visitor.vehiclePlate ? <span className="inline-flex items-start gap-1"><Car className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />{r.visitor.vehiclePlate}</span> : <span className="text-slate-400">-</span>}</td>
                            <td className="text-right" onClick={(e) => e.stopPropagation()}>
                              {blocked
                                ? <span className="inline-block rounded-lg bg-red-50 px-2.5 py-1.5 text-xs font-medium text-red-700 ring-1 ring-inset ring-red-200">ไม่ได้รับอนุญาตเข้าโรงงาน</span>
                                : gate && <GateButton visitorId={r.visitor.id} direction="in" gate={gate} method="MANUAL" plate={r.visitor.vehiclePlate} who={r.visitor.fullName} handbookAt={r.visitor.handbookAt ?? null} onDone={refreshAll} />}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  </>
                );
              })()}

              {tab === 'inside' && (() => {
                const list = insideHere.filter((v) => match(v.fullName, v.request.applicantOrg, v.request.requestNo, carOf(v), v.vehiclePlate));
                if (!list.length) return <Empty>ไม่มีบุคคลภายนอกอยู่ในพื้นที่</Empty>;
                return (
                  <>
                  <ul className="divide-y divide-slate-100 sm:hidden">
                    {list.map((v) => {
                      return (
                        <li key={v.id} onClick={() => openInside(v.request.id, v.id)} className="cursor-pointer space-y-2 p-3.5 hover:bg-slate-50">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="text-base font-bold"><span className="text-brand-700">{v.fullName}</span><NewTag at={v.addedLateAt} /></div>
                              <div className="text-sm text-slate-800">{v.request.applicantOrg}</div>
                              <div className="text-xs text-slate-500">{v.request.requestNo} · เข้า {fmtTime(v.enteredAt)} · ออกภายใน {v.request.timeTo === "23:59" ? "วันนี้" : v.request.timeTo}</div>
                              {!!v.overdueMin && <OverdueTag min={v.overdueMin} />}
                              {v.hold && <HoldTag />}
                            </div>
                            <span className={cx('shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset', v.inFactory ? 'bg-violet-50 text-violet-700 ring-violet-200' : 'bg-blue-50 text-blue-700 ring-blue-200')}>{v.inFactory ? 'โซนโรงงาน' : 'โซนออฟฟิศ'}</span>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1 text-sm text-slate-700"><Car className="h-4 w-4 text-slate-400" />{carOf(v) || 'ไม่มีรถ'}{v.cameWith?.changed && <span className="text-xs text-amber-700">(ในคำขอ: {v.cameWith.requested ?? 'ไม่มีรถ'})</span>}</span>
                            <span onClick={(e) => e.stopPropagation()}>{gate && (gate === 'ENTRANCE' || v.inFactory) && <GateButton visitorId={v.id} direction="out" gate={gate} method="MANUAL" who={v.fullName} plate={carOf(v)} hold={v.hold} onDone={refreshAll} />}</span>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                  <table className="tbl hidden sm:table">
                    <thead><tr>
                      {["ชื่อ - สกุล","บริษัท / เลขที่คำขอ","ทะเบียนรถ","เข้า / กำหนดออก",""].map((h, i) => <th key={i}>{h}</th>)}
                    </tr></thead>
                    <tbody>
                      {list.map((v) => {
                        return (
                          <tr key={v.id} onClick={() => openInside(v.request.id, v.id)} className="cursor-pointer align-top">
                            <td>
                              <div className="flex items-start gap-2.5">
                              <Avatar name={v.fullName} className="max-lg:hidden" />
                              <div>
                              <div className="font-semibold text-navy-800">{v.fullName}<NewTag at={v.addedLateAt} /></div>
                              <span className={cx('mt-0.5 inline-block rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset', v.inFactory ? 'bg-violet-50 text-violet-700 ring-violet-200' : 'bg-blue-50 text-blue-700 ring-blue-200')}>{v.inFactory ? 'โซนโรงงาน' : 'โซนออฟฟิศ'}</span>
                              {v.hold && <HoldTag />}
                              </div>
                              </div>
                            </td>
                            <td>{v.request.applicantOrg}<div className="text-xs text-slate-500">{v.request.requestNo}</div></td>
                            <td>{carOf(v) ?? '-'}{v.cameWith?.changed && <div className="text-xs text-amber-700">ในคำขอ: {v.cameWith.requested ?? 'ไม่มีรถ'}</div>}</td>
                            <td className="whitespace-nowrap">{fmtTime(v.enteredAt)}<div className={cx('text-xs', v.overdueMin ? 'font-bold text-orange-600' : 'text-slate-500')}>ออก {v.request.timeTo === "23:59" ? "ภายในวันนี้" : v.request.timeTo}</div>{!!v.overdueMin && <OverdueTag min={v.overdueMin} />}</td>
                            <td className="text-right" onClick={(e) => e.stopPropagation()}>
                              {gate && (gate === 'ENTRANCE' || v.inFactory) && <GateButton visitorId={v.id} direction="out" gate={gate} method="MANUAL" who={v.fullName} plate={carOf(v)} hold={v.hold} onDone={refreshAll} />}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  </>
                );
              })()}

              {tab === 'left' && (() => {
                const list = outLogs.filter((l) => match(l.visitor.fullName, l.request.applicantOrg, l.request.requestNo, l.visitor.vehiclePlate));
                if (!list.length) return <Empty>ยังไม่มีผู้ออกจากพื้นที่วันนี้</Empty>;
                return (
                  <>
                  <ul className="divide-y divide-slate-100 sm:hidden">
                    {list.map((l) => (
                      <li key={l.id} className="p-3.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-base font-bold text-slate-800">{l.visitor.fullName}</div>
                            <div className="text-sm text-slate-700">{l.request.applicantOrg}</div>
                            <div className="text-xs text-slate-500">{l.request.requestNo} · {l.visitor.vehiclePlate ?? 'ไม่มีรถ'}</div>
                          </div>
                          <div className="shrink-0 text-right">
                            <div className="text-sm font-semibold text-slate-800">{fmtTime(l.loggedAt)}</div>
                            <div className="text-xs text-slate-500">{l.gateName ?? '-'}</div>
                          </div>
                        </div>
                      </li>
                    ))}
                  </ul>
                  <table className="tbl hidden sm:table">
                    <thead><tr>
                      {["เวลาออก","ชื่อ - สกุล","บริษัท / เลขที่คำขอ","ทะเบียนรถ","ป้อม / ผู้บันทึก"].map((h, i) => <th key={i}>{h}</th>)}
                    </tr></thead>
                    <tbody>
                      {list.map((l) => (
                        <tr key={l.id} className="align-top">
                          <td className="whitespace-nowrap">{fmtTime(l.loggedAt)}</td>
                          <td className="font-semibold text-navy-800"><span className="flex items-center gap-2.5"><Avatar name={l.visitor.fullName} className="max-lg:hidden" />{l.visitor.fullName}</span></td>
                          <td>{l.request.applicantOrg}<div className="text-xs text-slate-500">{l.request.requestNo}</div></td>
                          <td>{l.visitor.vehiclePlate ?? '-'}</td>
                          <td>{l.gateName ?? '-'}<div className="text-xs text-slate-500">{l.guard.fullName}{l.geoChecked ? ` · ห่างป้อม ${l.geoDistanceM ?? '-'} ม.` : ''}</div></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  </>
                );
              })()}
            </div>
          )}
        </section>

        {/* right column */}
        <div className="space-y-4 sm:space-y-5">
          <section className="hidden rounded-3xl border border-slate-200/80 bg-white p-4 shadow-sm sm:block">
            <h2 className="mb-3 flex items-center gap-2 font-semibold text-navy-800"><QrCode className="h-5 w-5 text-brand-600" /> สแกน QR Code / บัตรผ่าน</h2>
            <button disabled={locked} onClick={() => setScanOpen(true)} className={cx(locked && 'cursor-not-allowed opacity-40 grayscale', 'group relative mx-auto flex h-44 w-full max-w-64 flex-col items-center justify-center gap-2 rounded-2xl bg-brand-50/60 transition hover:bg-brand-50')}>
              {['left-2 top-2 border-l-4 border-t-4 rounded-tl-xl', 'right-2 top-2 border-r-4 border-t-4 rounded-tr-xl', 'bottom-2 left-2 border-b-4 border-l-4 rounded-bl-xl', 'bottom-2 right-2 border-b-4 border-r-4 rounded-br-xl'].map((c) => (
                <span key={c} className={cx('absolute h-8 w-8 border-brand-600', c)} />
              ))}
              <ScanLine className="h-14 w-14 text-brand-600 transition group-hover:scale-110" />
              <span className="text-sm font-semibold text-brand-700">แตะเพื่อเปิดกล้องสแกน</span>
            </button>
            <Button className="mt-3 w-full py-3 text-base" disabled={locked} onClick={() => setScanOpen(true)}><Camera className="h-5 w-5" /> สแกน QR Code</Button>
            <div className="my-3 flex items-center gap-3 text-xs text-slate-400"><span className="h-px flex-1 bg-slate-200" />หรือ<span className="h-px flex-1 bg-slate-200" /></div>
            <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void lookup(token); }}>
              <input className="input disabled:bg-slate-100" disabled={locked} placeholder="พิมพ์เลขตรวจสอบบนบัตร เช่น 44-2" inputMode="decimal" value={token} onChange={(e) => setToken(e.target.value)} />
              <Button type="submit" variant="outline" disabled={locked}>ตรวจสอบ</Button>
            </form>
          </section>

          <section className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-sm">
            <h2 className="mb-3 flex items-center gap-2 font-semibold text-navy-800"><Car className="h-5 w-5 text-brand-600" /> ตรวจสอบทะเบียนรถ</h2>
            <input className="input disabled:bg-slate-100" disabled={locked} placeholder="พิมพ์ทะเบียนรถ เช่น กข 1234" value={plateQ} onChange={(e) => setPlateQ(e.target.value)} />
            {locked && <p className="mt-2 text-sm font-medium text-red-600">อยู่นอกพื้นที่ป้อม — ใช้ไม่ได้จนกว่าจะเดินเข้าไปที่ป้อม 1 หรือป้อม 2</p>}
            {plateQ.trim() && (
              <ul className="mt-3 space-y-2">
                {!plateMatches.length && <li className="flex items-center gap-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700"><XCircle className="h-4 w-4 shrink-0" /> ไม่พบทะเบียนนี้ในรายการที่ได้รับอนุญาตวันนี้</li>}
                {plateMatches.map((r) => (
                  <li key={r.visitor.id}>
                    <button onClick={() => open(r.req, r.visitor.id)} className="flex w-full items-center gap-2 rounded-lg bg-green-50 px-3 py-2 text-left text-sm ring-1 ring-green-200 hover:bg-green-100">
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-green-600" />
                      <span className="min-w-0 flex-1"><b>{r.visitor.vehiclePlate}</b> · {r.visitor.fullName}<span className="block truncate text-xs text-slate-500">{r.req.applicantOrg}</span></span>
                      <span className="shrink-0 text-xs font-medium text-green-700">อนุญาตวันนี้</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="rounded-3xl border border-slate-200/80 bg-white shadow-sm">
            <h2 className="flex items-center gap-2 border-b border-slate-100 px-4 py-3 font-semibold text-navy-800"><LogOut className="h-5 w-5 text-brand-600" /> รายการเข้า - ออก ล่าสุด</h2>
            {!(logs.data ?? []).length ? <Empty>ยังไม่มีการบันทึกวันนี้</Empty> : (
              <ul className="divide-y divide-slate-100">
                {(logs.data ?? []).slice(0, 8).map((l) => (
                  <li key={l.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                    <span className="w-11 shrink-0 text-xs text-slate-500">{fmtTime(l.loggedAt)}</span>
                    <span className="min-w-0 flex-1"><span className="block truncate font-medium text-slate-800">{l.visitor.fullName}</span><span className="block truncate text-xs text-slate-500">{l.request.applicantOrg}</span></span>
                    <span className={cx('shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold', l.direction === 'IN' ? 'bg-green-50 text-green-700' : 'bg-red-50 text-red-600')}>{l.direction === 'IN' ? 'เข้า' : 'ออก'}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="rounded-3xl border border-amber-200 bg-amber-50 p-5">
            <h2 className="mb-2 flex items-center gap-2 font-semibold text-amber-900"><AlertTriangle className="h-5 w-5 text-amber-600" /> ข้อควรระวังสำหรับ รปภ.</h2>
            <ol className="list-inside list-decimal space-y-1 text-sm text-amber-900">
              <li>ตรวจชื่อผู้ถือบัตรและทะเบียนรถให้ตรงกับที่ขออนุญาต</li>
              <li>ดูวัน เวลา และพื้นที่ที่อนุญาตทุกครั้ง</li>
              <li>แจ้งมาตรการและเงื่อนไขของ จป. ให้ผู้เข้าพื้นที่ทราบ</li>
              <li>ทุกคนต้องผ่านป้อม 1 ก่อน ส่วนป้อม 2 เข้าได้เฉพาะบัตรเหลืองที่อบรมผ่านและ จป. อนุญาตแล้ว</li>
              <li>พบข้อสงสัย ให้โทรหาผู้พาเข้าตามเบอร์ที่แสดงในหน้าตรวจ</li>
            </ol>
          </section>
        </div>
      </div>

      {flash && (
        <div key={flash.id} className="no-print pointer-events-none fixed inset-x-3 top-20 z-[70] mx-auto flex max-w-md animate-[toastIn_.25s_ease-out] items-center gap-3 rounded-2xl bg-green-600 px-4 py-3 text-white shadow-2xl">
          <CheckCircle2 className="h-7 w-7 shrink-0" />
          <div className="text-sm font-semibold">{flash.text}</div>
        </div>
      )}

      <Modal open={scanOpen} title="สแกน QR Code บัตรผ่าน" onClose={() => setScanOpen(false)}>
        {scanOpen && <QrScanner onScan={lookup} />}
      </Modal>

      <Modal open={!!selected} title={selected ? `คำขอ ${selected.request.requestNo}` : ''} onClose={async () => { if (!selected || (await okToCloseGate(selected.request, gate, selected.highlight, selected.vehicleId))) setSelected(null); }} wide>
        {selected && (
          <GateDetail key={`${selected.request.id}-${selected.group ? 'g' : 'p'}-${selected.vehicleId ?? ''}`} group={selected.group} vehicleId={selected.vehicleId ?? null} r={selected.request} highlight={selected.highlight} canRecord gate={gate} method={selected.scanned ? 'QR' : 'MANUAL'} onDone={refreshAll} />
        )}
      </Modal>
    </div>
  );
}
