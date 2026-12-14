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
  ScanLine,
  Search,
  ShieldAlert,
  ShieldCheck,
  UserSearch,
  Users,
  XCircle,
  type LucideIcon, Truck } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { NEWS_LABEL, NewsModal, type NewsItem } from '@/components/news';
import { Card, cx, Empty, Spinner, StatusBadge } from '@/components/ui';
import { useApi } from '@/lib/api';
import { isGuardOnly, useAuth } from '@/lib/auth';
import { fmtDate, fmtVisitDate } from '@/lib/format';
import type { Paged, RequestSummary, RoleCode } from '@/lib/types';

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

// ลำดับที่ลูกค้าเลือก (7 ธ.ค. 2569): พนักงาน → ผู้จัดการฝ่ายที่รับผิดชอบพื้นที่ → ผู้จัดการฝ่าย HR → จป. (ออก QR) → รปภ.
const STEPS: { icon: LucideIcon; title: string; desc: string; role: RoleCode }[] = [
  { icon: FileText, title: 'พนักงานยื่นคำขอ', desc: 'กรอกข้อมูลบุคคลภายนอกที่จะพาเข้า', role: 'REQUESTER' },
  { icon: CheckCircle2, title: 'ผู้จัดการฝ่ายที่รับผิดชอบพื้นที่', desc: 'ตรวจสอบ อนุมัติ / ไม่อนุมัติ', role: 'APPROVER' },
  { icon: BadgeCheck, title: 'ผู้จัดการฝ่าย HR', desc: 'ตรวจสอบ อนุมัติ / ไม่อนุมัติ', role: 'HR' },
  { icon: ShieldCheck, title: 'จป. ประเมินความเสี่ยง', desc: 'กำหนดมาตรการ อนุญาตเข้าพื้นที่ (ออก QR)', role: 'SAFETY' },
  { icon: ScanLine, title: 'รปภ.', desc: 'ควบคุมการเข้า-ออก', role: 'SECURITY' },
];

const DAY = 86_400_000;

