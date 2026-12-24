'use client';

import { DateInput } from '@/components/date-input';
import {
  Award,
  CalendarDays,
  LogIn,
  UserX,
  BarChart3,
  Building2,
  CheckCircle2,
  Clock,
  DoorOpen,
  Download,
  FileText,
  MapPin,
  PieChart as PieIcon,
  Radio,
  ShieldAlert,
  Timer,
  TrendingDown,
  TrendingUp,
  UserCheck,
  Users,
  XCircle,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Alert, cx, Empty, Spinner, HeroDecor } from '@/components/ui';
import { useApi } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { withBase } from '@/lib/base-path';
import { todayIso } from '@/lib/format';

interface Month { month: string; total: number; approved: number; rejected: number }
interface Summary {
  total: number; approved: number; pending: number; rejected: number; cancelled: number;
  thisMonth: number; lastMonth: number; insideNow: number; expectedToday: number;
}
interface Row { name: string; count: number }
interface Breakdown {
  requests: number;
  visitors: number;
  avgApprovalHours: number | null;
  byStatus: { status: string; label: string; count: number }[];
  byDepartment: Row[];
  byArea: Row[];
  byRisk: { level: 'LOW' | 'MEDIUM' | 'HIGH'; count: number }[];
  topOrgs: Row[];
}

const COLORS = ['#5932ea', '#16a34a', '#f59e0b', '#7c3aed', '#0891b2', '#64748b'];
const STATUS_COLOR: Record<string, string> = {
  PENDING_SAFETY: '#f59e0b', PENDING_HR: '#f97316', PENDING_APPROVAL: '#eab308', RETURNED: '#a855f7',
  APPROVED: '#16a34a', IN_PROGRESS: '#0891b2', COMPLETED: '#1d4ed8', REJECTED: '#ef4444', CANCELLED: '#94a3b8', EXPIRED: '#64748b',
};
const RISK = {
  LOW: { label: 'ต่ำ', color: '#16a34a', bg: 'bg-green-50 ring-green-200' },
  MEDIUM: { label: 'ปานกลาง', color: '#f59e0b', bg: 'bg-amber-50 ring-amber-200' },
  HIGH: { label: 'สูง', color: '#ef4444', bg: 'bg-red-50 ring-red-200' },
};

const monthLabel = (m: string) =>
  new Intl.DateTimeFormat('th-TH', { month: 'short', year: '2-digit', timeZone: 'UTC' }).format(new Date(`${m}-01T00:00:00Z`));
