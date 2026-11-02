'use client';

import { Building2, CheckCircle2, Clock, DoorOpen, Download, FileText, MapPin, PieChart as PieIcon, ShieldAlert, TrendingDown, TrendingUp, UserCheck, Users, XCircle, BarChart3, type LucideIcon } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Card, cx, Empty, PageHeader, Spinner } from '@/components/ui';
import { useApi } from '@/lib/api';
import { useAuth } from '@/lib/auth';

interface Month {
  month: string;
  total: number;
  approved: number;
  rejected: number;
}

interface Summary {
  total: number;
  approved: number;
  pending: number;
  rejected: number;
  cancelled: number;
  thisMonth: number;
  lastMonth: number;
  insideNow: number;
  expectedToday: number;
}

interface Row {
  name: string;
  count: number;
}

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

const COLORS = ['#1d4ed8', '#16a34a', '#f59e0b', '#7c3aed', '#0891b2', '#64748b'];
const STATUS_COLOR: Record<string, string> = {
  PENDING_SAFETY: '#f59e0b',
  PENDING_HR: '#f97316',
  PENDING_APPROVAL: '#eab308',
  RETURNED: '#a855f7',
  APPROVED: '#16a34a',
  IN_PROGRESS: '#0891b2',
  COMPLETED: '#1d4ed8',
  REJECTED: '#ef4444',
  CANCELLED: '#94a3b8',
  EXPIRED: '#64748b',
};
const RISK = {
  LOW: { label: 'ต่ำ', color: '#16a34a' },
  MEDIUM: { label: 'ปานกลาง', color: '#f59e0b' },
  HIGH: { label: 'สูง', color: '#ef4444' },
};

const monthLabel = (m: string) =>
  new Intl.DateTimeFormat('th-TH', { month: 'short', year: '2-digit', timeZone: 'UTC' }).format(new Date(`${m}-01T00:00:00Z`));

const duration = (h: number | null) => (h === null ? '-' : h < 1 ? `${Math.round(h * 60)} นาที` : h < 48 ? `${h.toFixed(1)} ชม.` : `${(h / 24).toFixed(1)} วัน`);

function Kpi({ icon: Icon, label, value, sub, tone }: { icon: LucideIcon; label: string; value: ReactNode; sub?: ReactNode; tone: string }) {
  return (
    <div className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <span className={cx('flex h-12 w-12 shrink-0 items-center justify-center rounded-xl text-white shadow-sm', tone)}>
        <Icon className="h-6 w-6" />
      </span>
      <div className="min-w-0">
        <div className="truncate text-xs font-medium text-slate-500">{label}</div>
        <div className="text-2xl font-bold leading-tight text-navy-800">{value}</div>
        {sub && <div className="truncate text-xs text-slate-500">{sub}</div>}
      </div>
    </div>
  );
}

