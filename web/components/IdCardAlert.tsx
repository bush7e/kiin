'use client';

import { IdCard } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fmtDateTime } from '@/lib/format';
import { Button, Modal } from './ui';

interface Latest {
  pending: number;
  items: { id: number; fullName: string; idCardCheckedAt: string; request: { requestNo: string; applicantOrg: string } }[];
}

const SEEN_KEY = 'svp_idcard_seen';

/**
 * HR pop-up (user, 12 ธ.ค. 2569): when a guard records someone's ID card at ป้อม 1, every HR screen pops up within ~15 s
 * with the names, and a button to the page where HR copies the data. Remembers per browser what was already shown.
 * On first use it pops up once if anything is still waiting.
 */
export function IdCardAlert() {
  const { hasRole, refreshTasks } = useAuth();
  const router = useRouter();
  const isHr = hasRole('HR');
  const [show, setShow] = useState<Latest | null>(null);

  const check = useCallback(async () => {
    const data = await api<Latest>('/id-cards/latest').catch(() => null);
    if (!data || !data.pending) return;
    const seen = localStorage.getItem(SEEN_KEY);
    const fresh = seen ? data.items.filter((i) => i.idCardCheckedAt > seen) : data.items;
    if (!seen || fresh.length) {
      setShow({ pending: data.pending, items: fresh });
      refreshTasks();
    }
  }, [refreshTasks]);

  useEffect(() => {
    if (!isHr) return;
    void check();
    const t = setInterval(check, 15_000);
    return () => clearInterval(t);
  }, [isHr, check]);

  if (!show) return null;
  const close = (go: boolean) => {
    localStorage.setItem(SEEN_KEY, new Date().toISOString());
    setShow(null);
    if (go) router.push('/id-cards');
  };
  return (
    <Modal open title="รปภ. บันทึกบัตรผู้เข้าพื้นที่" onClose={() => close(false)}>
      <div className="flex items-start gap-3">
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-brand-50 text-brand-600"><IdCard className="h-7 w-7" /></span>
        <div className="min-w-0">
          <p className="text-slate-700">
            มีข้อมูลบัตรที่ <b>รอ HR บันทึก {show.pending} คน</b>
          </p>
          {show.items.length > 0 && (
            <ul className="mt-2 space-y-1.5">
              {show.items.map((i) => (
                <li key={i.id} className="rounded-xl bg-slate-50 px-3 py-2 text-sm">
                  <b className="text-navy-800">{i.fullName}</b>
                  <div className="text-xs text-slate-500">{i.request.applicantOrg} · คำขอ {i.request.requestNo} · บันทึกที่ป้อม {fmtDateTime(i.idCardCheckedAt)}</div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
      <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button variant="outline" onClick={() => close(false)}>ไว้ทีหลัง</Button>
        <Button onClick={() => close(true)}><IdCard className="h-4 w-4" /> ไปหน้ากรอกข้อมูล</Button>
      </div>
    </Modal>
  );
}
