'use client';

import { CalendarDays, Car, Download, IdCard, Info, MapPin, ScanLine, Send, Share2, ShieldCheck, Users } from 'lucide-react';
import { Brand } from '@/components/Brand';
import { use } from 'react';
import { PassActions, PassCard, PassRow } from '@/components/pass-card';
import { passOrder } from '@/lib/pass-order';
import { zoneCard } from '@/components/zone-card';
import { Alert, cx, Spinner } from '@/components/ui';
import { useApi } from '@/lib/api';
import { fmtDateTime, fmtVisitDate, fmtWindow } from '@/lib/format';
import type { RequestDetail } from '@/lib/types';

/** One QR pass per request (the whole party) — print, or save as an image and send to the group leader. */
export default function PassesPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { data: r, error } = useApi<RequestDetail>(`/requests/${id}`);
  if (error) return <div className="p-6"><Alert>{error}</Alert></div>;
  if (!r) return <Spinner />;
  const visitors = r.visitors.filter((v) => v.qrToken);
  if (!visitors.length || !r.groupToken) return <div className="p-6"><Alert kind="warning">คำขอนี้ยังไม่ได้ออกบัตรผ่าน</Alert></div>;
  const zoneOf = (z: boolean | null | undefined) => z ?? r.factoryAccess ?? false;
  // บัตรผ่าน 1 ใบต่อรถ 1 คัน (user, 14 ธ.ค. 2569) — the QR opens that car's riders at the gate; people without a car keep their own pass.
  const cars = (r.vehicles ?? []).filter((c) => c.passToken);
  const unsorted = [
    ...cars.map((c, i) => {
      const people = visitors.filter((v) => v.vehicleId === c.id);
      return { id: `pass-car-${c.id}`, token: c.passToken!, zone: zoneOf(c.factoryAccess), plate: c.plate, people, note: `รถคันที่ ${i + 1} จาก ${cars.length} · คนในรถ ${people.length} คน`, file: c.plate };
    }),
    // every person; passOrder below keeps only those who get their own pass
    ...visitors.map((v) => ({ id: `pass-person-${v.id}`, token: v.qrToken!, zone: zoneOf(v.factoryAccess), plate: null, people: [v], note: 'ไม่ได้นำรถเข้ามา · บัตรรายคน', file: v.fullName })),
  ];
  // passes in the same order the gate uses for "2569/0029-2" (lib/pass-order.ts), numbered 1..n (user, 18 ธ.ค. 2569)
  const order = passOrder(cars, visitors).map((p) => `pass-${p.kind}-${p.id}`);
  const passes = order.map((id) => unsorted.find((p) => p.id === id)!).filter(Boolean).map((p, i, all) => ({
    ...p,
    checkNo: all.length > 1 ? `${r.requestNo}-${i + 1}` : r.requestNo,
    passLabel: all.length > 1 ? `ใบที่ ${i + 1} จาก ${all.length}` : undefined,
  }));
  // 2+ passes: on wide screens 2 cards side by side + the help column, so 2 passes fit without scrolling (user, 18 ธ.ค. 2569)
  // 3+ passes: 2 per row on lg, 3 per row on xl (user, 18 ธ.ค. 2569 — example with 6 passes)
  const many = passes.length > 2;
  const wide = passes.length > 1;
  const width = wide ? 'max-w-5xl xl:max-w-[84rem]' : 'max-w-5xl';
  // cards shown at 60% on lg+ (user, 18 ธ.ค. 2569: smaller again); tracks = n × 14.4rem card + gaps
  const tracks = many ? 'lg:grid-cols-[30.5rem_1fr] xl:grid-cols-[46rem_1fr]' : wide ? 'lg:grid-cols-[14.5rem_1fr] xl:grid-cols-[30.5rem_1fr]' : 'lg:grid-cols-[14.5rem_1fr]';
  const cardCols = many ? 'lg:grid-cols-2 xl:grid-cols-3' : wide ? 'xl:grid-cols-2' : '';
  const title = <>บัตรผ่านเข้าพื้นที่ · คำขอ {r.requestNo}</>;
  const sub = <>บัตร 1 ใบต่อรถ 1 คัน (สีตามโซนของรถ) — ส่งให้คนขับรถแต่ละคัน · คนที่ไม่ได้นำรถมาได้บัตรรายคน ({passes.length} ใบ)</>;

  return (
    <div className="min-h-screen bg-gradient-to-b from-brand-50 to-slate-200 pb-5 print:bg-white print:py-0">
      {/* dark band like the visitor's own page /self/[token] (user, 18 ธ.ค. 2569) */}
      <header className="no-print bg-gradient-to-br from-navy-900 via-navy-800 to-brand-700 px-4 pb-10 pt-4 text-white lg:pb-4">
        <div className={cx('mx-auto', width)}>
          <div className="grid grid-cols-[auto_1fr] items-center gap-x-3.5 gap-y-2 sm:gap-x-5 sm:gap-y-0">
            <span className="sm:row-span-2"><Brand onDark className="h-14 sm:h-16" /></span>
            <h1 className="flex items-center gap-2 text-xl font-extrabold sm:text-2xl leading-snug sm:self-end"><IdCard className="h-7 w-7 shrink-0 max-sm:hidden" /> <span>{title}</span></h1>
            <p className="col-span-2 text-sm text-blue-100 sm:col-span-1 sm:self-start">{sub}</p>
          </div>
        </div>
      </header>

      <div className={cx('relative mx-auto -mt-6 px-4 print:mt-0 lg:mt-6 lg:grid lg:items-start lg:gap-8 print:block print:max-w-[210mm] print:px-0', width, tracks)}>
      <div className={cx('grid grid-cols-1 justify-items-center gap-5 print:grid-cols-2 print:gap-4', cardCols)}>
        {/* on computers the cards are shown at 72% (user, 18 ธ.ค. 2569) — the saved image and the print stay full size */}
        {passes.map((p) => (
        <div key={p.id} className="flex w-full flex-col items-center gap-2 break-inside-avoid lg:[zoom:0.6] print:[zoom:1]">
          <PassCard cardId={p.id} requestNo={r.requestNo} checkNo={p.checkNo} passLabel={p.passLabel} org={r.applicantOrg} note={p.note} token={p.token} zone={p.zone} plate={p.plate}
            people={p.people.map((v) => ({ key: v.id, fullName: v.fullName, position: v.position }))}
            photoRequested={r.photoRequested} risk={r.assessments[0]?.riskLevel}
            rows={<>
              <PassRow label="วัน-เวลา">{fmtVisitDate(r)} · {fmtWindow(r)}</PassRow>
              <PassRow label="ผู้พาเข้า">{r.requester.fullName}{r.requester.phone && <span className="font-normal text-slate-500"> · โทร {r.requester.phone}</span>}</PassRow>
              <PassRow label="พื้นที่">
                <span className="flex flex-wrap gap-1">
                  {r.areas.map((a) => <span key={a.area.id} className="rounded-md bg-brand-50 px-2 py-0.5 text-xs font-medium text-brand-700">{a.area.name}</span>)}
                  {r.areaOther && <span className="rounded-md bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800">อื่นๆ: {r.areaOther}</span>}
                </span>
              </PassRow>
            </>} />
          <PassActions cardId={p.id} fileName={`บัตรผ่าน-${r.requestNo.replace('/', '-')}-${p.file}`} />
        </div>
        ))}
      </div>

      <aside className="@container no-print mt-6 space-y-3 lg:sticky lg:top-6 lg:mt-0">
        {/* short, scannable help column (user, 18 ธ.ค. 2569) */}
        <section className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
          <h2 className="flex items-center gap-2 font-semibold text-navy-800"><Share2 className="h-5 w-5 text-brand-600" /> ส่งบัตรให้ผู้เข้าพื้นที่</h2>
          <ol className="mt-3 grid gap-2 @lg:grid-cols-3">
            {([
              [Download, 'กด บันทึกรูป / ส่งต่อ', 'ใต้บัตรแต่ละใบ'],
              [Send, cars.length ? 'ส่งให้คนขับคันนั้น' : 'ส่งให้ผู้ถือบัตร', cars.length ? 'บัตร 1 ใบ ต่อรถ 1 คัน' : 'บัตรรายคน'],
              [ScanLine, 'โชว์ QR ที่ป้อม', 'ทั้งตอนเข้าและออก'],
            ] as const).map(([Icon, t, d], i) => (
              <li key={i} className="flex items-start gap-2 rounded-xl bg-brand-50/60 p-2.5 ring-1 ring-brand-100">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-600 text-xs font-bold text-white">{i + 1}</span>
                <span className="min-w-0">
                  <span className="flex items-center gap-1 text-sm font-semibold text-navy-800"><Icon className="h-4 w-4 shrink-0 text-brand-600" /> {t}</span>
                  <span className="block text-xs text-slate-500">{d}</span>
                </span>
              </li>
            ))}
          </ol>
        </section>

        <section className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
          <h2 className="flex flex-wrap items-baseline gap-x-2 font-semibold text-navy-800">
            <span className="flex items-center gap-2"><Users className="h-5 w-5 text-brand-600" /> {r.applicantOrg}</span>
            <span className="text-xs font-normal text-slate-500">คำขอ {r.requestNo}</span>
          </h2>
          <ul className="mt-3 grid gap-x-4 gap-y-2 text-sm @md:grid-cols-2">
            {([
              [CalendarDays, `${fmtVisitDate(r)} · ${fmtWindow(r)}`],
              [Car, cars.length ? cars.map((c) => `${c.plate} (${zoneCard(zoneOf(c.factoryAccess))!.name})`).join(', ') : 'ไม่ได้นำรถเข้ามา'],
              [MapPin, [...r.areas.map((a) => a.area.name), ...(r.areaOther ? [`อื่นๆ: ${r.areaOther}`] : [])].join(', ') || '-'],
              [ShieldCheck, r.factoryAccess === false ? 'โซนออฟฟิศเท่านั้น (ป้อม 1)' : 'มีคนเข้าโซนโรงงาน (ป้อม 2)'],
            ] as const).map(([Icon, v], i) => (
              <li key={i} className="flex items-start gap-2"><Icon className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" /><span className="min-w-0 font-medium text-slate-800">{v}</span></li>
            ))}
          </ul>
          <div className="mt-3 flex flex-wrap gap-1.5 border-t border-slate-100 pt-3">
            <span className="mr-1 self-center text-xs text-slate-500">ผู้เข้าพื้นที่ {visitors.length} คน:</span>
            {visitors.map((v) => (
              <span key={v.id} className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700" title={v.position ?? undefined}>{v.fullName}</span>
            ))}
          </div>
          {r.approver && <p className="mt-2 text-xs text-slate-400">อนุมัติโดย {r.approver.fullName}{r.approvedAt ? ` · ${fmtDateTime(r.approvedAt)}` : ''}</p>}
        </section>

        <section className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <h2 className="flex items-center gap-2 font-semibold"><Info className="h-5 w-5 text-amber-600" /> ข้อควรรู้</h2>
          <ul className="mt-2 list-disc space-y-1 pl-6 marker:text-amber-500">
            {passes.some((p) => p.zone) && <li><b>บัตรเหลือง</b> เข้าป้อม 1 ได้ทันที · ป้อม 2 ต้องอบรมผ่าน{r.safetyState ? ' + จป. อนุญาต' : ''} (ใช้ QR ใบเดิม)</li>}
            <li>มาตาม<b>วัน-เวลา</b>ที่อนุญาต · ชื่อ ทะเบียน พื้นที่ ต้องตรงคำขอ ไม่ตรงอาจเข้าไม่ได้</li>
          </ul>
        </section>
      </aside>
      </div>
    </div>
  );
}
