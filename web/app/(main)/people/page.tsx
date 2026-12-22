'use client';

import { DateInput } from '@/components/date-input';
import { IdNumber } from '@/components/id-number';
import { Car, ChevronRight, FileSpreadsheet, Search, Truck, X, UserSearch } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { StandingBadge, type Standing } from '@/components/people';
import { BehaviorTag } from '@/components/behavior';
import { Alert, Avatar, Card, Empty, PageHeader, Pager, Spinner } from '@/components/ui';
import { useApi } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fmtDate } from '@/lib/format';
import { cardDocName } from '@/lib/idcard';
import { fmtBirth } from '@/lib/person-key';
import { cx } from '@/components/ui';
import { withBase } from '@/lib/base-path';
import { useRemembered } from '@/lib/remember';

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
  /** ชุดอบรมที่เคยทำแบบทดสอบ (ผ่านที่ยังใช้ได้ หรือครั้งล่าสุด) */
  sets?: SetLine[];
  /** ประวัติพฤติกรรมที่ HR บันทึก (จำนวนครั้ง) */
  behaviorCount?: number;
  /** เคยยื่นเองที่ป้อม / เคยมีพนักงานพาเข้า */
  selfVisit?: boolean;
  hostVisit?: boolean;
}

/** ตัวกรอง (user, 18 ธ.ค. 2569) — sent to the list and to the Excel download alike */
// ใบเซอร์ hidden everywhere (user, 18 ธ.ค. 2569) — the API still accepts certificate=…
interface SetLine { setId: number | null; name: string; passed: boolean; expired: boolean; until: string | null; score: string }
interface SetOption { id: number; name: string; isActive: boolean }
interface Filters { source: string; set: string; training: string; last: string; month: string; flags: string[] }
const NO_FILTER: Filters = { source: '', set: '', training: '', last: '', month: '', flags: [] };
const STANDING_OPTIONS = [['VALID', 'ผ่าน'], ['EXPIRING', 'ใกล้หมดอายุ'], ['EXPIRED', 'หมดอายุ'], ['NONE', 'ไม่มีข้อมูล']] as const;
const FLAG_OPTIONS = [['behavior', 'มีประวัติพฤติกรรม'], ['noid', 'ยังไม่มีเลขบัตร'], ['cardexpired', 'บัตรหมดอายุ']] as const;

function queryOf(term: string, f: Filters) {
  const p = new URLSearchParams();
  if (term) p.set('q', term);
  if (f.source) p.set('source', f.source);
  if (f.set) p.set('set', f.set);
  if (f.training) p.set('training', f.training);
  const last = f.last === 'month' ? f.month : f.last;
  if (last) p.set('last', last);
  if (f.flags.length) p.set('flags', f.flags.join(','));
  return p.toString();
}

