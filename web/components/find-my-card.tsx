'use client';

import { ChevronRight, QrCode, Search } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { BirthDateInput } from '@/components/BirthDateInput';
import { Alert, Button, Field } from '@/components/ui';
import { api } from '@/lib/api';
import { fmtDate } from '@/lib/format';

interface Found { token: string; requestNo: string; job: string | null; plate: string | null; dateTo: string }

/**
 * "ค้นหาบัตรของฉัน" on /self (user, 21 ธ.ค. 2569): a driver who lost the page or changed phones gets the same QR card back.
 * Name + birth date, because the card opens without a login — a name alone would hand it to anybody.
 */
export function FindMyCard() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [first, setFirst] = useState('');
  const [last, setLast] = useState('');
  const [birthDate, setBirthDate] = useState('');
  const [found, setFound] = useState<Found[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function search(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setFound(null);
    if (!first.trim() || !last.trim()) return setError('กรุณากรอกชื่อและนามสกุล');
    if (!birthDate) return setError('กรุณาเลือกวันเกิดให้ครบ (วัน / เดือน / ปี)');
    setBusy(true);
    try {
      const { cards } = await api<{ cards: Found[] }>('/self/find', { body: { fullName: `${first} ${last}`, birthDate } });
      if (cards.length === 1) return router.push(`/self/${cards[0].token}`);
      setFound(cards);
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  }

  return (
    <section className="rounded-3xl bg-white p-3 shadow-sm ring-1 ring-slate-200">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex w-full items-center gap-3 rounded-2xl px-2 py-1.5 text-left hover:bg-slate-50">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-brand-50 text-brand-700"><QrCode className="h-6 w-6" /></span>
        <span className="min-w-0 flex-1">
          <span className="block font-bold text-navy-800">เคยยื่นแล้ว? ค้นหาบัตรของฉัน</span>
          <span className="block text-sm text-slate-500">ลืมบันทึกบัตร หรือเปลี่ยนเครื่องใหม่ ไม่ต้องกรอกใหม่</span>
        </span>
        <ChevronRight className={`h-5 w-5 shrink-0 text-slate-400 transition-transform ${open ? 'rotate-90' : ''}`} />
      </button>

      {open && (
        <form onSubmit={search} className="space-y-3 px-2 pb-2 pt-3">
          {error && <Alert>{error}</Alert>}
          <Field label="ชื่อ / นามสกุล" required hint="ไม่ต้องใส่คำนำหน้า">
            <div className="grid grid-cols-2 gap-2">
              <input className="input text-base" aria-label="ชื่อ (ค้นหาบัตร)" placeholder="ชื่อ" value={first} onChange={(e) => setFirst(e.target.value)} maxLength={70} />
              <input className="input text-base" aria-label="นามสกุล (ค้นหาบัตร)" placeholder="นามสกุล" value={last} onChange={(e) => setLast(e.target.value)} maxLength={70} />
            </div>
          </Field>
          <Field label="วันเกิด" required hint="ใช้ยืนยันว่าเป็นเจ้าของบัตร">
            <BirthDateInput value={birthDate} onChange={setBirthDate} />
          </Field>
          <Button type="submit" className="w-full py-3 text-base" loading={busy}><Search className="h-5 w-5" /> ค้นหาบัตร</Button>

          {found?.length === 0 && (
            <Alert kind="warning"><b>ไม่พบบัตรที่ยังใช้ได้</b> — ตรวจชื่อ นามสกุล และวันเกิดให้ตรงกับที่เคยกรอก ถ้าบัตรหมดอายุแล้ว กรอกแบบฟอร์มด้านล่างเพื่อยื่นใหม่</Alert>
          )}
          {!!found?.length && (
            <div className="space-y-2">
              <div className="text-sm font-semibold text-slate-700">พบ {found.length} ใบ เลือกใบที่ตรงกับรถที่มา</div>
              {found.map((c) => (
                <Link key={c.token} href={`/self/${c.token}`} className="flex items-center gap-3 rounded-2xl bg-slate-50 px-4 py-3 ring-1 ring-slate-200 hover:bg-brand-50">
                  <span className="min-w-0 flex-1">
                    <span className="block font-bold text-navy-800">{c.plate ?? 'ไม่มีรถ'}</span>
                    <span className="block text-sm text-slate-600">{c.job ?? '-'} · {c.requestNo}</span>
                    <span className="block text-sm text-green-700">ใช้ได้ถึง {fmtDate(c.dateTo)}</span>
                  </span>
                  <ChevronRight className="h-5 w-5 shrink-0 text-slate-400" />
                </Link>
              ))}
            </div>
          )}
        </form>
      )}
    </section>
  );
}
