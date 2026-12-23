'use client';

/**
 * "เข้าอบรมและสอบ" from the login page (user, 23 ธ.ค. 2569): the visitor types the เลขเข้าอบรม printed on their บัตรเหลือง
 * and goes straight to their own training (/t/<link>?code=…). No login, no link to keep. When the same code is on two open
 * requests (codes are unique per request only) the page also asks for the เลขตรวจสอบ on the pass.
 */
import { ArrowRight, ChevronLeft, GraduationCap, Hash, KeyRound } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Brand } from '@/components/Brand';
import { Alert, Button, HeroDecor } from '@/components/ui';
import { api } from '@/lib/api';
import { withBase } from '@/lib/base-path';

export default function TrainByCodePage() {
  const [code, setCode] = useState('');
  const [checkNo, setCheckNo] = useState('');
  const [askNo, setAskNo] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function go(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const digits = code.replace(/\D/g, '');
    if (digits.length !== 6) return setError('กรอกเลขเข้าอบรม 6 หลักที่อยู่บนบัตร');
    if (askNo && !checkNo.trim()) return setError('กรอกเลขตรวจสอบบนบัตรด้วย');
    setBusy(true);
    try {
      const r = await api<{ token?: string; code?: string; needCheckNo?: boolean }>('/training/link/find', { body: { code: digits, ...(askNo && { checkNo }) } });
      if (r.needCheckNo) {
        setAskNo(true);
        setError('เลขนี้ตรงกับบัตรมากกว่า 1 ใบ — กรอกเลขตรวจสอบบนบัตรเพิ่มอีกช่อง');
        return;
      }
      window.location.href = withBase(`/t/${encodeURIComponent(r.token!)}?code=${r.code}`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-dvh flex-col bg-slate-50">
      <header className="relative overflow-hidden bg-gradient-to-br from-navy-900 via-navy-800 to-brand-600 px-4 pb-5 pt-3 text-white sm:px-6">
        <HeroDecor />
        <div className="relative mx-auto max-w-md">
          <Brand className="h-14" onDark />
          <div className="mt-3 flex items-start gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white/15 ring-1 ring-white/25"><GraduationCap className="h-6 w-6" /></span>
            <div>
              <div className="text-xs text-blue-100">บุคคลภายนอก · ไม่ต้องเข้าสู่ระบบ</div>
              <div className="text-lg font-bold leading-snug">เข้าอบรมและสอบ</div>
              <div className="mt-0.5 text-xs text-blue-100">อบรมความปลอดภัยก่อนเข้าโซนโรงงาน (ป้อม 2)</div>
            </div>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-md flex-1 p-4 sm:p-6">
        <form onSubmit={go} className="space-y-4 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
          <label className="block">
            <span className="flex items-center gap-1.5 text-sm font-semibold text-navy-800"><KeyRound className="h-4 w-4" />เลขเข้าอบรม 6 หลัก</span>
            <span className="text-xs text-slate-500">อยู่บนบัตรเหลือง ข้างชื่อของคุณ</span>
            <input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" autoFocus
              placeholder="______" className="mt-1.5 w-full rounded-xl border border-slate-300 px-4 py-3 text-center font-mono text-2xl tracking-[0.5em] focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200" />
          </label>
          {askNo && (
            <label className="block">
              <span className="flex items-center gap-1.5 text-sm font-semibold text-navy-800"><Hash className="h-4 w-4" />เลขตรวจสอบบนบัตร</span>
              <span className="text-xs text-slate-500">เช่น 2569/0091 (ใต้ QR)</span>
              <input value={checkNo} onChange={(e) => setCheckNo(e.target.value)} placeholder="2569/0091"
                className="mt-1.5 w-full rounded-xl border border-slate-300 px-4 py-3 text-center font-mono text-xl focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200" />
            </label>
          )}
          {error && <Alert>{error}</Alert>}
          <Button type="submit" loading={busy} className="w-full !py-3 text-base">เริ่มอบรม <ArrowRight className="h-4 w-4" /></Button>
          <ul className="list-disc space-y-0.5 pl-5 text-xs text-slate-500">
            <li>ดูคลิปความปลอดภัยให้จบ แล้วทำแบบทดสอบให้ผ่าน</li>
            <li>ผ่านแล้วแสดงบัตรให้ รปภ. ป้อม 2 สแกนได้เลย</li>
          </ul>
        </form>
        <Link href="/login" className="mt-4 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-700"><ChevronLeft className="h-4 w-4" />กลับหน้าเข้าสู่ระบบ</Link>
      </main>
    </div>
  );
}
