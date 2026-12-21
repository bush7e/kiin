'use client';

import {
  BadgeCheck,
  BarChart3,
  Bell,
  ChevronDown,
  ChevronsLeft,
  ChevronsRight,
  ClipboardCheck,
  FilePlus2,
  FileText,
  GraduationCap,
  Home,
  IdCard,
  Link2, ListChecks,
  LogOut,
  Menu,
  ScanLine,
  Settings,
  ShieldCheck,
  ShieldAlert,
  UserSearch,
  type LucideIcon, Truck } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { api } from '@/lib/api';
import { AuthProvider, isGuardOnly, useAuth, type Tasks } from '@/lib/auth';
import { fmtDateTime, ROLE_LABEL } from '@/lib/format';
import type { RoleCode } from '@/lib/types';
import { Brand } from './Brand';
import { IdCardAlert } from './IdCardAlert';
import { InstallApp } from './InstallApp';
import { Manuals } from './Manuals';
import { cx, Spinner } from './ui';

const NAV_KEY = 'svp_nav_collapsed';

interface MenuItem {
  href: string;
  label: string;
  icon: LucideIcon;
  roles?: RoleCode[];
  badge?: keyof Tasks;
}

const MENU: MenuItem[] = [
  { href: '/', label: 'หน้าหลัก', icon: Home },
  // รายงาน right under หน้าหลัก (user, 18 ธ.ค. 2569)
  { href: '/reports', label: 'รายงาน', icon: BarChart3, roles: ['HR'] },
  { href: '/requests/new', label: 'ขออนุญาตเข้าพื้นที่', icon: FilePlus2, roles: ['REQUESTER'] },
  { href: '/invites', label: 'ลิงก์ให้ผู้มาเยือนกรอก', icon: Link2, roles: ['REQUESTER'], badge: 'invites' },
  { href: '/requests', label: 'รายการคำขอ', icon: ListChecks, roles: ['REQUESTER', 'SAFETY', 'APPROVER', 'HR', 'CLERK', 'TRACKER'], badge: 'returned' },
  { href: '/tasks/assess', label: 'ประเมินความเสี่ยง', icon: ShieldCheck, roles: ['SAFETY'], badge: 'assess' },
  { href: '/tasks/hr', label: 'อนุมัติ (HR)', icon: ClipboardCheck, roles: ['HR'], badge: 'hr' },
  { href: '/tasks/approve', label: 'อนุมัติ (ผู้จัดการฝ่าย)', icon: BadgeCheck, roles: ['APPROVER'], badge: 'approve' },
  { href: '/gate', label: 'ตรวจเข้า-ออก (รปภ.)', icon: ScanLine, roles: ['SECURITY', 'HR'] },
  { href: '/vehicles', label: 'รถเข้าพื้นที่ (ธุรการ)', icon: Truck, roles: ['CLERK'] },
  { href: '/gate-issues', label: 'ปัญหาขาออก', icon: ShieldAlert, roles: ['HR'], badge: 'gateIssues' },
  { href: '/id-cards', label: 'ข้อมูลบัตรผู้เข้าพื้นที่', icon: IdCard, roles: ['HR'], badge: 'idCards' },
  { href: '/documents', label: 'เอกสาร/แบบฟอร์ม', icon: FileText },
  { href: '/people', label: 'ค้นหาบุคคล', icon: UserSearch, roles: ['HR', 'SAFETY'] },
  { href: '/training', label: 'ชุดอบรมความปลอดภัย', icon: GraduationCap, roles: ['SAFETY'] },
  { href: '/admin', label: 'ตั้งค่าระบบ', icon: Settings, roles: ['HR'] },
];

export function AppShell({ children }: { children: ReactNode }) {
  return (
    <AuthProvider fallback={<Spinner label="กำลังตรวจสอบการเข้าสู่ระบบ..." />}>
      <Shell>{children}</Shell>
    </AuthProvider>
  );
}

