'use client';

import { DateInput } from '@/components/date-input';
import { IdNumber } from '@/components/id-number';
import { Check, CheckCircle2, Copy, IdCard, RotateCcw, Search } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { askConfirm } from '@/components/confirm';
import { IdCardCopyLink } from '@/components/idcard-copy';
import { Alert, Avatar, Button, Card, cx, Empty, PageHeader, Pager, Spinner, Tabs } from '@/components/ui';
import { useRemembered } from '@/lib/remember';
import { api, useApi } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fmtDateTime } from '@/lib/format';
import { useNow } from '@/lib/clock';
import { cardDocName } from '@/lib/idcard';
import { fmtBirth } from '@/lib/person-key';

interface Row {
  id: number;
  fullName: string;
  position: string | null;
  vehiclePlate: string | null;
  idCardNo: string;
  idCardName: string | null;
  idCardExpiry: string | null;
  idCardDocType: string | null;
  expired: boolean;
  birthDate: string | null;
  age: number | null;
  idCardCopyId: number | null;
  idCardCheckedAt: string | null;
  checkedBy: string | null;
  hrRecordedAt: string | null;
  hrBy: string | null;
  /** still waiting: when the system marks it "บันทึกแล้ว" by itself (3 days after ป้อม 1) */
  autoAt: string | null;
  request: { id: number; requestNo: string; applicantOrg: string; purpose: string; requester: { fullName: string } };
}

/** How long until the system marks a waiting card "บันทึกแล้ว" by itself (user, 26 ธ.ค. 2569). The sweep runs every 5 minutes. */
function AutoLeft({ at, className }: { at: string | null; className?: string }) {
  const now = useNow();
  if (!at) return null;
  const min = Math.ceil((new Date(at).getTime() - now) / 60_000);
  const d = Math.floor(min / 1440), h = Math.floor((min % 1440) / 60), m = min % 60;
  const left = min <= 0 ? 'เร็วๆ นี้' : d ? `อีก ${d} วัน${h ? ` ${h} ชม.` : ""}` : h ? `อีก ${h} ชม.${m ? ` ${m} นาที` : ""}` : `อีก ${m} นาที`;
  return <span className={cx('text-amber-700', className)} title={`ระบบบันทึกให้อัตโนมัติ ${fmtDateTime(at)}`}>ระบบบันทึกให้{min > 0 ? 'ใน' : ''}{left}</span>;
}

/** Copy button next to a value: HR copies each field into their own system. */
function CopyBtn({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      title="คัดลอก"
      onClick={() => { void navigator.clipboard?.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1200); }); }}
      className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-brand-600"
    >
      {done ? <Check className="h-3.5 w-3.5 text-green-600" /> : <Copy className="h-3.5 w-3.5" />}
    </button>
  );
}

function Field({ label, value, copy, className }: { label: string; value: React.ReactNode; copy?: string | null; className?: string }) {
  return (
    <div className="min-w-0">
      <div className="text-xs text-slate-500">{label}</div>
      <div className={cx('flex items-center gap-1 font-semibold text-slate-800', className)}>
        <span className="truncate">{value || '-'}</span>
        {copy && <CopyBtn text={copy} />}
      </div>
    </div>
  );
}

