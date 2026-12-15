'use client';

import { AlertTriangle, Car, Timer } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { CarClock, CarContacts } from './gate-shared';
import { cx } from './ui';
import { api } from '@/lib/api';
import { useNow } from '@/lib/clock';
import { fmtTime } from '@/lib/format';
import { geoBody } from '@/lib/geo';

export interface FactoryCar {
  id: number;
  plate: string;
  factoryInAt: string;
  minutes: number;
  leftMin: number;
  over: boolean;
  request: { id: number; requestNo: string; applicantOrg: string; applicantName: string; applicantPhone: string | null; requester: { fullName: string; phone: string | null } };
  riders: string[];
  pastPlate: number;
  pastOrg: number;
}

/**
 * รถที่อยู่ในโซนโรงงานตอนนี้ (user, 14 ธ.ค. 2569): each car has 60 minutes from its first rider's ป้อม 2 entry.
 * Only for a guard at ป้อม 2 and ธุรการ (user, 15 ธ.ค. 2569) — the server checks the gate from the phone's position; the countdown ticks every second; the list refreshes every 30 s (and when `refreshKey` changes).
 */
export function FactoryCarsPanel({ refreshKey, onOpen, hideWhenEmpty = true }: { refreshKey?: unknown; onOpen?: (requestId: number) => void; hideWhenEmpty?: boolean }) {
  const [data, setData] = useState<FactoryCar[] | null>(null);
  const reload = useCallback(async () => {
    const q = new URLSearchParams({ gate: 'FACTORY', ...Object.fromEntries(Object.entries(geoBody()).map(([k, v]) => [k, String(v)])) });
    await api<FactoryCar[]>(`/gate/factory-cars?${q}`).then(setData, () => undefined);
  }, []);
  useEffect(() => {
    void reload();
  }, [reload]);
  const now = useNow(!!data?.length);
  useEffect(() => {
    const t = setInterval(() => void reload(), 30_000);
    return () => clearInterval(t);
  }, [reload]);
  useEffect(() => {
    if (refreshKey !== undefined) void reload();
  }, [refreshKey, reload]);
  if (!data || (hideWhenEmpty && !data.length)) return null;
  // worked out from the live clock so the card turns red the moment the time is up
  const isOver = (c: FactoryCar) => now - new Date(c.factoryInAt).getTime() >= (c.minutes + c.leftMin) * 60_000;
  const over = data.filter(isOver).length;
  return (
    <section className={cx('rounded-3xl border p-4 shadow-sm', over ? 'border-red-300 bg-red-50/60' : 'border-violet-200 bg-violet-50/50')}>
      <h2 className="flex flex-wrap items-center gap-2 font-bold text-navy-800">
        <Timer className={cx('h-5 w-5', over ? 'text-red-600' : 'text-violet-600')} /> รถในโซนโรงงาน (ป้อม 2) {data.length} คัน
        <span className="text-xs font-medium text-slate-500">ต้องออกภายใน 60 นาทีหลังบันทึกเข้า</span>
        {over > 0 && <span className="rounded-full bg-red-600 px-2.5 py-0.5 text-xs font-bold text-white">เกินเวลา {over} คัน</span>}
      </h2>
      {!data.length ? (
        <p className="mt-2 text-sm text-slate-500">ไม่มีรถอยู่ในโซนโรงงาน</p>
      ) : (
        <ul className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {data.map((c) => (
            <li key={c.id} className={cx('rounded-2xl bg-white ring-1 transition', isOver(c) ? 'ring-2 ring-red-400' : 'ring-slate-200', onOpen && 'hover:shadow-md')}>
              <button
                type="button"
                onClick={onOpen ? () => onOpen(c.request.id) : undefined}
                className="w-full px-3.5 py-2.5 text-left"
              >
                <div className="flex items-center gap-2">
                  <Car className="h-5 w-5 text-slate-500" />
                  <b className="text-lg text-navy-800">{c.plate}</b>
                  <span className="ml-auto text-xs text-slate-500">เข้า {fmtTime(c.factoryInAt)} น.</span>
                </div>
                <div className="truncate text-sm font-medium text-slate-700">{c.request.applicantOrg} <span className="text-xs text-slate-500">· {c.request.requestNo}</span></div>
                {!!c.riders.length && <div className="truncate text-xs text-slate-500">ในรถ: {c.riders.join(', ')}</div>}
                <CarClock since={c.factoryInAt} limit={c.minutes + c.leftMin} big className="mt-2" />
                {(c.pastPlate > 0 || c.pastOrg > 0) && (
                  <div className="mt-1.5 flex items-center gap-1 text-xs font-semibold text-red-700">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" /> เคยเกินเวลา{c.pastPlate ? ` · รถคันนี้ ${c.pastPlate} ครั้ง` : ''}{c.pastOrg ? ` · บริษัทนี้ ${c.pastOrg} ครั้ง` : ''}
                  </div>
                )}
              </button>
              {/* outside the button: the numbers are links of their own */}
              <CarContacts since={c.factoryInAt} limit={c.minutes + c.leftMin} visitor={{ name: c.request.applicantName, phone: c.request.applicantPhone }} host={c.request.requester} className="mx-3.5 mb-3" />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
