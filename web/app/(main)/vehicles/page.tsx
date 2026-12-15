'use client';

import { AlertTriangle, Building2, Car, ChevronDown, Clock, Factory, History, Search, Timer, Truck } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState, type ReactNode } from 'react';
import { FactoryCarsPanel } from '@/components/factory-cars';
import { CarClock } from '@/components/gate-shared';
import { Alert, Card, cx, Empty, PageHeader, Spinner } from '@/components/ui';
import { ZoneCardChip } from '@/components/zone-card';
import { useApi } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fmtDate, fmtDateTime, fmtTime, fmtVisitDate } from '@/lib/format';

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

function Kpi({ icon, label, value, tone, sub }: { icon: ReactNode; label: string; value: number; tone: string; sub?: string }) {
  return (
    <div className={cx('flex items-center gap-3 rounded-3xl p-4 shadow-sm ring-1', tone)}>
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white/70">{icon}</span>
      <div className="min-w-0">
        <div className="text-xs font-medium opacity-80">{label}</div>
        <div className="text-2xl font-extrabold leading-tight">{value} <span className="text-sm font-medium">คัน</span></div>
        {sub && <div className="text-[11px] opacity-70">{sub}</div>}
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
  const [tab, setTab] = useState<'day' | 'history'>('day');
  const [date, setDate] = useState(todayBkk());
  const [zone, setZone] = useState<'all' | 'factory' | 'office' | 'over'>('all');
  const [q, setQ] = useState('');
  const day = useApi<DayData>(allowed && tab === 'day' ? `/vehicles/day?date=${date}` : null);
  useEffect(() => {
    if (tab !== 'day' || date !== todayBkk()) return;
    const t = setInterval(() => void day.reload(), 30_000);
    return () => clearInterval(t);
  }, [tab, date, day.reload]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!allowed) return <Alert>หน้านี้สำหรับธุรการ</Alert>;

  return (
    <div className="space-y-5">
      <PageHeader title="รถเข้าพื้นที่ (ธุรการ)" subtitle="รถที่เข้ามาแต่ละวัน แยกโซน · บริษัท · ข้อมูลจากแบบฟอร์ม · รถที่อยู่โซนโรงงานเกิน 60 นาที" />

      <div className="flex flex-wrap gap-2">
        {([['day', 'รถเข้าพื้นที่รายวัน', Truck], ['history', 'ประวัติเกิน 60 นาที', History]] as const).map(([k, label, Icon]) => (
          <button key={k} onClick={() => setTab(k)} className={cx('inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold ring-1 transition', tab === k ? 'bg-brand-600 text-white ring-brand-600' : 'bg-white text-slate-700 ring-slate-200 hover:bg-slate-50')}>
            <Icon className="h-4 w-4" /> {label}
          </button>
        ))}
      </div>

      {tab === 'day' ? (
        <>
          <FactoryCarsPanel hideWhenEmpty={false} refreshKey={day.data} />
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
              วันที่ <input type="date" className="input w-auto" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
            </label>
            {date !== todayBkk() && <button className="text-sm font-medium text-brand-700 hover:underline" onClick={() => setDate(todayBkk())}>กลับไปวันนี้</button>}
            <div className="relative ml-auto w-full sm:w-72">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input className="input pl-9" placeholder="ค้นหาทะเบียน, บริษัท, เลขที่คำขอ" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
          </div>
          {!day.data ? (day.error ? <Alert>{day.error}</Alert> : <Spinner />) : <DayView data={day.data} zone={zone} setZone={setZone} q={q} />}
        </>
      ) : (
        <HistoryView />
      )}
    </div>
  );
}

function DayView({ data, zone, setZone, q }: { data: DayData; zone: string; setZone: (z: 'all' | 'factory' | 'office' | 'over') => void; q: string }) {
  const s = data.summary;
  const term = q.trim().toLowerCase().replace(/\s+/g, '');
  const rows = data.rows.filter((r) =>
    (zone === 'all' || (zone === 'factory' && r.factoryAccess) || (zone === 'office' && r.factoryAccess === false) || (zone === 'over' && (r.overstays.length || (r.factory.minutesNow ?? 0) >= data.limitMin))) &&
    (!term || [r.plate, r.request.applicantOrg, r.request.requestNo].some((x) => x.toLowerCase().replace(/\s+/g, '').includes(term))),
  );
  return (
    <>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi icon={<Car className="h-6 w-6 text-brand-700" />} label={`รถทั้งหมด ${fmtDate(data.date, 'long')}`} value={s.cars} tone="bg-white text-navy-800 ring-slate-200" sub={`${s.companies} บริษัท · มาถึงแล้ว ${s.arrived} คัน`} />
        <Kpi icon={<Building2 className="h-6 w-6 text-green-700" />} label="บัตรเขียว · โซนออฟฟิศ" value={s.office} tone="bg-green-50 text-green-900 ring-green-200" />
        <Kpi icon={<Factory className="h-6 w-6 text-yellow-700" />} label="บัตรเหลือง · โซนโรงงาน" value={s.factory} tone="bg-yellow-50 text-yellow-900 ring-yellow-300" sub={`อยู่ในโซนโรงงานตอนนี้ ${s.inFactoryNow} คัน`} />
        <Kpi icon={<Timer className="h-6 w-6 text-red-700" />} label={`เกิน ${data.limitMin} นาที (วันนี้)`} value={s.overToday} tone={s.overToday || s.overNow ? 'bg-red-50 text-red-900 ring-red-200' : 'bg-white text-slate-700 ring-slate-200'} sub={s.overNow ? `กำลังเกินอยู่ ${s.overNow} คัน` : undefined} />
      </div>

      <div className="flex flex-wrap gap-2">
        {([['all', `ทั้งหมด (${s.cars})`], ['factory', `โซนโรงงาน (${s.factory})`], ['office', `โซนออฟฟิศ (${s.office})`], ['over', 'เกินเวลา']] as const).map(([k, label]) => (
          <button key={k} onClick={() => setZone(k)} className={cx('rounded-full px-3 py-1.5 text-sm font-medium ring-1', zone === k ? 'bg-navy-800 text-white ring-navy-800' : 'bg-white text-slate-700 ring-slate-200 hover:bg-slate-50')}>{label}</button>
        ))}
      </div>

      {!rows.length ? <Empty>ไม่มีรถในวันที่เลือก</Empty> : (
        <ul className="space-y-3">
          {rows.map((r) => <CarRow key={r.id} r={r} limit={data.limitMin} />)}
        </ul>
      )}
    </>
  );
}

function CarRow({ r, limit }: { r: DayRow; limit: number }) {
  const [open, setOpen] = useState(false);
  const over = r.overstays.length > 0 || (r.factory.minutesNow ?? 0) >= limit;
  const rq = r.request;
  return (
    <li className={cx('rounded-3xl bg-white shadow-sm ring-1', over ? 'ring-2 ring-red-300' : 'ring-slate-200')}>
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
          <CarClock since={r.factory.inNowSince} limit={limit} />
          {/* a stay still going on is already shown by the live clock above */}
          {r.overstays.filter((o) => o.exitedAt || !r.factory.inNowSince).map((o, i) => (
            <span key={i} className="rounded-full bg-red-100 px-2.5 py-0.5 text-xs font-bold text-red-800">เกิน {limit} นาที · อยู่ {o.minutes} นาที{o.exitedAt ? '' : ' (ยังไม่ออก)'}</span>
          ))}
          {(r.pastPlate > 0 || r.pastOrg > 0) && (
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-red-700"><AlertTriangle className="h-3.5 w-3.5" /> เคยเกิน{r.pastPlate ? ` · รถ ${r.pastPlate}` : ''}{r.pastOrg ? ` · บริษัท ${r.pastOrg}` : ''} ครั้ง</span>
          )}
        </div>
        <ChevronDown className={cx('h-5 w-5 text-slate-400 transition', open && 'rotate-180')} />
      </button>
      {open && (
        <div className="grid gap-4 border-t border-slate-100 p-4 text-sm md:grid-cols-2">
          <dl className="space-y-1.5">
            {([
              ['คำขอ', <Link key="l" href={`/requests/${rq.id}`} className="font-semibold text-brand-700 hover:underline">{rq.requestNo}</Link>],
              ['วัน-เวลาที่ขอ', `${fmtVisitDate(rq)} · ${rq.timeFrom}–${rq.timeTo} น.`],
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
      )}
    </li>
  );
}

function HistoryView() {
  const [q, setQ] = useState('');
  const [term, setTerm] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setTerm(q.trim()), 300);
    return () => clearTimeout(t);
  }, [q]);
  const qs = new URLSearchParams({ ...(term && { q: term }), ...(from && { from }), ...(to && { to }) });
  const list = useApi<OverRow[]>(`/vehicles/overstays?${qs}`);
  return (
    <Card title="รถที่อยู่โซนโรงงานเกิน 60 นาที" icon={<Clock className="h-5 w-5" />}>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-72">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input className="input pl-9" placeholder="ทะเบียนรถ, บริษัท, เลขที่คำขอ" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <label className="flex items-center gap-1 text-sm text-slate-600">ตั้งแต่ <input type="date" className="input w-auto" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="flex items-center gap-1 text-sm text-slate-600">ถึง <input type="date" className="input w-auto" value={to} onChange={(e) => setTo(e.target.value)} /></label>
      </div>
      {!list.data ? <Spinner /> : !list.data.length ? <Empty>ยังไม่มีรถที่อยู่เกินเวลา</Empty> : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="bg-slate-50 text-left text-slate-600">
              {['วันที่เข้าป้อม 2', 'ทะเบียนรถ', 'บริษัท', 'คำขอ', 'อยู่ในโซนโรงงาน', 'ทำผิด (ทะเบียน / บริษัท)'].map((h) => <th key={h} className="whitespace-nowrap px-3 py-2 font-medium">{h}</th>)}
            </tr></thead>
            <tbody className="divide-y divide-slate-100">
              {list.data.map((o) => (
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
    </Card>
  );
}
