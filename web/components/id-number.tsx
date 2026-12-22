'use client';

import { Eye, EyeOff } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { cx } from '@/components/ui';
import { fmtIdCard } from '@/lib/idcard';

/** 1-XXXX-XXXXX-92-6 / AB••••89 — only the ends stay readable. */
export function maskIdCard(v: string) {
  if (/^[\dx]{13}$/i.test(v)) return `${v[0]}-XXXX-XXXXX-${v.slice(10, 12)}-${v[12]}`;
  return v.length > 4 ? `${v.slice(0, 2)}${'•'.repeat(v.length - 4)}${v.slice(-2)}` : '••••';
}

/**
 * An ID / passport number that starts hidden, with an eye button to show it (user, 22 ธ.ค. 2569).
 * A number the server already masked (has "x", for people who may not see it) is shown as it is, with no eye.
 */
export function IdNumber({ value, className, empty = null }: { value?: string | null; className?: string; empty?: ReactNode }) {
  const [shown, setShown] = useState(false);
  if (!value) return <>{empty}</>;
  if (/x/i.test(value)) return <span className={cx('font-mono', className)}>{fmtIdCard(value)}</span>;
  const Icon = shown ? EyeOff : Eye;
  return (
    <span className={cx('inline-flex items-center gap-1 whitespace-nowrap font-mono', className)}>
      <span>{shown ? fmtIdCard(value) : maskIdCard(value)}</span>
      <button
        type="button"
        onClick={(e) => { e.preventDefault(); e.stopPropagation(); setShown((s) => !s); }}
        className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-slate-400 transition hover:bg-slate-100 hover:text-brand-700"
        title={shown ? 'ซ่อนเลขบัตร' : 'แสดงเลขบัตร'}
        aria-label={shown ? 'ซ่อนเลขบัตร' : 'แสดงเลขบัตร'}
        aria-pressed={shown}
      >
        <Icon className="h-3.5 w-3.5" />
      </button>
    </span>
  );
}