/** Computer view: one row per card, every value with its copy button, the tick at the end. */
function CardTable({ rows, busy, mark, offset }: { rows: Row[]; busy: number | null; mark: (r: Row, done: boolean) => void; offset: number }) {
  const Copyable = ({ v, copy, className }: { v: React.ReactNode; copy?: string | null; className?: string }) => (
    <span className={cx('inline-flex items-center gap-0.5 whitespace-nowrap', className)}>{v || '-'}{copy && <CopyBtn text={copy} />}</span>
  );
  return (
    <div className="tbl-box hidden overflow-x-auto md:block xl:overflow-visible">
      <table className="tbl tbl-tight">
        <thead className="z-10 xl:sticky xl:top-16">
          <tr>{['#', 'ชื่อ / บริษัท', 'ชื่อตามบัตร', 'เลขบัตร', 'วันเกิด / อายุ', 'บัตรหมดอายุ', 'รถ', 'บันทึกที่ป้อม', 'HR'].map((h) => <th key={h} className={h === 'HR' ? '!text-right' : undefined}>{h}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={r.id}>
              <td className="w-8 text-center text-xs text-slate-400">{offset + i + 1}</td>
              <td className="min-w-40">
                <div className="flex items-start gap-2.5">
                  <Avatar name={r.fullName} className="!h-8 !w-8 !text-xs max-2xl:hidden" />
                  <div className="min-w-0">
                    <div className="font-semibold text-navy-800">{r.fullName}</div>
                    <div className="text-xs text-slate-500">
                      {r.request.applicantOrg}{r.position && ` · ${r.position}`} · <Link className="font-medium text-brand-700 hover:underline" href={`/requests/${r.request.id}`}>{r.request.requestNo}</Link>
                    </div>
                    <div className="text-xs text-slate-400">พาเข้าโดย {r.request.requester.fullName}</div>
                  </div>
                </div>
              </td>
              <td><Copyable v={r.idCardName || r.fullName} copy={r.idCardName || r.fullName} /></td>
              <td>
                <Copyable v={r.idCardNo && <IdNumber value={r.idCardNo} />} copy={r.idCardNo} className="text-xs" />
                {r.idCardDocType === 'driving_licence' && <div className="mt-0.5"><span className="rounded-full bg-violet-100 px-2 py-0.5 text-[11px] font-semibold text-violet-800 ring-1 ring-violet-200">ใบขับขี่แทนบัตร</span></div>}
                {r.idCardCopyId && <div className="mt-0.5"><IdCardCopyLink copyId={r.idCardCopyId} className="inline-flex items-center gap-1 text-xs font-medium text-brand-700 hover:underline"><IdCard className="h-3.5 w-3.5" /> ดูรูปบัตร</IdCardCopyLink></div>}
              </td>
              <td className="text-xs">
                <Copyable v={r.birthDate ? fmtBirth(r.birthDate) : null} copy={r.birthDate ? fmtBirth(r.birthDate) : null} />
                {r.age != null && <div className="text-slate-500">{r.age} ปี</div>}
              </td>
              <td className="text-xs">
                <Copyable v={r.idCardExpiry ? fmtBirth(r.idCardExpiry) : null} copy={r.idCardExpiry ? fmtBirth(r.idCardExpiry) : null} className={r.expired ? 'font-semibold text-red-600' : undefined} />
                {r.expired && <div className="font-semibold text-red-600">หมดอายุแล้ว</div>}
              </td>
              <td className="whitespace-nowrap text-xs">{r.vehiclePlate ? <span className="rounded bg-slate-100 px-1.5 py-0.5 font-medium text-slate-700 ring-1 ring-inset ring-slate-200">{r.vehiclePlate}</span> : <span className="text-slate-400">-</span>}</td>
              <td className="min-w-20 text-xs text-slate-600">
                {r.idCardCheckedAt ? <>{fmtDateTime(r.idCardCheckedAt)}{r.checkedBy && <div className="text-slate-400">{r.checkedBy}</div>}</> : 'กรอกมากับคำขอ'}
              </td>
              <td className="whitespace-nowrap text-right">
                {r.hrRecordedAt ? (
                  <div className="flex flex-col items-end">
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-green-700"><CheckCircle2 className="h-3.5 w-3.5" /> บันทึกแล้ว</span>
                    <span className="text-[11px] text-slate-400">{fmtDateTime(r.hrRecordedAt)}{r.hrBy && ` · ${r.hrBy}`}</span>
                    <button type="button" disabled={busy === r.id} onClick={() => mark(r, false)} className="mt-0.5 inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-red-600 hover:underline"><RotateCcw className="h-3 w-3" /> ยกเลิก</button>
                  </div>
                ) : (
                  <div className="flex flex-col items-end gap-1"><Button variant="outline" size="sm" className="!px-2.5 !text-xs !bg-brand-50 !text-brand-700 !ring-brand-100 hover:!bg-brand-600 hover:!text-white" loading={busy === r.id} onClick={() => mark(r, true)}>กดเมื่อบันทึกแล้ว</Button><AutoLeft at={r.autoAt} className="text-[11px]" /></div>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * ข้อมูลบัตรผู้เข้าพื้นที่ (HR, user 12 ธ.ค. 2569): every card the guards recorded at ป้อม 1 — HR copies it into their records,
 * then presses "กดเมื่อบันทึกแล้ว". New cards also pop up on HR screens (IdCardAlert).
 */
export default function IdCardsPage() {
  const { hasRole, refreshTasks } = useAuth();
  const allowed = hasRole('HR');
  // remembered so coming back from a request lands on the same page (user, 18 ธ.ค. 2569); any change goes back to page 1
  const [saved, setSaved] = useRemembered('id-cards', { tab: 'pending' as 'pending' | 'done' | 'all', q: '', from: '', to: '', page: 1 });
  const { tab, q, from, to, page } = saved;
  const setTab = (v: typeof tab) => setSaved((s) => ({ ...s, tab: v, page: 1 }));
  const setQ = (v: string) => setSaved((s) => ({ ...s, q: v }));
  const setFrom = (v: string) => setSaved((s) => ({ ...s, from: v, page: 1 }));
  const setTo = (v: string) => setSaved((s) => ({ ...s, to: v, page: 1 }));
  const setPage = (p: number) => setSaved((s) => ({ ...s, page: p }));
  const [term, setTerm] = useState(q.trim());
  const lastTerm = useRef(term);
  useEffect(() => {
    if (lastTerm.current !== term) { lastTerm.current = term; setPage(1); }
  }, [term]); // eslint-disable-line react-hooks/exhaustive-deps
  const [busy, setBusy] = useState<number | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setTerm(q.trim()), 300);
    return () => clearTimeout(t);
  }, [q]);
  const qs = new URLSearchParams({ tab, ...(term && { q: term }), ...(from && { from }), ...(to && { to }), ...(page > 1 && { page: String(page) }) });
  const list = useApi<{ pending: number; items: Row[]; total: number; pageSize: number }>(allowed ? `/id-cards?${qs}` : null);
  useEffect(() => {
    const t = setInterval(() => void list.reload(), 30_000);
    return () => clearInterval(t);
  }, [list.reload]); // eslint-disable-line react-hooks/exhaustive-deps

  // the last card of a page was ticked off (pending tab) → step back a page
  useEffect(() => {
    if (list.data && !list.data.items.length && page > 1) setPage(Math.max(1, Math.ceil(list.data.total / list.data.pageSize)));
  }, [list.data]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!allowed) return <Alert>หน้านี้สำหรับ HR และผู้ดูแลระบบเท่านั้น</Alert>;
  const rows = list.data?.items ?? [];
  const pending = list.data?.pending ?? 0;

  const mark = async (r: Row, done: boolean) => {
    if (done && r.idCardCopyId && !(await askConfirm('บันทึกข้อมูลบัตรนี้แล้วใช่ไหม?\nรูปบัตรของ ' + r.fullName + ' จะถูกลบถาวร เปิดดูอีกไม่ได้ ส่วนชื่อและเลขบัตรยังอยู่', { ok: 'บันทึกแล้ว ลบรูป' }))) return;
    setBusy(r.id);
    setError('');
    try {
      await api(`/id-cards/${r.id}`, { method: 'PUT', body: { done } });
      await list.reload();
      refreshTasks();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'บันทึกไม่สำเร็จ');
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <PageHeader icon={IdCard} title="ข้อมูลบัตรผู้เข้าพื้นที่" subtitle="ข้อมูลบัตรประชาชน / พาสปอร์ตที่ รปภ. บันทึกตอนเข้าที่ป้อม 1 — HR นำไปกรอกเก็บไว้ แล้วกด “กดเมื่อบันทึกแล้ว” ระบบจะลบรูปบัตรให้ · ค้างเกิน 3 วัน ระบบบันทึกให้อัตโนมัติ" />
      {error && <div className="mb-4"><Alert>{error}</Alert></div>}
      <Card>
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <Tabs value={tab} onChange={setTab} items={[
            { key: 'pending', label: 'รอบันทึก', count: pending, alert: 'amber' },
            { key: 'done', label: 'บันทึกแล้ว' },
            { key: 'all', label: 'ทั้งหมด' },
          ]} />
          <div className="relative w-full sm:ml-auto sm:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input className="input pl-9" placeholder="ชื่อ, เลขบัตร, บริษัท, เลขที่คำขอ" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <div className="flex w-full flex-wrap items-center gap-2 text-sm text-slate-600 xl:w-auto">
            บันทึกที่ป้อม ตั้งแต่ <DateInput className="input !w-auto" value={from} onChange={(e) => setFrom(e.target.value)} />
            ถึง <DateInput className="input !w-auto" value={to} onChange={(e) => setTo(e.target.value)} />
            {(from || to) && <button className="text-brand-700 underline" onClick={() => { setFrom(''); setTo(''); }}>ล้างวันที่</button>}
          </div>
        </div>

        {list.error && <Alert>{list.error}</Alert>}
        {list.loading && !list.data ? <Spinner /> : !rows.length ? (
          <Empty>{tab === 'pending' ? 'ไม่มีข้อมูลบัตรที่รอบันทึก' : 'ไม่พบรายการ'}</Empty>
        ) : (
          <>
          <CardTable rows={rows} busy={busy} mark={mark} offset={(page - 1) * (list.data?.pageSize ?? 50)} />
          {/* phones keep the cards; computers get the table above (user, 18 ธ.ค. 2569) */}
          <ul className="space-y-3 md:hidden">
            {rows.map((r) => (
              <li key={r.id} className={cx('rounded-2xl p-4 ring-1', r.hrRecordedAt ? 'bg-white ring-slate-200' : 'bg-brand-50/40 ring-brand-100')}>
                <div className="flex flex-wrap items-start gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-brand-600 ring-1 ring-slate-200"><IdCard className="h-5 w-5" /></span>
                  <div className="min-w-0 flex-1">
                    <div className="text-lg font-bold text-navy-800">{r.fullName}</div>
                    <div className="text-sm text-slate-600">
                      {r.request.applicantOrg}{r.position && ` · ${r.position}`} · <Link className="font-medium text-brand-700 hover:underline" href={`/requests/${r.request.id}`}>{r.request.requestNo}</Link>
                      {' '}· พาเข้าโดย {r.request.requester.fullName}
                    </div>
                  </div>
                  <div className="basis-full text-xs text-slate-500 sm:basis-auto sm:text-right">
                    {r.idCardCheckedAt ? <>บันทึกที่ป้อม {fmtDateTime(r.idCardCheckedAt)}{r.checkedBy && <><br className="max-sm:hidden" /> โดย {r.checkedBy}</>}</> : 'กรอกมากับคำขอ'}
                  </div>
                </div>

                <div className="mt-3 grid gap-3 rounded-xl bg-white p-3 ring-1 ring-slate-200 sm:grid-cols-2 lg:grid-cols-5">
                  <Field label="ชื่อตามบัตร" value={r.idCardName || r.fullName} copy={r.idCardName || r.fullName} />
                  <Field label="เลขบัตรประชาชน / พาสปอร์ต" value={r.idCardNo && <IdNumber value={r.idCardNo} />} copy={r.idCardNo} />
                  <Field label="วันเกิด" value={r.birthDate ? fmtBirth(r.birthDate) : null} copy={r.birthDate ? fmtBirth(r.birthDate) : null} />
                  <Field label="อายุ" value={r.age != null ? `${r.age} ปี` : null} />
                  <Field label={`วัน${cardDocName(r.idCardDocType)}หมดอายุ`} value={r.idCardExpiry ? `${fmtBirth(r.idCardExpiry)}${r.expired ? ' (หมดอายุแล้ว)' : ''}` : null}
                    copy={r.idCardExpiry ? fmtBirth(r.idCardExpiry) : null} className={r.expired ? 'text-red-600' : undefined} />
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {r.idCardCopyId && (
                    <IdCardCopyLink copyId={r.idCardCopyId} className="inline-flex items-center gap-1 rounded-lg bg-brand-50 px-3 py-1.5 text-sm font-medium text-brand-700 hover:bg-brand-100">
                      <IdCard className="h-4 w-4" /> ดูรูปบัตร
                    </IdCardCopyLink>
                  )}
                  {r.idCardDocType === 'driving_licence' && <span className="rounded-full bg-violet-100 px-2.5 py-0.5 text-xs font-semibold text-violet-800 ring-1 ring-violet-200">ใช้ใบขับขี่แทนบัตรประชาชน</span>}
                  {r.vehiclePlate && <span className="text-sm text-slate-600">ทะเบียนรถ <b>{r.vehiclePlate}</b></span>}
                  <div className="ml-auto flex items-center gap-2">
                    {r.hrRecordedAt ? (
                      <>
                        <span className="inline-flex items-center gap-1 text-sm font-semibold text-green-700"><CheckCircle2 className="h-4 w-4" /> บันทึกแล้ว {fmtDateTime(r.hrRecordedAt)}{r.hrBy && ` · ${r.hrBy}`}</span>
                        <Button variant="ghost" size="sm" loading={busy === r.id} onClick={() => mark(r, false)}><RotateCcw className="h-4 w-4" /> ยกเลิก</Button>
                      </>
                    ) : (
                      <><AutoLeft at={r.autoAt} className="text-xs" /><Button variant="outline" className="!bg-brand-50 !text-brand-700 !ring-brand-100 hover:!bg-brand-600 hover:!text-white" loading={busy === r.id} onClick={() => mark(r, true)}>กดเมื่อบันทึกแล้ว</Button></>
                    )}
                  </div>
                </div>
              </li>
            ))}
          </ul>
          {list.data && <Pager page={page} total={list.data.total} pageSize={list.data.pageSize} onChange={setPage} />}
          </>
        )}
      </Card>
    </>
  );
}
