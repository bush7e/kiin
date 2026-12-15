'use client';

import { AlertTriangle, Building2, Camera, Car, CheckCircle2, ClipboardPen, Clock, CreditCard, ExternalLink, Eye, Phone, Search } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ThaiPlate } from '@/components/gate-shared';
import { PhotoLink } from '@/components/photo-viewer';
import { Alert, Button, Card, cx, Empty, Modal, PageHeader, Spinner } from '@/components/ui';
import { api, useApi } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fmtDateTime, fmtVisitDate } from '@/lib/format';
import { fmtIdCard } from '@/lib/idcard';
import { withBase } from '@/lib/base-path';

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
  visitor: { id: number; fullName: string; position: string | null; idCardNo: string | null; vehiclePlate: string | null; gateStatus: string };
  request: {
    id: number; requestNo: string; applicantOrg: string; applicantName: string; purpose: string;
    visitDateFrom: string; visitDateTo: string; timeFrom: string; timeTo: string;
    requester: { fullName: string; phone: string | null; position: string | null; department: { name: string } | null };
  };
}

export default function GateIssuesPage() {
  const { hasRole, refreshTasks } = useAuth();
  const [tab, setTab] = useState<'open' | 'all'>('open');
  const [q, setQ] = useState('');
  const [term, setTerm] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [editing, setEditing] = useState<Issue | null>(null);
  const [viewing, setViewing] = useState<Issue | null>(null);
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
                        {i.request.applicantOrg} · <Link onClick={(e) => e.stopPropagation()} className="font-medium text-brand-700 hover:underline" href={`/requests/${i.request.id}`}>{i.request.requestNo}</Link>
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
                      <PhotoLink src={withBase(`/api/gate/issues/${i.id}/photo`)} title="รูปที่ รปภ. ถ่าย" icon={<Camera className="h-5 w-5" />}
                        className="group relative ml-auto shrink-0 overflow-hidden rounded-lg ring-2 ring-red-200 transition hover:ring-red-400">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={withBase(`/api/gate/issues/${i.id}/photo`)} alt="รูปที่ รปภ. ถ่าย" className="h-20 w-28 object-cover" />
                        <span className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-1 bg-black/60 py-0.5 text-xs font-medium text-white"><Camera className="h-3.5 w-3.5" /> ดูรูป</span>
                      </PhotoLink>
                    )}
                  </div>

                  <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
                    <span className="inline-flex items-center gap-1 text-slate-700">
                      <Phone className="h-4 w-4 text-slate-400" /> พนักงานผู้พาเข้า <b>{i.request.requester.fullName}</b>
                      {i.request.requester.phone && <a onClick={(e) => e.stopPropagation()} className="font-medium text-brand-700 underline" href={`tel:${i.request.requester.phone}`}>{i.request.requester.phone}</a>}
                    </span>
                    <span className="ml-auto" />
                    {hr && (
                      <span className={cx('rounded-full px-2.5 py-1 text-xs font-semibold', hr.c)}>
                        HR: {hr.label}{i.hrNote && ` — ${i.hrNote}`} · {i.hrBy?.fullName} {i.hrAt && fmtDateTime(i.hrAt)}
                      </span>
                    )}
                    <Button size="sm" variant="outline" onClick={() => setViewing(i)}><Eye className="h-4 w-4" /> ดูรายละเอียด</Button>
                    <Button size="sm" variant={hr ? 'outline' : 'primary'} onClick={(e) => { e.stopPropagation(); setEditing(i); }}>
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

      {viewing && <IssueDetail issue={viewing} onClose={() => setViewing(null)} onEdit={() => { setEditing(viewing); setViewing(null); }} />}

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