export default function PeoplePage() {
  const { hasRole } = useAuth();
  // search, filters and page are remembered: open a person, press back, land on the same page (user, 18 ธ.ค. 2569)
  const [saved, setSaved] = useRemembered('people', { q: '', filters: NO_FILTER, page: 1 });
  const q = saved.q;
  const setQ = (v: string) => setSaved((s) => ({ ...s, q: v }));
  const [term, setTerm] = useState(saved.q.trim());
  const page = saved.page;
  const setPage = (p: number) => setSaved((s) => ({ ...s, page: p }));
  // Wait for a pause in typing before asking the server.
  useEffect(() => {
    const t = setTimeout(() => setTerm(q.trim()), 300);
    return () => clearTimeout(t);
  }, [q]);

  const filters = saved.filters;
  // a new search or filter starts again at page 1
  const setFilters = (f: Filters) => setSaved((s) => ({ ...s, filters: f, page: 1 }));
  const set = (patch: Partial<Filters>) => setFilters({ ...filters, ...patch });
  const lastTerm = useRef(term);
  useEffect(() => {
    if (lastTerm.current !== term) { lastTerm.current = term; setPage(1); }
  }, [term]); // eslint-disable-line react-hooks/exhaustive-deps
  const query = queryOf(term, filters);
  const listQuery = [query, page > 1 && `page=${page}`].filter(Boolean).join('&');
  const filtering = queryOf('', filters) !== '';

  const allowed = hasRole('HR', 'SAFETY');
  const res = useApi<{ items: Person[]; total: number; page: number; pageSize: number; sets: SetOption[] }>(allowed ? `/people?${listQuery}` : null);
  // keep the ชุดอบรม options on screen while the next search loads
  const lastSets = useRef<SetOption[]>([]);
  if (res.data?.sets) lastSets.current = res.data.sets;
  const { error, loading } = res;
  const data = res.data?.items ?? null;

  // a remembered page that no longer exists (fewer people now) → the last page
  useEffect(() => {
    if (res.data && !res.data.items.length && page > 1) setPage(Math.max(1, Math.ceil(res.data.total / res.data.pageSize)));
  }, [res.data]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!allowed) return <Alert>หน้านี้สำหรับ จป. HR และผู้ดูแลระบบเท่านั้น</Alert>;

  return (
    <>
      <PageHeader icon={UserSearch}
        title="ค้นหาบุคคล"
        subtitle="ตรวจประวัติบุคคลภายนอก: เคยมากี่ครั้ง อบรมแล้วหรือยัง อบรมหมดอายุหรือไม่ — ค้นจากชื่อหรือเลขบัตรประชาชน/พาสปอร์ต"
        actions={
          // the server builds the file: everyone (or only the people matching the search), not just the page shown here
          <a href={withBase(`/api/people/export${query ? `?${query}` : ''}`)}
            className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2.5 text-sm font-semibold text-green-700 shadow-sm hover:bg-green-50">
            <FileSpreadsheet className="h-4 w-4" /> {term || filtering ? `ดาวน์โหลด Excel (${res.data ? `${res.data.total} คน` : 'ผลค้นหา'})` : 'ดาวน์โหลด Excel (ทุกคน)'}
          </a>
        }
      />
      <Card>
        {/* search + filters on one line (user: the filter box took too much room) */}
        <div className="mb-3 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
        <div className="relative col-span-2 sm:min-w-56 sm:flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            className="input pl-9"
            placeholder="พิมพ์ชื่อ หรือเลขบัตรประชาชน/พาสปอร์ต (บางส่วนก็ได้)"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            autoFocus
          />
        </div>
        <FilterBar sets={res.data?.sets ?? lastSets.current} filters={filters} set={set} clear={() => setFilters(NO_FILTER)} active={filtering} />
        </div>
        <p className="mb-3 text-xs text-slate-500">
          {term || filtering
            ? <>พบ <b className="text-slate-800">{res.data?.total.toLocaleString('th-TH') ?? '…'}</b> คน</>
            : <>ทั้งหมด <b className="text-slate-800">{res.data?.total.toLocaleString('th-TH') ?? '…'}</b> คน เรียงจากผู้ที่เข้ามาล่าสุด</>} · ข้อมูลเลขบัตรเป็นข้อมูลส่วนบุคคล การเปิดดูประวัติถูกบันทึกไว้ในระบบ
        </p>
        {error && <Alert>{error}</Alert>}
        {!data ? (
          loading ? <Spinner /> : null
        ) : !data.length ? (
          <Empty>{term ? <>ไม่พบบุคคลที่ตรงกับ “{term}”</> : 'ไม่พบบุคคล'}{filtering && ' ตามตัวกรองที่เลือก'}</Empty>
        ) : (
          <>
          {/* computer: a table like Excel, click a row for the profile (user, 18 ธ.ค. 2569); phone: the cards below */}
          <PeopleTable people={data} offset={(page - 1) * (res.data?.pageSize ?? 50)} />
          <ul className="grid gap-3 md:hidden">
            {data.map((p) => (
              <li key={p.ref}>
                <Link href={`/people/${p.ref}`} className="flex h-full items-center gap-3 rounded-2xl p-3.5 ring-1 ring-slate-200 transition hover:bg-slate-50 hover:ring-brand-300">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span className="font-semibold text-navy-800">{p.fullName}</span>
                      <SelfTag p={p} />
                      {p.idCardNo ? <IdNumber value={p.idCardNo} className="text-xs text-slate-500" /> : <span className="rounded bg-amber-50 px-1.5 py-0.5 text-xs text-amber-700">ยังไม่มีเลขบัตร</span>}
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
                    </div>
                    <SetChips sets={p.sets} className="mt-1.5" />
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-600">
                      <Car className="h-3.5 w-3.5 text-slate-400" />
                      {p.vehicles.length ? (
                        <>
                          <span className="text-slate-500">รถที่เคยนำมา:</span>
                          <span className="rounded-md bg-slate-100 px-2 py-0.5 font-medium text-slate-700 ring-1 ring-inset ring-slate-200">{p.vehicles[0]}</span>
                          <MorePlates count={p.vehicleCount - 1} />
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
          {res.data && <Pager page={page} total={res.data.total} pageSize={res.data.pageSize} onChange={setPage} />}
          </>
        )}
      </Card>
    </>
  );
}

function PeopleTable({ people, offset }: { people: Person[]; offset: number }) {
  const router = useRouter();
  const today = new Date().toISOString().slice(0, 10);
  return (
    <div className="tbl-box hidden overflow-x-auto md:block xl:overflow-visible">
      <table className="tbl tbl-tight">
        <thead className="z-10 xl:sticky xl:top-16">
          <tr>
            {['#', 'ชื่อ - สกุล', 'เลขบัตร', 'วันเกิด / อายุ', 'บริษัท / ตำแหน่ง', 'มา (ครั้ง)', 'มาล่าสุด', 'อบรม', 'รถ (ล่าสุด)'].map((h) => <th key={h} className={h === 'มา (ครั้ง)' ? '!text-center' : undefined}>{h}</th>)}
          </tr>
        </thead>
        <tbody>
          {people.map((p, i) => (
            <tr key={p.ref} onClick={() => router.push(`/people/${p.ref}`)} className="cursor-pointer">
              <td className="text-right text-xs text-slate-400">{offset + i + 1}</td>
              <td>
                <div className="flex items-start gap-2.5">
                  <Avatar name={p.fullName} className="!h-8 !w-8 !text-xs" />
                  <div className="flex min-w-0 flex-col items-start gap-1 pt-1">
                    <Link href={`/people/${p.ref}`} onClick={(e) => e.stopPropagation()} className="whitespace-nowrap font-semibold text-navy-800 hover:text-brand-700 hover:underline">{p.fullName}</Link>
                    <SelfTag p={p} />
                    <BehaviorTag count={p.behaviorCount ?? 0} className="flex w-fit" />
                  </div>
                </div>
              </td>
              <td className="whitespace-nowrap">
                {p.idCardNo ? <IdNumber value={p.idCardNo} className="text-xs" /> : <span className="text-xs text-slate-400">ยังไม่มี</span>}
                {p.cardExpiry && <div className={cx('text-xs', p.cardExpiry < today ? 'font-semibold text-red-600' : 'text-slate-500')}>หมดอายุ {fmtBirth(p.cardExpiry)}</div>}
              </td>
              <td className="whitespace-nowrap text-xs">{p.birthDate ? fmtBirth(p.birthDate) : '-'}{p.age != null && <div className="text-slate-500">{p.age} ปี</div>}</td>
              <td className="min-w-36">{p.org}{p.position && <div className="text-xs text-slate-500">{p.position}</div>}</td>
              <td className="text-center font-semibold">{p.visitCount}</td>
              <td className="whitespace-nowrap text-xs">{p.lastVisit ? fmtDate(p.lastVisit) : '-'}</td>
              <td className="min-w-36">{p.training === 'NONE' ? <span className="text-xs text-slate-400">ยังไม่มีข้อมูล</span> : <StandingBadge value={p.training} />}<SetChips sets={p.sets} className="mt-1" /></td>
              <td className="text-xs">
                {p.vehicles.length ? (
                  <div className="flex flex-wrap items-center gap-1" title={p.vehicles.join(', ') + (p.vehicleCount > p.vehicles.length ? ' …' : '')}>
                    <span className="whitespace-nowrap rounded bg-slate-100 px-1.5 py-0.5 font-medium text-slate-700 ring-1 ring-inset ring-slate-200">{p.vehicles[0]}</span>
                    <MorePlates count={p.vehicleCount - 1} />
                  </div>
                ) : <span className="text-slate-400">-</span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** "ยื่นเองที่ป้อม" when the person ever submitted at the gate themselves ("+ พาเข้า" when they also came with a host) */
function SelfTag({ p, className }: { p: Person; className?: string }) {
  if (!p.selfVisit) return null;
  return (
    <span className={cx('inline-flex w-fit items-center gap-1 whitespace-nowrap rounded-full bg-brand-50 px-2 py-0.5 text-[11px] font-medium text-brand-700 ring-1 ring-inset ring-brand-100', className)}>
      <Truck className="h-3 w-3" /> ยื่นเองที่ป้อม{p.hostVisit && ' + มีคนพาเข้า'}
    </span>
  );
}

/** compact dropdown: as wide as its text, the filter's name is in the option text ("อบรม: หมดอายุ") */
const sel = (on: boolean) => cx('pick h-10 w-full min-w-0 cursor-pointer sm:w-auto rounded-xl border bg-white pl-2.5 pr-6 text-[13px] sm:px-3 sm:pr-8 sm:text-sm', on ? 'border-brand-500 font-semibold text-brand-700 ring-1 ring-brand-500' : 'border-slate-300 text-slate-700');

/** Only the latest plate is shown (user, 18 ธ.ค. 2569); this says there are more — the row opens the profile with all of them. */
function MorePlates({ count }: { count: number }) {
  if (count <= 0) return null;
  return (
    <span className="inline-flex items-center gap-0.5 whitespace-nowrap rounded-full bg-blue-50 px-1.5 py-0.5 text-[11px] font-semibold text-blue-700 ring-1 ring-inset ring-blue-200">
      +{count} คัน <ChevronRight className="h-3 w-3" />
    </span>
  );
}

/** ชุดอบรมที่คนนี้ทำแบบทดสอบ: เขียว = ผ่าน, เทา = ผ่านแต่หมดอายุ, แดง = ยังไม่ผ่าน */
function SetChips({ sets, className }: { sets?: SetLine[]; className?: string }) {
  const list = (sets ?? []).filter((s) => s.setId != null);
  if (!list.length) return null;
  return (
    <div className={cx('flex flex-wrap gap-1', className)}>
      {list.map((s) => (
        <span
          key={s.setId}
          title={`${s.name} · ${s.passed ? (s.expired ? 'ผ่าน แต่หมดอายุแล้ว' : 'ผ่าน') : 'ยังไม่ผ่าน'} · คะแนน ${s.score}${s.until ? ` · ใช้ได้ถึง ${fmtDate(s.until)}` : ''}`}
          className={cx('max-w-56 truncate rounded-md px-1.5 py-0.5 text-[11px] leading-tight ring-1 ring-inset',
            !s.passed ? 'bg-red-50 text-red-700 ring-red-200' : s.expired ? 'bg-slate-100 text-slate-500 line-through ring-slate-200' : 'bg-emerald-50 text-emerald-800 ring-emerald-200')}
        >
          {s.name}
        </span>
      ))}
    </div>
  );
}

function FilterBar({ sets, filters: f, set, clear, active }: { sets: SetOption[]; filters: Filters; set: (p: Partial<Filters>) => void; clear: () => void; active: boolean }) {
  const thisMonth = new Date().toISOString().slice(0, 7);
  return (
    <>
      <select className={cx(sel(!!f.source), 'col-span-2 sm:col-auto')} value={f.source} onChange={(e) => set({ source: e.target.value })} aria-label="ที่มา">
        <option value="">ที่มา: ทั้งหมด</option>
        <option value="host">มีพนักงานพาเข้า</option>
        <option value="self">ยื่นเองที่ป้อม</option>
      </select>
      <select className={cx(sel(!!f.set), 'col-span-2 sm:col-auto sm:max-w-48')} title={sets.find((s) => String(s.id) === f.set)?.name} value={f.set} onChange={(e) => set({ set: e.target.value })} aria-label="ชุดอบรม">
        <option value="">ชุดอบรม: ทั้งหมด</option>
        {sets.map((s) => <option key={s.id} value={s.id}>{s.name}{s.isActive ? '' : ' (ปิดใช้แล้ว)'}</option>)}
      </select>
      <select className={sel(!!f.training)} value={f.training} onChange={(e) => set({ training: e.target.value })} aria-label="อบรม">
        <option value="">อบรม: ทั้งหมด</option>
        {STANDING_OPTIONS.map(([v, l]) => <option key={v} value={v}>อบรม: {l}</option>)}
      </select>
      <select className={sel(!!f.last)} value={f.last} onChange={(e) => set({ last: e.target.value, month: e.target.value === 'month' ? f.month || thisMonth : f.month })} aria-label="มาล่าสุด">
        <option value="">มาล่าสุด: ทั้งหมด</option>
        <option value="today">มาวันนี้</option>
        <option value="7">มาใน 7 วัน</option>
        <option value="30">มาใน 30 วัน</option>
        <option value="month">มาในเดือน…</option>
      </select>
      {f.last === 'month' && <DateInput month clearable={false} wrapperClassName="col-span-2 block sm:col-auto sm:w-40" className={cx(sel(true), "outline-none")} value={f.month} max={thisMonth} onChange={(e) => set({ month: e.target.value })} aria-label="เดือนที่มา" />}
      {/* phone: the three buttons share one row; computer: inline with the rest */}
      <div className="col-span-2 grid grid-cols-3 gap-2 sm:contents">
      {FLAG_OPTIONS.map(([v, l]) => {
        const on = f.flags.includes(v);
        return (
          <button key={v} type="button" aria-pressed={on} onClick={() => set({ flags: on ? f.flags.filter((x) => x !== v) : [...f.flags, v] })}
            className={cx('min-h-10 rounded-xl px-1.5 py-1 text-xs leading-tight ring-1 ring-inset transition sm:px-3 sm:text-sm', on ? 'bg-brand-600 font-semibold text-white ring-brand-600' : 'bg-white text-slate-600 ring-slate-300 hover:bg-slate-100')}>
            {l}
          </button>
        );
      })}
      </div>
      {active && (
        <button type="button" onClick={clear} className="col-span-2 inline-flex h-10 items-center justify-center gap-1 rounded-xl px-2 text-sm font-medium text-red-600 ring-1 ring-inset ring-red-200 hover:bg-red-50 sm:ring-0">
          <X className="h-4 w-4" /> ล้าง
        </button>
      )}
    </>
  );
}
