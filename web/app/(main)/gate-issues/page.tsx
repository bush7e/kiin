'use client';

import { AlertTriangle, Camera, CheckCircle2, ClipboardPen, Phone, Search } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Alert, Button, Card, cx, Empty, Modal, PageHeader, Spinner } from '@/components/ui';
import { api, useApi } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fmtDateTime } from '@/lib/format';

/** ผลการตรวจสอบของ HR — HR records what they found; letting the person out stays with the guard ("ปกติ — ให้ออก"). */
const HR_RESULT: Record<string, { label: string; c: string }> = {
  NO_PROBLEM: { label: 'ตรวจแล้ว ไม่พบความผิด', c: 'bg-green-100 text-green-700' },
  RECOVERED: { label: 'ยึด/เรียกของคืนแล้ว', c: 'bg-amber-100 text-amber-800' },
  POLICE: { label: 'แจ้งความ / ส่งเจ้าหน้าที่', c: 'bg-red-100 text-red-700' },
  OTHER: { label: 'อื่นๆ', c: 'bg-slate-100 text-slate-700' },
};

interface Issue {
  id: number;
  reason: string;
  note: string | null;
  gate: 'ENTRANCE' | 'FACTORY';
  hasPhoto: boolean;
  createdAt: string;
  releasedAt: string | null;
  hrResult: string | null;
  hrNote: string | null;
  hrAt: string | null;
  hrBy: { fullName: string } | null;
  guard: { fullName: string };
  visitor: { id: number; fullName: string; vehiclePlate: string | null; gateStatus: string };
  request: { id: number; requestNo: string; applicantOrg: string; requester: { fullName: string; phone: string | null } };
}