/** Ranked list with proportional bars; no chart library needed. */
function RankBars({ rows, color = '#1d4ed8', empty = 'ยังไม่มีข้อมูล' }: { rows: Row[]; color?: string; empty?: string }) {
  if (!rows.length) return <Empty>{empty}</Empty>;
  const max = Math.max(...rows.map((r) => r.count), 1);
  return (
    <ul className="space-y-3">
      {rows.map((r) => (
        <li key={r.name}>
          <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
            <span className="min-w-0 truncate text-slate-700" title={r.name}>{r.name}</span>
            <span className="shrink-0 font-semibold text-navy-800">{r.count}</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-slate-100">
            <div className="h-full rounded-full" style={{ width: `${(r.count / max) * 100}%`, backgroundColor: color }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

export default function ReportsPage() {
  const { hasRole } = useAuth();
  const summary = useApi<Summary>('/dashboard/summary');
  const breakdown = useApi<Breakdown>('/dashboard/breakdown');
  const monthly = useApi<Month[]>('/dashboard/monthly');
  const byType = useApi<Row[]>('/dashboard/by-type');
  const gate = useApi<{ waiting: number; inside: number; left: number; total: number }>('/dashboard/gate-today');
  const reloadGate = gate.reload;
  useEffect(() => {
    const t = setInterval(() => void reloadGate(), 30_000);
    return () => clearInterval(t);
  }, [reloadGate]);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');

  const exportUrl = `/api/dashboard/export?${new URLSearchParams({ ...(from && { from }), ...(to && { to }) })}`;
  const s = summary.data;
  const b = breakdown.data;
  const types = byType.data?.filter((t) => t.count > 0) ?? [];
  const typeTotal = types.reduce((n, t) => n + t.count, 0);
  const decided = s ? s.approved + s.rejected : 0;
  const approvalRate = decided ? Math.round((s!.approved / decided) * 100) : null;
  const diff = s ? s.thisMonth - s.lastMonth : 0;
  const riskTotal = b?.byRisk.reduce((n, r) => n + r.count, 0) ?? 0;

  return (
    <>
      <PageHeader
        title="รายงาน / Dashboard"
        subtitle="ภาพรวมและแนวโน้มคำขอเข้าพื้นที่"
        actions={hasRole('HR') && (
          <a href="#export" className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 sm:py-2">
            <Download className="h-4 w-4" /> ส่งออกข้อมูล
          </a>
        )}
      />

      {!s || !b ? <Spinner /> : (
        <div className="space-y-4 sm:space-y-5">
          {gate.data && (
            <div>
              <h2 className="mb-2 text-sm font-semibold text-slate-600">บุคคลภายนอกในโรงงานวันนี้ <span className="font-normal text-slate-400">(อัปเดตอัตโนมัติ)</span></h2>
              <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
                {[
                  { label: 'รอเข้าพื้นที่', n: gate.data.waiting, icon: UserCheck, tone: 'bg-green-50 ring-green-200', color: 'text-green-600' },
                  { label: 'อยู่ในพื้นที่', n: gate.data.inside, icon: Users, tone: 'bg-blue-50 ring-blue-200', color: 'text-blue-600' },
                  { label: 'ออกจากพื้นที่วันนี้', n: gate.data.left, icon: DoorOpen, tone: 'bg-red-50 ring-red-200', color: 'text-red-500' },
                  { label: 'ทั้งหมดวันนี้', n: gate.data.total, icon: Users, tone: 'bg-slate-50 ring-slate-200', color: 'text-slate-600' },
                ].map((k) => (
                  <div key={k.label} className={cx('flex items-center gap-3 rounded-2xl p-4 shadow-sm ring-1', k.tone)}>
                    <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-white/80 shadow-sm"><k.icon className={cx('h-6 w-6', k.color)} /></span>
                    <div className="min-w-0">
                      <div className="truncate text-xs font-medium text-slate-600">{k.label}</div>
                      <div className="text-3xl font-extrabold leading-tight text-navy-800">{k.n} <span className="text-sm font-medium text-slate-500">คน</span></div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 min-[480px]:grid-cols-2 xl:grid-cols-4">
            <Kpi icon={FileText} tone="bg-brand-600" label="คำขอทั้งหมด" value={s.total}
              sub={<span className="inline-flex items-center gap-1">{diff >= 0 ? <TrendingUp className="h-3.5 w-3.5 text-green-600" /> : <TrendingDown className="h-3.5 w-3.5 text-red-500" />}เดือนนี้ {s.thisMonth} ({diff >= 0 ? '+' : ''}{diff} จากเดือนก่อน)</span>} />
            <Kpi icon={CheckCircle2} tone="bg-leaf-600" label="อนุมัติแล้ว" value={s.approved} sub={approvalRate === null ? 'ยังไม่มีคำขอที่ตัดสินแล้ว' : `อัตราอนุมัติ ${approvalRate}%`} />
            <Kpi icon={Clock} tone="bg-amber-500" label="อยู่ระหว่างดำเนินการ" value={s.pending} sub={`ไม่อนุมัติ ${s.rejected} · ยกเลิก/หมดอายุ ${s.cancelled}`} />
            <Kpi icon={Users} tone="bg-violet-600" label="บุคคลภายนอกที่อนุมัติ" value={b.visitors} sub={`อยู่ในพื้นที่ตอนนี้ ${s.insideNow} · คาดวันนี้ ${s.expectedToday}`} />
          </div>

          <div className="grid gap-4 sm:gap-5 xl:grid-cols-[1fr_380px]">
            <Card title="จำนวนคำขอรายเดือน (12 เดือนล่าสุด)" icon={<BarChart3 className="h-5 w-5 text-brand-600" />}>
              {!monthly.data ? <Spinner /> : (
                <div className="h-72 sm:h-80">
                  <ResponsiveContainer>
                    <BarChart data={monthly.data.map((m) => ({ ...m, label: monthLabel(m.month) }))} margin={{ left: -20, right: 4 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                      <XAxis dataKey="label" fontSize={11} interval="preserveStartEnd" tickLine={false} />
                      <YAxis allowDecimals={false} fontSize={11} tickLine={false} axisLine={false} />
                      <Tooltip cursor={{ fill: '#f1f5f9' }} />
                      <Legend wrapperStyle={{ fontSize: 12 }} />
                      <Bar dataKey="total" name="ทั้งหมด" fill="#93c5fd" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="approved" name="อนุมัติ" fill="#16a34a" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="rejected" name="ไม่อนุมัติ" fill="#ef4444" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Card>

            <Card title="ประเภทบุคคลภายนอก" icon={<PieIcon className="h-5 w-5 text-brand-600" />}>
              {!types.length ? <Empty>ยังไม่มีข้อมูล</Empty> : (
                <>
                  <div className="relative h-52">
                    <ResponsiveContainer>
                      <PieChart>
                        <Pie data={types} dataKey="count" nameKey="name" innerRadius={62} outerRadius={92} paddingAngle={2} stroke="none">
                          {types.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
                        </Pie>
                        <Tooltip />
                      </PieChart>
                    </ResponsiveContainer>
                    <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                      <span className="text-3xl font-bold text-navy-800">{typeTotal}</span>
                      <span className="text-xs text-slate-500">คำขอ</span>
                    </div>
                  </div>
                  <ul className="mt-3 space-y-1.5 text-sm">
                    {types.map((t, i) => (
                      <li key={t.name} className="flex items-center gap-2">
                        <span className="h-3 w-3 shrink-0 rounded-sm" style={{ backgroundColor: COLORS[i % COLORS.length] }} />
                        <span className="min-w-0 flex-1 truncate text-slate-700">{t.name}</span>
                        <span className="font-semibold text-navy-800">{t.count}</span>
                        <span className="w-10 text-right text-xs text-slate-500">{Math.round((t.count / typeTotal) * 100)}%</span>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </Card>
          </div>

          <div className="grid gap-4 sm:gap-5 md:grid-cols-2 xl:grid-cols-3">
            <Card title="สถานะคำขอ" icon={<FileText className="h-5 w-5 text-brand-600" />}>
              {!b.byStatus.length ? <Empty>ยังไม่มีข้อมูล</Empty> : (
                <ul className="space-y-3">
                  {b.byStatus.map((x) => (
                    <li key={x.status}>
                      <div className="mb-1 flex justify-between text-sm">
                        <span className="text-slate-700">{x.label}</span>
                        <span className="font-semibold text-navy-800">{x.count}</span>
                      </div>
                      <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                        <div className="h-full rounded-full" style={{ width: `${(x.count / b.requests) * 100}%`, backgroundColor: STATUS_COLOR[x.status] ?? '#64748b' }} />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card title="ระดับความเสี่ยง (ผลประเมิน จป.)" icon={<ShieldAlert className="h-5 w-5 text-brand-600" />}>
              {!riskTotal ? <Empty>ยังไม่มีผลการประเมิน</Empty> : (
                <>
                  <div className="flex h-4 overflow-hidden rounded-full bg-slate-100">
                    {b.byRisk.map((r) => <div key={r.level} style={{ width: `${(r.count / riskTotal) * 100}%`, backgroundColor: RISK[r.level].color }} />)}
                  </div>
                  <div className="mt-4 grid grid-cols-3 gap-2 text-center">
                    {b.byRisk.map((r) => (
                      <div key={r.level} className="rounded-xl border border-slate-100 bg-slate-50 p-3">
                        <div className="text-2xl font-bold" style={{ color: RISK[r.level].color }}>{r.count}</div>
                        <div className="text-xs text-slate-500">เสี่ยง{RISK[r.level].label}</div>
                      </div>
                    ))}
                  </div>
                </>
              )}
              <div className="mt-4 flex items-center justify-between rounded-xl bg-brand-50 px-4 py-3 text-sm">
                <span className="text-slate-600">เวลาอนุมัติเฉลี่ย (ส่งคำขอ → อนุมัติ)</span>
                <span className="font-bold text-brand-700">{duration(b.avgApprovalHours)}</span>
              </div>
            </Card>

            <Card title="ฝ่ายที่ได้รับคำขอมากที่สุด" icon={<Building2 className="h-5 w-5 text-brand-600" />} className="md:col-span-2 xl:col-span-1">
              <RankBars rows={b.byDepartment.slice(0, 6)} color="#7c3aed" />
            </Card>

            <Card title="พื้นที่ที่ขอเข้าบ่อย" icon={<MapPin className="h-5 w-5 text-brand-600" />}>
              <RankBars rows={b.byArea} color="#0891b2" />
            </Card>

            <Card title="บริษัท / หน่วยงานที่ขอบ่อย" icon={<Building2 className="h-5 w-5 text-brand-600" />}>
              <RankBars rows={b.topOrgs} color="#16a34a" />
            </Card>

            <Card title="ผลการตัดสิน" icon={<XCircle className="h-5 w-5 text-brand-600" />}>
              {!decided ? <Empty>ยังไม่มีคำขอที่ตัดสินแล้ว</Empty> : (
                <div className="flex items-center gap-4">
                  <div
                    className="flex h-28 w-28 shrink-0 items-center justify-center rounded-full"
                    style={{ background: `conic-gradient(#16a34a ${approvalRate! * 3.6}deg, #ef4444 0)` }}
                  >
                    <div className="flex h-20 w-20 flex-col items-center justify-center rounded-full bg-white">
                      <span className="text-xl font-bold text-navy-800">{approvalRate}%</span>
                      <span className="text-[10px] text-slate-500">อนุมัติ</span>
                    </div>
                  </div>
                  <ul className="space-y-1.5 text-sm">
                    <li className="flex items-center gap-2"><span className="h-3 w-3 rounded-sm bg-leaf-600" />อนุมัติ <b>{s.approved}</b></li>
                    <li className="flex items-center gap-2"><span className="h-3 w-3 rounded-sm bg-red-500" />ไม่อนุมัติ <b>{s.rejected}</b></li>
                  </ul>
                </div>
              )}
            </Card>
          </div>

          {hasRole('HR') && (
            <div id="export">
              <Card title="ส่งออกข้อมูล (Excel)" icon={<Download className="h-5 w-5 text-brand-600" />}>
                <div className="grid gap-3 sm:flex sm:flex-wrap sm:items-end">
                  <label className="block text-sm font-medium text-slate-700">วันที่เข้าพื้นที่ ตั้งแต่<input type="date" className="input mt-1.5" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
                  <label className="block text-sm font-medium text-slate-700">ถึง<input type="date" className="input mt-1.5" value={to} onChange={(e) => setTo(e.target.value)} /></label>
                  <a href={exportUrl} className="inline-flex items-center justify-center gap-2 rounded-lg bg-leaf-600 px-5 py-2.5 text-sm font-medium text-white shadow-sm hover:bg-green-800">
                    <Download className="h-4 w-4" /> ดาวน์โหลด
                  </a>
                </div>
                <p className="mt-3 text-xs text-slate-500">ไฟล์ Excel (.xlsx) จัดรูปแบบพร้อมใช้งาน มีตัวกรองในหัวตาราง — เว้นวันที่ว่างไว้เพื่อดึงทั้งหมด</p>
              </Card>
            </div>
          )}
        </div>
      )}
    </>
  );
}
