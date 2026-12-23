'use client';

import { Eye, EyeOff, GraduationCap, Lock, ShieldCheck, Truck, User } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState, type FormEvent } from 'react';
import { Brand } from '@/components/Brand';
import { withBase } from '@/lib/base-path';
import { Alert, Button } from '@/components/ui';
import { api } from '@/lib/api';

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      await api('/auth/login', { body: { username, password } });
      const next = params.get('next');
      router.replace(next?.startsWith('/') && !next.startsWith('//') ? next : '/');
    } catch (err) {
      setError((err as Error).message);
      setLoading(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      {error && <Alert>{error}</Alert>}
      <label className="block">
        <span className="mb-1 block text-sm font-medium text-slate-700">รหัสพนักงาน</span>
        <div className="relative">
          <User className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input className="input pl-9" placeholder="เช่น 12345" autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} autoFocus required />
        </div>
      </label>
      <label className="block">
        <span className="mb-1 block text-sm font-medium text-slate-700">รหัสผ่าน</span>
        <div className="relative">
          <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input type={showPassword ? 'text' : 'password'} className="input pl-9 pr-10" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          <button
            type="button"
            onClick={() => setShowPassword((s) => !s)}
            className="absolute right-2 top-1.5 rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            aria-label={showPassword ? 'ซ่อนรหัสผ่าน' : 'แสดงรหัสผ่าน'}
            title={showPassword ? 'ซ่อนรหัสผ่าน' : 'แสดงรหัสผ่าน'}
          >
            {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        </div>
      </label>
      <Button type="submit" loading={loading} className="w-full py-2.5">
        เข้าสู่ระบบ
      </Button>
    </form>
  );
}

export default function LoginPage() {
  return (
    <main className="relative isolate flex min-h-screen items-center bg-navy-900 p-4 sm:p-8">
      {/* photo of the factory fills the page, text sits on it, the form floats on the right (user, 19 ธ.ค. 2569); fixed so it does not stretch when the phone page scrolls */}
      <div aria-hidden className="fixed inset-0 -z-10 bg-cover bg-[20%_70%] lg:bg-[center_70%]" style={{ backgroundImage: `url(${withBase('/login-bg.jpg')})` }}>
        {/* dark on the text side only, so the sky and the field keep their colours */}
        <div className="absolute inset-0 bg-[linear-gradient(105deg,rgb(18_12_58/0.88)_0%,rgb(30_20_95/0.62)_38%,rgb(60_40_170/0.18)_70%,transparent)] max-lg:bg-none max-lg:bg-navy-900/35" />
      </div>
      <div className="mx-auto grid w-full max-w-md items-center gap-12 lg:max-w-7xl lg:grid-cols-[minmax(0,1fr)_27rem] xl:gap-20">
        <div className="hidden text-white lg:block">
          <span className="flex h-16 w-16 items-center justify-center rounded-2xl bg-white/15 shadow-[inset_0_1px_0_rgb(255_255_255/0.3)] ring-1 ring-white/25 backdrop-blur-md"><ShieldCheck className="h-9 w-9" strokeWidth={1.75} /></span>
          <h2 className="mt-7 text-4xl font-bold leading-[1.35] drop-shadow-[0_2px_12px_rgb(18_12_58/0.5)] xl:text-5xl xl:leading-[1.35]">ระบบขออนุญาต<br />ให้บุคคลภายนอกเข้าพื้นที่</h2>
          <p className="mt-4 text-lg text-white/90 drop-shadow-[0_1px_6px_rgb(18_12_58/0.6)]">ปลอดภัย เป็นระบบ สนับสนุนการทำงาน ร่วมสร้างสภาพแวดล้อมที่ดี</p>
          <p className="mt-8 inline-flex items-center gap-3 text-lg font-semibold drop-shadow-[0_1px_6px_rgb(18_12_58/0.6)]"><span className="h-1 w-10 rounded-full bg-gradient-to-r from-fuchsia-500 to-pink-500" />ความปลอดภัย เริ่มต้นจากเรา</p>
        </div>
        <div className="rounded-[1.75rem] bg-white p-5 shadow-[0_30px_80px_-20px_rgb(18_12_58/0.55)] sm:p-8">
          <Brand className="h-16 sm:h-20" />
          <h1 className="mt-5 text-xl font-bold text-navy-800">เข้าสู่ระบบ</h1>
          <p className="mb-4 mt-1 text-sm text-slate-500">ใช้รหัสพนักงานและรหัสผ่านเดียวกับระบบ HR (CyberHRM)</p>
          <Suspense>
            <LoginForm />
          </Suspense>
          {/* บุคคลภายนอกยื่นเองที่ป้อม 1 (user, 18 ธ.ค. 2569) — no account needed */}
          <div className="mt-4 border-t border-slate-200 pt-4">
            <p className="mb-1 text-center text-sm font-semibold text-slate-600">สำหรับบุคคลภายนอก</p>
            <p className="mb-1 text-center text-xs text-slate-500">รถส่งของ · น้ำตาล/โมลาส/ไม้สับ · น้ำมัน/สารเคมี</p>
            <Link href="/self" className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-fuchsia-600 to-pink-600 px-4 py-2.5 text-base font-bold text-white shadow-md shadow-pink-600/25 transition hover:brightness-110">
              <Truck className="h-5 w-5" /> ยื่นขอเข้าพื้นที่
            </Link>
            {/* อบรมด้วยเลขเข้าอบรมบนบัตร (user, 23 ธ.ค. 2569) */}
            <p className="mb-1 mt-2.5 text-center text-xs text-slate-500">ทุกคนที่ได้บัตรเหลือง — ใช้เลขเข้าอบรมบนบัตร</p>
            <Link href="/train" className="flex w-full items-center justify-center gap-2 rounded-xl border-2 border-brand-600 bg-white px-4 py-2 text-base font-bold text-brand-700 transition hover:bg-brand-50">
              <GraduationCap className="h-5 w-5" /> เข้าอบรมและสอบ
            </Link>
          </div>
          <p className="mt-5 text-center text-xs text-slate-400">© 2026 บริษัท น้ำตาลสุรินทร์ จำกัด</p>
        </div>
      </div>
    </main>
  );
}