export default function GateIssuesPage() {
  const { hasRole, refreshTasks } = useAuth();
  const [tab, setTab] = useState<'open' | 'all'>('open');
  const [q, setQ] = useState('');
  const [term, setTerm] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [editing, setEditing] = useState<Issue | null>(null);
  const [flash, setFlash] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setTerm(q.trim()), 300);
    return () => clearTimeout(t);
  }, [q]);

  const allowed = hasRole('HR');
  const qs = new URLSearchParams({ tab, ...(term && { q: term }), ...(tab === 'all' && from && { from }), ...(tab === 'all' && to && { to }) });
  const list = useApi<{ openCount: number; rows: Issue[] }>(allowed ? `/gate/issues?${qs}` : null);
  // Guards report from the gate at any time: keep the list fresh while the page is open.
  useEffect(() => {
    const t = setInterval(() => void list.reload(), 30_000);
    return () => clearInterval(t);
  }, [list.reload]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!allowed) return <Alert>หน้านี้สำหรับ HR และผู้ดูแลระบบเท่านั้น</Alert>;
  const rows = list.data?.rows ?? [];
  const openCount = list.data?.openCount ?? 0;

  return (
    <>
      <PageHeader title="ปัญหาขาออก" subtitle="รายชื่อบุคคลภายนอกที่ รปภ. ตรวจขาออกแล้วพบปัญหา (เช่น พบของบริษัทในรถ) — ยังไม่ให้ออกจนกว่า รปภ. ตรวจซ้ำแล้วปกติ" />
      {flash && <div className="mb-4"><Alert kind="success">{flash}</Alert></div>}
      <Card>
        <div className="mb-4 flex flex-wrap items-center gap-2">
          {([['open', `รอตรวจสอบ (${openCount})`], ['all', 'ประวัติทั้งหมด']] as const).map(([k, label]) => (
            <button key={k} onClick={() => setTab(k)}
              className={cx('rounded-full px-4 py-2 text-sm font-semibold', tab === k ? (k === 'open' ? 'bg-red-600 text-white' : 'bg-brand-600 text-white') : 'bg-slate-100 text-slate-600 hover:bg-slate-200')}>
              {label}
            </button>
          ))}
          <div className="relative ml-auto w-full sm:w-72">
            <Search className="absolute left-3 top-3 h-4 w-4 text-slate-400" />
            <input className="input pl-9" placeholder="ชื่อ, ทะเบียนรถ, บริษัท, เลขที่คำขอ" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          {tab === 'all' && (
            <div className="flex w-full flex-wrap items-center gap-2 text-sm text-slate-600">
              ตั้งแต่ <input type="date" className="input !w-auto" value={from} onChange={(e) => setFrom(e.target.value)} />
              ถึง <input type="date" className="input !w-auto" value={to} onChange={(e) => setTo(e.target.value)} />
              {(from || to) && <button className="text-brand-700 underline" onClick={() => { setFrom(''); setTo(''); }}>ล้างวันที่</button>}
            </div>
          )}
        </div>

        {list.error && <Alert>{list.error}</Alert>}
        {list.loading && !list.data ? <Spinner /> : !rows.length ? (
          <Empty>{tab === 'open' ? 'ไม่มีผู้ถูกกักตัวที่ป้อม รปภ. ตอนนี้' : 'ไม่พบรายการ'}</Empty>
        ) : (
          <ul className="space-y-3">
            {rows.map((i) => {
              const hr = i.hrResult ? HR_RESULT[i.hrResult] : null;
              return (
                <li key={i.id} className={cx('rounded-2xl p-4 ring-1', i.releasedAt ? 'bg-white ring-slate-200' : 'bg-red-50 ring-red-300')}>
                  <div className="flex flex-wrap items-start gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-lg font-bold text-navy-800">{i.visitor.fullName}</span>
                        <span className={cx('rounded-full px-2.5 py-0.5 text-xs font-bold', i.releasedAt ? 'bg-green-100 text-green-700' : 'bg-red-600 text-white')}>
                          {i.releasedAt ? `ปล่อยออกแล้ว ${fmtDateTime(i.releasedAt)}` : 'ยังไม่ให้ออก — อยู่ที่ป้อม'}
                        </span>
                      </div>
                      <div className="text-sm text-slate-600">
                        {i.request.applicantOrg} · <Link className="font-medium text-brand-700 hover:underline" href={`/requests/${i.request.id}`}>{i.request.requestNo}</Link>
                        {i.visitor.vehiclePlate && <> · ทะเบียน <b>{i.visitor.vehiclePlate}</b></>}
                      </div>
                    </div>
                    <div className="text-right text-xs text-slate-500">
                      {i.gate === 'FACTORY' ? 'ป้อม 2 (โซนโรงงาน)' : 'ป้อม 1 (โซนออฟฟิศ)'}<br />แจ้งโดย {i.guard.fullName}<br />{fmtDateTime(i.createdAt)}
                    </div>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl bg-white px-3 py-2 ring-1 ring-red-200">
                    <AlertTriangle className="h-5 w-5 shrink-0 text-red-600" />
                    <span className="font-semibold text-red-800">{i.reason}</span>
                    {i.note && <span className="text-red-800">— {i.note}</span>}
                    {i.hasPhoto && (
                      <a href={`/api/gate/issues/${i.id}/photo`} target="_blank" rel="noreferrer" className="ml-auto inline-flex items-center gap-1 text-sm font-medium text-brand-700 underline">
                        <Camera className="h-4 w-4" /> ดูรูป
                      </a>
                    )}
                  </div>

                  <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
                    <span className="inline-flex items-center gap-1 text-slate-700">
                      <Phone className="h-4 w-4 text-slate-400" /> พนักงานผู้พาเข้า <b>{i.request.requester.fullName}</b>
                      {i.request.requester.phone && <a className="font-medium text-brand-700 underline" href={`tel:${i.request.requester.phone}`}>{i.request.requester.phone}</a>}
                    </span>
                    <span className="ml-auto" />
                    {hr && (
                      <span className={cx('rounded-full px-2.5 py-1 text-xs font-semibold', hr.c)}>
                        HR: {hr.label}{i.hrNote && ` — ${i.hrNote}`} · {i.hrBy?.fullName} {i.hrAt && fmtDateTime(i.hrAt)}
                      </span>
                    )}
                    <Button size="sm" variant={hr ? 'outline' : 'primary'} onClick={() => setEditing(i)}>
                      <ClipboardPen className="h-4 w-4" /> {hr ? 'แก้ผลการตรวจสอบ' : 'บันทึกผลการตรวจสอบ'}
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        <p className="mt-4 text-xs text-slate-500">
          การปล่อยออก: ให้ HR หรือพนักงานผู้พาเข้าไปที่ป้อม แล้ว รปภ. ตรวจซ้ำและกด “ปกติ — ให้ออก” ระบบจึงบันทึกออกและย้ายรายการไปที่ประวัติ
        </p>
      </Card>

      {editing && (
        <HrResultDialog
          issue={editing}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); setFlash(`บันทึกผลการตรวจสอบของ ${editing.visitor.fullName} แล้ว`); void list.reload(); refreshTasks(); }}
        />
      )}
    </>
  );
}

function HrResultDialog({ issue, onClose, onSaved }: { issue: Issue; onClose: () => void; onSaved: () => void }) {
  const [result, setResult] = useState(issue.hrResult ?? '');
  const [note, setNote] = useState(issue.hrNote ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function save() {
    if (!result) return setError('เลือกผลการตรวจสอบ');
    if (result !== 'NO_PROBLEM' && !note.trim()) return setError('กรุณาระบุรายละเอียด');
    setBusy(true); setError('');
    try {
      await api(`/gate/issues/${issue.id}/hr`, { method: 'PUT', body: { result, note: note.trim() || undefined } });
      onSaved();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal open title={`ผลการตรวจสอบ — ${issue.visitor.fullName}`} onClose={onClose}>
      <div className="space-y-3">
        <p className="rounded-xl bg-red-50 p-3 text-sm text-red-800">รปภ. แจ้ง: <b>{issue.reason}</b>{issue.note && ` — ${issue.note}`}</p>
        <div className="grid gap-2 sm:grid-cols-2">
          {Object.entries(HR_RESULT).map(([k, v]) => (
            <button key={k} onClick={() => setResult(k)}
              className={cx('rounded-xl px-3 py-3 text-sm font-semibold ring-2', result === k ? 'bg-brand-600 text-white ring-brand-600' : 'bg-white text-slate-700 ring-slate-200 hover:ring-slate-300')}>
              {result === k && <CheckCircle2 className="mr-1 inline h-4 w-4" />}{v.label}
            </button>
          ))}
        </div>
        <textarea className="input min-h-24" maxLength={1000} placeholder={result === 'NO_PROBLEM' ? 'หมายเหตุ (ไม่กรอกก็ได้)' : 'รายละเอียด เช่น ของที่พบ, ผลการพูดคุย, เลขที่ใบแจ้งความ'} value={note} onChange={(e) => setNote(e.target.value)} />
        <p className="text-xs text-slate-500">การบันทึกนี้ไม่ได้ปล่อยตัวออก — รปภ. ต้องตรวจซ้ำและกด “ปกติ — ให้ออก” ที่ป้อม</p>
        {error && <Alert>{error}</Alert>}
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>ยกเลิก</Button>
          <Button loading={busy} onClick={save}>บันทึก</Button>
        </div>
      </div>
    </Modal>
  );
}
