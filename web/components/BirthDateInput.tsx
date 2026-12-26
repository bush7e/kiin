'use client';

import { useEffect, useState } from 'react';
import { TH_MONTHS } from '@/lib/person-key';

/** วันเกิดแบบ 3 ช่อง (วัน / เดือน / ปี พ.ศ.) — easier than a calendar for dates decades back. Emits YYYY-MM-DD (ค.ศ.) or ''.
 *  `expiry`: same boxes for a card's expiry date (user, 26 ธ.ค. 2569) — years from 10 back to 15 ahead, nearest first. */
export function BirthDateInput({ value, onChange, expiry }: { value: string; onChange: (iso: string) => void; expiry?: boolean }) {
  const [y0, m0, d0] = value ? value.split('-').map(Number) : [0, 0, 0];
  const [parts, setParts] = useState({ d: d0 || 0, m: m0 || 0, y: y0 ? y0 + 543 : 0 });
  useEffect(() => {
    if (value) { const [y, m, d] = value.split('-').map(Number); setParts({ d, m, y: y + 543 }); }
    else setParts((p) => (p.d && p.m && p.y ? { d: 0, m: 0, y: 0 } : p)); // row removed above this one
  }, [value]);
  const thisYearBe = new Date().getFullYear() + 543;
  const years = expiry ? Array.from({ length: 26 }, (_, k) => thisYearBe - 10 + k) : Array.from({ length: 90 }, (_, k) => thisYearBe - 15 - k);
  if (parts.y && !years.includes(parts.y)) years.push(parts.y); // a read card year outside the list still shows
  const days = parts.m && parts.y ? new Date(parts.y - 543, parts.m, 0).getDate() : 31;
  const update = (p: Partial<typeof parts>) => {
    const n = { ...parts, ...p };
    if (n.d && n.m && n.y && n.d > new Date(n.y - 543, n.m, 0).getDate()) n.d = 0;
    setParts(n);
    onChange(n.d && n.m && n.y ? `${n.y - 543}-${String(n.m).padStart(2, '0')}-${String(n.d).padStart(2, '0')}` : '');
  };
  return (
    <div className="grid grid-cols-[4.5rem_1fr_5.5rem] gap-2">
      <select className="input px-2" aria-label="วันที่" value={parts.d || ''} onChange={(e) => update({ d: Number(e.target.value) })}>
        <option value="">วัน</option>
        {Array.from({ length: days }, (_, k) => <option key={k + 1} value={k + 1}>{k + 1}</option>)}
      </select>
      <select className="input px-2" aria-label="เดือน" value={parts.m || ''} onChange={(e) => update({ m: Number(e.target.value) })}>
        <option value="">เดือน</option>
        {TH_MONTHS.map((n, k) => <option key={n} value={k + 1}>{n}</option>)}
      </select>
      <select className="input px-2" aria-label="ปี พ.ศ." value={parts.y || ''} onChange={(e) => update({ y: Number(e.target.value) })}>
        <option value="">ปี พ.ศ.</option>
        {years.map((y) => <option key={y} value={y}>{y}</option>)}
      </select>
    </div>
  );
}