const duration = (h: number | null) => (h === null ? '-' : h < 1 ? `${Math.round(h * 60)} นาที` : h < 48 ? `${h.toFixed(1)} ชม.` : `${(h / 24).toFixed(1)} วัน`);
const thaiDay = (iso?: string) =>
  new Intl.DateTimeFormat('th-TH', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Bangkok' })
    .format(iso ? new Date(`${iso}T12:00:00+07:00`) : new Date());

/** Card with a coloured icon chip in the header. */
function Panel({ title, icon: Icon, tone = 'bg-brand-50 text-brand-600', right, className, children }: {
  title: string; icon: LucideIcon; tone?: string; right?: ReactNode; className?: string; children: ReactNode;
}) {
  return (
    <section className={cx('rounded-3xl border border-slate-200/80 bg-white p-5 shadow-sm', className)}>
      <header className="mb-4 flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2.5 font-semibold text-navy-800">
          <span className={cx('flex h-9 w-9 items-center justify-center rounded-xl', tone)}><Icon className="h-5 w-5" /></span>
          {title}
        </h2>
        {right}
      </header>
      {children}
    </section>
  );
}

/** Headline number with a coloured accent. */
function Kpi({ icon: Icon, label, value, unit, sub, accent, tint }: {
  icon: LucideIcon; label: string; value: ReactNode; unit?: string; sub?: ReactNode; accent: string; tint: string;
}) {
  return (
    <div className="relative overflow-hidden rounded-3xl border border-slate-200/80 bg-white p-5 shadow-sm transition hover:shadow-md">
      <span className={cx('absolute inset-x-0 top-0 h-1.5', accent)} />
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-sm font-medium text-slate-500">{label}</div>
          <div className="mt-1 text-4xl font-extrabold leading-none text-navy-800">{value}{unit && <span className="ml-1.5 text-base font-medium text-slate-400">{unit}</span>}</div>
        </div>
        <span className={cx('flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl', tint)}><Icon className="h-6 w-6" /></span>
      </div>
      {sub && <div className="mt-3 text-xs text-slate-500">{sub}</div>}
    </div>
  );
}

/** Ranked list: gold / silver / bronze chips and proportional bars. */
function RankBars({ rows, color = '#5932ea', empty = 'ยังไม่มีข้อมูล' }: { rows: Row[]; color?: string; empty?: string }) {
  if (!rows.length) return <Empty>{empty}</Empty>;
  const max = Math.max(...rows.map((r) => r.count), 1);
  const chip = ['bg-amber-400 text-white', 'bg-slate-400 text-white', 'bg-orange-400 text-white'];
  return (
    <ul className="space-y-3.5">
      {rows.map((r, i) => (
        <li key={r.name} className="flex items-center gap-3">
          <span className={cx('flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold', chip[i] ?? 'bg-slate-100 text-slate-500')}>{i + 1}</span>
          <div className="min-w-0 flex-1">
            <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
              <span className="min-w-0 truncate text-slate-700" title={r.name}>{r.name}</span>
              <span className="shrink-0 font-bold text-navy-800">{r.count}</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-slate-100">
              <div className="h-full rounded-full" style={{ width: `${(r.count / max) * 100}%`, backgroundColor: color }} />
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}

function ChartTooltip({ active, payload, label }: { active?: boolean; payload?: { name: string; value: number; color: string }[]; label?: string }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm shadow-lg">
      <div className="mb-1 font-semibold text-navy-800">{label}</div>
      {payload.map((p) => (
        <div key={p.name} className="flex items-center gap-2 text-slate-600">
          <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: p.color }} /> {p.name}: <b className="text-slate-800">{p.value}</b>
        </div>
      ))}
    </div>
  );
}

export default function ReportsPage() {
  const { hasRole } = useAuth();
  const summary = useApi<Summary>('/dashboard/summary');
  const breakdown = useApi<Breakdown>('/dashboard/breakdown');
  const monthly = useApi<Month[]>('/dashboard/monthly');
  const byType = useApi<Row[]>('/dashboard/by-type');
  const gate = useApi<{ waiting: number; inside: number; left: number; total: number; requests: number; submitted: number }>('/dashboard/gate-today');
  // ดูย้อนหลัง: '' = today (live), else a past day at ป้อม 1 (user, 22 ธ.ค. 2569)
  const [day, setDay] = useState('');
  const today = todayIso();
  const past = !!day && day < today;
  const gateDay = useApi<{ expected: number; came: number; left: number; noShow: number; requests: number; submitted: number }>(past ? `/dashboard/gate-day?date=${day}` : null);
  const reloadGate = gate.reload;
  useEffect(() => {
    const t = setInterval(() => void reloadGate(), 30_000);
    return () => clearInterval(t);
  }, [reloadGate]);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [range, setRange] = useState<6 | 12>(6);

  const exportUrl = withBase(`/api/dashboard/export?${new URLSearchParams({ ...(from && { from }), ...(to && { to }) })}`);
  const s = summary.data;
  const b = breakdown.data;
  const g = gate.data;
  const pd = past ? gateDay.data : null;
  const types = byType.data?.filter((t) => t.count > 0) ?? [];
  const typeTotal = types.reduce((n, t) => n + t.count, 0);
  const decided = s ? s.approved + s.rejected : 0;
  const approvalRate = decided ? Math.round((s!.approved / decided) * 100) : null;
  const diff = s ? s.thisMonth - s.lastMonth : 0;
  const riskTotal = b?.byRisk.reduce((n, r) => n + r.count, 0) ?? 0;
  const gateTotal = past ? (pd ? pd.came + pd.noShow : 0) : g ? g.waiting + g.inside + g.left : 0;
  // Reports are for HR and the department heads (จป. does not use them).
  if (!hasRole('HR')) return <Alert>หน้านี้สำหรับ HR และผู้ดูแลระบบเท่านั้น</Alert>;
  const unitOnly = !hasRole('SAFETY', 'HR', 'CLERK');
  const chartData = (monthly.data ?? []).slice(-range).map((m) => ({ ...m, label: monthLabel(m.month) }));

  const gateStats = past ? [
    { label: 'เข้าพื้นที่', n: pd?.came, icon: LogIn, dot: 'bg-emerald-300', bar: '#34d399', inBar: true },
    { label: 'ไม่ได้มา', n: pd?.noShow, icon: UserX, dot: 'bg-rose-300', bar: '#fda4af', inBar: true },
    { label: 'ออกจากพื้นที่', n: pd?.left, icon: DoorOpen, dot: 'bg-sky-300', bar: '', inBar: false },
    { label: 'คาดว่าจะมา', n: pd?.expected, icon: Users, dot: 'bg-white/70', bar: '', inBar: false },
  ] : [
    { label: 'รอเข้าพื้นที่', n: g?.waiting, icon: UserCheck, dot: 'bg-emerald-300', bar: '#34d399', inBar: true },
    { label: 'อยู่ในพื้นที่', n: g?.inside, icon: Users, dot: 'bg-sky-300', bar: '#7dd3fc', inBar: true },
    { label: 'ออกจากพื้นที่วันนี้', n: g?.left, icon: DoorOpen, dot: 'bg-rose-300', bar: '#fda4af', inBar: true },
    { label: 'ทั้งหมดวันนี้', n: g?.total, icon: Users, dot: 'bg-white/70', bar: '', inBar: false },
  ];
  const barStats = gateStats.filter((k) => k.inBar);
  // คำขอของวันนั้น (user, 24 ธ.ค. 2569): ใบที่ครอบวันนั้น (ที่มาของ "คาดว่าจะมา") และใบที่ยื่นเข้ามาในวันนั้น
  const dayReq = past ? pd : g;

  return (
    <div className="space-y-5 sm:space-y-6">
      {/* ---------- hero: today at the gates ---------- */}
      <section className="relative overflow-hidden rounded-[2rem] bg-gradient-to-br from-navy-900 via-navy-800 to-brand-600 p-5 text-white shadow-xl shadow-brand-600/20 sm:p-7">
        <HeroDecor />
        <div className="relative">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h1 className="text-2xl font-extrabold sm:text-3xl">รายงาน / Dashboard</h1>
              <p className="mt-1 text-sm text-blue-100">{past ? <><b className="text-white">ดูย้อนหลัง {thaiDay(day)}</b> · ป้อม 1</> : <>{thaiDay()} · ภาพรวมการเข้าพื้นที่ของบุคคลภายนอก</>}{unitOnly && ' · เฉพาะคำขอของฝ่ายคุณ'}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex items-center gap-2 rounded-full bg-white/15 py-1 pl-3 pr-1 text-xs font-medium ring-1 ring-white/25">
                <CalendarDays className="h-3.5 w-3.5 shrink-0" /> <span className="whitespace-nowrap">ดูวันที่</span>
                <DateInput value={day || today} max={today} clearable={false} aria-label="ดูวันที่"
                  onChange={(e) => setDay(e.target.value && e.target.value < today ? e.target.value : '')}
                  className="h-7 w-36 rounded-full border-0 bg-white px-3 text-xs text-navy-800" />
              </label>
              {past ? (
                <button onClick={() => setDay('')} className="rounded-full bg-white/15 px-3 py-1 text-xs font-medium ring-1 ring-white/25 hover:bg-white/25">กลับวันนี้</button>
              ) : (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-xs font-medium ring-1 ring-white/25">
                  <Radio className="h-3.5 w-3.5 animate-pulse text-emerald-300" /> อัปเดตอัตโนมัติ
                </span>
              )}
              {hasRole('HR') && (
                <a href="#export" className="inline-flex items-center gap-2 rounded-full bg-white px-4 py-1.5 text-sm font-semibold text-brand-700 shadow hover:bg-blue-50">
                  <Download className="h-4 w-4" /> ส่งออกข้อมูล
                </a>
              )}
            </div>
          </div>

          <div className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
            {gateStats.map((k) => (
              <div key={k.label} className="rounded-2xl bg-white/10 p-4 ring-1 ring-white/15 backdrop-blur-sm">
                <div className="flex items-center gap-2 text-xs font-medium text-blue-100 sm:text-sm">
                  <k.icon className="h-4 w-4 shrink-0" /> <span className="truncate">{k.label}</span>
                </div>
                <div className="mt-2 text-4xl font-extrabold leading-none sm:text-5xl">{k.n ?? '–'}<span className="ml-1.5 text-sm font-medium text-blue-200">คน</span></div>
                {k === gateStats[3] && dayReq && <p className="mt-1.5 text-xs text-blue-100">จาก {dayReq.requests} คำขอ</p>}
              </div>
            ))}
          </div>
          {dayReq && (
            <p className="mt-3 inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-xs text-blue-100 ring-1 ring-white/15">
              <FileText className="h-3.5 w-3.5 shrink-0" /> คำขอที่ยื่นเข้ามา{past ? 'วันนั้น' : 'วันนี้'} <b className="text-sm text-white">{dayReq.submitted}</b> คำขอ
            </p>
          )}

          {/* proportion of today's people */}
          <div className="mt-5">
            <div className="flex h-3 overflow-hidden rounded-full bg-white/15">
              {gateTotal > 0 && barStats.map((k) => (
                <div key={k.label} className="h-full transition-all" style={{ width: `${((k.n ?? 0) / gateTotal) * 100}%`, backgroundColor: k.bar }} />
              ))}
            </div>
            <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs text-blue-100">
              {barStats.map((k) => (
                <span key={k.label} className="inline-flex items-center gap-1.5"><span className={cx('h-2.5 w-2.5 rounded-full', k.dot)} />{k.label} {gateTotal ? Math.round(((k.n ?? 0) / gateTotal) * 100) : 0}%</span>
              ))}
            </div>
          </div>
        </div>
      </section>

      {!s || !b ? <Spinner /> : (
        <>
          {/* ---------- request KPIs ---------- */}
          <div className="grid grid-cols-1 gap-4 min-[520px]:grid-cols-2 xl:grid-cols-4">
            <Kpi icon={FileText} label="คำขอทั้งหมด" value={s.total} unit="คำขอ" accent="bg-brand-500" tint="bg-brand-50 text-brand-600"
              sub={<span className={cx('inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium', diff >= 0 ? 'bg-green-50 text-green-700' : 'bg-red-50 text-red-600')}>
                {diff >= 0 ? <TrendingUp className="h-3.5 w-3.5" /> : <TrendingDown className="h-3.5 w-3.5" />} เดือนนี้ {s.thisMonth} ({diff >= 0 ? '+' : ''}{diff} จากเดือนก่อน)</span>} />
            <Kpi icon={CheckCircle2} label="อนุมัติแล้ว" value={s.approved} unit="คำขอ" accent="bg-green-500" tint="bg-green-50 text-green-600"
              sub={approvalRate === null ? 'ยังไม่มีคำขอที่ตัดสินแล้ว' : (
                <div>
                  <div className="mb-1 flex justify-between"><span>อัตราอนุมัติ</span><b className="text-green-700">{approvalRate}%</b></div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-green-500" style={{ width: `${approvalRate}%` }} /></div>
                </div>
              )} />
            <Kpi icon={Clock} label="อยู่ระหว่างดำเนินการ" value={s.pending} unit="คำขอ" accent="bg-amber-400" tint="bg-amber-50 text-amber-600"
              sub={`ไม่อนุมัติ ${s.rejected} · ยกเลิก/หมดอายุ ${s.cancelled}`} />
            <Kpi icon={Users} label="บุคคลภายนอกที่อนุมัติ" value={b.visitors} unit="คน" accent="bg-violet-500" tint="bg-violet-50 text-violet-600"
              sub={`อยู่ในพื้นที่ตอนนี้ ${s.insideNow} · คาดวันนี้ ${s.expectedToday}`} />
          </div>

          {/* ---------- trend + type ---------- */}
          <div className="grid gap-4 sm:gap-5 xl:grid-cols-[1fr_380px]">
            <Panel
              title="จำนวนคำขอรายเดือน"
              icon={BarChart3}
              right={
                <div className="flex gap-1 rounded-xl bg-slate-100 p-1 text-sm">
                  {([6, 12] as const).map((n) => (
                    <button key={n} onClick={() => setRange(n)} className={cx('rounded-lg px-3 py-1 font-medium transition', range === n ? 'bg-white text-brand-700 shadow-sm' : 'text-slate-500 hover:text-slate-700')}>{n} เดือน</button>
                  ))}
                </div>
              }
            >
              {!monthly.data ? <Spinner /> : (
                <>
                  <div className="mb-2 flex flex-wrap gap-4 text-xs text-slate-500">
                    {[['ทั้งหมด', '#93c5fd'], ['อนุมัติ', '#16a34a'], ['ไม่อนุมัติ', '#ef4444']].map(([l, c]) => (
                      <span key={l} className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: c }} />{l}</span>
                    ))}
                  </div>
                  <div className="h-72 sm:h-80">
                    <ResponsiveContainer>
                      <BarChart data={chartData} margin={{ left: -22, right: 4, top: 8 }} barGap={4}>
                        <defs>
                          <linearGradient id="gTotal" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#60a5fa" /><stop offset="100%" stopColor="#bfdbfe" /></linearGradient>
                          <linearGradient id="gOk" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#22c55e" /><stop offset="100%" stopColor="#15803d" /></linearGradient>
                          <linearGradient id="gNo" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#f87171" /><stop offset="100%" stopColor="#dc2626" /></linearGradient>
                        </defs>
                        <CartesianGrid strokeDasharray="4 4" vertical={false} stroke="#e2e8f0" />
                        <XAxis dataKey="label" fontSize={12} tickLine={false} axisLine={false} interval="preserveStartEnd" />
                        <YAxis allowDecimals={false} fontSize={12} tickLine={false} axisLine={false} />
                        <Tooltip cursor={{ fill: '#f1f5f9', radius: 8 }} content={<ChartTooltip />} />
                        <Bar dataKey="total" name="ทั้งหมด" fill="url(#gTotal)" radius={[8, 8, 0, 0]} maxBarSize={28} />
                        <Bar dataKey="approved" name="อนุมัติ" fill="url(#gOk)" radius={[8, 8, 0, 0]} maxBarSize={28} />
                        <Bar dataKey="rejected" name="ไม่อนุมัติ" fill="url(#gNo)" radius={[8, 8, 0, 0]} maxBarSize={28} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </>
              )}
            </Panel>

            <Panel title="ประเภทบุคคลภายนอก" icon={PieIcon} tone="bg-violet-50 text-violet-600">
              {!types.length ? <Empty>ยังไม่มีข้อมูล</Empty> : (
                <>
                  <div className="relative h-52">
                    <ResponsiveContainer>
                      <PieChart>
                        <Pie data={types} dataKey="count" nameKey="name" innerRadius={64} outerRadius={94} paddingAngle={3} cornerRadius={6} stroke="none">
                          {types.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
                        </Pie>
                        <Tooltip content={<ChartTooltip />} />
                      </PieChart>
                    </ResponsiveContainer>
                    <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                      <span className="text-4xl font-extrabold text-navy-800">{typeTotal}</span>
                      <span className="text-xs text-slate-500">คำขอ</span>
                    </div>
                  </div>
                  <ul className="mt-4 space-y-2.5">
                    {types.map((t, i) => (
                      <li key={t.name} className="text-sm">
                        <div className="mb-1 flex items-center gap-2">
                          <span className="h-3 w-3 shrink-0 rounded-sm" style={{ backgroundColor: COLORS[i % COLORS.length] }} />
                          <span className="min-w-0 flex-1 truncate text-slate-700">{t.name}</span>
                          <b className="text-navy-800">{t.count}</b>
                          <span className="w-10 text-right text-xs text-slate-500">{Math.round((t.count / typeTotal) * 100)}%</span>
                        </div>
                        <div className="h-1.5 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full" style={{ width: `${(t.count / typeTotal) * 100}%`, backgroundColor: COLORS[i % COLORS.length] }} /></div>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </Panel>
          </div>

          {/* ---------- status / risk / decision ---------- */}
          <div className="grid gap-4 sm:gap-5 lg:grid-cols-3">
            <Panel title="สถานะคำขอ" icon={FileText}>
              {!b.byStatus.length ? <Empty>ยังไม่มีข้อมูล</Empty> : (
                <>
                  <div className="flex h-4 overflow-hidden rounded-full bg-slate-100">
                    {b.byStatus.map((x) => <div key={x.status} title={`${x.label} ${x.count}`} style={{ width: `${(x.count / b.requests) * 100}%`, backgroundColor: STATUS_COLOR[x.status] ?? '#64748b' }} />)}
                  </div>
                  <ul className="mt-4 space-y-2">
                    {b.byStatus.map((x) => (
                      <li key={x.status} className="flex items-center gap-2.5 text-sm">
                        <span className="h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: STATUS_COLOR[x.status] ?? '#64748b' }} />
                        <span className="min-w-0 flex-1 truncate text-slate-700">{x.label}</span>
                        <b className="text-navy-800">{x.count}</b>
                        <span className="w-10 text-right text-xs text-slate-400">{Math.round((x.count / b.requests) * 100)}%</span>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </Panel>

            <Panel title="ระดับความเสี่ยง (ผลประเมิน จป.)" icon={ShieldAlert} tone="bg-amber-50 text-amber-600">
              {!riskTotal ? <Empty>ยังไม่มีผลการประเมิน</Empty> : (
                <div className="grid grid-cols-3 gap-2.5 text-center">
                  {b.byRisk.map((r) => (
                    <div key={r.level} className={cx('rounded-2xl p-3 ring-1', RISK[r.level].bg)}>
                      <div className="text-3xl font-extrabold" style={{ color: RISK[r.level].color }}>{r.count}</div>
                      <div className="mt-0.5 text-xs font-medium text-slate-600">เสี่ยง{RISK[r.level].label}</div>
                      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/80"><div className="h-full rounded-full" style={{ width: `${(r.count / riskTotal) * 100}%`, backgroundColor: RISK[r.level].color }} /></div>
                    </div>
                  ))}
                </div>
              )}
              <div className="mt-4 flex items-center gap-3 rounded-2xl bg-gradient-to-r from-brand-50 to-white p-3.5 ring-1 ring-brand-100">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-600 text-white"><Timer className="h-5 w-5" /></span>
                <div className="min-w-0 flex-1 text-sm text-slate-600">เวลาอนุมัติเฉลี่ย<div className="text-xs text-slate-400">ส่งคำขอ → อนุมัติ</div></div>
                <span className="text-xl font-extrabold text-brand-700">{duration(b.avgApprovalHours)}</span>
              </div>
            </Panel>

            <Panel title="ผลการตัดสิน" icon={Award} tone="bg-green-50 text-green-600">
              {!decided ? <Empty>ยังไม่มีคำขอที่ตัดสินแล้ว</Empty> : (
                <div className="flex flex-col items-center gap-4 sm:flex-row lg:flex-col xl:flex-row">
                  <div className="flex h-36 w-36 shrink-0 items-center justify-center rounded-full" style={{ background: `conic-gradient(#16a34a ${approvalRate! * 3.6}deg, #ef4444 0)` }}>
                    <div className="flex h-[6.5rem] w-[6.5rem] flex-col items-center justify-center rounded-full bg-white shadow-inner">
                      <span className="text-3xl font-extrabold text-navy-800">{approvalRate}%</span>
                      <span className="text-xs text-slate-500">อนุมัติ</span>
                    </div>
                  </div>
                  <ul className="w-full space-y-2 text-sm">
                    <li className="flex items-center gap-2 rounded-xl bg-green-50 px-3 py-2"><CheckCircle2 className="h-4 w-4 text-green-600" /><span className="flex-1">อนุมัติ</span><b>{s.approved}</b></li>
                    <li className="flex items-center gap-2 rounded-xl bg-red-50 px-3 py-2"><XCircle className="h-4 w-4 text-red-500" /><span className="flex-1">ไม่อนุมัติ</span><b>{s.rejected}</b></li>
                  </ul>
                </div>
              )}
            </Panel>
          </div>

          {/* ---------- rankings ---------- */}
          <div className="grid gap-4 sm:gap-5 lg:grid-cols-3">
            <Panel title="ฝ่ายที่ได้รับคำขอมากที่สุด" icon={Building2} tone="bg-violet-50 text-violet-600"><RankBars rows={b.byDepartment.slice(0, 5)} color="#7c3aed" /></Panel>
            <Panel title="พื้นที่ที่ขอเข้าบ่อย" icon={MapPin} tone="bg-cyan-50 text-cyan-600"><RankBars rows={b.byArea.slice(0, 5)} color="#0891b2" /></Panel>
            <Panel title="บริษัท / หน่วยงานที่ขอบ่อย" icon={Building2} tone="bg-green-50 text-green-600"><RankBars rows={b.topOrgs} color="#16a34a" /></Panel>
          </div>

          {hasRole('HR') && (
            <div id="export">
              <Panel title="ส่งออกข้อมูล (Excel)" icon={Download} tone="bg-emerald-50 text-emerald-600">
                <div className="grid gap-3 sm:flex sm:flex-wrap sm:items-end">
                  <label className="block text-sm font-medium text-slate-700">วันที่เข้าพื้นที่ ตั้งแต่<DateInput className="input mt-1.5" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
                  <label className="block text-sm font-medium text-slate-700">ถึง<DateInput className="input mt-1.5" value={to} onChange={(e) => setTo(e.target.value)} /></label>
                  <a href={exportUrl} className="inline-flex items-center justify-center gap-2 rounded-xl bg-leaf-600 px-6 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-green-800">
                    <Download className="h-4 w-4" /> ดาวน์โหลด Excel
                  </a>
                </div>
                <p className="mt-3 text-xs text-slate-500">ไฟล์ Excel (.xlsx) จัดรูปแบบพร้อมใช้งาน มีตัวกรองในหัวตาราง — เว้นวันที่ว่างไว้เพื่อดึงทั้งหมด</p>
              </Panel>
            </div>
          )}
        </>
      )}
    </div>
  );
}