function Shell({ children }: { children: ReactNode }) {
  const { hasRole, tasks } = useAuth();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const { user } = useAuth();
  const guardOnly = isGuardOnly(user.roles);
  // A guard-only account lands on the gate page, so the general home page is left out of their menu.
  const items = MENU.filter((m) => (!m.roles || hasRole(...m.roles)) && !(guardOnly && m.href === '/'));
  // Longest matching prefix wins so /requests/new doesn't also light up /requests.
  const active = items
    .filter((m) => (m.href === '/' ? pathname === '/' : pathname === m.href || pathname.startsWith(m.href + '/')))
    .sort((a, b) => b.href.length - a.href.length)[0]?.href;

  // Desktop only: shrink the side menu to icons. The choice is remembered in this browser (the phone drawer is unaffected).
  const [collapsed, setCollapsed] = useState(false);
  useEffect(() => {
    try {
      setCollapsed(localStorage.getItem(NAV_KEY) === '1');
    } catch {
      /* storage blocked: stay expanded */
    }
  }, []);
  const toggleCollapsed = () =>
    setCollapsed((c) => {
      try {
        localStorage.setItem(NAV_KEY, c ? '0' : '1');
      } catch {
        /* not remembered, still works */
      }
      return !c;
    });

  useEffect(() => setOpen(false), [pathname]);
  // Keep the page behind the phone drawer from scrolling.
  useEffect(() => {
    document.body.style.overflow = open ? 'hidden' : '';
    return () => { document.body.style.overflow = ''; };
  }, [open]);

  return (
    <div className="min-h-screen">
      <Header onMenu={() => setOpen((o) => !o)} />
      <div className="flex">
        <aside
          className={cx(
            'no-print fixed inset-y-0 left-0 z-30 flex w-72 max-w-[85vw] transform flex-col overflow-y-auto bg-gradient-to-b from-navy-800 to-navy-900 pt-16 text-white transition-all duration-200 lg:sticky lg:top-16 lg:h-[calc(100vh-4rem)] lg:max-w-none lg:translate-x-0 lg:pt-0',
            collapsed ? 'lg:w-[4.75rem]' : 'lg:w-64',
            open ? 'translate-x-0' : '-translate-x-full',
          )}
        >
          <nav className={cx('flex-1 space-y-1 p-3', collapsed && 'lg:px-2')}>
            {items.map((m) => {
              const count = m.badge ? tasks[m.badge] : 0;
              return (
                <Link
                  key={m.href}
                  href={m.href}
                  title={collapsed ? m.label : undefined}
                  className={cx(
                    'relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition',
                    collapsed && 'lg:justify-center lg:px-0',
                    active === m.href ? 'accent-bar bg-gradient-to-r from-brand-600 to-brand-600/60 text-white' : 'text-blue-100/90 hover:translate-x-0.5 hover:bg-white/10 hover:text-white',
                  )}
                >
                  <m.icon className={cx('h-5 w-5 shrink-0', active === m.href && 'accent-text')} />
                  <span className={cx('flex-1', collapsed && 'lg:hidden')}>{m.label}</span>
                  {count > 0 && (
                    <span
                      className={cx(
                        'rounded-full bg-red-500 px-2 py-0.5 text-xs font-semibold text-white',
                        collapsed && 'lg:absolute lg:right-1 lg:top-0.5 lg:min-w-[1.1rem] lg:px-1 lg:py-0 lg:text-center lg:text-[10px] lg:leading-4',
                      )}
                    >
                      {count}
                    </span>
                  )}
                </Link>
              );
            })}
          </nav>
          {/* phones only: put an icon of the site on the home screen */}
          <div className="px-3 pb-3 lg:hidden"><InstallApp /></div>
          <div className={cx('hidden px-3 pb-3 lg:block', collapsed && 'lg:px-2')}>
            <div className="mb-3 h-px bg-gradient-to-r from-transparent via-white/20 to-transparent" />
            <button
              type="button"
              onClick={toggleCollapsed}
              className={cx(
                'group flex w-full items-center gap-3 rounded-xl bg-white/10 px-3 py-2 text-sm font-medium text-white ring-1 ring-white/15 transition hover:bg-white/20 hover:ring-white/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60',
                collapsed && 'justify-center px-0',
              )}
              aria-label={collapsed ? 'ขยายเมนู' : 'ย่อเมนู'}
              title={collapsed ? 'ขยายเมนู' : 'ย่อเมนู'}
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/15 shadow-inner shadow-white/5 transition group-hover:bg-white/25">
                {collapsed ? (
                  <ChevronsRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
                ) : (
                  <ChevronsLeft className="h-4 w-4 transition-transform group-hover:-translate-x-0.5" />
                )}
              </span>
              {!collapsed && <span className="flex-1 text-left">ย่อเมนู</span>}
            </button>
          </div>
          {!collapsed && (
            <div className="hidden p-5 pt-2 text-center text-sm italic text-blue-200/80 [@media(min-height:640px)]:block">
              “ความปลอดภัย<br />เริ่มต้นจากเรา”
            </div>
          )}
        </aside>
        {open && <div className="fixed inset-0 z-20 animate-[fadeIn_.15s_ease-out] bg-navy-900/45 backdrop-blur-[3px] lg:hidden" onClick={() => setOpen(false)} />}
        <main className="min-w-0 flex-1 p-3 sm:p-6"><div key={pathname} className="animate-[fadeIn_.25s_ease-out]">{children}</div></main>
        <IdCardAlert />
      </div>
    </div>
  );
}

