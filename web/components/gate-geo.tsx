'use client';

import { LocateFixed, MapPinOff, RefreshCw } from 'lucide-react';
import { useApi } from '@/lib/api';
import { fmtDistance, GATE_SHORT, locate, retryGeo, useGeoWatch, type Fence, type GateKey, type GeoState } from '@/lib/geo';
import { cx } from './ui';

type GateFence = Fence & { checked: boolean; maxAccuracy: number };

export type GateHere = {
  /** พื้นที่ป้อม is on and this user is checked (guards; not ADMIN). */
  checked: boolean;
  geo: GeoState;
  /** the gate the phone is in right now (null = outside / no usable reading) */
  gate: GateKey | null;
  distance: number | null;
  nearest: { gate: GateKey; distance: number } | null;
  /** reading exists but is too rough to decide */
  rough: boolean;
  maxAccuracy: number;
};

/** Where the guard is, when the location check is on (otherwise `checked` is false and the old gate choice applies). */
export function useGateHere(): GateHere {
  const { data } = useApi<GateFence>('/gate/geofence');
  const checked = !!data?.checked;
  const geo = useGeoWatch(checked);
  const maxAccuracy = data?.maxAccuracy ?? 150;
  if (!checked || !data || !geo.fix) return { checked, geo, gate: null, distance: null, nearest: null, rough: false, maxAccuracy };
  const rough = geo.fix.accuracy > maxAccuracy;
  const { inside, nearest } = locate(data, geo.fix);
  return { checked, geo, gate: rough ? null : inside?.gate ?? null, distance: rough ? null : inside?.distance ?? null, nearest, rough, maxAccuracy };
}

/** Big status strip on the guard page: which gate the phone is at, or why recording is blocked. */
export function GateHereBanner({ here }: { here: GateHere }) {
  if (!here.checked) return null;
  const { geo } = here;
  let tone = 'bg-slate-50 text-slate-700 ring-slate-200';
  let icon = <LocateFixed className="h-6 w-6 animate-pulse" />;
  let title = 'กำลังหาตำแหน่งของคุณ…';
  let sub = 'ต้องอยู่ในรัศมีป้อม 1 หรือป้อม 2 จึงสแกนและบันทึกเข้า-ออกได้';
  if (geo.status === 'denied' || geo.status === 'unsupported' || (geo.status === 'error' && !geo.fix)) {
    tone = 'bg-red-50 text-red-700 ring-red-200';
    icon = <MapPinOff className="h-6 w-6" />;
    title = 'ไม่ได้รับตำแหน่ง — สแกนและบันทึกเข้า-ออกไม่ได้';
    sub = geo.message ?? '';
  } else if (here.rough) {
    tone = 'bg-amber-50 text-amber-800 ring-amber-200';
    title = `สัญญาณ GPS ยังไม่แม่น (คลาด ~${Math.round(geo.fix!.accuracy)} ม.)`;
    sub = 'ลองออกไปที่โล่งสักครู่ ระบบจะอัปเดตเอง';
  } else if (here.gate) {
    tone = 'bg-green-50 text-green-800 ring-green-200';
    icon = <LocateFixed className="h-6 w-6" />;
    title = `คุณอยู่ที่ ${GATE_SHORT[here.gate]}`;
    sub = `ห่างจุดกลางป้อม ${fmtDistance(here.distance ?? 0)} · บันทึกเข้า-ออกจะเป็นของ${GATE_SHORT[here.gate]}`;
  } else if (geo.fix) {
    tone = 'bg-red-50 text-red-700 ring-red-200';
    icon = <MapPinOff className="h-6 w-6" />;
    title = 'อยู่นอกพื้นที่ป้อม — สแกน พิมพ์ค้นหา และบันทึกเข้า-ออกไม่ได้';
    sub = here.nearest ? `ห่าง${GATE_SHORT[here.nearest.gate]} ${fmtDistance(here.nearest.distance)} · เดินไปที่ป้อม 1 หรือป้อม 2` : 'ยังไม่ได้ตั้งพื้นที่ป้อม';
  }
  return (
    <div className={cx('flex items-center gap-3 rounded-2xl p-3 ring-1 sm:p-4', tone)}>
      <span className="shrink-0">{icon}</span>
      <div className="min-w-0 flex-1">
        <div className="text-base font-bold sm:text-lg">{title}</div>
        {sub && <div className="text-xs sm:text-sm">{sub}</div>}
      </div>
      {geo.status !== 'waiting' && !here.gate && (
        <button type="button" onClick={retryGeo} className="flex shrink-0 items-center gap-1 rounded-xl bg-white/80 px-3 py-2 text-sm font-medium shadow-sm ring-1 ring-black/5">
          <RefreshCw className="h-4 w-4" /> ลองใหม่
        </button>
      )}
    </div>
  );
}
