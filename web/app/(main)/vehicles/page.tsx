'use client';

import { DateInput } from '@/components/date-input';
import { AlertTriangle, Building2, Car, ChevronDown, Clock, Factory, FileSpreadsheet, History, Search, Timer, Truck } from 'lucide-react';
import Link from 'next/link';
import { Fragment, useEffect, useState, type ReactNode } from 'react';
import { FactoryCarsPanel } from '@/components/factory-cars';
import { CarClock } from '@/components/gate-shared';
import { Alert, Button, Card, cx, Empty, Modal, PageHeader, Pager, Spinner, Tabs } from '@/components/ui';
import { useRemembered } from '@/lib/remember';
import { ZoneCardChip } from '@/components/zone-card';
import { useApi } from '@/lib/api';
import { withBase } from '@/lib/base-path';
import { useAuth } from '@/lib/auth';
import { fmtDate, fmtDateTime, fmtTime, fmtVisitDate, fmtWindow } from '@/lib/format';

interface DayRow {
  id: number;
  plate: string;
  factoryAccess: boolean | null;
  addedLateAt: string | null;
  riders: { fullName: string; position: string | null; gateStatus: 'NOT_ARRIVED' | 'INSIDE' | 'LEFT'; inFactory: boolean; addedLateAt: string | null }[];
  entrance: { firstIn: string | null; lastOut: string | null };
  factory: { firstIn: string | null; lastOut: string | null; inNowSince: string | null; minutesNow: number | null };
  overstays: { minutes: number; exitedAt: string | null }[];
  pastPlate: number;
  pastOrg: number;
  request: {
    id: number; requestNo: string; status: string; applicantName: string; applicantOrg: string; applicantPhone: string | null; purpose: string;
    visitDateFrom: string; visitDateTo: string; timeFrom: string; timeTo: string; visitorType: string;
    host: { fullName: string; phone: string | null }; approvalDepartment: string | null; areas: string[];
  };
}
interface DayData {
  date: string;
  limitMin: number;
  summary: { cars: number; factory: number; office: number; arrived: number; inFactoryNow: number; overNow: number; overToday: number; companies: number };
  rows: DayRow[];
}
interface OverRow {
  id: number; requestId: number | null; requestNo: string; plate: string; applicantOrg: string;
  enteredAt: string; exitedAt: string | null; stillIn: boolean; minutes: number; plateCount: number; orgCount: number;
}

const todayBkk = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Bangkok' });

function Kpi({ icon, label, value, tint, sub }: { icon: ReactNode; label: string; value: number; tint: string; sub?: string }) {
  return (
    <div className="flex items-center gap-3 rounded-3xl bg-white p-4 text-navy-800 shadow-sm ring-1 ring-slate-200">
      <span className={cx('flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl', tint)}>{icon}</span>
      <div className="min-w-0">
        <div className="text-xs font-medium text-slate-600">{label}</div>
        <div className="text-2xl font-extrabold leading-tight">{value} <span className="text-sm font-medium">คัน</span></div>
        {sub && <div className="text-[11px] text-slate-500">{sub}</div>}
      </div>
    </div>
  );
}

/**
 * ธุรการ (user, 14 ธ.ค. 2569): cars coming in on a day — how many, which zone, which company, what was filled in on the form —
 * plus the live ป้อม 2 clock and the record of cars that stayed over 60 minutes in the factory zone. Read-only.
 */
