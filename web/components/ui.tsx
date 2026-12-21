'use client';

import { CheckCircle2, ChevronLeft, ChevronRight, CircleAlert, Info, Loader2, TriangleAlert, X, Inbox, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, type ComponentProps, type ReactNode } from 'react';
import { RISK_LABEL, RISK_STYLE, STATUS_LABEL, STATUS_STYLE } from '@/lib/format';
import type { RequestStatus, RiskLevel } from '@/lib/types';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

/** Shared by Button and LinkButton: soft depth, a small press, a clear keyboard ring (user, 19 ธ.ค. 2569: more modern). */
const BTN = 'inline-flex items-center justify-center gap-2 rounded-xl font-semibold transition duration-150 outline-none focus-visible:ring-4 focus-visible:ring-brand-200 active:scale-[0.97]';
const SOLID = 'text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.2),0_1px_2px_rgb(15_23_42/0.12)] hover:shadow-[inset_0_1px_0_rgb(255_255_255/0.2),0_6px_14px_-6px_rgb(15_23_42/0.45)]';

const VARIANTS = {
  primary: `bg-brand-600 hover:bg-brand-700 ${SOLID}`,
  success: `bg-leaf-600 hover:bg-green-800 ${SOLID}`,
  danger: `bg-red-600 hover:bg-red-700 ${SOLID}`,
  warning: `bg-amber-500 hover:bg-amber-600 ${SOLID}`,
  outline: 'bg-white text-slate-700 shadow-sm ring-1 ring-inset ring-slate-200 hover:bg-slate-50 hover:text-navy-800 hover:ring-slate-300',
  ghost: 'text-slate-600 hover:bg-slate-100 hover:text-navy-800',
};

type ButtonProps = ComponentProps<'button'> & {
  variant?: keyof typeof VARIANTS;
  loading?: boolean;
  size?: 'sm' | 'md';
};

export function Button({ variant = 'primary', loading, size = 'md', className, children, disabled, ...rest }: ButtonProps) {
  return (
    <button
      {...rest}
      disabled={disabled || loading}
      className={cx(
        BTN,
        'whitespace-nowrap disabled:pointer-events-none disabled:opacity-50 disabled:shadow-none',
        size === 'sm' ? 'px-3 py-2 text-sm sm:py-1.5' : 'px-4 py-2.5 text-sm sm:py-2',
        VARIANTS[variant],
        className,
      )}
    >
      {loading && <Loader2 className="h-4 w-4 animate-spin" />}
      {children}
    </button>
  );
}

export function LinkButton({
  href,
  variant = 'primary',
  size = 'md',
  className,
  children,
}: {
  href: string;
  variant?: keyof typeof VARIANTS;
  size?: 'sm' | 'md';
  className?: string;
  children: ReactNode;
}) {
  return (
    <Link
      href={href}
      className={cx(
        BTN,
        size === 'sm' ? 'px-3 py-2 text-sm sm:py-1.5' : 'px-4 py-2.5 text-sm sm:py-2',
        VARIANTS[variant],
        className,
      )}
    >
      {children}
    </Link>
  );
}