export default function HomePage() {
  const { user, hasRole, tasks } = useAuth();
  const router = useRouter();
  const guardOnly = isGuardOnly(user.roles);
  useEffect(() => {
    if (guardOnly) router.replace('/gate');
  }, [guardOnly, router]);
  const summary = useApi<Summary>('/dashboard/summary');
  const flow = useApi<{ safetyStep: boolean }>('/master/workflow');
  // The จป. step can be switched off in ตั้งค่าระบบ; then HR approval issues the QR.
  const steps = flow.data?.safetyStep === false
    ? STEPS.filter((st) => st.role !== 'SAFETY').map((st) => (st.role === 'HR' ? { ...st, desc: 'อนุมัติเข้าพื้นที่ (ออก QR)' } : st))
    : STEPS;
  const recent = useApi<RequestSummary[]>('/dashboard/recent');
  const news = useApi<NewsItem[]>('/news');
  const [openNews, setOpenNews] = useState<NewsItem | null>(null);
  const s = summary.data;

  const quick: { href: string; label: string; icon: LucideIcon; color: string; show: boolean }[] = [
    { href: '/requests/new', label: 'ขออนุญาตเข้าพื้นที่', icon: FilePlus2, color: 'bg-blue-50 text-blue-700', show: hasRole('REQUESTER') },
    { href: '/tasks/assess', label: 'ประเมินความเสี่ยง', icon: ShieldCheck, color: 'bg-green-50 text-green-700', show: hasRole('SAFETY') },
    { href: '/tasks/hr', label: 'อนุมัติ (HR)', icon: ClipboardCheck, color: 'bg-indigo-50 text-indigo-700', show: hasRole('HR') },
    { href: '/tasks/approve', label: 'อนุมัติ (ผู้จัดการฝ่าย)', icon: BadgeCheck, color: 'bg-amber-50 text-amber-700', show: hasRole('APPROVER') },
    { href: '/gate', label: 'ตรวจเข้า-ออก', icon: ScanLine, color: 'bg-violet-50 text-violet-700', show: hasRole('SECURITY', 'HR') },
    { href: '/vehicles', label: 'รถเข้าพื้นที่วันนี้', icon: Truck, color: 'bg-teal-50 text-teal-700', show: hasRole('CLERK') },
    { href: '/requests', label: 'ติดตามสถานะ', icon: Search, color: 'bg-purple-50 text-purple-700', show: hasRole('REQUESTER', 'SAFETY', 'APPROVER', 'HR') },
    { href: '/reports', label: 'รายงาน', icon: BarChart3, color: 'bg-pink-50 text-pink-700', show: hasRole('HR', 'APPROVER') },
    { href: '/documents', label: 'แบบฟอร์มเอกสาร', icon: BookOpen, color: 'bg-sky-50 text-sky-700', show: true },
  ];

  // Two buttons in the banner: review work first (HR and managers also hold REQUESTER), then a new request, then a useful link.
  const heroActions = [
    { href: '/tasks/assess', label: 'ประเมินความเสี่ยง', icon: ShieldCheck, show: hasRole('SAFETY') },
    { href: '/tasks/hr', label: 'อนุมัติ (HR)', icon: ClipboardCheck, show: hasRole('HR') },
    { href: '/tasks/approve', label: 'อนุมัติ (ผู้จัดการฝ่าย)', icon: BadgeCheck, show: hasRole('APPROVER') },
    { href: '/requests/new', label: 'ขออนุญาตเข้าพื้นที่', icon: FilePlus2, show: hasRole('REQUESTER') },
    { href: '/people', label: 'ค้นหาบุคคล', icon: UserSearch, show: hasRole('SAFETY', 'HR') },
    { href: '/requests', label: 'ติดตามสถานะคำขอ', icon: Search, show: true },
  ].filter((a) => a.show).slice(0, 2);

  // What is waiting on this person; the first kind also lists its requests.
  const waiting = [
    { key: 'assess', href: '/tasks/assess', label: 'คำขอรอประเมินความเสี่ยง', n: hasRole('SAFETY') ? tasks.assess : 0, icon: ShieldCheck, query: 'scope=all&status=PENDING_SAFETY' },
    { key: 'hr', href: '/tasks/hr', label: 'คำขอรอผู้จัดการฝ่าย HR อนุมัติ', n: hasRole('HR') ? tasks.hr : 0, icon: ClipboardCheck, query: 'scope=all&status=PENDING_HR' },
    { key: 'approve', href: '/tasks/approve', label: 'คำขอรอคุณอนุมัติ', n: hasRole('APPROVER') ? tasks.approve : 0, icon: BadgeCheck, query: 'scope=all&status=PENDING_APPROVAL&approver=me' },
    { key: 'returned', href: '/requests', label: 'คำขอที่ถูกส่งกลับให้แก้ไข', n: tasks.returned, icon: FilePlus2, query: 'status=RETURNED' },
  ].filter((t) => t.n > 0);

  // The steps this person takes part in (ADMIN is left out: it would light up every step).
  const mySteps = STEPS.filter((st) => user.roles.includes(st.role)).map((st) => st.role);
  const showToday = hasRole('SAFETY', 'HR', 'APPROVER', 'SECURITY');
  // Same rule as the API (dashboard summary): reviewers see every request, everyone else only their own.
  const ownOnly = !hasRole('SAFETY', 'APPROVER', 'HR');

  if (guardOnly) return <Spinner />;

  return (
    <div className="mx-auto max-w-[1400px] space-y-5 sm:space-y-6">
      {/* 1. Banner: greeting + buttons on the left, the latest news on the right */}
      <section className="relative overflow-hidden rounded-[2rem] bg-gradient-to-br from-navy-900 via-navy-800 to-brand-600 p-5 text-white shadow-xl shadow-brand-600/20 sm:p-7 lg:p-8">
        <div className="pointer-events-none absolute -right-24 -top-36 h-[22rem] w-[22rem] rounded-full bg-[radial-gradient(circle,rgba(255,255,255,.16),transparent_70%)]" />
        <div className="pointer-events-none absolute -bottom-44 left-[38%] h-72 w-72 rounded-full bg-[radial-gradient(circle,rgba(125,211,252,.18),transparent_70%)]" />
        <div className="relative grid items-center gap-6 xl:grid-cols-[minmax(0,1fr)_auto]">
          <div className="min-w-0">
            <div className="flex items-center gap-4">
              <span className="hidden h-[3.75rem] w-[3.75rem] shrink-0 items-center justify-center rounded-2xl bg-white/15 ring-1 ring-white/30 sm:flex">
                <Users className="h-8 w-8" />
              </span>
              <div className="min-w-0">
                <p className="text-sm text-blue-100">สวัสดี {user.fullName}</p>
                <h1 className="text-2xl font-extrabold leading-tight sm:text-3xl">ยินดีต้อนรับสู่ระบบขออนุญาตเข้าพื้นที่</h1>
                <p className="mt-1 text-sm text-blue-100">ร่วมกันดูแลความปลอดภัย เพื่อการทำงานที่ยั่งยืน</p>
              </div>
            </div>
            <div className="mt-5 flex flex-wrap gap-2.5">
              {heroActions.map((a, i) => (
                <Link
                  key={a.href}
                  href={a.href}
                  className={cx(
                    'inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition',
                    i === 0 ? 'bg-white text-brand-700 shadow hover:bg-blue-50' : 'bg-white/15 text-white ring-1 ring-white/30 hover:bg-white/25',
                  )}
                >
                  <a.icon className="h-4 w-4" /> {a.label}
                </Link>
              ))}
            </div>
            {showToday && s && (
              <div className="mt-4 flex flex-wrap gap-x-6 gap-y-1 text-sm text-blue-100">
                <span className="inline-flex items-center gap-2">
                  <span className="h-2 w-2 rounded-full bg-green-400 ring-[3px] ring-green-400/25" /> อยู่ในพื้นที่ตอนนี้ <b className="text-lg text-white">{s.insideNow}</b> คน
                </span>
                <span>ได้รับอนุญาตวันนี้ <b className="text-lg text-white">{s.expectedToday}</b> คน</span>
              </div>
            )}
          </div>

          <div className="flex min-w-0 flex-col gap-3 xl:w-[26rem] xl:items-end">
            <NowChip />
            {news.data?.length ? (
              <NewsSlides items={news.data.slice(0, 5)} onOpen={setOpenNews} />
            ) : (
              <p className="hidden text-right text-lg font-semibold italic text-white/70 xl:block">“ปลอดภัย ร่วมสร้างอนาคตที่ยั่งยืน”</p>
            )}
          </div>
        </div>
      </section>
      <NewsModal item={openNews} onClose={() => setOpenNews(null)} />

      {/* People held at a gate after a failed exit check — urgent, so above everything else for HR */}
      {hasRole('HR') && tasks.gateIssues > 0 && (
        <Link href="/gate-issues" className="flex flex-wrap items-center gap-3 rounded-2xl bg-red-600 px-5 py-4 text-white shadow-lg shadow-red-600/20 hover:bg-red-700">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/20"><ShieldAlert className="h-6 w-6" /></span>
          <span className="min-w-0 flex-1">
            <span className="block text-lg font-bold">รปภ. ตรวจขาออกพบปัญหา — ยังไม่ให้ออก {tasks.gateIssues} คน</span>
            <span className="block text-sm text-red-100">รอ HR ตรวจสอบ กดเพื่อดูรายละเอียดและติดต่อพนักงานผู้พาเข้า</span>
          </span>
          <span className="rounded-xl bg-white px-4 py-2 text-sm font-bold text-red-700">ดูรายการ</span>
        </Link>
      )}

      {/* 2. Work waiting on me, next to the numbers */}
      <div className={cx('grid grid-cols-[minmax(0,1fr)] gap-5 sm:gap-6', waiting.length > 0 && 'xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]')}>
        {waiting.length > 0 && <TasksCard waiting={waiting} />}
        {!s ? (
          <Spinner />
        ) : (
          <div className={cx('grid grid-cols-2 gap-3 sm:gap-4', waiting.length === 0 && 'lg:grid-cols-4')}>
            <Stat icon={FileText} tone="blue" label={ownOnly ? 'คำขอของฉัน' : 'คำขอทั้งหมด'} value={s.total} unit="รายการ" bar={s.total ? 100 : 0}
              sub={`เดือนนี้ ${s.thisMonth} · เดือนก่อน ${s.lastMonth}`} />
            <Stat icon={CheckCircle2} tone="green" label="อนุมัติแล้ว" value={s.approved} total={s.total} sub="รวมที่กำลังเข้า-ออกและเสร็จสิ้น" />
            <Stat icon={Clock} tone="amber" label="อยู่ระหว่างดำเนินการ" value={s.pending} total={s.total} sub="รอผู้จัดการฝ่าย / HR / จป. / แก้ไข" />
            <Stat icon={XCircle} tone="red" label="ไม่อนุมัติ / ยกเลิก" value={s.rejected + s.cancelled} total={s.total}
              sub={`ไม่อนุมัติ ${s.rejected} · ยกเลิก/หมดอายุ ${s.cancelled}`} />
          </div>
        )}
      </div>

      {/* Phones and tablets: the side menu is hidden, so keep shortcuts here. */}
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

      {/* 3. Process, with this person's own step marked */}
      <Card title="ขั้นตอนการขออนุญาตเข้าพื้นที่" icon={<Flag className="h-5 w-5 text-brand-600" />}>
        <ol className="grid gap-4 py-1 sm:grid-cols-5 sm:gap-2">
          {steps.map((st, i) => {
            const mine = mySteps.includes(st.role);
            return (
              <li key={st.title} className="relative flex items-center gap-3 sm:flex-col sm:items-center sm:text-center">
                {i < steps.length - 1 && (
                  <span className="absolute left-[calc(50%+2.5rem)] right-[calc(-50%+2.5rem)] top-[1.875rem] hidden h-0.5 bg-[repeating-linear-gradient(90deg,#bfdbfe_0_8px,transparent_8px_14px)] sm:block" />
                )}
                <span
                  className={cx(
                    'relative flex h-[3.75rem] w-[3.75rem] shrink-0 items-center justify-center rounded-2xl ring-1',
                    mine ? 'bg-brand-600 text-white shadow-lg shadow-brand-600/30 ring-brand-600' : 'bg-brand-50 text-brand-700 ring-blue-200',
                  )}
                >
                  <st.icon className="h-7 w-7" />
                  <span className={cx('absolute -right-2 -top-2 flex h-6 w-6 items-center justify-center rounded-full border-2 border-white text-xs font-bold text-white', mine ? 'bg-orange-500' : 'bg-brand-600')}>
                    {i + 1}
                  </span>
                </span>
                <div className="min-w-0 sm:px-1">
                  <div className="text-sm font-semibold text-navy-800">{st.title}</div>
                  <div className="mt-0.5 text-xs text-slate-500">{st.desc}</div>
                  {mine && <span className="mt-1.5 inline-block rounded-full bg-orange-100 px-2.5 py-0.5 text-[11px] font-bold text-orange-700">ขั้นตอนของคุณ</span>}
                </div>
              </li>
            );
          })}
        </ol>
      </Card>

      {/* 4. Recent requests */}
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
                  className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 rounded-xl px-1 py-3 transition hover:bg-slate-50 sm:grid-cols-[9.5rem_minmax(0,1fr)_10rem_1.25rem] sm:px-3"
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
  );
}