export default function VehiclesPage() {
  const { hasRole } = useAuth();
  const allowed = hasRole('CLERK');
  // remembered for coming back from a request (user, 18 ธ.ค. 2569); the date is not — a new visit starts at today
  const [saved, setSaved] = useRemembered('vehicles', { tab: 'day' as 'day' | 'history', zone: 'all' as 'all' | 'factory' | 'office' | 'over', q: '', page: 1 });
  const { tab, zone, q, page } = saved;
  const setTab = (v: typeof tab) => setSaved((s) => ({ ...s, tab: v }));
  const setZone = (v: typeof zone) => setSaved((s) => ({ ...s, zone: v, page: 1 }));
  const setQ = (v: string) => setSaved((s) => ({ ...s, q: v, page: 1 }));
  const setPage = (p: number) => setSaved((s) => ({ ...s, page: p }));
  const [date, setDateRaw] = useState(todayBkk());
  const setDate = (d: string) => { setDateRaw(d); setPage(1); };
  const [exporting, setExporting] = useState(false);
  const day = useApi<DayData>(allowed && tab === 'day' ? `/vehicles/day?date=${date}` : null);
  useEffect(() => {
    if (tab !== 'day' || date !== todayBkk()) return;
    const t = setInterval(() => void day.reload(), 30_000);
    return () => clearInterval(t);
  }, [tab, date, day.reload]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!allowed) return <Alert>หน้านี้สำหรับธุรการ</Alert>;

  return (
    <div className="space-y-5">
      <PageHeader icon={Truck} title="รถเข้าพื้นที่ (ธุรการ)" subtitle="รถที่เข้ามาแต่ละวัน แยกโซน · บริษัท · ข้อมูลจากแบบฟอร์ม · รถที่อยู่โซนโรงงานเกิน 60 นาที"
        actions={
          <button type="button" onClick={() => setExporting(true)} className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2.5 text-sm font-semibold text-green-700 shadow-sm hover:bg-green-50">
            <FileSpreadsheet className="h-4 w-4" /> ดาวน์โหลด Excel
          </button>
        }
      />
      {exporting && <ExportDialog day={tab === 'day' ? date : todayBkk()} onClose={() => setExporting(false)} />}

      <Tabs className="!bg-white shadow-sm" value={tab} onChange={setTab} items={[
        { key: 'day', label: 'รถเข้าพื้นที่รายวัน', icon: Truck },
        { key: 'history', label: 'ประวัติเกิน 60 นาที', icon: History },
      ]} />

      {tab === 'day' ? (
        <>
          <FactoryCarsPanel hideWhenEmpty={false} refreshKey={day.data} />
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
              วันที่ <DateInput clearable={false} className="input w-auto" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
            </label>
            {date !== todayBkk() && <button className="text-sm font-medium text-brand-700 hover:underline" onClick={() => setDate(todayBkk())}>กลับไปวันนี้</button>}
            <div className="relative ml-auto w-full sm:w-72">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input className="input pl-9" placeholder="ค้นหาทะเบียน, บริษัท, เลขที่คำขอ" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
          </div>
          {!day.data ? (day.error ? <Alert>{day.error}</Alert> : <Spinner />) : <DayView data={day.data} zone={zone} setZone={setZone} q={q} page={page} setPage={setPage} />}
        </>
      ) : (
        <HistoryView />
      )}
    </div>
  );
}

