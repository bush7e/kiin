'use client';

import { AlertTriangle, Car, Timer } from 'lucide-react';
import { useEffect } from 'react';
import { CarClock } from './gate-shared';
import { cx } from './ui';
import { useApi } from '@/lib/api';
import { fmtTime } from '@/lib/format';

export interface FactoryCar {
  id: number;
  plate: string;
  factoryInAt: string;
  minutes: number;
  leftMin: number;
  over: boolean;
  request: { id: number; requestNo: string; applicantOrg: string };
  riders: string[];
  pastPlate: number;
  pastOrg: number;
}

/**
 * รถที่อยู่ในโซนโรงงานตอนนี้ (user, 14 ธ.ค. 2569): each car has 60 minutes from its first rider's ป้อม 2 entry.
 * Shown on the guard console and the ธุรการ page; refreshes every 30 s (and when `refreshKey` changes).
 */
export function FactoryCarsPanel({ refreshKey, onOpen, hideWhenEmpty = true }: { refreshKey?: unknown; onOpen?: (requestId: number) => void; hideWhenEmpty?: boolean }) {
  const { data, reload } = useApi<FactoryCar[]>('/gate/factory-cars');
  useEffect(() => {
    const t = setInterval(() => void reload(), 30_000);
    return () => clearInterval(t);
  }, [reload]);
  useEffect(() => {
    if (refreshKey !== undefined) void reload();
  }, [refreshKey, reload]);
  if (!data || (hideWhenEmpty && !data.length)) return null;
  const over = data.filter((c) => c.over).length;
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
            <li key={c.id}>
              <button
                type="button"
                onClick={onOpen ? () => onOpen(c.request.id) : undefined}
                className={cx('w-full rounded-2xl bg-white px-3.5 py-2.5 text-left ring-1 transition', c.over ? 'ring-2 ring-red-400' : 'ring-slate-200', onOpen && 'hover:shadow-md')}
              >
                <div className="flex items-center gap-2">
                  <Car className="h-5 w-5 text-slate-500" />
                  <b className="text-lg text-navy-800">{c.plate}</b>
                  <span className="ml-auto text-xs text-slate-500">เข้า {fmtTime(c.factoryInAt)} น.</span>
                </div>
                <div className="truncate text-sm font-medium text-slate-700">{c.request.applicantOrg} <span className="text-xs text-slate-500">· {c.request.requestNo}</span></div>
                {!!c.riders.length && <div className="truncate text-xs text-slate-500">ในรถ: {c.riders.join(', ')}</div>}
                <CarClock minutes={c.minutes} className="mt-1.5" />
                {(c.pastPlate > 0 || c.pastOrg > 0) && (
                  <div className="mt-1.5 flex items-center gap-1 text-xs font-semibold text-red-700">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" /> เคยเกินเวลา{c.pastPlate ? ` · รถคันนี้ ${c.pastPlate} ครั้ง` : ''}{c.pastOrg ? ` · บริษัทนี้ ${c.pastOrg} ครั้ง` : ''}
                  </div>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
