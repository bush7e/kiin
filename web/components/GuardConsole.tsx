'use client';

import { AlertTriangle, Camera, Car, CheckCircle2, Clock, DoorOpen, LogOut, QrCode, ScanLine, Search, ShieldCheck, UserCheck, Users, XCircle } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { api, useApi } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fmtTime } from '@/lib/format';
import type { Visitor } from '@/lib/types';
import { GATE_KEY, GATE_NAME, GateButton, GateDetail, QrScanner, type GateKind, type GateRequest, type InsideRow, type LogRow } from './gate-shared';
import { Alert, Button, cx, Empty, Modal, Spinner } from './ui';

type Tab = 'wait' | 'inside' | 'left';
interface Row { visitor: Visitor; req: GateRequest }

const thaiNow = (d: Date) =>
  new Intl.DateTimeFormat('th-TH', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Bangkok' }).format(d);

function Kpi({ icon, label, value, tone }: { icon: ReactNode; label: string; value: number | string; tone: string }) {
  return (
    <div className={cx('flex items-center gap-3 rounded-2xl p-4 shadow-sm ring-1', tone)}>
      <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-white/80 shadow-sm">{icon}</span>
      <div className="min-w-0">
        <div className="truncate text-xs font-medium text-slate-600">{label}</div>
        <div className="text-3xl font-extrabold leading-tight text-navy-800">{value} <span className="text-sm font-medium text-slate-500">คน</span></div>
      </div>
    </div>
  );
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
  const gate: GateKind | null = assigned ?? pickedGate;

  const today = useApi<GateRequest[]>('/gate/today');
  const inside = useApi<InsideRow[]>('/gate/inside');
  const logs = useApi<LogRow[]>('/gate/logs');
  const [tab, setTab] = useState<Tab>('wait');
  const [q, setQ] = useState('');
  const [plateQ, setPlateQ] = useState('');
  const [token, setToken] = useState('');
  const [scanOpen, setScanOpen] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [selected, setSelected] = useState<{ request: GateRequest; highlight?: number } | null>(null);
  const [now, setNow] = useState(() => new Date());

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

  const factory = gate === 'FACTORY';
  const rows: Row[] = (today.data ?? []).flatMap((req) => req.visitors.map((visitor) => ({ visitor, req })));
  const waiting = rows.filter((r) => (factory ? r.visitor.gateStatus === 'INSIDE' && !r.visitor.inFactory : r.visitor.gateStatus === 'NOT_ARRIVED'));
  const notArrived = rows.filter((r) => r.visitor.gateStatus === 'NOT_ARRIVED').length;
  const insideAll = inside.data ?? [];
  const insideHere = factory ? insideAll.filter((v) => v.inFactory) : insideAll;
  const outLogs = (logs.data ?? []).filter((l) => l.direction === 'OUT' && (factory ? l.gateName?.includes('ป้อม 2') : !l.gateName?.includes('ป้อม 2')));
  const leftToday = new Set(outLogs.map((l) => `${l.request.requestNo}|${l.visitor.fullName}`)).size;
  const total = notArrived + insideAll.length + (logs.data ?? []).filter((l) => l.direction === 'OUT' && !l.gateName?.includes('ป้อม 2')).length;

  const term = q.trim().toLowerCase();
  const match = (...vals: (string | null | undefined)[]) => !term || vals.some((v) => v?.toLowerCase().includes(term));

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
      setMessage((e as Error).message);
    }
  }

  async function refreshAll() {
    void today.reload();
    void inside.reload();
    void logs.reload();
    if (selected) {
      const list = await api<GateRequest[]>(`/gate/today?q=${encodeURIComponent(selected.request.requestNo)}`);
      const fresh = list.find((r) => r.id === selected.request.id);
      if (fresh) setSelected({ ...selected, request: fresh });
    }
  }

  const open = (req: GateRequest, highlight?: number) => setSelected({ request: req, highlight });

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
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-navy-800 via-brand-700 to-brand-600 p-4 text-white shadow-lg sm:p-5">
        <div className="absolute -right-10 -top-12 h-40 w-40 rounded-full bg-white/10" />
        <div className="absolute -bottom-16 right-32 h-36 w-36 rounded-full bg-white/10" />
        <div className="relative flex flex-wrap items-center gap-4">
          <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-white/15 ring-1 ring-white/30"><ShieldCheck className="h-8 w-8" /></span>
          <div className="min-w-0 flex-1">
            <h1 className="text-xl font-bold sm:text-2xl">ตรวจสอบการเข้าพื้นที่</h1>
            <p className="text-sm text-blue-100">สำหรับเจ้าหน้าที่รักษาความปลอดภัย (รปภ.)</p>
          </div>
          <div className="hidden max-w-xs rounded-xl bg-white/15 px-4 py-2 text-sm italic ring-1 ring-white/20 lg:block">
            “ตรวจสอบทุกครั้ง เพื่อความปลอดภัยของทุกคนในโรงงาน”
          </div>
          <div className="flex flex-col items-end gap-1.5 text-sm">
            {assigned ? (
              <span className="rounded-full bg-white px-3.5 py-1 font-semibold text-brand-700 shadow">{GATE_NAME[assigned]}</span>
            ) : (
              <select
                className={cx('rounded-lg border-0 bg-white px-3 py-1.5 text-sm font-medium text-slate-800 shadow', !gate && 'ring-2 ring-amber-300')}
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

      {/* KPIs */}
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Kpi tone="bg-green-50 ring-green-200" icon={<UserCheck className="h-6 w-6 text-green-600" />} label="รอเข้าพื้นที่" value={notArrived} />
        <Kpi tone="bg-blue-50 ring-blue-200" icon={<Users className="h-6 w-6 text-blue-600" />} label="อยู่ในพื้นที่" value={insideAll.length} />
        <Kpi tone="bg-red-50 ring-red-200" icon={<DoorOpen className="h-6 w-6 text-red-500" />} label="ออกจากพื้นที่วันนี้" value={leftToday} />
        <Kpi tone="bg-slate-50 ring-slate-200" icon={<Users className="h-6 w-6 text-slate-600" />} label="ทั้งหมดวันนี้" value={total} />
      </div>

      {message && <Alert>{message}</Alert>}
      {!gate && <Alert kind="warning">กรุณาเลือกป้อมที่ประจำอยู่ (มุมขวาบนของหัวหน้านี้) ก่อนบันทึกเข้า-ออก</Alert>}

      <div className="grid gap-4 sm:gap-5 xl:grid-cols-[1fr_340px]">
        {/* main table */}
        <section className="min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 p-3 sm:p-4">
            <div className="flex gap-1 rounded-xl bg-slate-100 p-1 text-sm">
              {tabs.map((t) => (
                <button key={t.key} onClick={() => setTab(t.key)} className={cx('rounded-lg px-3 py-1.5 font-medium transition', tab === t.key ? 'bg-white text-brand-700 shadow-sm' : 'text-slate-600 hover:text-slate-800')}>
                  {t.label} <span className={cx('ml-0.5 rounded-full px-1.5 text-xs', tab === t.key ? 'bg-brand-50' : 'bg-white/70')}>{t.count}</span>
                </button>
              ))}
            </div>
            <div className="relative min-w-48 flex-1">
              <Search className="absolute left-3 top-3 h-4 w-4 text-slate-400" />
              <input className="input pl-9" placeholder="ค้นหาชื่อ, บริษัท, เลขที่คำขอ, ทะเบียนรถ" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
          </div>

          {!today.data || !inside.data || !logs.data ? <Spinner /> : (
            <div className="overflow-x-auto">
              {tab === 'wait' && (() => {
                const list = waiting.filter((r) => match(r.visitor.fullName, r.req.applicantOrg, r.req.requestNo, r.visitor.vehiclePlate, r.req.purpose));
                if (!list.length) return <Empty>{factory ? 'ไม่มีผู้ที่รอเข้าโซนโรงงาน' : 'ไม่มีผู้ที่รอเข้าพื้นที่'}</Empty>;
                return (
                  <table className="w-full text-sm">
                    <thead><tr className="bg-slate-50 text-left text-slate-600">
                      {['ลำดับ', 'ชื่อ - สกุล', 'บริษัท / หน่วยงาน', 'วัตถุประสงค์', 'เลขที่คำขอ', 'เวลานัดหมาย', 'ทะเบียนรถ', 'สถานะ', ''].map((h, i) => (
                        <th key={i} className={cx('whitespace-nowrap px-2.5 py-2.5 font-medium', (h === 'วัตถุประสงค์' || h === 'เลขที่คำขอ' || h === 'สถานะ') && 'max-2xl:hidden')}>{h}</th>
                      ))}
                    </tr></thead>
                    <tbody className="divide-y divide-slate-100">
                      {list.map((r, i) => {
                        const blocked = factory && !r.req.factoryAccess;
                        return (
                          <tr key={r.visitor.id} className="hover:bg-slate-50">
                            <td className="px-2.5 py-3 text-slate-500">{i + 1}</td>
                            <td className="whitespace-nowrap px-2.5 py-3"><button onClick={() => open(r.req, r.visitor.id)} className="text-left"><div className="font-medium text-brand-700 hover:underline">{r.visitor.fullName}</div><div className="text-xs text-slate-500">{r.visitor.position}</div></button></td>
                            <td className="px-2.5 py-3">{r.req.applicantOrg}</td>
                            <td className="max-w-48 truncate px-2.5 py-3 text-slate-600 max-2xl:hidden" title={r.req.purpose}>{r.req.purpose}</td>
                            <td className="whitespace-nowrap px-2.5 py-3 font-medium text-brand-700 max-2xl:hidden">{r.req.requestNo}</td>
                            <td className="whitespace-nowrap px-2.5 py-3">{r.req.timeFrom}</td>
                            <td className="whitespace-nowrap px-2.5 py-3">{r.visitor.vehiclePlate ? <span className="inline-flex items-center gap-1"><Car className="h-3.5 w-3.5 text-slate-400" />{r.visitor.vehiclePlate}</span> : <span className="text-slate-400">-</span>}</td>
                            <td className="px-2.5 py-3 max-2xl:hidden">
                              <span className={cx('whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset', blocked ? 'bg-red-50 text-red-700 ring-red-200' : 'bg-sky-50 text-sky-700 ring-sky-200')}>
                                {blocked ? 'ไม่ได้รับอนุญาตเข้าโรงงาน' : factory ? 'รอเข้าโซนโรงงาน' : 'รอเข้าพื้นที่'}
                              </span>
                            </td>
                            <td className="whitespace-nowrap px-2.5 py-3 text-right">
                              <span className="inline-flex gap-1.5">
                                {blocked && <span className="whitespace-nowrap rounded-full bg-red-50 px-2.5 py-1 text-xs font-medium text-red-700 ring-1 ring-inset ring-red-200 2xl:hidden">ไม่ได้รับอนุญาตเข้าโรงงาน</span>}
                                {gate && !blocked && <GateButton visitorId={r.visitor.id} direction="in" gate={gate} method="MANUAL" plate={r.visitor.vehiclePlate} onDone={refreshAll} />}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                );
              })()}

              {tab === 'inside' && (() => {
                const list = insideHere.filter((v) => match(v.fullName, v.request.applicantOrg, v.request.requestNo, v.vehiclePlate));
                if (!list.length) return <Empty>ไม่มีบุคคลภายนอกอยู่ในพื้นที่</Empty>;
                return (
                  <table className="w-full text-sm">
                    <thead><tr className="bg-slate-50 text-left text-slate-600">
                      {['ชื่อ - สกุล', 'บริษัท / หน่วยงาน', 'ทะเบียนรถ', 'เวลาเข้า', 'กำหนดออก', 'ตำแหน่ง', ''].map((h, i) => <th key={i} className="whitespace-nowrap px-2.5 py-2.5 font-medium">{h}</th>)}
                    </tr></thead>
                    <tbody className="divide-y divide-slate-100">
                      {list.map((v) => {
                        const req = today.data!.find((x) => x.id === v.request.id);
                        return (
                          <tr key={v.id} className="hover:bg-slate-50">
                            <td className="px-2.5 py-3 font-medium text-slate-800">{req ? <button onClick={() => open(req, v.id)} className="text-brand-700 hover:underline">{v.fullName}</button> : v.fullName}</td>
                            <td className="px-2.5 py-3">{v.request.applicantOrg}<div className="text-xs text-slate-500">{v.request.requestNo}</div></td>
                            <td className="whitespace-nowrap px-2.5 py-3">{v.vehiclePlate ?? '-'}</td>
                            <td className="whitespace-nowrap px-2.5 py-3">{fmtTime(v.enteredAt)}</td>
                            <td className="whitespace-nowrap px-2.5 py-3">{v.request.timeTo}</td>
                            <td className="px-2.5 py-3"><span className={cx('whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset', v.inFactory ? 'bg-violet-50 text-violet-700 ring-violet-200' : 'bg-blue-50 text-blue-700 ring-blue-200')}>{v.inFactory ? 'โซนโรงงาน' : 'โซนออฟฟิศ'}</span></td>
                            <td className="whitespace-nowrap px-2.5 py-3 text-right">
                              <span className="inline-flex gap-1.5">
                                {gate && (gate === 'ENTRANCE' || v.inFactory) && <GateButton visitorId={v.id} direction="out" gate={gate} method="MANUAL" onDone={refreshAll} />}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                );
              })()}

              {tab === 'left' && (() => {
                const list = outLogs.filter((l) => match(l.visitor.fullName, l.request.applicantOrg, l.request.requestNo, l.visitor.vehiclePlate));
                if (!list.length) return <Empty>ยังไม่มีผู้ออกจากพื้นที่วันนี้</Empty>;
                return (
                  <table className="w-full text-sm">
                    <thead><tr className="bg-slate-50 text-left text-slate-600">
                      {['เวลาออก', 'ชื่อ - สกุล', 'บริษัท / หน่วยงาน', 'ทะเบียนรถ', 'ป้อม', 'ผู้บันทึก'].map((h, i) => <th key={i} className="whitespace-nowrap px-2.5 py-2.5 font-medium">{h}</th>)}
                    </tr></thead>
                    <tbody className="divide-y divide-slate-100">
                      {list.map((l) => (
                        <tr key={l.id} className="hover:bg-slate-50">
                          <td className="whitespace-nowrap px-2.5 py-3">{fmtTime(l.loggedAt)}</td>
                          <td className="px-2.5 py-3 font-medium text-slate-800">{l.visitor.fullName}</td>
                          <td className="px-2.5 py-3">{l.request.applicantOrg}<div className="text-xs text-slate-500">{l.request.requestNo}</div></td>
                          <td className="whitespace-nowrap px-2.5 py-3">{l.visitor.vehiclePlate ?? '-'}</td>
                          <td className="whitespace-nowrap px-2.5 py-3">{l.gateName ?? '-'}</td>
                          <td className="whitespace-nowrap px-2.5 py-3">{l.guard.fullName}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                );
              })()}
            </div>
          )}
        </section>

        {/* right column */}
        <div className="space-y-4 sm:space-y-5">
          <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <h2 className="mb-3 flex items-center gap-2 font-semibold text-navy-800"><QrCode className="h-5 w-5 text-brand-600" /> สแกน QR Code / บัตรผ่าน</h2>
            <button onClick={() => setScanOpen(true)} className="group relative mx-auto flex h-44 w-full max-w-64 flex-col items-center justify-center gap-2 rounded-2xl bg-brand-50/60 transition hover:bg-brand-50">
              {['left-2 top-2 border-l-4 border-t-4 rounded-tl-xl', 'right-2 top-2 border-r-4 border-t-4 rounded-tr-xl', 'bottom-2 left-2 border-b-4 border-l-4 rounded-bl-xl', 'bottom-2 right-2 border-b-4 border-r-4 rounded-br-xl'].map((c) => (
                <span key={c} className={cx('absolute h-8 w-8 border-brand-600', c)} />
              ))}
              <ScanLine className="h-14 w-14 text-brand-600 transition group-hover:scale-110" />
              <span className="text-sm font-semibold text-brand-700">แตะเพื่อเปิดกล้องสแกน</span>
            </button>
            <Button className="mt-3 w-full py-3 text-base" onClick={() => setScanOpen(true)}><Camera className="h-5 w-5" /> สแกน QR Code</Button>
            <div className="my-3 flex items-center gap-3 text-xs text-slate-400"><span className="h-px flex-1 bg-slate-200" />หรือ<span className="h-px flex-1 bg-slate-200" /></div>
            <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void lookup(token); }}>
              <input className="input" placeholder="กรอกรหัสจากบัตรผ่าน" value={token} onChange={(e) => setToken(e.target.value)} />
              <Button type="submit" variant="outline">ตรวจสอบ</Button>
            </form>
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <h2 className="mb-3 flex items-center gap-2 font-semibold text-navy-800"><Car className="h-5 w-5 text-brand-600" /> ตรวจสอบทะเบียนรถ</h2>
            <input className="input" placeholder="พิมพ์ทะเบียนรถ เช่น กข 1234" value={plateQ} onChange={(e) => setPlateQ(e.target.value)} />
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

          <section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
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

          <section className="rounded-2xl border border-amber-200 bg-amber-50 p-4">
            <h2 className="mb-2 flex items-center gap-2 font-semibold text-amber-900"><AlertTriangle className="h-5 w-5 text-amber-600" /> ข้อควรระวังสำหรับ รปภ.</h2>
            <ol className="list-inside list-decimal space-y-1 text-sm text-amber-900">
              <li>ตรวจชื่อผู้ถือบัตรและทะเบียนรถให้ตรงกับที่ขออนุญาต</li>
              <li>ดูวัน เวลา และพื้นที่ที่อนุญาตทุกครั้ง</li>
              <li>แจ้งมาตรการและเงื่อนไขของ จป. ให้ผู้เข้าพื้นที่ทราบ</li>
              <li>ทุกคนต้องผ่านป้อม 1 ก่อน และป้อม 2 เข้าได้เฉพาะคำขอที่ขอเข้าโรงงาน</li>
              <li>พบข้อสงสัย ให้โทรหาผู้พาเข้าตามเบอร์ที่แสดงในหน้าตรวจ</li>
            </ol>
          </section>
        </div>
      </div>

      <Modal open={scanOpen} title="สแกน QR Code บัตรผ่าน" onClose={() => setScanOpen(false)}>
        {scanOpen && <QrScanner onScan={lookup} />}
      </Modal>

      <Modal open={!!selected} title={selected ? `คำขอ ${selected.request.requestNo}` : ''} onClose={() => setSelected(null)} wide>
        {selected && (
          <GateDetail r={selected.request} highlight={selected.highlight} canRecord gate={gate} method={selected.highlight ? 'QR' : 'MANUAL'} onDone={refreshAll} />
        )}
      </Modal>
    </div>
  );
}