/** Pick the days of the Excel file (user, 19 ธ.ค. 2569); opens on the day being shown. */
function ExportDialog({ day, onClose }: { day: string; onClose: () => void }) {
  const [from, setFrom] = useState(day);
  const [to, setTo] = useState(day);
  const today = todayBkk();
  const [y, m] = today.split('-').map(Number);
  const iso = (yy: number, mm: number, dd: number) => new Date(Date.UTC(yy, mm, dd)).toISOString().slice(0, 10);
  const presets = [
    ...(day !== today ? [{ label: fmtDate(day), from: day, to: day }] : []),
    { label: 'วันนี้', from: today, to: today },
    { label: 'เดือนนี้', from: iso(y, m - 1, 1), to: iso(y, m, 0) },
    { label: 'เดือนที่แล้ว', from: iso(y, m - 2, 1), to: iso(y, m - 1, 0) },
  ];
  const days = from && to ? (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1 : 0;
  const problem = !from || !to ? 'เลือกวันที่ให้ครบ' : days < 1 ? 'วันที่สิ้นสุดต้องไม่ก่อนวันที่เริ่ม' : days > 366 ? 'เลือกได้ไม่เกิน 1 ปีต่อไฟล์' : null;
  return (
    <Modal open title="ดาวน์โหลด Excel — รถเข้าพื้นที่" onClose={onClose}>
      <div className="space-y-4">
        <div className="flex flex-wrap gap-2">
          {presets.map((p) => {
            const on = p.from === from && p.to === to;
            return (
              <button key={p.label} type="button" aria-pressed={on} onClick={() => { setFrom(p.from); setTo(p.to); }}
                className={cx('rounded-full px-3.5 py-1.5 text-sm font-medium ring-1 ring-inset transition', on ? 'bg-brand-600 text-white ring-brand-600' : 'bg-white text-slate-700 ring-slate-200 hover:bg-brand-50')}>
                {p.label}
              </button>
            );
          })}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <label className="text-sm font-medium text-slate-700">ตั้งแต่<DateInput clearable={false} className="input mt-1" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
          <label className="text-sm font-medium text-slate-700">ถึง<DateInput clearable={false} className="input mt-1" value={to} onChange={(e) => setTo(e.target.value)} /></label>
        </div>
        <p className="text-sm text-slate-600">ในไฟล์มี 3 แผ่น: <b>รถเข้าพื้นที่</b> · <b>คนในรถ</b> · <b>เกิน 60 นาที</b> — ได้ทุกคันในช่วงวันที่เลือก ไม่ขึ้นกับคำค้นหรือตัวกรองในหน้านี้</p>
        {problem && <p className="text-sm font-medium text-red-600">{problem}</p>}
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>ยกเลิก</Button>
          <Button disabled={!!problem} onClick={() => { window.location.href = withBase(`/api/vehicles/export?from=${from}&to=${to}`); onClose(); }}>
            <FileSpreadsheet className="h-4 w-4" /> ดาวน์โหลด
          </Button>
        </div>
      </div>
    </Modal>
  );
}

/** 50 cars a page — the day's list is all in memory, the page only trims what is drawn (user, 18 ธ.ค. 2569). */
const CAR_PAGE = 50;

function DayView({ data, zone, setZone, q, page, setPage }: { data: DayData; zone: string; setZone: (z: 'all' | 'factory' | 'office' | 'over') => void; q: string; page: number; setPage: (p: number) => void }) {
  const s = data.summary;
  const term = q.trim().toLowerCase().replace(/\s+/g, '');
  const rows = data.rows.filter((r) =>
    (zone === 'all' || (zone === 'factory' && r.factoryAccess) || (zone === 'office' && r.factoryAccess === false) || (zone === 'over' && (r.overstays.length || (r.factory.minutesNow ?? 0) >= data.limitMin))) &&
    (!term || [r.plate, r.request.applicantOrg, r.request.requestNo].some((x) => x.toLowerCase().replace(/\s+/g, '').includes(term))),
  );
  // a remembered page past the end (another day, a narrower filter) shows the last page
  const cur = Math.min(page, Math.max(1, Math.ceil(rows.length / CAR_PAGE)));
  const shown = rows.slice((cur - 1) * CAR_PAGE, cur * CAR_PAGE);
  return (
    <>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi icon={<Car className="h-6 w-6 text-brand-700" />} label={`รถทั้งหมด ${fmtDate(data.date, 'long')}`} value={s.cars} tint="bg-brand-50" sub={`${s.companies} บริษัท · มาถึงแล้ว ${s.arrived} คัน`} />
        <Kpi icon={<Building2 className="h-6 w-6 text-green-700" />} label="บัตรเขียว · โซนออฟฟิศ" value={s.office} tint="bg-green-100" />
        <Kpi icon={<Factory className="h-6 w-6 text-yellow-700" />} label="บัตรเหลือง · โซนโรงงาน" value={s.factory} tint="bg-yellow-100" sub={`อยู่ในโซนโรงงานตอนนี้ ${s.inFactoryNow} คัน`} />
        <Kpi icon={<Timer className="h-6 w-6 text-red-700" />} label={`เกิน ${data.limitMin} นาที (วันนี้)`} value={s.overToday} tint="bg-red-50" sub={s.overNow ? `กำลังเกินอยู่ ${s.overNow} คัน` : undefined} />
      </div>

      <Tabs className="!bg-white shadow-sm" label="กรองตามโซน" value={zone as 'all' | 'factory' | 'office' | 'over'} onChange={setZone} items={[
        { key: 'all', label: 'ทั้งหมด', count: s.cars },
        { key: 'factory', label: 'โซนโรงงาน', count: s.factory },
        { key: 'office', label: 'โซนออฟฟิศ', count: s.office },
        { key: 'over', label: 'เกินเวลา' },
      ]} />

      {!rows.length ? <Empty>ไม่มีรถในวันที่เลือก</Empty> : (
        <>
          <CarTable rows={shown} limit={data.limitMin} offset={(cur - 1) * CAR_PAGE} />
          {/* phones keep the cards */}
          <ul className="space-y-3 md:hidden">
            {shown.map((r) => <CarRow key={r.id} r={r} limit={data.limitMin} />)}
          </ul>
          <Pager page={cur} total={rows.length} pageSize={CAR_PAGE} onChange={setPage} />
        </>
      )}
    </>
  );
}

/** What the clerk sees when a car is opened: the request's form data and who rode in it (card and table share it). */
function CarDetails({ r }: { r: DayRow }) {
  const rq = r.request;
  return (
    <div className="grid gap-4 text-sm md:grid-cols-2">
      <dl className="space-y-1.5">
        {([
          ['คำขอ', <Link key="l" href={`/requests/${rq.id}`} className="font-semibold text-brand-700 hover:underline">{rq.requestNo}</Link>],
          ['วัน-เวลาที่ขอ', `${fmtVisitDate(rq)} · ${fmtWindow(rq)}`],
          ['ผู้ขออนุญาต', `${rq.applicantName}${rq.applicantPhone ? ' · โทร ' + rq.applicantPhone : ''}`],
          ['ประเภท', rq.visitorType],
          ['วัตถุประสงค์', rq.purpose],
          ['พื้นที่', rq.areas.join(', ') || '-'],
          ['ฝ่ายที่รับผิดชอบ', rq.approvalDepartment ?? '-'],
          ['พนักงานผู้พาเข้า', `${rq.host.fullName}${rq.host.phone ? ' · โทร ' + rq.host.phone : ''}`],
        ] as const).map(([k, v]) => (
          <div key={k} className="flex gap-3"><dt className="w-32 shrink-0 text-slate-500">{k}</dt><dd className="min-w-0 flex-1 font-medium text-slate-800">{v}</dd></div>
        ))}
      </dl>
      <div>
        <div className="mb-1.5 text-xs font-medium text-slate-500">คนในรถ ({r.riders.length})</div>
        <ul className="space-y-1">
          {r.riders.map((p, i) => (
            <li key={i} className="flex items-center gap-2">
              <span className={cx('h-2 w-2 rounded-full', p.inFactory ? 'bg-violet-500' : p.gateStatus === 'INSIDE' ? 'bg-blue-500' : p.gateStatus === 'LEFT' ? 'bg-green-500' : 'bg-slate-300')} />
              <span className="font-medium">{p.fullName}</span>
              {p.position && <span className="text-xs text-slate-500">{p.position}</span>}
              <span className="ml-auto text-xs text-slate-500">{p.inFactory ? 'ในโซนโรงงาน' : p.gateStatus === 'INSIDE' ? 'อยู่ในพื้นที่' : p.gateStatus === 'LEFT' ? 'ออกแล้ว' : 'ยังไม่เข้า'}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/** Live clock, finished overstays and past offences of one car. */
function CarFlags({ r, limit }: { r: DayRow; limit: number }) {
  return (
    <>
      <CarClock since={r.factory.inNowSince} limit={limit} />
      {/* a stay still going on is already shown by the live clock above */}
      {r.overstays.filter((o) => o.exitedAt || !r.factory.inNowSince).map((o, i) => (
        <span key={i} className="rounded-full bg-red-100 px-2.5 py-0.5 text-xs font-bold text-red-800">เกิน {limit} นาที · อยู่ {o.minutes} นาที{o.exitedAt ? '' : ' (ยังไม่ออก)'}</span>
      ))}
      {(r.pastPlate > 0 || r.pastOrg > 0) && (
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-red-700"><AlertTriangle className="h-3.5 w-3.5" /> เคยเกิน{r.pastPlate ? ` · รถ ${r.pastPlate}` : ''}{r.pastOrg ? ` · บริษัท ${r.pastOrg}` : ''} ครั้ง</span>
      )}
    </>
  );
}

const isOver = (r: DayRow, limit: number) => r.overstays.length > 0 || (r.factory.minutesNow ?? 0) >= limit;

/** Computer view (user, 18 ธ.ค. 2569): one line per car, click a line to open its details underneath. */
function CarTable({ rows, limit, offset }: { rows: DayRow[]; limit: number; offset: number }) {
  const [open, setOpen] = useState<number | null>(null);
  const span = (g: { firstIn: string | null; lastOut: string | null }) => !g.firstIn && !g.lastOut
    ? <span className="text-slate-400">ยังไม่เข้า</span>
    : <><b className="text-slate-800">{fmtTime(g.firstIn) || '-'}</b> – {g.lastOut ? <b className="text-slate-800">{fmtTime(g.lastOut)}</b> : 'ยังไม่ออก'}</>;
  return (
    <div className="tbl-box hidden overflow-x-auto md:block xl:overflow-visible">
      <table className="tbl tbl-tight">
        <thead className="z-10 xl:sticky xl:top-16">
          <tr>{['#', 'ทะเบียน / บัตร', 'บริษัท / คำขอ', 'คนในรถ', 'ป้อม 1 เข้า–ออก', 'ป้อม 2 เข้า–ออก', 'เวลาในโซนโรงงาน', ''].map((h, i) => <th key={i} className={h === 'คนในรถ' ? '!text-center' : undefined}>{h}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((r, i) => {
            const over = isOver(r, limit);
            const shown = open === r.id;
            return (
              <Fragment key={r.id}>
                <tr onClick={() => setOpen(shown ? null : r.id)} className={cx('cursor-pointer', over ? 'bg-red-50/70' : shown && 'bg-brand-50/50')}>
                  <td className="w-8 text-center text-xs text-slate-400">{offset + i + 1}</td>
                  <td className="whitespace-nowrap">
                    <div className="font-extrabold text-navy-800">{r.plate}</div>
                    <ZoneCardChip factoryAccess={r.factoryAccess} />
                  </td>
                  <td className="min-w-56">
                    <div className="font-semibold text-slate-800">{r.request.applicantOrg}</div>
                    <div className="text-xs text-slate-500">{r.request.requestNo} · {r.request.visitorType}</div>
                  </td>
                  <td className="text-center font-semibold">{r.riders.length}</td>
                  <td className="whitespace-nowrap text-xs text-slate-600">{span(r.entrance)}</td>
                  <td className="whitespace-nowrap text-xs text-slate-600">{r.factoryAccess ? span(r.factory) : <span className="text-slate-400">ไม่เข้า</span>}</td>
                  <td><div className="flex flex-col items-start gap-1"><CarFlags r={r} limit={limit} /></div></td>
                  <td className="w-8"><ChevronDown className={cx('h-4 w-4 text-slate-400 transition', shown && 'rotate-180')} /></td>
                </tr>
                {shown && (
                  <tr className="tbl-detail bg-slate-50/60">
                    <td colSpan={8} className="!px-6 !py-4"><CarDetails r={r} /></td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function CarRow({ r, limit }: { r: DayRow; limit: number }) {
  const [open, setOpen] = useState(false);
  const over = isOver(r, limit);
  const rq = r.request;
  return (
    <li className="rounded-3xl bg-white shadow-sm ring-1 ring-slate-200">
      <button type="button" onClick={() => setOpen((o) => !o)} className="flex w-full flex-wrap items-center gap-x-4 gap-y-2 p-4 text-left">
        <div className="flex min-w-[10rem] items-center gap-2">
          <Car className="h-6 w-6 text-slate-500" />
          <div>
            <div className="text-lg font-extrabold leading-tight text-navy-800">{r.plate}</div>
            <ZoneCardChip factoryAccess={r.factoryAccess} />
          </div>
        </div>
        <div className="min-w-[12rem] flex-1">
          <div className="font-semibold text-slate-800">{rq.applicantOrg}</div>
          <div className="text-xs text-slate-500">{rq.requestNo} · {rq.visitorType} · คนในรถ {r.riders.length} คน</div>
        </div>
        <div className="grid grid-cols-2 gap-x-4 text-xs text-slate-600">
          <span>ป้อม 1 เข้า <b className="text-slate-800">{fmtTime(r.entrance.firstIn) || '-'}</b></span>
          <span>ออก <b className="text-slate-800">{fmtTime(r.entrance.lastOut) || '-'}</b></span>
          {r.factoryAccess && <span>ป้อม 2 เข้า <b className="text-slate-800">{fmtTime(r.factory.firstIn) || '-'}</b></span>}
          {r.factoryAccess && <span>ออก <b className="text-slate-800">{fmtTime(r.factory.lastOut) || '-'}</b></span>}
        </div>
        <div className="flex flex-col items-end gap-1">
          <CarFlags r={r} limit={limit} />
        </div>
        <ChevronDown className={cx('h-5 w-5 text-slate-400 transition', open && 'rotate-180')} />
      </button>
      {open && <div className="border-t border-slate-100 p-4"><CarDetails r={r} /></div>}
    </li>
  );
}

function HistoryView() {
  const [q, setQ] = useState('');
  const [term, setTerm] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  useEffect(() => {
    const t = setTimeout(() => setTerm(q.trim()), 300);
    return () => clearTimeout(t);
  }, [q]);
  useEffect(() => setPage(1), [term, from, to]);
  const qs = new URLSearchParams({ ...(term && { q: term }), ...(from && { from }), ...(to && { to }), ...(page > 1 && { page: String(page) }) });
  const list = useApi<{ items: OverRow[]; total: number; pageSize: number }>(`/vehicles/overstays?${qs}`);
  return (
    <Card title="รถที่อยู่โซนโรงงานเกิน 60 นาที" icon={<Clock className="h-5 w-5" />}>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-72">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input className="input pl-9" placeholder="ทะเบียนรถ, บริษัท, เลขที่คำขอ" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <label className="flex items-center gap-1 text-sm text-slate-600">ตั้งแต่ <DateInput className="input w-auto" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="flex items-center gap-1 text-sm text-slate-600">ถึง <DateInput className="input w-auto" value={to} onChange={(e) => setTo(e.target.value)} /></label>
      </div>
      {!list.data ? <Spinner /> : !list.data.items.length ? <Empty>ยังไม่มีรถที่อยู่เกินเวลา</Empty> : (
        <div className="tbl-box overflow-x-auto">
          <table className="tbl">
            <thead><tr>
              {['วันที่เข้าป้อม 2', 'ทะเบียนรถ', 'บริษัท', 'คำขอ', 'อยู่ในโซนโรงงาน', 'ทำผิด (ทะเบียน / บริษัท)'].map((h) => <th key={h}>{h}</th>)}
            </tr></thead>
            <tbody>
              {list.data.items.map((o) => (
                <tr key={o.id} className={cx(o.stillIn && 'bg-red-50/60')}>
                  <td className="whitespace-nowrap px-3 py-2">{fmtDateTime(o.enteredAt)}</td>
                  <td className="whitespace-nowrap px-3 py-2 font-bold text-navy-800">{o.plate}</td>
                  <td className="px-3 py-2">{o.applicantOrg}</td>
                  <td className="whitespace-nowrap px-3 py-2">{o.requestId ? <Link href={`/requests/${o.requestId}`} className="text-brand-700 hover:underline">{o.requestNo}</Link> : o.requestNo}</td>
                  <td className="whitespace-nowrap px-3 py-2">{o.stillIn ? <><CarClock since={o.enteredAt} /> · ยังอยู่ข้างใน</> : <b className="text-red-700">{o.minutes} นาที</b>}{!o.stillIn && o.exitedAt ? ` · ออก ${fmtTime(o.exitedAt)} น.` : ''}</td>
                  <td className="whitespace-nowrap px-3 py-2">
                    <span className={cx('rounded-full px-2 py-0.5 text-xs font-bold', o.plateCount > 1 ? 'bg-red-600 text-white' : 'bg-slate-100 text-slate-700')}>รถ {o.plateCount} ครั้ง</span>{' '}
                    <span className={cx('rounded-full px-2 py-0.5 text-xs font-bold', o.orgCount > 1 ? 'bg-red-600 text-white' : 'bg-slate-100 text-slate-700')}>บริษัท {o.orgCount} ครั้ง</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {list.data && <Pager page={page} total={list.data.total} pageSize={list.data.pageSize} onChange={setPage} />}
    </Card>
  );
}