interface Waiting {
  key: string;
  href: string;
  label: string;
  n: number;
  icon: LucideIcon;
  query: string;
}

/** "Work waiting" card: orange header band, one row per kind of work, then the requests that have waited longest. */
function TasksCard({ waiting }: { waiting: Waiting[] }) {
  const first = waiting[0];
  const list = useApi<Paged<RequestSummary>>(`/requests?${first.query}`);
  const now = Date.now();
  const peek = [...(list.data?.items ?? [])]
    .sort((a, b) => (a.submittedAt ?? a.createdAt).localeCompare(b.submittedAt ?? b.createdAt))
    .slice(0, 4);
  const daysOf = (r: RequestSummary) => Math.floor((now - new Date(r.submittedAt ?? r.createdAt).getTime()) / DAY);
  const total = waiting.reduce((n, t) => n + t.n, 0);

  return (
    <section className="flex flex-col overflow-hidden rounded-3xl border border-orange-200 bg-white shadow-lg shadow-orange-100">
      <header className="relative flex items-center gap-3.5 overflow-hidden bg-gradient-to-r from-orange-500 via-orange-500 to-amber-400 px-4 py-4 text-white sm:px-5">
        <span className="pointer-events-none absolute -right-8 -top-12 h-32 w-32 rounded-full bg-white/15" />
        <span className="relative h-12 w-12 shrink-0">
          <span className="absolute inset-0 animate-ping rounded-2xl bg-white/25 [animation-duration:2.4s] motion-reduce:hidden" />
          <span className="bell-hop relative flex h-12 w-12 items-center justify-center rounded-2xl bg-white/20 shadow-md shadow-orange-700/20 ring-1 ring-white/40 animate-[bellHop_2.4s_ease-in-out_infinite]">
            <Bell className="bell-ring h-6 w-6 origin-top animate-[bellRing_2.4s_ease-in-out_infinite]" />
          </span>
        </span>
        <div className="relative min-w-0 flex-1">
          <h2 className="text-lg font-bold leading-tight sm:text-xl">มีงานรอคุณดำเนินการ</h2>
          <p className="text-[13px] text-orange-50">กรุณาตรวจสอบและดำเนินการโดยเร็ว เพื่อไม่ให้ผู้ขออนุญาตรอนาน</p>
        </div>
        <span className="relative hidden shrink-0 flex-col items-center rounded-2xl bg-white px-3.5 py-1.5 text-orange-600 shadow-sm sm:flex">
          <b className="text-2xl leading-none">{total}</b>
          <span className="text-[11px] font-medium">รายการ</span>
        </span>
      </header>

      <div className="flex flex-1 flex-col p-4 sm:p-5">
        <div className="grid grid-cols-[minmax(0,1fr)] gap-2">
          {waiting.map((t) => (
            <Link key={t.key} href={t.href} className="group flex items-center gap-3 rounded-2xl bg-orange-50/70 px-3.5 py-2.5 ring-1 ring-orange-100 transition hover:bg-orange-50 hover:ring-orange-200">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white text-orange-600 ring-1 ring-orange-200">
                <t.icon className="h-[18px] w-[18px]" />
              </span>
              <span className="min-w-0 flex-1 font-semibold text-slate-800">{t.label}</span>
              <span className="flex h-7 min-w-7 items-center justify-center rounded-full bg-red-500 px-2 text-sm font-bold text-white">{t.n}</span>
              <span className="hidden items-center gap-0.5 rounded-xl bg-orange-500 px-3 py-1.5 text-sm font-semibold text-white transition group-hover:bg-orange-600 sm:flex">
                ตรวจสอบ <ChevronRight className="h-4 w-4" />
              </span>
              <ChevronRight className="h-5 w-5 shrink-0 text-orange-500 sm:hidden" />
            </Link>
          ))}
        </div>

        {peek.length > 0 && (
          <>
            <div className="mb-1 mt-4 flex items-center gap-2 text-xs font-semibold text-slate-500">
              <Clock className="h-3.5 w-3.5" /> {first.key === 'returned' ? 'คำขอที่ต้องแก้ไข' : 'รอนานที่สุด'}
              <span className="h-px flex-1 bg-slate-100" />
            </div>
            <ul className="divide-y divide-slate-100">
              {peek.map((r) => {
                const d = daysOf(r);
                return (
                  <li key={r.id}>
                    <Link
                      href={first.key === 'assess' ? `/requests/${r.id}/assess` : `/requests/${r.id}`}
                      className="group grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-xl px-2 py-2.5 transition hover:bg-slate-50"
                    >
                      <span className="min-w-0">
                        <span className="flex items-baseline gap-2">
                          <b className="shrink-0 text-brand-700">{r.requestNo}</b>
                          <span className="truncate text-sm font-medium text-slate-800">{r.applicantOrg}</span>
                        </span>
                        <span className="block truncate text-xs text-slate-500">
                          {r.visitorType.name} · {r.visitorCount} คน · เข้า {fmtVisitDate(r)} · ผู้พาเข้า {r.requester.fullName}
                        </span>
                      </span>
                      <span className="flex items-center gap-2">
                        {first.key !== 'returned' && (
                          <span className={cx('whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold', d >= 2 ? 'bg-orange-100 text-orange-700' : 'bg-green-50 text-green-700')}>
                            {d === 0 ? 'ส่งมาวันนี้' : `รอ ${d} วัน`}
                          </span>
                        )}
                        <ChevronRight className="h-4 w-4 text-slate-300 transition group-hover:text-orange-500" />
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </>
        )}

        <Link href={first.href} className="mt-auto flex items-center justify-end gap-0.5 pt-3 text-sm font-semibold text-orange-600 hover:underline">
          ดูทั้งหมด ({first.n}) <ChevronRight className="h-4 w-4" />
        </Link>
      </div>
    </section>
  );
}

/** The latest announcements as a card inside the banner; turns every 7 seconds, stops while the pointer is on it. */
function NewsSlides({ items, onOpen }: { items: NewsItem[]; onOpen: (n: NewsItem) => void }) {
  const [i, setI] = useState(0);
  const [hold, setHold] = useState(false);
  useEffect(() => {
    if (items.length < 2 || hold) return;
    const t = setInterval(() => setI((x) => (x + 1) % items.length), 7000);
    return () => clearInterval(t);
  }, [items.length, hold]);
  const n = items[Math.min(i, items.length - 1)];
  const fresh = Date.now() - new Date(n.publishedAt).getTime() < 7 * DAY;
  const chip = { ANNOUNCE: 'bg-blue-100 text-blue-700', GUIDELINE: 'bg-green-100 text-green-700', WARNING: 'bg-amber-100 text-amber-800' }[n.category];

  return (
    <div
      className="w-full rounded-2xl border-t-4 border-amber-400 bg-white p-4 text-slate-800 shadow-2xl shadow-navy-900/40 sm:p-5"
      onMouseEnter={() => setHold(true)}
      onMouseLeave={() => setHold(false)}
    >
      <button type="button" onClick={() => onOpen(n)} className="block w-full text-left">
        <span className="flex flex-wrap items-center gap-1.5">
          {fresh && <span className="rounded-full bg-red-500 px-2.5 py-0.5 text-[11px] font-bold text-white">ใหม่</span>}
          <span className={cx('rounded-full px-2.5 py-0.5 text-[11px] font-bold', chip)}>{NEWS_LABEL[n.category]}</span>
          <span className="ml-1 text-xs text-slate-500">{fmtDate(n.publishedAt)}</span>
        </span>
        <span className="mt-2 line-clamp-2 block text-base font-bold leading-snug text-navy-800">{n.title}</span>
        {n.body && <span className="mt-1 line-clamp-2 block text-[13px] text-slate-600">{n.body}</span>}
      </button>
      <div className="mt-2.5 flex items-center justify-between">
        <button type="button" onClick={() => onOpen(n)} className="inline-flex items-center gap-0.5 text-sm font-semibold text-brand-600 hover:underline">
          อ่านต่อ <ChevronRight className="h-4 w-4" />
        </button>
        <span className="flex items-center gap-1.5">
          {items.length > 1 && items.map((x, k) => (
            <button key={x.id} type="button" onClick={() => setI(k)} aria-label={`ข่าวที่ ${k + 1}`}
              className={cx('h-2 rounded-full transition-all', k === i ? 'w-5 bg-amber-400' : 'w-2 bg-slate-300 hover:bg-slate-400')} />
          ))}
          <Link href="/news" className="ml-2 text-xs font-medium text-slate-500 hover:text-brand-600">ข่าวทั้งหมด</Link>
        </span>
      </div>
    </div>
  );
}

const TONE = {
  blue: { bar: 'bg-brand-600', chip: 'bg-blue-50 text-brand-700' },
  green: { bar: 'bg-leaf-600', chip: 'bg-green-50 text-leaf-600' },
  amber: { bar: 'bg-amber-500', chip: 'bg-amber-50 text-amber-600' },
  red: { bar: 'bg-slate-400', chip: 'bg-red-50 text-red-600' },
};

/** One number; `total` adds its share as a percentage and a thin bar (the old separate status bar). */
function Stat({ icon: Icon, label, value, sub, tone, total, unit, bar }: {
  icon: LucideIcon;
  label: string;
  value: number;
  sub?: string;
  tone: keyof typeof TONE;
  total?: number;
  unit?: string;
  bar?: number;
}) {
  const pct = total ? Math.round((value / total) * 100) : null;
  const width = bar ?? pct ?? 0;
  return (
    <div className="flex flex-col rounded-3xl border border-slate-200/80 bg-white p-4 shadow-sm sm:p-5">
      <div className="flex items-start justify-between gap-2">
        <div className="text-sm font-medium text-slate-600">{label}</div>
        <span className={cx('flex h-10 w-10 shrink-0 items-center justify-center rounded-xl', TONE[tone].chip)}>
          <Icon className="h-5 w-5" />
        </span>
      </div>
      <div className="mt-1 flex items-baseline gap-1.5">
        <span className="text-4xl font-extrabold tracking-tight text-navy-800">{value}</span>
        <span className="text-sm font-semibold text-slate-400">{unit ?? (pct !== null ? `${pct}%` : '')}</span>
      </div>
      {sub && <div className="mt-0.5 text-xs text-slate-500">{sub}</div>}
      <div className="mt-auto pt-3">
        <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
          <div className={cx('h-full rounded-full', TONE[tone].bar)} style={{ width: `${width}%` }} />
        </div>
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
    <div className="inline-flex w-fit items-center gap-2 rounded-full bg-white/15 px-4 py-2 text-sm font-medium text-white ring-1 ring-white/25">
      <Calendar className="h-4 w-4 text-blue-100" />
      {new Intl.DateTimeFormat('th-TH', { ...opts, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(now)}
      <span className="text-white/50">·</span>
      {new Intl.DateTimeFormat('th-TH', { ...opts, hour: '2-digit', minute: '2-digit' }).format(now)} น.
    </div>
  );
}
