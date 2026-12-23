'use client';

/**
 * What a visitor sees after scanning their own pass (บัตรเหลือง) with the phone camera (user, 23 ธ.ค. 2569: make the training
 * easier to reach). Lists the people on this pass; anyone not trained yet gets a "เริ่มอบรม" button that opens the training
 * with their code already filled in. No login. The guards' scanner reads the same QR as a pass, as before.
 */
import { CheckCircle2, CircleAlert, PlayCircle, ShieldCheck } from 'lucide-react';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Brand } from '@/components/Brand';
import { Alert, cx, HeroDecor, Spinner } from '@/components/ui';
import { api } from '@/lib/api';
import { withBase } from '@/lib/base-path';

interface PassInfo {
  requestNo: string;
  org: string;
  /** why the training cannot be done any more (closed request, visit over); null = open */
  closed: string | null;
  link: string | null;
  people: { fullName: string; setName: string | null; needs: boolean; passed: boolean; code: string | null }[];
}

export default function PassTrainingPage() {
  const { token } = useParams<{ token: string }>();
  const [info, setInfo] = useState<PassInfo | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<PassInfo>(`/training/pass/${encodeURIComponent(token)}`).then(setInfo, (e) => setError((e as Error).message));
  }, [token]);

  const need = info?.people.filter((p) => p.needs) ?? [];
  const left = need.filter((p) => !p.passed);
  const startUrl = (code: string) => withBase(`/t/${encodeURIComponent(info!.link!)}?code=${code}`);

  return (
    <div className="flex min-h-dvh flex-col bg-slate-50">
      <header className="relative overflow-hidden bg-gradient-to-br from-navy-900 via-navy-800 to-brand-600 px-4 pb-5 pt-3 text-white sm:px-6">
        <HeroDecor />
        <div className="relative mx-auto max-w-xl">
          <Brand className="h-14" onDark />
          <div className="mt-3 flex items-start gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white/15 ring-1 ring-white/25"><ShieldCheck className="h-6 w-6" /></span>
            <div className="min-w-0 flex-1">
              <div className="text-xs text-blue-100">บัตรผ่าน {info?.requestNo ?? ''}</div>
              <div className="text-lg font-bold leading-snug">อบรมความปลอดภัยก่อนเข้าโซนโรงงาน</div>
              {info && <div className="mt-0.5 text-xs text-blue-100">{info.org}</div>}
            </div>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-xl flex-1 p-4 sm:p-6">
        {error && <Alert>{error}</Alert>}
        {!info && !error && <Spinner />}
        {info && (
          <div className="space-y-4">
            {!need.length ? (
              <Alert kind="success">บัตรนี้ไม่ต้องอบรม — แสดงบัตรให้ รปภ. สแกนที่ป้อมได้เลย</Alert>
            ) : !left.length ? (
              <Alert kind="success">ทุกคนในบัตรนี้อบรมผ่านแล้ว — แสดงบัตรให้ รปภ. ป้อม 2 สแกนได้เลย</Alert>
            ) : info.closed ? (
              <Alert>{info.closed}</Alert>
            ) : (
              <p className="text-sm text-slate-600">กด <b>เริ่มอบรม</b> ที่ชื่อของคุณ ดูคลิปและทำแบบทดสอบให้ผ่าน แล้วแสดงบัตรให้ รปภ. ป้อม 2 สแกนอีกครั้ง</p>
            )}
            <ul className="divide-y divide-slate-100 overflow-hidden rounded-2xl bg-white ring-1 ring-slate-200">
              {info.people.map((p) => (
                <li key={p.fullName} className="flex flex-wrap items-center gap-3 px-4 py-3">
                  <div className="min-w-0 flex-1 basis-40">
                    <div className="font-semibold text-navy-800">{p.fullName}</div>
                    <div className="text-xs text-slate-500">{p.needs ? p.setName : 'ไม่ต้องอบรม (โซนออฟฟิศ)'}</div>
                  </div>
                  {p.needs && p.passed && <span className="inline-flex items-center gap-1 text-sm font-semibold text-green-700"><CheckCircle2 className="h-4 w-4" />อบรมผ่านแล้ว</span>}
                  {p.needs && !p.passed && p.code && info.link && !info.closed && (
                    <a href={startUrl(p.code)} className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-4 py-2 text-sm font-bold text-white hover:bg-brand-700">
                      <PlayCircle className="h-4 w-4" />เริ่มอบรม
                    </a>
                  )}
                  {p.needs && !p.passed && (!p.code || info.closed) && <span className={cx('inline-flex items-center gap-1 text-sm font-semibold text-amber-700')}><CircleAlert className="h-4 w-4" />ยังไม่อบรม</span>}
                </li>
              ))}
            </ul>
          </div>
        )}
      </main>
    </div>
  );
}
