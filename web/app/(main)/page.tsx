'use client';

import {
  BarChart3,
  Calendar,
  CheckCircle2,
  ChevronRight,
  ClipboardCheck,
  Clock,
  FilePlus2,
  FileText,
  Flag,
  Megaphone,
  MinusCircle,
  ScanLine,
  Search,
  ShieldCheck,
  Users,
  XCircle,
  BadgeCheck,
  Bell,
  BookOpen,
  type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { RequestTable } from '@/components/RequestTable';
import { NewsIcon, NewsModal, type NewsItem } from '@/components/news';
import { Card, cx, Spinner } from '@/components/ui';
import { useApi } from '@/lib/api';
import { isGuardOnly, useAuth } from '@/lib/auth';
import { fmtDate } from '@/lib/format';
import type { RequestSummary } from '@/lib/types';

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


// ตามขั้นตอน SD-50000-100: พนักงาน → จป. → ผู้จัดการฝ่าย HR → ผู้จัดการฝ่ายที่รับผิดชอบพื้นที่ → รปภ.
const STEPS = [
  { icon: FileText, title: 'พนักงานยื่นคำขอ', desc: 'กรอกข้อมูลบุคคลภายนอกที่จะพาเข้า', color: 'bg-blue-100 text-blue-600' },
  { icon: ShieldCheck, title: 'จป. ประเมินความเสี่ยง', desc: 'รับข้อมูลจากพนักงาน กำหนดมาตรการ', color: 'bg-cyan-100 text-cyan-600' },
  { icon: BadgeCheck, title: 'ผู้จัดการฝ่ายบริหารทรัพยากรบุคคล', desc: 'ตรวจสอบ อนุมัติ / ไม่อนุมัติ', color: 'bg-indigo-100 text-indigo-600' },
  { icon: CheckCircle2, title: 'ผู้จัดการฝ่ายที่รับผิดชอบพื้นที่', desc: 'ตรวจสอบ อนุมัติเข้าพื้นที่ (ออก QR)', color: 'bg-green-100 text-green-600' },
  { icon: ScanLine, title: 'รปภ.', desc: 'ควบคุมการเข้า-ออก', color: 'bg-emerald-100 text-emerald-600' },
];


export default function HomePage() {
  const { user, hasRole, tasks } = useAuth();
  const router = useRouter();
  const guardOnly = isGuardOnly(user.roles);
  useEffect(() => {
    if (guardOnly) router.replace('/gate');
  }, [guardOnly, router]);
  const summary = useApi<Summary>('/dashboard/summary');
  const recent = useApi<RequestSummary[]>('/dashboard/recent');
  const news = useApi<NewsItem[]>('/news');
  const [openNews, setOpenNews] = useState<NewsItem | null>(null);
  const s = summary.data;
  const pct = (n: number) => (s?.total ? `(${((n / s.total) * 100).toFixed(1)}%)` : '');
  const change = s && s.lastMonth ? Math.round(((s.thisMonth - s.lastMonth) / s.lastMonth) * 100) : null;

  const quick: { href: string; label: string; icon: LucideIcon; color: string; show: boolean }[] = [
    { href: '/requests/new', label: 'ขออนุญาตเข้าพื้นที่', icon: FilePlus2, color: 'bg-blue-50 text-blue-700', show: hasRole('REQUESTER') },
    { href: '/tasks/assess', label: 'ประเมินความเสี่ยง', icon: ShieldCheck, color: 'bg-green-50 text-green-700', show: hasRole('SAFETY') },
    { href: '/tasks/hr', label: 'อนุมัติ (HR)', icon: ClipboardCheck, color: 'bg-indigo-50 text-indigo-700', show: hasRole('HR') },
    { href: '/tasks/approve', label: 'อนุมัติเข้าพื้นที่', icon: BadgeCheck, color: 'bg-amber-50 text-amber-700', show: hasRole('APPROVER') },
    { href: '/gate', label: 'ตรวจเข้า-ออก', icon: ScanLine, color: 'bg-violet-50 text-violet-700', show: hasRole('SECURITY', 'HR') },
    { href: '/requests', label: 'ติดตามสถานะ', icon: Search, color: 'bg-purple-50 text-purple-700', show: hasRole('REQUESTER', 'SAFETY', 'APPROVER', 'HR') },
    { href: '/reports', label: 'รายงาน', icon: BarChart3, color: 'bg-pink-50 text-pink-700', show: hasRole('HR', 'SAFETY', 'APPROVER') },
    { href: '/documents', label: 'แบบฟอร์มเอกสาร', icon: BookOpen, color: 'bg-sky-50 text-sky-700', show: true },
  ];

  if (guardOnly) return <Spinner />;

  return (
    <div className="grid gap-5 xl:grid-cols-[1fr_300px]">
      <div className="min-w-0 space-y-5">
        <div className="relative overflow-hidden rounded-[2rem] bg-gradient-to-br from-navy-900 via-navy-800 to-brand-600 text-white shadow-xl shadow-brand-600/20 p-6 sm:p-7">
          <div className="absolute -right-16 -top-20 h-56 w-56 rounded-full bg-white/10" />
        <div className="absolute -bottom-24 left-1/3 h-48 w-48 rounded-full bg-white/5" />
          <div className="relative z-10 flex items-center gap-4">
            <div className="hidden h-14 w-14 items-center justify-center rounded-2xl bg-white/15 text-white ring-1 ring-white/30 sm:flex">
              <Users className="h-7 w-7" />
            </div>
            <div>
              <p className="text-sm text-blue-100">สวัสดี {user.fullName}</p>
              <h1 className="text-2xl font-extrabold sm:text-3xl">ยินดีต้อนรับสู่ระบบขออนุญาตเข้าพื้นที่</h1>
              <p className="mt-1 text-sm text-blue-100">ร่วมกันดูแลความปลอดภัย เพื่อการทำงานที่ยั่งยืน</p>
            </div>
          </div>
          <p className="absolute bottom-4 right-6 hidden text-right text-lg font-semibold italic text-white/70 lg:block">
            “ปลอดภัย ร่วมสร้างอนาคตที่ยั่งยืน”
          </p>
        </div>

        {(() => {
          const waiting = [
            { href: '/tasks/assess', label: 'คำขอรอประเมินความเสี่ยง', n: hasRole('SAFETY') ? tasks.assess : 0, icon: ShieldCheck },
            { href: '/tasks/hr', label: 'คำขอรอผู้จัดการฝ่าย HR อนุมัติ', n: hasRole('HR') ? tasks.hr : 0, icon: ClipboardCheck },
            { href: '/tasks/approve', label: 'คำขอรอคุณอนุมัติเข้าพื้นที่', n: hasRole('APPROVER') ? tasks.approve : 0, icon: BadgeCheck },
            { href: '/requests', label: 'คำขอที่ถูกส่งกลับให้แก้ไข', n: tasks.returned, icon: FilePlus2 },
          ].filter((t) => t.n > 0);
          if (!waiting.length) return null;
          const total = waiting.reduce((n, t) => n + t.n, 0);
          return (
            <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-orange-500 via-amber-500 to-yellow-400 p-1 shadow-lg shadow-orange-200">
              <div className="rounded-xl bg-white/95 p-4 sm:p-5">
                <div className="flex items-center gap-4">
                  <span className="relative flex h-14 w-14 shrink-0 items-center justify-center">
                    <span className="absolute inset-0 animate-ping rounded-full bg-orange-400/50" />
                    <span className="relative flex h-14 w-14 items-center justify-center rounded-full bg-gradient-to-br from-orange-500 to-amber-500 text-white shadow-md">
                      <Bell className="h-7 w-7 animate-[wiggle_1.6s_ease-in-out_infinite]" />
                    </span>
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="text-xl font-bold leading-tight text-orange-700 sm:text-2xl">มีงานรอคุณดำเนินการ</div>
                    <div className="text-sm text-slate-600">กรุณาตรวจสอบและดำเนินการโดยเร็ว เพื่อไม่ให้ผู้ขออนุญาตรอนาน</div>
                  </div>
                  <div className="hidden flex-col items-center rounded-2xl bg-red-500 px-5 py-2 text-white shadow-md sm:flex">
                    <span className="text-3xl font-extrabold leading-none">{total}</span>
                    <span className="text-xs">รายการ</span>
                  </div>
                </div>
                <div className="mt-4 grid gap-2.5 sm:grid-cols-2">
                  {waiting.map((t) => (
                    <Link key={t.href} href={t.href} className="group flex items-center gap-3 rounded-xl bg-gradient-to-r from-orange-50 to-amber-50 px-4 py-3 ring-1 ring-orange-200 transition hover:from-orange-100 hover:to-amber-100 hover:shadow-md">
                      <t.icon className="h-6 w-6 shrink-0 text-orange-600" />
                      <span className="min-w-0 flex-1 font-medium text-slate-800">{t.label}</span>
                      <span className="flex h-8 min-w-8 items-center justify-center rounded-full bg-red-500 px-2 text-base font-bold text-white shadow">{t.n}</span>
                      <span className="hidden items-center gap-1 rounded-lg bg-orange-500 px-3 py-1.5 text-sm font-semibold text-white transition group-hover:bg-orange-600 sm:flex">
                        ตรวจสอบ <ChevronRight className="h-4 w-4" />
                      </span>
                      <ChevronRight className="h-5 w-5 shrink-0 text-orange-500 sm:hidden" />
                    </Link>
                  ))}
                </div>
              </div>
            </div>
          );
        })()}

        {!s ? (
          <Spinner />
        ) : (
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 2xl:grid-cols-5">
            <Stat icon={FileText} label="คำขอทั้งหมด" value={s.total} color="blue"
              sub={change !== null ? `${change >= 0 ? '↑' : '↓'} ${Math.abs(change)}% จากเดือนก่อน` : `เดือนนี้ ${s.thisMonth} รายการ`} />
            <Stat icon={CheckCircle2} label="อนุมัติแล้ว" value={s.approved} color="green" sub={pct(s.approved)} />
            <Stat icon={Clock} label="อยู่ระหว่างดำเนินการ" value={s.pending} color="amber" sub={pct(s.pending)} />
            <Stat icon={XCircle} label="ไม่อนุมัติ" value={s.rejected} color="red" sub={pct(s.rejected)} />
            <Stat icon={MinusCircle} label="ยกเลิก / หมดอายุ" value={s.cancelled} color="slate" sub={pct(s.cancelled)} />
          </div>
        )}

        <Card title="ขั้นตอนการขออนุญาตเข้าพื้นที่" icon={<Flag className="h-5 w-5 text-brand-600" />}>
          <ol className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
            {STEPS.map((st, i) => (
              <li key={st.title} className="relative text-center">
                <div className={cx('mx-auto flex h-14 w-14 items-center justify-center rounded-full', st.color)}>
                  <st.icon className="h-7 w-7" />
                </div>
                <div className="mt-2 text-sm font-semibold text-navy-800">{st.title}</div>
                <div className="mt-0.5 text-xs text-slate-500">{st.desc}</div>
                {i < STEPS.length - 1 && (
                  <ChevronRight className="absolute -right-3 top-4 hidden h-5 w-5 text-brand-500 lg:block" />
                )}
              </li>
            ))}
          </ol>
        </Card>

        <Card
          title="รายการคำขอล่าสุด"
          icon={<FileText className="h-5 w-5 text-brand-600" />}
          actions={
            hasRole('REQUESTER', 'SAFETY', 'APPROVER', 'HR') && (
              <Link href="/requests" className="flex items-center text-sm text-brand-600 hover:underline">
                ดูทั้งหมด <ChevronRight className="h-4 w-4" />
              </Link>
            )
          }
        >
          {recent.data ? <RequestTable items={recent.data} /> : <Spinner />}
        </Card>
      </div>

      <aside className="space-y-5">
        <Clock2 />
        {s && hasRole('SECURITY', 'HR') && (
          <Card title="วันนี้ในโรงงาน" icon={<Users className="h-5 w-5 text-brand-600" />}>
            <div className="grid grid-cols-2 gap-3 text-center">
              <div className="rounded-lg bg-blue-50 p-3">
                <div className="text-2xl font-bold text-brand-700">{s.insideNow}</div>
                <div className="text-xs text-slate-600">อยู่ในพื้นที่ตอนนี้</div>
              </div>
              <div className="rounded-lg bg-green-50 p-3">
                <div className="text-2xl font-bold text-leaf-600">{s.expectedToday}</div>
                <div className="text-xs text-slate-600">ได้รับอนุญาตวันนี้</div>
              </div>
            </div>
          </Card>
        )}
        <Card title="เมนูลัด (Quick Menu)" icon={<ChevronRight className="h-5 w-5 text-brand-600" />}>
          <div className="grid grid-cols-3 gap-2">
            {quick.filter((q) => q.show).map((q) => (
              <Link key={q.href} href={q.href} className={cx('flex flex-col items-center gap-1.5 rounded-lg p-3 text-center text-xs font-medium transition hover:scale-[1.03]', q.color)}>
                <q.icon className="h-6 w-6" />
                {q.label}
              </Link>
            ))}
          </div>
        </Card>
        <Card
          title="แจ้งเตือน / ข่าวสาร"
          icon={<Megaphone className="h-5 w-5 text-brand-600" />}
          actions={
            <Link href="/news" className="flex items-center text-sm text-brand-600 hover:underline">
              ดูทั้งหมด <ChevronRight className="h-4 w-4" />
            </Link>
          }
        >
          {!news.data?.length && <p className="text-sm text-slate-500">ยังไม่มีข่าวสาร</p>}
          <ul className="space-y-3">
            {news.data?.slice(0, 5).map((n) => (
              <li key={n.id}>
                <button type="button" onClick={() => setOpenNews(n)} className="flex w-full gap-3 rounded-lg p-1 text-left hover:bg-slate-50">
                  <NewsIcon category={n.category} className="mt-0.5 h-5 w-5" />
                  <div>
                    <div className="text-sm text-slate-800">{n.title}</div>
                    <div className="text-xs text-slate-400">{fmtDate(n.publishedAt)}{n.body ? ' · กดเพื่ออ่านต่อ' : ''}</div>
                  </div>
                </button>
              </li>
            ))}
          </ul>
          <NewsModal item={openNews} onClose={() => setOpenNews(null)} />
        </Card>
      </aside>
    </div>
  );
}

const STAT_COLOR = {
  blue: 'bg-blue-50 ring-blue-100 [&_.icon]:bg-brand-600',
  green: 'bg-green-50 ring-green-100 [&_.icon]:bg-leaf-600',
  amber: 'bg-amber-50 ring-amber-100 [&_.icon]:bg-amber-500',
  red: 'bg-red-50 ring-red-100 [&_.icon]:bg-red-500',
  slate: 'bg-slate-50 ring-slate-200 [&_.icon]:bg-slate-500',
};

function Stat({ icon: Icon, label, value, sub, color }: {
  icon: LucideIcon;
  label: string;
  value: number;
  sub?: string;
  color: keyof typeof STAT_COLOR;
}) {
  return (
    <div className={cx('flex items-center gap-3 rounded-xl p-4 ring-1', STAT_COLOR[color])}>
      <div className="icon flex h-12 w-12 shrink-0 items-center justify-center rounded-lg text-white">
        <Icon className="h-6 w-6" />
      </div>
      <div className="min-w-0">
        <div className="truncate text-sm font-medium text-slate-600">{label}</div>
        <div className="text-2xl font-bold text-navy-800">{value}</div>
        {sub && <div className="text-xs text-slate-500">{sub}</div>}
      </div>
    </div>
  );
}

function Clock2() {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const t = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(t);
  }, []);
  if (!now) return null;
  const opts = { timeZone: 'Asia/Bangkok' } as const;
  return (
    <div className="flex items-center justify-between rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
      <div className="flex items-center gap-2 text-sm font-semibold text-navy-800">
        <Calendar className="h-5 w-5 text-brand-600" />
        {new Intl.DateTimeFormat('th-TH', { ...opts, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(now)}
      </div>
      <div className="text-sm font-semibold text-slate-600">
        {new Intl.DateTimeFormat('th-TH', { ...opts, hour: '2-digit', minute: '2-digit' }).format(now)} น.
      </div>
    </div>
  );
}