export function Card({ title, icon, actions, className, children }: {
  title?: ReactNode;
  icon?: ReactNode;
  actions?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={cx('rounded-3xl bg-white shadow-[0_1px_2px_rgb(15_23_42/0.05),0_12px_32px_-16px_rgb(15_23_42/0.18)] ring-1 ring-slate-200/70', className)}>
      {(title || actions) && (
        <header className="flex items-center justify-between gap-3 rounded-t-3xl border-b border-slate-100 px-4 py-3.5 sm:px-6">
          <h2 className="flex items-center gap-2.5 font-bold text-navy-800">
            {icon && <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-50 [&>svg]:h-5 [&>svg]:w-5">{icon}</span>}
            {title}
          </h2>
          {actions}
        </header>
      )}
      <div className="p-4 sm:p-6">{children}</div>
    </section>
  );
}

/** Soft light + fine grid behind every dark heading band (replaces the two big circles; user, 19 ธ.ค. 2569). Content on top needs `relative`. */
/** `status` = on a green / amber / red band: white light only, the theme's pink glow turns those colours muddy (user, 19 ธ.ค. 2569). */
export function HeroDecor({ status = false }: { status?: boolean }) {
  return <div aria-hidden className={cx('hero-decor pointer-events-none absolute inset-0', status ? 'hero-decor-status' : 'accent-line')} />;
}

/**
 * Tab buttons, one look for every page (user, 19 ธ.ค. 2569): a grey track with the chosen one raised. `count` shows a small number —
 * red / amber when `alert` says the tab holds work that is waiting.
 */
export function Tabs<K extends string>({ items, value, onChange, className, label = 'เลือกรายการ' }: {
  items: readonly { key: K; label: string; icon?: LucideIcon; count?: number; alert?: 'red' | 'amber' }[];
  value: K;
  onChange: (k: K) => void;
  className?: string;
  label?: string;
}) {
  return (
    <div role="group" aria-label={label} className={cx('flex max-w-full flex-wrap gap-1 rounded-2xl bg-slate-100 p-1 ring-1 ring-inset ring-slate-200/70 sm:w-fit', className)}>
      {items.map((t) => {
        const on = t.key === value;
        const hot = !!t.alert && !!t.count;
        return (
          <button key={t.key} type="button" aria-pressed={on} onClick={() => onChange(t.key)}
            className={cx('inline-flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-3 py-2 text-sm font-semibold outline-none transition focus-visible:ring-2 focus-visible:ring-brand-400 sm:flex-none sm:px-4',
              on ? 'bg-white text-brand-700 shadow-[0_1px_3px_rgb(15_23_42/0.14)]' : 'text-slate-600 hover:bg-white/60 hover:text-navy-800')}>
            {t.icon && <t.icon className="h-4 w-4" />}
            {t.label}
            {t.count != null && (
              <span className={cx('min-w-5 rounded-full px-1.5 py-px text-center text-xs tabular-nums',
                hot ? (t.alert === 'red' ? 'bg-red-600 text-white' : 'bg-amber-500 text-white') : on ? 'bg-brand-100 text-brand-700' : 'bg-slate-200/80 text-slate-600')}>{t.count}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export function PageHeader({ title, subtitle, actions, icon: Icon }: { title: string; subtitle?: string; actions?: ReactNode; icon?: LucideIcon }) {
  return (
    <section className="relative overflow-hidden rounded-[2rem] bg-gradient-to-br from-navy-900 via-navy-800 to-brand-600 text-white shadow-xl shadow-brand-600/20 mb-5 p-5 sm:mb-6 sm:p-7">
      <HeroDecor />
      <div className="relative flex flex-wrap items-center justify-between gap-x-6 gap-y-4">
        <div className="flex min-w-0 flex-1 basis-72 items-center gap-4">
          {Icon && (
            <span className="accent-text hidden h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-white/10 shadow-[inset_0_1px_0_rgb(255_255_255/0.25)] ring-1 ring-white/20 backdrop-blur sm:flex">
              <Icon className="h-7 w-7" strokeWidth={1.75} />
            </span>
          )}
          <div className="min-w-0">
            <h1 className="text-2xl font-extrabold tracking-tight sm:text-[1.75rem]">{title}</h1>
            {subtitle && <p className="mt-1 max-w-4xl text-sm leading-relaxed text-blue-100/90">{subtitle}</p>}
          </div>
        </div>
        {actions && <div className="flex flex-wrap gap-2 [&_.bg-brand-600]:bg-white [&_.bg-brand-600]:text-brand-700 [&_.bg-brand-600]:hover:bg-blue-50">{actions}</div>}
      </div>
    </section>
  );
}

export function Field({ label, required, hint, className, children }: {
  label: string;
  required?: boolean;
  hint?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <label className={cx('block min-w-0', className)}>
      <span className="mb-1.5 block text-sm font-medium text-slate-700">
        {label}
        {required && <span className="text-red-500"> *</span>}
      </span>
      {children}
      {hint && <span className="mt-1 block text-xs text-slate-500">{hint}</span>}
    </label>
  );
}

export function StatusBadge({ status }: { status: RequestStatus }) {
  return (
    <span className={cx('inline-flex whitespace-nowrap items-center gap-1.5 rounded-full py-0.5 pl-2 pr-2.5 text-xs font-semibold ring-1 ring-inset', STATUS_STYLE[status])}>
      <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-current opacity-70" />
      {STATUS_LABEL[status]}
    </span>
  );
}

export function RiskBadge({ level }: { level: RiskLevel }) {
  return (
    <span className={cx('inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset', RISK_STYLE[level])}>
      ความเสี่ยง{RISK_LABEL[level]}
    </span>
  );
}

export function Alert({ kind = 'error', children }: { kind?: 'error' | 'info' | 'success' | 'warning'; children: ReactNode }) {
  const style = {
    error: 'border-red-200 bg-red-50 text-red-700',
    info: 'border-blue-200 bg-blue-50 text-blue-700',
    success: 'border-green-200 bg-green-50 text-green-700',
    warning: 'border-amber-200 bg-amber-50 text-amber-800',
  }[kind];
  const Icon = { error: CircleAlert, info: Info, success: CheckCircle2, warning: TriangleAlert }[kind];
  return (
    <div className={cx('flex items-start gap-2.5 rounded-2xl border px-4 py-3 text-sm', style)}>
      <Icon className="mt-px h-[1.15rem] w-[1.15rem] shrink-0 opacity-80" />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

export function Spinner({ label = 'กำลังโหลด...' }: { label?: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-12 text-sm text-slate-500" role="status">
      <span className="h-9 w-9 animate-spin rounded-full border-[3px] border-brand-100 border-t-brand-600" /> {label}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 px-4 py-10 text-center text-sm text-slate-500">
      <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-50 text-slate-400 ring-1 ring-slate-200/70"><Inbox className="h-7 w-7" strokeWidth={1.5} /></span>
      <div>{children}</div>
    </div>
  );
}

/** Open modals, newest last: Esc closes only the top one. */
const openModals: object[] = [];

export function Modal({ open, title, onClose, children, wide }: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (!open) return;
    const me = {};
    openModals.push(me);
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.isComposing || openModals[openModals.length - 1] !== me || document.querySelector('[data-photo-viewer]')) return;
      close.current();
    };
    document.addEventListener('keydown', key);
    return () => {
      openModals.splice(openModals.indexOf(me), 1);
      document.removeEventListener('keydown', key);
    };
  }, [open]);
  if (!open) return null;
  // Title bar outside the scrolling part, so the scroll bar never cuts the rounded corners. The blur is on its own layer:
  // on a parent it would trap dialogs opened from inside this one.
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4" onClick={onClose}>
      <div className="absolute inset-0 animate-[fadeIn_.15s_ease-out] bg-navy-900/45 backdrop-blur-[3px]" />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={cx('relative flex max-h-[92dvh] w-full animate-[sheetIn_.25s_cubic-bezier(.2,.8,.2,1)] flex-col overflow-hidden rounded-t-[1.75rem] bg-white shadow-2xl ring-1 ring-slate-900/5 sm:max-h-[90vh] sm:animate-[popIn_.2s_cubic-bezier(.2,.9,.3,1.1)] sm:rounded-[1.75rem]', wide ? 'max-w-3xl' : 'max-w-lg')}
        onClick={(e) => e.stopPropagation()}
      >
        <span className="mx-auto mt-2.5 h-1.5 w-11 shrink-0 rounded-full bg-slate-200 sm:hidden" aria-hidden />
        <header className="flex shrink-0 items-center justify-between gap-3 px-4 pb-3 pt-2.5 sm:px-6 sm:pt-5">
          <h3 className="min-w-0 break-words text-lg font-bold leading-snug text-navy-800">{title}</h3>
          <button type="button" onClick={onClose} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-500 outline-none transition hover:rotate-90 hover:bg-slate-200 hover:text-slate-800 focus-visible:ring-4 focus-visible:ring-brand-200" aria-label="ปิด">
            <X className="h-[1.1rem] w-[1.1rem]" strokeWidth={2.5} />
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain">
          <div className="p-4 pt-1 sm:p-5 sm:pt-1">{children}</div>
        </div>
      </div>
    </div>
  );
}

/** Round first letter in front of a person's name; the title (นาย, นางสาว…) and a leading vowel are skipped. */
export function Avatar({ name, muted, className }: { name: string; muted?: boolean; className?: string }) {
  const ch = name.replace(/^(นาย|นางสาว|นาง|น\.ส\.|ว่าที่ ร\.ต\.|Mr\.?|Mrs\.?|Ms\.?|Miss)\s*/i, '').trim().replace(/^[เแโใไ]/, '').charAt(0) || '?';
  return (
    <span aria-hidden className={cx('flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-bold', muted ? 'bg-slate-100 text-slate-400' : 'bg-brand-50 text-brand-700', className)}>
      {ch}
    </span>
  );
}

export function Table({ head, children }: { head: ReactNode[]; children: ReactNode }) {
  return (
    <div className="tbl-box overflow-x-auto">
      <table className="tbl">
        <thead>
          <tr>{head.map((h, i) => <th key={i}>{h}</th>)}</tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

/** Page numbers for long lists (user, 18 ธ.ค. 2569): “แสดง 51–100 จาก 230” and ‹ 1 … 4 5 6 … 9 ›. Nothing when it all fits on one page. */
export function Pager({ page, total, pageSize, onChange, className }: { page: number; total: number; pageSize: number; onChange: (p: number) => void; className?: string }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (total <= pageSize) return null;
  const go = (p: number) => {
    onChange(Math.min(pages, Math.max(1, p)));
    if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const nums: (number | '…')[] = [];
  for (let p = 1; p <= pages; p++) {
    if (p === 1 || p === pages || Math.abs(p - page) <= 1) nums.push(p);
    else if (nums[nums.length - 1] !== '…') nums.push('…');
  }
  const btn = 'inline-flex h-9 min-w-9 items-center justify-center rounded-xl px-2 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-40';
  return (
    <nav aria-label="เลือกหน้า" className={cx('mt-4 flex flex-wrap items-center justify-between gap-3', className)}>
      <span className="text-sm text-slate-500">
        แสดง <b className="text-slate-800">{(page - 1) * pageSize + 1}–{Math.min(page * pageSize, total)}</b> จาก <b className="text-slate-800">{total.toLocaleString('th-TH')}</b> รายการ
      </span>
      <div className="flex items-center gap-1">
        <button type="button" className={cx(btn, 'text-slate-600 ring-1 ring-inset ring-slate-200 hover:bg-slate-50')} disabled={page <= 1} onClick={() => go(page - 1)} aria-label="หน้าก่อน">
          <ChevronLeft className="h-4 w-4" /><span className="hidden sm:inline">ก่อนหน้า</span>
        </button>
        {nums.map((n, i) => n === '…' ? <span key={'g' + i} className="px-1 text-slate-400">…</span> : (
          <button key={n} type="button" onClick={() => go(n)} aria-current={n === page ? 'page' : undefined}
            className={cx(btn, n === page ? 'bg-brand-600 text-white' : 'text-slate-700 hover:bg-slate-100')}>{n}</button>
        ))}
        <button type="button" className={cx(btn, 'text-slate-600 ring-1 ring-inset ring-slate-200 hover:bg-slate-50')} disabled={page >= pages} onClick={() => go(page + 1)} aria-label="หน้าถัดไป">
          <span className="hidden sm:inline">ถัดไป</span><ChevronRight className="h-4 w-4" />
        </button>
      </div>
    </nav>
  );
}

export { cx };
