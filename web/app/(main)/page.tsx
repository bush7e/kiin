'use client';

import {
  BadgeCheck,
  BarChart3,
  Bell,
  BookOpen,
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
  type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { NewsIcon, NewsModal, type NewsItem } from '@/components/news';
import { Card, cx, Empty, Spinner, StatusBadge } from '@/components/ui';
import { useApi } from '@/lib/api';
import { isGuardOnly, useAuth } from '@/lib/auth';
import { fmtDate, fmtVisitDate } from '@/lib/format';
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
  { icon: FileText, title: 'พนักงานยื่นคำขอ', desc: 'กรอกข้อมูลบุคคลภายนอกที่จะพาเข้า' },
  { icon: ShieldCheck, title: 'จป. ประเมินความเสี่ยง', desc: 'รับข้อมูลจากพนักงาน กำหนดมาตรการ' },
  { icon: BadgeCheck, title: 'ผู้จัดการฝ่าย HR', desc: 'ตรวจสอบ อนุมัติ / ไม่อนุมัติ' },
  { icon: CheckCircle2, title: 'ผู้จัดการฝ่ายที่รับผิดชอบพื้นที่', desc: 'อนุมัติเข้าพื้นที่ (ออก QR)' },
  { icon: ScanLine, title: 'รปภ.', desc: 'ควบคุมการเข้า-ออก' },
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
  const change = s && s.lastMonth ? Math.round(((s.thisMonth - s.lastMonth) / s.lastMonth) * 100) : null;

  const quick: { href: string; label: string; icon: LucideIcon; color: string; show: boolean }[] = [
    { href: '/requests/new', label: 'ขออนุญาตเข้าพื้นที่', icon: FilePlus2, color: 'bg-blue-50 text-blue-700', show: hasRole('REQUESTER') },
    { href: '/tasks/assess', label: 'ประเมินความเสี่ยง', icon: ShieldCheck, color: 'bg-green-50 text-green-700', show: hasRole('SAFETY') },
    { href: '/tasks/hr', label: 'อนุมัติ (HR)', icon: ClipboardCheck, color: 'bg-indigo-50 text-indigo-700', show: hasRole('HR') },
    { href: '/tasks/approve', label: 'อนุมัติเข้าพื้นที่', icon: BadgeCheck, color: 'bg-amber-50 text-amber-700', show: hasRole('APPROVER') },
    { href: '/gate', label: 'ตรวจเข้า-ออก', icon: ScanLine, color: 'bg-violet-50 text-violet-700', show: hasRole('SECURITY', 'HR') },
    { href: '/requests', label: 'ติดตามสถานะ', icon: Search, color: 'bg-purple-50 text-purple-700', show: hasRole('REQUESTER', 'SAFETY', 'APPROVER', 'HR') },
    { href: '/reports', label: 'รายงาน', icon: BarChart3, color: 'bg-pink-50 text-pink-700', show: hasRole('HR', 'APPROVER') },
    { href: '/documents', label: 'แบบฟอร์มเอกสาร', icon: BookOpen, color: 'bg-sky-50 text-sky-700', show: true },
  ];

  // Up to two buttons in the banner: what this person does most.
  const heroActions = [
    { href: '/requests/new', label: 'ขออนุญาตเข้าพื้นที่', icon: FilePlus2, show: hasRole('REQUESTER') },
    { href: '/tasks/assess', label: 'ประเมินความเสี่ยง', icon: ShieldCheck, show: hasRole('SAFETY') },
    { href: '/tasks/hr', label: 'อนุมัติ (HR)', icon: ClipboardCheck, show: hasRole('HR') },
    { href: '/tasks/approve', label: 'อนุมัติเข้าพื้นที่', icon: BadgeCheck, show: hasRole('APPROVER') },
  ].filter((a) => a.show).slice(0, 2);

  const showFactory = !!s && hasRole('SECURITY', 'HR');
  const hasAside = showFactory || !!news.data?.length;

  if (guardOnly) return <Spinner />;

  return (
    <div className={cx('mx-auto grid max-w-[1400px] gap-5', hasAside && 'xl:grid-cols-[1fr_300px]')}>
      <div className="min-w-0 space-y-5">
        {/* Welcome banner */}
        <div className="relative overflow-hidden rounded-[2rem] bg-gradient-to-br from-navy-900 via-navy-800 to-brand-600 p-5 text-white shadow-xl shadow-brand-600/20 sm:p-7">
          <div className="absolute -right-16 -top-20 h-56 w-56 rounded-full bg-white/10" />
          <div className="absolute -bottom-24 left-1/3 h-48 w-48 rounded-full bg-white/5" />
          <div className="relative z-10 flex flex-wrap items-stretch justify-between gap-x-6 gap-y-4">
            <div className="flex min-w-0 items-center gap-4">
              <div className="hidden h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-white/15 text-white ring-1 ring-white/30 sm:flex">
                <Users className="h-7 w-7" />
              </div>
              <div className="min-w-0">
                <p className="text-sm text-blue-100">สวัสดี {user.fullName}</p>
                <h1 className="text-2xl font-extrabold sm:text-3xl">ยินดีต้อนรับสู่ระบบขออนุญาตเข้าพื้นที่</h1>
                <p className="mt-1 text-sm text-blue-100">ร่วมกันดูแลความปลอดภัย เพื่อการทำงานที่ยั่งยืน</p>
                {heroActions.length > 0 && (
                  <div className="mt-4 flex flex-wrap gap-2">
                    {heroActions.map((a, i) => (
                      <Link
                        key={a.href}
                        href={a.href}
                        className={cx(
                          'inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition',
                          i === 0 ? 'bg-white text-brand-700 shadow hover:bg-blue-50' : 'bg-white/15 text-white ring-1 ring-white/30 hover:bg-white/25',
                        )}
                      >
                        <a.icon className="h-4 w-4" /> {a.label}
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            </div>
            <div className="flex flex-col items-start justify-between gap-3 sm:items-end">
              <NowChip />
              <p className="hidden text-right text-lg font-semibold italic text-white/70 lg:block">“ปลอดภัย ร่วมสร้างอนาคตที่ยั่งยืน”</p>
            </div>
          </div>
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

        {/* Numbers */}
        {!s ? (
          <Spinner />
        ) : (
          <section>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Stat icon={FileText} tone="blue" label="คำขอทั้งหมด" value={s.total}
                sub={change !== null ? `${change >= 0 ? '↑' : '↓'} ${Math.abs(change)}% จากเดือนก่อน` : `เดือนนี้ ${s.thisMonth} รายการ`} />
              <Stat icon={CheckCircle2} tone="green" label="อนุมัติแล้ว" value={s.approved} sub="รวมที่กำลังเข้า-ออกและเสร็จสิ้น" />
              <Stat icon={Clock} tone="amber" label="อยู่ระหว่างดำเนินการ" value={s.pending} sub="รอ จป. / HR / หัวหน้าฝ่าย / แก้ไข" />
              <Stat icon={XCircle} tone="red" label="ไม่อนุมัติ / ยกเลิก" value={s.rejected + s.cancelled}
                sub={`ไม่อนุมัติ ${s.rejected} · ยกเลิก/หมดอายุ ${s.cancelled}`} />
            </div>
            {s.total > 0 && <StatusBar s={s} />}
          </section>
        )}

        {/* Process */}
        <Card title="ขั้นตอนการขออนุญาตเข้าพื้นที่" icon={<Flag className="h-5 w-5 text-brand-600" />}>
          <ol className="grid gap-4 sm:grid-cols-5 sm:gap-2">
            {STEPS.map((st, i) => (
              <li key={st.title} className="relative flex items-start gap-3 sm:flex-col sm:items-center sm:text-center">
                {i < STEPS.length - 1 && (
                  <span className="absolute left-[calc(50%+2.25rem)] right-[calc(-50%+2.25rem)] top-7 hidden h-0.5 rounded bg-blue-200 sm:block" />
                )}
                <span className="relative flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-brand-50 text-brand-700 ring-1 ring-blue-200">
                  <st.icon className="h-7 w-7" />
                  <span className="absolute -right-1.5 -top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-brand-600 text-xs font-bold text-white">{i + 1}</span>
                </span>
                <div className="min-w-0 sm:px-1">
                  <div className="text-sm font-semibold text-navy-800">{st.title}</div>
                  <div className="mt-0.5 text-xs text-slate-500">{st.desc}</div>
                </div>
              </li>
            ))}
          </ol>
        </Card>

        {/* Recent requests */}
        <Card
          title="รายการคำขอล่าสุด"
          icon={<FileText className="h-5 w-5 text-brand-600" />}
          actions={
            hasRole('REQUESTER', 'SAFETY', 'APPROVER', 'HR') && (
              <Link href="/requests" className="flex items-center text-sm font-medium text-brand-600 hover:underline">
                ดูทั้งหมด <ChevronRight className="h-4 w-4" />
              </Link>
            )
          }
        >
          {!recent.data ? (
            <Spinner />
          ) : !recent.data.length ? (
            <Empty>ยังไม่มีคำขอ</Empty>
          ) : (
            <ul className="-my-2 divide-y divide-slate-100">
              {recent.data.map((r) => (
                <li key={r.id}>
                  <Link
                    href={`/requests/${r.id}`}
                    className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 rounded-xl px-1 py-3 transition hover:bg-slate-50 sm:grid-cols-[9.5rem_minmax(0,1fr)_8.5rem_1.25rem] sm:px-3"
                  >
                    <div className="flex flex-col items-start gap-1">
                      <span className="font-semibold text-brand-700">{r.requestNo}</span>
                      <StatusBadge status={r.status} />
                    </div>
                    <div className="order-last col-span-2 min-w-0 sm:order-none sm:col-span-1">
                      <div className="truncate text-sm font-medium text-slate-800">{r.applicantOrg}</div>
                      <div className="truncate text-sm text-slate-500">{r.purpose}</div>
                    </div>
                    <div className="text-right text-sm sm:text-left">
                      <div className="text-slate-700">{fmtVisitDate(r)}</div>
                      <div className="truncate text-xs text-slate-500">{r.applicantName}</div>
                    </div>
                    <ChevronRight className="hidden h-5 w-5 text-slate-300 sm:block" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <aside className={cx('space-y-5', !hasAside && 'lg:hidden')}>
        {showFactory && s && (
          <Card title="วันนี้ในโรงงาน" icon={<Users className="h-5 w-5 text-brand-600" />}>
            <div className="grid grid-cols-2 gap-3 text-center xl:grid-cols-1">
              <div className="rounded-2xl bg-blue-50 p-4">
                <div className="text-4xl font-extrabold text-brand-700">{s.insideNow}</div>
                <div className="mt-0.5 text-sm text-slate-600">อยู่ในพื้นที่ตอนนี้</div>
              </div>
              <div className="rounded-2xl bg-green-50 p-4">
                <div className="text-4xl font-extrabold text-leaf-600">{s.expectedToday}</div>
                <div className="mt-0.5 text-sm text-slate-600">ได้รับอนุญาตวันนี้</div>
              </div>
            </div>
          </Card>
        )}

        {/* The side menu already shows these on a desktop screen; keep them for phones and tablets. */}
        <div className="lg:hidden">
          <Card title="เมนูลัด" icon={<ChevronRight className="h-5 w-5 text-brand-600" />}>
            <div className="grid grid-cols-3 gap-2">
              {quick.filter((q) => q.show).map((q) => (
                <Link key={q.href} href={q.href} className={cx('flex flex-col items-center gap-1.5 rounded-xl p-3 text-center text-xs font-medium transition hover:scale-[1.03]', q.color)}>
                  <q.icon className="h-6 w-6" />
                  {q.label}
                </Link>
              ))}
            </div>
          </Card>
        </div>

        {!!news.data?.length && (
          <Card
            title="ข่าวสาร / ประกาศ"
            icon={<Megaphone className="h-5 w-5 text-brand-600" />}
            actions={
              <Link href="/news" className="flex items-center text-sm font-medium text-brand-600 hover:underline">
                ดูทั้งหมด <ChevronRight className="h-4 w-4" />
              </Link>
            }
          >
            <ul className="space-y-1">
              {news.data.slice(0, 5).map((n) => (
                <li key={n.id}>
                  <button type="button" onClick={() => setOpenNews(n)} className="flex w-full gap-3 rounded-xl p-2 text-left transition hover:bg-slate-50">
                    <NewsIcon category={n.category} className="mt-0.5 h-5 w-5" />
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-slate-800">{n.title}</div>
                      <div className="text-xs text-slate-400">{fmtDate(n.publishedAt)}{n.body ? ' · กดเพื่ออ่านต่อ' : ''}</div>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          </Card>
        )}
        <NewsModal item={openNews} onClose={() => setOpenNews(null)} />
      </aside>
    </div>
  );
}

const TONE = {
  blue: { bar: 'bg-brand-600', chip: 'bg-blue-50 text-brand-700' },
  green: { bar: 'bg-leaf-600', chip: 'bg-green-50 text-leaf-600' },
  amber: { bar: 'bg-amber-500', chip: 'bg-amber-50 text-amber-600' },
  red: { bar: 'bg-red-500', chip: 'bg-red-50 text-red-600' },
  slate: { bar: 'bg-slate-400', chip: 'bg-slate-100 text-slate-600' },
};

function Stat({ icon: Icon, label, value, sub, tone }: {
  icon: LucideIcon;
  label: string;
  value: number;
  sub?: string;
  tone: keyof typeof TONE;
}) {
  return (
    <div className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-sm sm:p-5">
      <div className="flex items-start justify-between gap-2">
        <div className="text-sm font-medium text-slate-600">{label}</div>
        <span className={cx('flex h-10 w-10 shrink-0 items-center justify-center rounded-xl', TONE[tone].chip)}>
          <Icon className="h-5 w-5" />
        </span>
      </div>
      <div className="mt-1 text-4xl font-extrabold tracking-tight text-navy-800">{value}</div>
      {sub && <div className="mt-0.5 text-xs text-slate-500">{sub}</div>}
    </div>
  );
}

/** How all requests split by outcome, as one bar with a legend. */
function StatusBar({ s }: { s: Summary }) {
  const parts: { label: string; n: number; tone: keyof typeof TONE; icon: LucideIcon }[] = [
    { label: 'อนุมัติแล้ว', n: s.approved, tone: 'green', icon: CheckCircle2 },
    { label: 'อยู่ระหว่างดำเนินการ', n: s.pending, tone: 'amber', icon: Clock },
    { label: 'ไม่อนุมัติ', n: s.rejected, tone: 'red', icon: XCircle },
    { label: 'ยกเลิก / หมดอายุ', n: s.cancelled, tone: 'slate', icon: MinusCircle },
  ];
  return (
    <div className="mt-4 rounded-2xl border border-slate-200/80 bg-white px-4 py-3 shadow-sm">
      <div className="flex h-2.5 overflow-hidden rounded-full bg-slate-100" role="img" aria-label="สัดส่วนคำขอตามสถานะ">
        {parts.filter((p) => p.n > 0).map((p) => (
          <span key={p.label} className={TONE[p.tone].bar} style={{ width: `${(p.n / s.total) * 100}%` }} title={`${p.label} ${p.n}`} />
        ))}
      </div>
      <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs text-slate-600">
        {parts.map((p) => (
          <span key={p.label} className="inline-flex items-center gap-1.5">
            <span className={cx('h-2.5 w-2.5 rounded-full', TONE[p.tone].bar)} />
            {p.label} <b className="text-slate-800">{p.n}</b> <span className="text-slate-400">({((p.n / s.total) * 100).toFixed(0)}%)</span>
          </span>
        ))}
      </div>
    </div>
  );
}

/** Today's date and the time, inside the banner. */
function NowChip() {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const t = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(t);
  }, []);
  if (!now) return <div className="h-9" />;
  const opts = { timeZone: 'Asia/Bangkok' } as const;
  return (
    <div className="inline-flex items-center gap-2 rounded-full bg-white/15 px-4 py-2 text-sm font-medium text-white ring-1 ring-white/25">
      <Calendar className="h-4 w-4 text-blue-100" />
      {new Intl.DateTimeFormat('th-TH', { ...opts, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(now)}
      <span className="text-white/50">·</span>
      {new Intl.DateTimeFormat('th-TH', { ...opts, hour: '2-digit', minute: '2-digit' }).format(now)} น.
    </div>
  );
}
