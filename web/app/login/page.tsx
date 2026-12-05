'use client';

import { Eye, EyeOff, Lock, ShieldCheck, User } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState, type FormEvent } from 'react';
import { Brand } from '@/components/Brand';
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
          <User className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input className="input pl-9" placeholder="เช่น 12345" autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} autoFocus required />
        </div>
      </label>
      <label className="block">
        <span className="mb-1 block text-sm font-medium text-slate-700">รหัสผ่าน</span>
        <div className="relative">
          <Lock className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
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
    <main className="flex min-h-screen items-center justify-center bg-gradient-to-br from-navy-900 via-navy-800 to-brand-700 p-4">
      <div className="grid w-full max-w-4xl overflow-hidden rounded-[2rem] bg-white shadow-2xl md:grid-cols-2">
        <div className="hidden flex-col justify-between bg-gradient-to-br from-navy-900 via-navy-800 to-brand-600 p-10 text-white md:flex">
          <div>
            <ShieldCheck className="h-12 w-12 opacity-90" />
            <h2 className="mt-6 text-2xl font-bold leading-snug">ระบบขออนุญาตให้บุคคลภายนอก<br />เข้าพื้นที่ในเขตโรงงาน</h2>
            <p className="mt-3 text-sm text-blue-100">ปลอดภัย เป็นระบบ สนับสนุนการทำงาน ร่วมสร้างสภาพแวดล้อมที่ดี</p>
          </div>
          <p className="text-lg font-semibold italic text-blue-100">“ความปลอดภัย เริ่มต้นจากเรา”</p>
        </div>
        <div className="p-8 sm:p-10">
          <Brand nameFrom="always" className="h-12" />
          <h1 className="mt-8 text-xl font-bold text-navy-800">เข้าสู่ระบบ</h1>
          <p className="mb-6 mt-1 text-sm text-slate-500">ใช้รหัสพนักงานและรหัสผ่านเดียวกับระบบ HR (CyberHRM)</p>
          <Suspense>
            <LoginForm />
          </Suspense>
          <p className="mt-8 text-center text-xs text-slate-400">© 2026 บริษัท น้ำตาลสุรินทร์ จำกัด</p>
        </div>
      </div>
    </main>
  );
}
