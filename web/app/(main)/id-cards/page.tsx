'use client';

import { Check, CheckCircle2, Copy, IdCard, RotateCcw, Search } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { IdCardCopyLink } from '@/components/idcard-copy';
import { Alert, Button, Card, cx, Empty, PageHeader, Spinner } from '@/components/ui';
import { api, useApi } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fmtDateTime } from '@/lib/format';
import { cardDocName, fmtIdCard } from '@/lib/idcard';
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
  request: { id: number; requestNo: string; applicantOrg: string; purpose: string; requester: { fullName: string } };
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

/**
 * ข้อมูลบัตรผู้เข้าพื้นที่ (HR, user 12 ธ.ค. 2569): every card the guards recorded at ป้อม 1 — HR copies it into their records,
 * then ticks "บันทึกแล้ว". New cards also pop up on HR screens (IdCardAlert).
 */
export default function IdCardsPage() {
  const { hasRole, refreshTasks } = useAuth();
  const allowed = hasRole('HR');
  const [tab, setTab] = useState<'pending' | 'done' | 'all'>('pending');
  const [q, setQ] = useState('');
  const [term, setTerm] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [busy, setBusy] = useState<number | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setTerm(q.trim()), 300);
    return () => clearTimeout(t);
  }, [q]);
  const qs = new URLSearchParams({ tab, ...(term && { q: term }), ...(from && { from }), ...(to && { to }) });
  const list = useApi<{ pending: number; items: Row[] }>(allowed ? `/id-cards?${qs}` : null);
  useEffect(() => {
    const t = setInterval(() => void list.reload(), 30_000);
    return () => clearInterval(t);
  }, [list.reload]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!allowed) return <Alert>หน้านี้สำหรับ HR และผู้ดูแลระบบเท่านั้น</Alert>;
  const rows = list.data?.items ?? [];
  const pending = list.data?.pending ?? 0;

  const mark = async (r: Row, done: boolean) => {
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
      <PageHeader title="ข้อมูลบัตรผู้เข้าพื้นที่" subtitle="ข้อมูลบัตรประชาชน / พาสปอร์ตที่ รปภ. บันทึกตอนเข้าที่ป้อม 1 — HR นำไปกรอกเก็บไว้ แล้วกด “บันทึกแล้ว”" />
      {error && <div className="mb-4"><Alert>{error}</Alert></div>}
      <Card>
        <div className="mb-4 flex flex-wrap items-center gap-2">
          {([['pending', `รอบันทึก (${pending})`], ['done', 'บันทึกแล้ว'], ['all', 'ทั้งหมด']] as const).map(([k, label]) => (
            <button key={k} onClick={() => setTab(k)}
              className={cx('rounded-full px-4 py-2 text-sm font-semibold', tab === k ? (k === 'pending' ? 'bg-amber-500 text-white' : 'bg-brand-600 text-white') : 'bg-slate-100 text-slate-600 hover:bg-slate-200')}>
              {label}
            </button>
          ))}
          <div className="relative ml-auto w-full sm:w-72">
            <Search className="absolute left-3 top-3 h-4 w-4 text-slate-400" />
            <input className="input pl-9" placeholder="ชื่อ, เลขบัตร, บริษัท, เลขที่คำขอ" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <div className="flex w-full flex-wrap items-center gap-2 text-sm text-slate-600">
            บันทึกที่ป้อม ตั้งแต่ <input type="date" className="input !w-auto" value={from} onChange={(e) => setFrom(e.target.value)} />
            ถึง <input type="date" className="input !w-auto" value={to} onChange={(e) => setTo(e.target.value)} />
            {(from || to) && <button className="text-brand-700 underline" onClick={() => { setFrom(''); setTo(''); }}>ล้างวันที่</button>}
          </div>
        </div>

        {list.error && <Alert>{list.error}</Alert>}
        {list.loading && !list.data ? <Spinner /> : !rows.length ? (
          <Empty>{tab === 'pending' ? 'ไม่มีข้อมูลบัตรที่รอบันทึก' : 'ไม่พบรายการ'}</Empty>
        ) : (
          <ul className="space-y-3">
            {rows.map((r) => (
              <li key={r.id} className={cx('rounded-2xl p-4 ring-1', r.hrRecordedAt ? 'bg-white ring-slate-200' : 'bg-amber-50/60 ring-amber-300')}>
                <div className="flex flex-wrap items-start gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-brand-600 ring-1 ring-slate-200"><IdCard className="h-5 w-5" /></span>
                  <div className="min-w-0 flex-1">
                    <div className="text-lg font-bold text-navy-800">{r.fullName}</div>
                    <div className="text-sm text-slate-600">
                      {r.request.applicantOrg}{r.position && ` · ${r.position}`} · <Link className="font-medium text-brand-700 hover:underline" href={`/requests/${r.request.id}`}>{r.request.requestNo}</Link>
                      {' '}· พาเข้าโดย {r.request.requester.fullName}
                    </div>
                  </div>
                  <div className="text-right text-xs text-slate-500">
                    {r.idCardCheckedAt ? <>บันทึกที่ป้อม {fmtDateTime(r.idCardCheckedAt)}{r.checkedBy && <><br />โดย {r.checkedBy}</>}</> : 'กรอกมากับคำขอ'}
                  </div>
                </div>

                <div className="mt-3 grid gap-3 rounded-xl bg-white p-3 ring-1 ring-slate-200 sm:grid-cols-2 lg:grid-cols-5">
                  <Field label="ชื่อตามบัตร" value={r.idCardName || r.fullName} copy={r.idCardName || r.fullName} />
                  <Field label="เลขบัตรประชาชน / พาสปอร์ต" value={fmtIdCard(r.idCardNo)} copy={r.idCardNo} className="font-mono" />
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
                      <Button variant="success" loading={busy === r.id} onClick={() => mark(r, true)}><CheckCircle2 className="h-4 w-4" /> บันทึกแล้ว</Button>
                    )}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}
