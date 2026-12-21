'use client';

import { BadgeCheck, BookOpen, ClipboardCheck, Download, Eye, FilePlus2, ScanLine, Settings, ShieldCheck, Smartphone, Truck, X, type LucideIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useAuth } from '@/lib/auth';
import { withBase } from '@/lib/base-path';
import type { RoleCode } from '@/lib/types';
import { cx } from './ui';

// One picture manual per role, in web/public/manuals (served without login: they hold only made-up names).
const MANUALS: { file: string; label: string; desc: string; icon: LucideIcon; color: string; role: RoleCode }[] = [
  { file: 'approver', label: 'ผู้จัดการฝ่าย', desc: 'ตรวจและอนุมัติคำขอ', icon: BadgeCheck, color: 'bg-violet-600', role: 'APPROVER' },
  { file: 'hr', label: 'HR', desc: 'อนุมัติ ข้อมูลบัตร ปัญหาขาออก', icon: ClipboardCheck, color: 'bg-green-700', role: 'HR' },
  { file: 'safety', label: 'จป.', desc: 'ประเมินความเสี่ยง', icon: ShieldCheck, color: 'bg-amber-700', role: 'SAFETY' },
  { file: 'security', label: 'รปภ.', desc: 'ตรวจเข้า-ออก ป้อม 1 และป้อม 2', icon: ScanLine, color: 'bg-slate-700', role: 'SECURITY' },
  { file: 'security-android', label: 'ติดตั้งแอป รปภ.', desc: 'มือถือ Android ทำครั้งเดียว', icon: Download, color: 'bg-indigo-600', role: 'SECURITY' },
  { file: 'driver', label: 'คนขับรถยื่นเอง', desc: 'ใช้แนะนำคนขับที่ป้อม 1', icon: Truck, color: 'bg-fuchsia-600', role: 'SECURITY' },
  { file: 'clerk', label: 'ธุรการ', desc: 'ติดตามรถและเวลา 60 นาที', icon: Truck, color: 'bg-teal-600', role: 'CLERK' },
  { file: 'tracker', label: 'ผู้ติดตามคำขอ', desc: 'ดูความคืบหน้าของหน่วยงาน', icon: Eye, color: 'bg-violet-700', role: 'TRACKER' },
  { file: 'admin', label: 'ผู้ดูแลระบบ', desc: 'เพิ่มคน ให้สิทธิ์ ตั้งค่า', icon: Settings, color: 'bg-rose-700', role: 'ADMIN' },
  { file: 'requester', label: 'ผู้ขออนุญาต', desc: 'ยื่นคำขอ ส่งลิงก์ ส่งบัตร QR', icon: FilePlus2, color: 'bg-sky-600', role: 'REQUESTER' },
  { file: 'visitor', label: 'บุคคลภายนอก', desc: 'ส่งให้ผู้มาเยือน กรอกลิงก์ ทำอบรม', icon: Smartphone, color: 'bg-emerald-700', role: 'REQUESTER' },
];

/** "คู่มือ" button in the top bar: the manuals of this person's own roles (ADMIN sees all of them). */
export function Manuals() {
  const { hasRole } = useAuth();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const mine = MANUALS.filter((m) => hasRole(m.role));

  useEffect(() => {
    if (!open) return;
    const outside = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', outside);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', outside);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);

  if (!mine.length) return null;

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-label="คู่มือการใช้งาน"
        title="คู่มือการใช้งาน"
        className="flex items-center gap-1.5 rounded-full p-2 text-sm font-semibold text-white transition hover:bg-white/10 sm:bg-white/10 sm:px-3.5 sm:ring-1 sm:ring-white/15 sm:hover:bg-white/20"
      >
        <BookOpen className="h-6 w-6 sm:h-5 sm:w-5" />
        <span className="hidden sm:inline">คู่มือ</span>
      </button>
      {open && (
        <div className="fixed inset-x-3 top-[4.25rem] rounded-2xl border border-slate-200 bg-white p-3 shadow-xl sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-[26rem]">
          <div className="mb-2.5 flex items-center justify-between pl-1">
            <span className="font-semibold text-navy-800">คู่มือการใช้งาน</span>
            <button type="button" onClick={() => setOpen(false)} aria-label="ปิด" className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"><X className="h-4 w-4" /></button>
          </div>
          <div className={cx('grid max-h-[70vh] gap-2 overflow-y-auto', mine.length > 1 && 'grid-cols-2')}>
            {mine.map((m) => (
              <a
                key={m.file}
                href={withBase(`/manuals/${m.file}.pdf`)}
                target="_blank"
                rel="noopener"
                onClick={() => setOpen(false)}
                className="flex flex-col items-center rounded-xl border border-slate-200 px-2 py-3.5 text-center transition hover:border-brand-400 hover:bg-brand-50"
              >
                <span className={cx('flex h-12 w-12 items-center justify-center rounded-2xl text-white', m.color)}><m.icon className="h-6 w-6" /></span>
                <span className="mt-2 text-sm font-bold text-navy-800">{m.label}</span>
                <span className="mt-0.5 text-xs text-slate-500">{m.desc}</span>
              </a>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