function Header({ onMenu }: { onMenu: () => void }) {
  const { user, logout } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const close = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setMenuOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  return (
    <header className="accent-line no-print sticky top-0 z-40 flex h-16 items-center gap-2 bg-gradient-to-r from-navy-900 via-navy-800 to-brand-700 px-3 shadow-lg shadow-navy-900/20 sm:gap-3 sm:px-4">
      <button onClick={onMenu} className="rounded-xl p-2.5 text-white hover:bg-white/10 lg:hidden" aria-label="เมนู">
        <Menu className="h-5 w-5" />
      </button>
      <Link href={isGuardOnly(user.roles) ? '/gate' : '/'} className="shrink-0">
        <Brand className="h-[52px]" onDark />
      </Link>
      <div className="min-w-0 flex-1 truncate text-sm font-bold leading-tight text-white max-[430px]:hidden sm:hidden">ขออนุญาตเข้าพื้นที่</div>
      <div className="hidden flex-1 text-center lg:block">
        <div className="font-bold text-white lg:text-lg">ระบบขออนุญาตให้บุคคลภายนอกเข้าพื้นที่ในเขตโรงงาน</div>
        <div className="text-xs text-blue-200">ปลอดภัย เป็นระบบ สนับสนุนการทำงาน ร่วมสร้างสภาพแวดล้อมที่ดี</div>
      </div>
      <div className="ml-auto flex shrink-0 items-center gap-1 sm:gap-2">
        <Manuals />
        <Notifications />
        <div className="relative" ref={ref}>
          <button onClick={() => setMenuOpen((o) => !o)} className="flex items-center gap-2 rounded-full bg-white/10 py-1 pl-1 pr-3 ring-1 ring-white/15 transition hover:bg-white/20">
            <div className="flex h-9 w-9 items-center justify-center rounded-full bg-white font-bold text-brand-700 shadow">
              {user.fullName.replace(/^(นาย|นางสาว|นาง|น\.ส\.)\s*/, '').charAt(0)}
            </div>
            <div className="hidden text-left text-sm leading-tight sm:block">
              <div className="font-semibold text-white">{user.fullName}</div>
              <div className="text-xs text-blue-200">{user.department?.name ?? ROLE_LABEL[user.roles[0]]}</div>
            </div>
            <ChevronDown className="h-4 w-4 text-blue-200" />
          </button>
          {menuOpen && (
            <div className="absolute right-0 mt-2 w-64 animate-[toastIn_.15s_ease-out] overflow-hidden rounded-2xl bg-white pt-3 shadow-2xl ring-1 ring-slate-900/10">
              <div className="border-b border-slate-100 px-4 pb-3 text-xs text-slate-500">
                สิทธิ์: {user.roles.map((r) => ROLE_LABEL[r]).join(', ')}
              </div>
              <button onClick={logout} className="flex w-full items-center gap-2 px-4 py-3 text-sm font-medium text-red-600 hover:bg-red-50">
                <LogOut className="h-4 w-4" /> ออกจากระบบ
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}

interface Notification {
  id: number;
  requestId: number | null;
  type: string;
  title: string;
  message: string;
  isRead: boolean;
  sentAt: string;
}

function Notifications() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<{ items: Notification[]; unread: number }>({ items: [], unread: 0 });
  const [toasts, setToasts] = useState<Notification[]>([]);
  const seen = useRef<Set<number> | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  const pathname = usePathname();
  const { refreshTasks, user } = useAuth();

  // The bell keeps shaking while there is an unread notification the user has not looked at. Opening the bell (or a notification)
  // remembers the newest notification id, so it stays still until something newer arrives. Kept per user and browser.
  const ackKey = `svp_bell_ack_${user.id}`;
  const [ack, setAck] = useState(0);
  useEffect(() => {
    try {
      setAck(Number(localStorage.getItem(ackKey)) || 0);
    } catch {
      /* storage blocked: the bell just shakes until the notifications are read */
    }
  }, [ackKey]);
  const newestUnread = Math.max(0, ...data.items.filter((n) => !n.isRead).map((n) => n.id));
  const attention = data.unread > 0 && newestUnread > ack;
  const acknowledge = () => {
    const newest = Math.max(0, ...data.items.map((n) => n.id));
    setAck(newest);
    try {
      localStorage.setItem(ackKey, String(newest));
    } catch {
      /* not remembered after a reload */
    }
  };

  const load = () =>
    api<typeof data>('/notifications')
      .then((d) => {
        // Pop up anything that arrived since the last check (not the backlog on first load).
        if (seen.current) {
          const fresh = d.items.filter((n) => !n.isRead && !seen.current!.has(n.id));
          if (fresh.length) {
            setToasts((t) => [...fresh.slice(0, 3), ...t].slice(0, 4));
            refreshTasks();
            fresh.forEach((n) => setTimeout(() => setToasts((t) => t.filter((x) => x.id !== n.id)), 12_000));
          }
        }
        seen.current = new Set(d.items.map((n) => n.id));
        setData(d);
      })
      .catch(() => undefined);

  // Unread count in the browser tab title, e.g. "(2) ระบบขออนุญาต…".
  useEffect(() => {
    const base = document.title.replace(/^\(\d+\) /, '');
    document.title = data.unread > 0 ? `(${data.unread}) ${base}` : base;
  }, [data.unread, pathname]);

  // Refresh the bell and sidebar badges on every page change, not just on the timer.
  useEffect(() => {
    void load();
    refreshTasks();
  }, [pathname, refreshTasks]);

  useEffect(() => {
    const t = setInterval(load, 15_000);
    const close = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => {
      clearInterval(t);
      document.removeEventListener('mousedown', close);
    };
  }, []);

  async function openItem(n: Notification) {
    acknowledge();
    setOpen(false);
    if (!n.isRead) await api(`/notifications/${n.id}/read`, { method: 'POST' }).catch(() => undefined);
    void load();
    if (n.requestId) router.push(`/requests/${n.requestId}`);
    else if (n.type === 'INVITE') router.push('/invites');
  }

  return (
    <div className="sm:relative" ref={ref}>
      <div className="no-print pointer-events-none fixed right-3 top-[4.5rem] z-[60] w-[calc(100vw-1.5rem)] max-w-sm space-y-2">
        {toasts.map((n) => (
          <button
            key={n.id}
            onClick={() => { setToasts((t) => t.filter((x) => x.id !== n.id)); void openItem(n); }}
            className="pointer-events-auto block w-full animate-[toastIn_.25s_ease-out] rounded-xl border border-brand-200 bg-white p-3 text-left shadow-xl ring-1 ring-brand-100"
          >
            <div className="flex items-start gap-3">
              <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-600 text-white"><Bell className="h-4 w-4" /></span>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold text-navy-800">{n.title}</div>
                {n.message && <div className="line-clamp-2 text-xs text-slate-500">{n.message}</div>}
                <div className="mt-1 text-xs font-medium text-brand-600">กดเพื่อเปิดดู</div>
              </div>
              <span role="button" aria-label="ปิด" onClick={(e) => { e.stopPropagation(); setToasts((t) => t.filter((x) => x.id !== n.id)); }} className="rounded p-1 text-slate-400 hover:bg-slate-100">✕</span>
            </div>
          </button>
        ))}
      </div>
      <button
        onClick={() => { acknowledge(); setOpen((o) => !o); }}
        className="relative rounded-full p-2 text-white transition hover:bg-white/10"
        aria-label="การแจ้งเตือน"
      >
        <Bell className={cx('h-6 w-6 origin-top', attention && 'animate-[bellAlert_3.5s_ease-in-out_infinite] motion-reduce:animate-none')} />
        {data.unread > 0 && (
          <span
            className={cx(
              'absolute -right-0.5 -top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-red-500 px-1 text-xs font-bold text-white',
              attention && 'animate-[badgeAlert_3.5s_ease-in-out_infinite] motion-reduce:animate-none',
            )}
          >
            {data.unread}
          </span>
        )}
      </button>
      {open && (
        <div className="fixed inset-x-3 top-[4.25rem] rounded-xl border border-slate-200 bg-white shadow-lg sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-96">
          <div className="flex items-center justify-between border-b px-4 py-2.5">
            <span className="font-semibold text-navy-800">การแจ้งเตือน</span>
            {data.unread > 0 && (
              <button
                className="text-xs text-brand-600 hover:underline"
                onClick={() => api('/notifications/read-all', { method: 'POST' }).then(load)}
              >
                อ่านทั้งหมด
              </button>
            )}
          </div>
          <div className="max-h-[70vh] overflow-y-auto sm:max-h-96">
            {data.items.length === 0 && <p className="p-6 text-center text-sm text-slate-500">ไม่มีการแจ้งเตือน</p>}
            {data.items.map((n) => (
              <button
                key={n.id}
                onClick={() => openItem(n)}
                className={cx('block w-full border-b border-slate-50 px-4 py-3 text-left hover:bg-slate-50', !n.isRead && 'bg-blue-50/60')}
              >
                <div className="flex items-start gap-2">
                  {!n.isRead && <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-brand-500" />}
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-800">{n.title}</div>
                    {n.message && <div className="truncate text-xs text-slate-500">{n.message}</div>}
                    <div className="mt-0.5 text-xs text-slate-400">{fmtDateTime(n.sentAt)}</div>
                  </div>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
