'use client';

import { Car, ChevronRight, FileSpreadsheet, Search } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { StandingBadge, type Standing } from '@/components/people';
import { BehaviorTag } from '@/components/behavior';
import { Alert, Card, Empty, PageHeader, Spinner } from '@/components/ui';
import { useApi } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fmtDate } from '@/lib/format';
import { cardDocName, fmtIdCard } from '@/lib/idcard';
import { fmtBirth } from '@/lib/person-key';
import { cx } from '@/components/ui';
import { withBase } from '@/lib/base-path';

interface Person {
  ref: number;
  idCardNo: string | null;
  fullName: string;
  position: string | null;
  org: string;
  visitCount: number;
  lastVisit: string | null;
  /** ทะเบียนรถที่เคยนำเข้ามา (ล่าสุดก่อน) */
  vehicles: string[];
  vehicleCount: number;
  birthDate?: string | null;
  age?: number | null;
  cardExpiry?: string | null;
  cardDoc?: string | null;
  training: Standing;
  certificate: Standing;
  /** ประวัติพฤติกรรมที่ HR บันทึก (จำนวนครั้ง) */
  behaviorCount?: number;
}

export default function PeoplePage() {
  const { hasRole } = useAuth();
  const [q, setQ] = useState('');
  const [term, setTerm] = useState('');
  // Wait for a pause in typing before asking the server.
  useEffect(() => {
    const t = setTimeout(() => setTerm(q.trim()), 300);
    return () => clearTimeout(t);
  }, [q]);

  const allowed = hasRole('HR', 'SAFETY');
  const { data, error, loading } = useApi<Person[]>(allowed ? `/people?q=${encodeURIComponent(term)}` : null);

  if (!allowed) return <Alert>หน้านี้สำหรับ จป. HR และผู้ดูแลระบบเท่านั้น</Alert>;

  return (
    <>
      <PageHeader
        title="ค้นหาบุคคล"
        subtitle="ตรวจประวัติบุคคลภายนอก: เคยมากี่ครั้ง อบรมแล้วหรือยัง ใบรับรองหมดอายุหรือไม่ — ค้นจากชื่อหรือเลขบัตรประชาชน/พาสปอร์ต"
        actions={
          // the server builds the file: everyone (or only the people matching the search), not just the 60 shown here
          <a href={withBase(`/api/people/export${term ? `?q=${encodeURIComponent(term)}` : ''}`)}
            className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2.5 text-sm font-semibold text-green-700 shadow-sm hover:bg-green-50">
            <FileSpreadsheet className="h-4 w-4" /> {term ? 'ดาวน์โหลด Excel (ผลค้นหา)' : 'ดาวน์โหลด Excel (ทุกคน)'}
          </a>
        }
      />
      <Card>
        <div className="relative mb-4">
          <Search className="absolute left-3 top-3 h-4 w-4 text-slate-400" />
          <input
            className="input pl-9"
            placeholder="พิมพ์ชื่อ หรือเลขบัตรประชาชน/พาสปอร์ต (บางส่วนก็ได้)"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            autoFocus
          />
        </div>
        <p className="mb-3 text-xs text-slate-500">
          {term ? `ผลการค้นหา “${term}”` : 'ผู้ที่เข้ามาล่าสุด'} · ข้อมูลเลขบัตรเป็นข้อมูลส่วนบุคคล การเปิดดูประวัติถูกบันทึกไว้ในระบบ
        </p>
        {error && <Alert>{error}</Alert>}
        {!data ? (
          loading ? <Spinner /> : null
        ) : !data.length ? (
          <Empty>ไม่พบบุคคลที่ตรงกับ “{term}”</Empty>
        ) : (
          <ul className="divide-y divide-slate-100">
            {data.map((p) => (
              <li key={p.ref}>
                <Link href={`/people/${p.ref}`} className="flex items-center gap-3 px-1 py-3 transition hover:bg-slate-50 sm:px-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span className="font-semibold text-navy-800">{p.fullName}</span>
                      {p.idCardNo ? <span className="font-mono text-xs text-slate-500">{fmtIdCard(p.idCardNo)}</span> : <span className="rounded bg-amber-50 px-1.5 py-0.5 text-xs text-amber-700">ยังไม่มีเลขบัตร</span>}
                      {p.birthDate && <span className="text-xs text-slate-500">เกิด {fmtBirth(p.birthDate)}</span>}
                      {p.age != null && <span className="text-xs text-slate-500">อายุ {p.age} ปี</span>}
                      {p.cardExpiry && <span className={cx('text-xs', p.cardExpiry < new Date().toISOString().slice(0, 10) ? 'font-semibold text-red-600' : 'text-slate-500')}>{cardDocName(p.cardDoc)}หมดอายุ {fmtBirth(p.cardExpiry)}</span>}
                    </div>
                    <div className="mt-0.5 truncate text-sm text-slate-500">
                      {p.org}{p.position && ` · ${p.position}`}
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      <BehaviorTag count={p.behaviorCount ?? 0} />
                      <span className="rounded-full bg-blue-50 px-2.5 py-0.5 text-xs font-medium text-blue-700 ring-1 ring-inset ring-blue-200">
                        มา {p.visitCount} ครั้ง{p.lastVisit && ` · ล่าสุด ${fmtDate(p.lastVisit)}`}
                      </span>
                      <StandingBadge label="อบรม" value={p.training} />
                      <StandingBadge label="ใบเซอร์" value={p.certificate} />
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-600">
                      <Car className="h-3.5 w-3.5 text-slate-400" />
                      {p.vehicles.length ? (
                        <>
                          <span className="text-slate-500">รถที่เคยนำมา:</span>
                          {p.vehicles.map((v) => <span key={v} className="rounded-md bg-slate-100 px-2 py-0.5 font-medium text-slate-700 ring-1 ring-inset ring-slate-200">{v}</span>)}
                          {p.vehicleCount > p.vehicles.length && <span className="text-slate-500">และอีก {p.vehicleCount - p.vehicles.length} คัน</span>}
                        </>
                      ) : (
                        <span className="text-slate-500">ไม่เคยนำรถเข้ามา</span>
                      )}
                    </div>
                  </div>
                  <ChevronRight className="h-5 w-5 shrink-0 text-slate-400" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}