/** Everything about one exit problem, in one window — same look as the guard's visitor detail. */
function IssueDetail({ issue: i, onClose, onEdit }: { issue: Issue; onClose: () => void; onEdit: () => void }) {
  const hr = i.hrResult ? HR_RESULT[i.hrResult] : null;
  const open = !i.releasedAt;
  const initial = (n: string) => n.replace(/^(นาย|นางสาว|นาง|น\.ส\.)\s*/, '').charAt(0);
  // what happened, in order: guard reported → HR checked → guard let them out
  const steps = [
    { done: true, tone: 'bg-red-600', icon: <AlertTriangle className="h-4 w-4" />, title: 'รปภ. แจ้งปัญหา', sub: `${i.guard.fullName} · ${i.gate === 'FACTORY' ? 'ป้อม 2' : 'ป้อม 1'} · ${fmtDateTime(i.createdAt)}` },
    { done: !!hr, tone: 'bg-brand-600', icon: <ClipboardPen className="h-4 w-4" />, title: hr ? `HR: ${hr.label}` : 'HR ตรวจสอบ', sub: hr ? `${i.hrBy?.fullName ?? ''} · ${i.hrAt ? fmtDateTime(i.hrAt) : ''}` : 'ยังไม่ได้บันทึกผล' },
    { done: !open, tone: 'bg-green-600', icon: <CheckCircle2 className="h-4 w-4" />, title: open ? 'ปล่อยออก' : 'ปล่อยออกแล้ว', sub: open ? 'รอ รปภ. ตรวจซ้ำแล้วกด “ปกติ — ให้ออก”' : fmtDateTime(i.releasedAt!) },
  ];
  return (
    <Modal open wide title={`ปัญหาขาออก · คำขอ ${i.request.requestNo}`} onClose={onClose}>
      <div className="space-y-4">
        {/* 1. status header */}
        <div className={cx('relative overflow-hidden rounded-3xl p-4 text-white shadow-lg sm:p-5', open ? 'bg-gradient-to-br from-red-500 to-red-700 shadow-red-700/20' : 'bg-gradient-to-br from-green-500 to-green-700 shadow-green-700/20')}>
          <div className="pointer-events-none absolute -right-16 -top-20 h-56 w-56 rounded-full bg-white/10" />
          <div className="relative flex flex-wrap items-center gap-4">
            <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-white/20 ring-1 ring-white/40">
              {open ? <AlertTriangle className="h-8 w-8" /> : <CheckCircle2 className="h-8 w-8" />}
            </span>
            <div className="min-w-[14rem] flex-1">
              <div className="text-2xl font-extrabold leading-tight">{open ? 'ยังไม่ให้ออก — อยู่ที่ป้อม' : 'ปล่อยออกแล้ว'}</div>
              <div className="mt-1 inline-flex items-center gap-1.5 rounded-full bg-black/15 px-3 py-1 text-sm font-semibold">
                <Clock className="h-4 w-4" /> {open ? 'รอ HR / พนักงานผู้พาเข้าไปตรวจสอบที่ป้อม' : `ให้ออก ${fmtDateTime(i.releasedAt!)}`}
              </div>
            </div>
            <div className="rounded-2xl bg-white px-4 py-2.5 text-slate-900 shadow-md">
              <div className="text-[11px] font-semibold text-slate-500">รปภ. ตรวจพบ</div>
              <div className="text-lg font-extrabold leading-tight text-red-700">{i.reason}</div>
            </div>
          </div>
        </div>

        {/* 2. what the guard saw: note + photo */}
        {(i.note || i.hasPhoto) && (
          <div className="flex flex-wrap gap-4 rounded-2xl bg-red-50 p-4 ring-1 ring-red-200">
            <div className="min-w-[12rem] flex-1">
              <div className="text-xs font-semibold text-red-700">รายละเอียดจาก รปภ.</div>
              <p className="mt-1 text-red-900">{i.note || '—'}</p>
            </div>
            {i.hasPhoto && (
              <PhotoLink src={withBase(`/api/gate/issues/${i.id}/photo`)} title="รูปที่ รปภ. ถ่าย" icon={<Camera className="h-5 w-5" />} className="group relative block">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={withBase(`/api/gate/issues/${i.id}/photo`)} alt="รูปที่ รปภ. ถ่าย" className="h-40 w-56 rounded-xl object-cover ring-1 ring-red-200" />
                <span className="absolute bottom-2 right-2 inline-flex items-center gap-1 rounded-full bg-black/60 px-2 py-0.5 text-xs text-white"><Camera className="h-3.5 w-3.5" /> ขยาย</span>
              </PhotoLink>
            )}
          </div>
        )}

        {/* 3. person + visit, one card (same pattern as the guard view) */}
        <div className="overflow-hidden rounded-2xl bg-white ring-1 ring-slate-200">
          <div className="flex flex-wrap items-center gap-4 p-4">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-red-100 text-lg font-bold text-red-700">{initial(i.visitor.fullName)}</span>
            <div className="min-w-[10rem] flex-1">
              <div className="text-lg font-bold leading-tight text-navy-800">{i.visitor.fullName}</div>
              <div className="text-sm text-slate-500">{i.visitor.position || 'บุคคลภายนอก'}</div>
            </div>
            <div className="rounded-xl bg-slate-50 px-3 py-1.5">
              <div className="flex items-center gap-1 text-[11px] text-slate-500"><CreditCard className="h-3.5 w-3.5" /> เลขบัตรประชาชน</div>
              <div className="font-mono text-sm font-semibold text-slate-800">{fmtIdCard(i.visitor.idCardNo) || '-'}</div>
            </div>
            {i.visitor.vehiclePlate ? <ThaiPlate plate={i.visitor.vehiclePlate} /> : <span className="inline-flex items-center gap-1 rounded-xl bg-slate-50 px-3 py-2 text-sm font-semibold text-slate-500"><Car className="h-4 w-4" /> ไม่มีรถ</span>}
          </div>
          <div className="grid border-t border-slate-100 sm:grid-cols-3 sm:divide-x sm:divide-slate-100 max-sm:divide-y max-sm:divide-slate-100">
            <Info icon={<Building2 className="h-5 w-5" />} label="บริษัท / หน่วยงาน">
              <div className="font-bold leading-snug text-navy-800">{i.request.applicantOrg}</div>
              <div className="text-xs text-slate-500">หัวหน้าคณะ {i.request.applicantName}</div>
            </Info>
            <Info icon={<Clock className="h-5 w-5" />} label="วันเวลาที่อนุญาต">
              <div className="font-bold text-navy-800">{fmtVisitDate(i.request)}</div>
              <div className="text-xs text-slate-500">เวลา {i.request.timeFrom}–{i.request.timeTo} น.</div>
            </Info>
            <Info icon={<span className="text-sm font-bold">{initial(i.request.requester.fullName)}</span>} label="พนักงานผู้พาเข้า" dark>
              <div className="font-bold leading-snug text-navy-800">{i.request.requester.fullName}</div>
              {i.request.requester.phone
                ? <a href={`tel:${i.request.requester.phone}`} className="mt-1 inline-flex items-center gap-1 rounded-full bg-green-600 px-3 py-0.5 text-sm font-semibold text-white hover:bg-green-700"><Phone className="h-3.5 w-3.5" /> โทร {i.request.requester.phone}</a>
                : <div className="text-xs text-slate-500">{i.request.requester.department?.name ?? i.request.requester.position ?? ''}</div>}
            </Info>
          </div>
          <div className="flex gap-2 border-t border-slate-100 bg-brand-50/40 px-4 py-3 text-sm">
            <span className="shrink-0 font-semibold text-slate-600">วัตถุประสงค์</span>
            <span className="text-slate-800">{i.request.purpose}</span>
          </div>
        </div>

        {/* 4. timeline */}
        <div className="rounded-2xl bg-slate-50 p-4 ring-1 ring-slate-200">
          <div className="mb-3 text-sm font-bold text-navy-800">ลำดับการดำเนินการ</div>
          <ol className="relative space-y-4 pl-1">
            {steps.map((st, n) => (
              <li key={n} className="relative flex gap-3">
                {n < steps.length - 1 && <span className="absolute left-[15px] top-8 h-[calc(100%-0.25rem)] w-0.5 bg-slate-200" />}
                <span className={cx('relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-white', st.done ? st.tone : 'bg-slate-300')}>{st.icon}</span>
                <div className="min-w-0 pt-0.5">
                  <div className={cx('font-semibold', st.done ? 'text-slate-900' : 'text-slate-400')}>{st.title}</div>
                  <div className={cx('text-xs', st.done ? 'text-slate-500' : 'text-slate-400')}>{st.sub}</div>
                  {n === 1 && i.hrNote && <p className="mt-1.5 rounded-xl bg-white px-3 py-2 text-sm text-slate-700 ring-1 ring-slate-200">{i.hrNote}</p>}
                </div>
              </li>
            ))}
          </ol>
        </div>

        {/* 5. actions */}
        <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-4">
          <Link href={`/requests/${i.request.id}`} className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"><ExternalLink className="h-4 w-4" /> เปิดคำขอ {i.request.requestNo}</Link>
          <Button onClick={onEdit}><ClipboardPen className="h-4 w-4" /> {hr ? 'แก้ผลการตรวจสอบ' : 'บันทึกผลการตรวจสอบ'}</Button>
        </div>
      </div>
    </Modal>
  );
}

function Info({ icon, label, dark, children }: { icon: React.ReactNode; label: string; dark?: boolean; children: React.ReactNode }) {
  return (
    <div className="flex gap-3 p-4">
      <span className={cx('flex h-10 w-10 shrink-0 items-center justify-center', dark ? 'rounded-full bg-navy-800 text-white' : 'rounded-xl bg-brand-50 text-brand-600')}>{icon}</span>
      <div className="min-w-0">
        <div className="text-xs font-medium text-slate-500">{label}</div>
        {children}
      </div>
    </div>
  );
}
