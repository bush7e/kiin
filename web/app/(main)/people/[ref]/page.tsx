'use client';

import { DateInput } from '@/components/date-input';
import { IdNumber } from '@/components/id-number';
import { askConfirm } from '@/components/confirm';
import { AlertTriangle, ArrowLeft, Car, CheckCircle2, FileText, GraduationCap, HelpCircle, History, IdCard, Pencil, Plus, Trash2, UserRound, XCircle, UserSearch } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState, type FormEvent, type ReactNode } from 'react';
import { IdCardCopyLink } from '@/components/idcard-copy';
import { BehaviorCard, BehaviorTag, type BehaviorNote } from '@/components/behavior';
import { KIND_LABEL, RecordStateBadge, type RecordState, type Standing } from '@/components/people';
import { Alert, Button, Card, cx, Empty, Field, LinkButton, Modal, PageHeader, Spinner, StatusBadge, Table } from '@/components/ui';
import { api, useApi } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fmtDate, fmtDateTime } from '@/lib/format';
import { cardDocName } from '@/lib/idcard';
import type { CameWith, RequestStatus } from '@/lib/types';
import { fmtBirth } from '@/lib/person-key';
import { withBase } from '@/lib/base-path';
import { validityLabel, type TrainingSetOption } from '@/components/training';

type Kind = keyof typeof KIND_LABEL;

interface PersonRecord {
  id: number;
  kind: Kind;
  title: string;
  issuedAt: string | null;
  expiresAt: string | null;
  note: string | null;
  fileName: string | null;
  hasFile: boolean;
  state: RecordState;
}

interface Profile {
  ref: number;
  idCardNo: string | null;
  fullName: string;
  position: string | null;
  /** สำเนาบัตร/พาสปอร์ตล่าสุด (กดดูแล้วระบบบันทึกว่าใครดู) */
  idCardCopyId: number | null;
  names: string[];
  orgs: string[];
  /** ข้อมูลบัตรที่ รปภ. บันทึกที่ป้อม 1 */
  card?: { name: string | null; birthDate: string | null; age: number | null; expiry: string | null; docType?: string | null; checkedAt: string | null };
  summary: { visitCount: number; enteredDays: number; firstVisit: string | null; lastVisit: string | null; lastEntry: string | null };
  training: Standing;
  certificate: Standing;
  records: PersonRecord[];
  /** ประวัติพฤติกรรมที่ HR บันทึก (ใหม่สุดก่อน) */
  behaviors: BehaviorNote[];
  /** รถที่เคยนำเข้ามา: ทะเบียน, จำนวนครั้ง (คำขอ), วันที่ล่าสุด */
  vehicles: { plate: string; visits: number; lastDate: string }[];
  visits: {
    requestId: number;
    requestNo: string;
    org: string;
    purpose: string;
    status: RequestStatus;
    dateFrom: string;
    dateTo: string;
    position: string | null;
    vehiclePlate: string | null;
    cameWith?: CameWith;
    idCardCopyId: number | null;
    entries: number;
    firstIn: string | null;
    lastOut: string | null;
  }[];
}

export default function PersonPage() {
  const { hasRole } = useAuth();
  const { ref } = useParams<{ ref: string }>();
  const allowed = hasRole('HR', 'SAFETY');
  // จป. keeps the training / certificate records; HR can look but not change them.
  const canEdit = hasRole('SAFETY');
  const { data, error, reload } = useApi<Profile>(allowed ? `/people/${ref}` : null);
  const [editing, setEditing] = useState<PersonRecord | 'new' | null>(null);

  if (!allowed) return <Alert>หน้านี้สำหรับ จป. HR และผู้ดูแลระบบเท่านั้น</Alert>;
  if (error) return <div className="space-y-3"><Alert>{error}</Alert><LinkButton href="/people" variant="outline"><ArrowLeft className="h-4 w-4" /> กลับไปค้นหา</LinkButton></div>;
  if (!data) return <Spinner />;

  async function remove(r: PersonRecord) {
    if (!(await askConfirm(`ลบรายการ "${r.title}"?\nการลบไม่สามารถกู้คืนได้`))) return;
    await api(`/people/records/${r.id}`, { method: 'DELETE' });
    void reload();
  }

  const s = data.summary;
  const trainingRecords = data.records.filter((r) => r.kind === 'TRAINING');
  return (
    <>
      <PageHeader icon={UserSearch}
        title="ประวัติบุคคลภายนอก"
        subtitle="ข้อมูลจากคำขอเข้าพื้นที่และการผ่านป้อม รปภ. รวมกับผลอบรมความปลอดภัย"
        actions={<LinkButton href="/people" variant="outline"><ArrowLeft className="h-4 w-4" /> ค้นหาคนอื่น</LinkButton>}
      />

      {/* Who is this */}
      <Card className="mb-4">
        <div className="flex items-start gap-4">
          <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-brand-50 text-brand-700"><UserRound className="h-7 w-7" /></div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <h2 className="text-xl font-extrabold text-navy-800">{data.fullName}</h2>
              <BehaviorTag count={data.behaviors.length} />
              {data.idCardCopyId ? (
                <IdCardCopyLink copyId={data.idCardCopyId} className="inline-flex items-center gap-1.5 rounded-full bg-brand-50 px-3 py-1.5 text-sm font-medium text-brand-700 ring-1 ring-inset ring-brand-200 hover:bg-brand-100">
                  <IdCard className="h-4 w-4" /> ดูสำเนาบัตร (ล่าสุด)
                </IdCardCopyLink>
              ) : (
                <span className="text-xs text-slate-400">ไม่มีสำเนาบัตรในระบบ</span>
              )}
            </div>
            <dl className="mt-2 grid grid-cols-1 gap-x-8 gap-y-1.5 text-sm sm:grid-cols-2">
              <Info label="เลขบัตรประชาชน / พาสปอร์ต" value={data.idCardNo ? <IdNumber value={data.idCardNo} /> : 'ยังไม่มี — รปภ. กรอกที่ป้อม 1'} />
              {data.card?.name && <Info label="ชื่อตามบัตร" value={data.card.name} />}
              <Info label="วันเกิด / อายุ" value={data.card?.birthDate ? `${fmtBirth(data.card.birthDate)}${data.card.age != null ? ` (${data.card.age} ปี)` : ''}` : data.card?.age != null ? `${data.card.age} ปี` : '-'} />
              {data.card?.docType && <Info label="เอกสารที่ใช้" value={cardDocName(data.card.docType)} />}
              <Info label={`${cardDocName(data.card?.docType)}หมดอายุ`} value={data.card?.expiry ? `${fmtBirth(data.card.expiry)}${data.card.expiry < new Date().toISOString().slice(0, 10) ? ' — หมดอายุแล้ว' : ''}` : '-'} />
              <Info label="ตำแหน่ง / หน้าที่" value={data.position ?? '-'} />
              <Info label="บริษัท / หน่วยงาน" value={data.orgs.join(', ') || '-'} />
              {data.names.length > 1 && <Info label="เคยกรอกชื่ออื่นด้วย" value={data.names.filter((n) => n !== data.fullName).join(', ')} />}
            </dl>
            <div className="mt-3 border-t border-slate-100 pt-3">
              <div className="mb-1.5 flex items-center gap-1.5 text-xs text-slate-500"><Car className="h-4 w-4" /> ทะเบียนรถที่เคยนำเข้ามา</div>
              {!data.vehicles.length ? (
                <span className="text-sm text-slate-500">ไม่เคยนำรถเข้ามา</span>
              ) : (
                <ul className="flex flex-wrap gap-2">
                  {data.vehicles.map((c) => (
                    <li key={c.plate} className="rounded-xl bg-slate-100 px-3 py-1.5 text-sm ring-1 ring-inset ring-slate-200">
                      <span className="font-semibold text-slate-800">{c.plate}</span>
                      <span className="ml-2 text-xs text-slate-500">{c.visits} ครั้ง · ล่าสุด {fmtDate(c.lastDate)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      </Card>

      <BehaviorCard notes={data.behaviors} personRef={data.ref} fullName={data.fullName} canEdit={hasRole('HR')} onChanged={() => void reload()} />

      {/* Plain-language verdict */}
      {/* ใบเซอร์ hidden (user, 18 ธ.ค. 2569: overlapped with อบรม and nobody filled it in) — the data and API stay */}
      <Verdict training={data.training} />

      <div className="mb-4">
        <StatusCard icon={<GraduationCap className="h-5 w-5" />} title="การอบรม" standing={data.training} record={bestRecord(data.records, 'TRAINING')} emptyText="ยังไม่มีบันทึกว่าอบรมแล้ว" />
      </div>

      <div className="mb-5 grid grid-cols-1 gap-3 md:grid-cols-2">
        <Stat label="เคยมาแล้ว" value={`${s.visitCount} ครั้ง`} sub={s.lastVisit ? `นับจากคำขอที่อนุมัติแล้ว · ครั้งล่าสุด ${fmtDate(s.lastVisit)}` : 'ยังไม่เคยมีคำขอที่อนุมัติ'} />
        <Stat label="เข้าพื้นที่จริง" value={`${s.enteredDays} วัน`} sub={s.lastEntry ? `นับจากที่ รปภ. บันทึกเข้า · ล่าสุด ${fmtDateTime(s.lastEntry)}` : 'ยังไม่เคยผ่านป้อม (คำขออาจอนุมัติแล้วแต่ยังไม่มา)'} />
      </div>

      <Card
        className="mb-5"
        title="บันทึกอบรม"
        icon={<GraduationCap />}
        actions={canEdit && <Button size="sm" onClick={() => setEditing('new')}><Plus className="h-4 w-4" /> เพิ่มรายการ</Button>}
      >
        <p className="mb-3 text-sm text-slate-500">
          บันทึกโดย จป. ครั้งเดียว ใช้ได้ทุกครั้งที่คนนี้มาขออนุญาต ระบบจะเตือนเมื่อใกล้หมดอายุ (ภายใน 30 วัน) และเมื่อหมดอายุ
          {!canEdit && ' · คุณดูได้อย่างเดียว (การบันทึก/แก้ไขเป็นหน้าที่ของ จป.)'}
        </p>
        {!trainingRecords.length ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 px-4 py-8 text-center">
            <p className="text-sm text-slate-600">ยังไม่มีบันทึกอบรมของ {data.fullName}</p>
            {canEdit && <Button size="sm" className="mt-3" onClick={() => setEditing('new')}><Plus className="h-4 w-4" /> เพิ่มรายการแรก</Button>}
          </div>
        ) : (
          <Table head={['ชื่อรายการ', 'วันที่อบรม', 'วันหมดอายุ', 'สถานะ', 'ไฟล์', '']}>
            {trainingRecords.map((r) => (
              <tr key={r.id}>
                <td className="px-3 py-2.5">
                  <div className="font-medium text-slate-800">{r.title}</div>
                  {r.note && <div className="text-xs text-slate-500">{r.note}</div>}
                </td>
                <td className="whitespace-nowrap px-3 py-2.5">{r.issuedAt ? fmtDate(r.issuedAt) : '-'}</td>
                <td className="whitespace-nowrap px-3 py-2.5">{r.expiresAt ? fmtDate(r.expiresAt) : '-'}</td>
                <td className="px-3 py-2.5"><RecordStateBadge state={r.state} /></td>
                <td className="px-3 py-2.5">
                  {r.hasFile ? (
                    <a href={withBase(`/api/people/records/${r.id}/file`)} target="_blank" className="inline-flex items-center gap-1 text-brand-700 hover:underline">
                      <FileText className="h-4 w-4" /> เปิดไฟล์
                    </a>
                  ) : '-'}
                </td>
                <td className="whitespace-nowrap px-3 py-2.5 text-right">
                  {canEdit && (
                    <>
                      <button onClick={() => setEditing(r)} className="rounded p-1.5 text-slate-500 hover:bg-slate-100" aria-label="แก้ไข"><Pencil className="h-4 w-4" /></button>
                      <button onClick={() => remove(r)} className="rounded p-1.5 text-red-500 hover:bg-red-50" aria-label="ลบ"><Trash2 className="h-4 w-4" /></button>
                    </>
                  )}
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Card>

      <Card title="ประวัติการเข้าพื้นที่" icon={<History />}>
        <p className="mb-3 text-sm text-slate-500">ทุกคำขอที่มีชื่อคนนี้ · “ผ่านป้อม” คือจำนวนครั้งที่ รปภ. บันทึกเข้า (ถ้าเป็น 0 แปลว่ายังไม่ได้มาจริง)</p>
        {!data.visits.length ? (
          <Empty>ยังไม่มีประวัติ</Empty>
        ) : (
          <Table head={['เลขที่คำขอ', 'บริษัท / วัตถุประสงค์', 'วันที่', 'ทะเบียนรถ', 'สำเนาบัตร', 'สถานะ', 'ผ่านป้อม (ครั้ง)', 'เข้าครั้งแรก', 'ออกล่าสุด']}>
            {data.visits.map((v) => (
              <tr key={`${v.requestId}`}>
                <td className="whitespace-nowrap px-3 py-2.5"><Link href={`/requests/${v.requestId}`} className="font-medium text-brand-700 hover:underline">{v.requestNo}</Link></td>
                <td className="px-3 py-2.5">
                  <div>{v.org}</div>
                  <div className="max-w-xs truncate text-xs text-slate-500">{v.purpose}</div>
                </td>
                <td className="whitespace-nowrap px-3 py-2.5">{fmtDate(v.dateFrom)}{v.dateTo !== v.dateFrom && ` – ${fmtDate(v.dateTo)}`}</td>
                <td className="whitespace-nowrap px-3 py-2.5">
                  {v.cameWith?.changed ? (
                    <>{v.cameWith.plates.join(', ') || 'ไม่ได้นำรถมา'}<div className="text-xs text-amber-700">ในคำขอ: {v.cameWith.requested ?? 'ไม่มีรถ'}</div></>
                  ) : v.vehiclePlate || <span className="text-slate-400">ไม่มีรถ</span>}
                </td>
                <td className="whitespace-nowrap px-3 py-2.5">
                  {v.idCardCopyId ? (
                    <IdCardCopyLink copyId={v.idCardCopyId} className="inline-flex items-center gap-1 text-brand-700 hover:underline">
                      <IdCard className="h-4 w-4" /> ดูสำเนา
                    </IdCardCopyLink>
                  ) : <span className="text-slate-400">-</span>}
                </td>
                <td className="px-3 py-2.5"><StatusBadge status={v.status} /></td>
                <td className="px-3 py-2.5 text-center">{v.entries}</td>
                <td className="whitespace-nowrap px-3 py-2.5">{v.firstIn ? fmtDateTime(v.firstIn) : '-'}</td>
                <td className="whitespace-nowrap px-3 py-2.5">{v.lastOut ? fmtDateTime(v.lastOut) : '-'}</td>
              </tr>
            ))}
          </Table>
        )}
      </Card>

      <RecordModal
        key={editing === 'new' ? 'new' : editing?.id ?? 'none'}
        record={editing}
        personRef={data.ref}
        onClose={() => setEditing(null)}
        onDone={() => { setEditing(null); void reload(); }}
      />
    </>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-sm">
      <div className="text-sm font-medium text-slate-600">{label}</div>
      <div className="mt-1 text-3xl font-extrabold text-navy-800">{value}</div>
      <div className="mt-0.5 text-xs text-slate-500">{sub}</div>
    </div>
  );
}

function Info({ label, value, mono }: { label: string; value: React.ReactNode; mono?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className={cx('break-words font-medium text-slate-800', mono && 'font-mono')}>{value}</dd>
    </div>
  );
}

/** The record that decides the standing: one still in date (no expiry counts as the latest), else the most recently expired. */
function bestRecord(records: PersonRecord[], kind: Kind) {
  const mine = records.filter((r) => r.kind === kind);
  const rank = (r: PersonRecord) => (r.expiresAt ? new Date(r.expiresAt).getTime() : Number.MAX_SAFE_INTEGER);
  return mine.sort((a, b) => rank(b) - rank(a))[0] ?? null;
}

const STANDING_VIEW: Record<Standing, { text: string; icon: typeof CheckCircle2; box: string; tone: string }> = {
  VALID: { text: 'ผ่านแล้ว', icon: CheckCircle2, box: 'border-green-200 bg-green-50', tone: 'text-green-700' },
  EXPIRING: { text: 'ใกล้หมดอายุ', icon: AlertTriangle, box: 'border-amber-200 bg-amber-50', tone: 'text-amber-700' },
  EXPIRED: { text: 'หมดอายุแล้ว', icon: XCircle, box: 'border-red-200 bg-red-50', tone: 'text-red-700' },
  NONE: { text: 'ยังไม่มีข้อมูล', icon: HelpCircle, box: 'border-slate-200 bg-slate-50', tone: 'text-slate-600' },
};

function StatusCard({ icon, title, standing, record, emptyText }: { icon: ReactNode; title: string; standing: Standing; record: PersonRecord | null; emptyText: string }) {
  const v = STANDING_VIEW[standing];
  return (
    <div className={cx('flex items-start gap-3 rounded-3xl border p-4 shadow-sm', v.box)}>
      <div className={cx('flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white', v.tone)}>{icon}</div>
      <div className="min-w-0 flex-1">
        <div className="text-sm font-medium text-slate-600">{title}</div>
        <div className={cx('flex items-center gap-1.5 text-xl font-extrabold', v.tone)}><v.icon className="h-5 w-5" /> {v.text}</div>
        <div className="mt-0.5 text-sm text-slate-600">
          {record ? (
            <>
              {record.title}
              <span className="text-slate-500"> · {record.expiresAt ? `หมดอายุ ${fmtDate(record.expiresAt)}` : 'ไม่มีวันหมดอายุ'}</span>
            </>
          ) : emptyText}
        </div>
      </div>
    </div>
  );
}

/** One sentence a person can act on, built from the two standings. */
function Verdict({ training }: { training: Standing }) {
  const issues: string[] = [];
  if (training === 'EXPIRED') issues.push('การอบรมหมดอายุแล้ว');
  if (training === 'NONE') issues.push('ยังไม่มีบันทึกการอบรม');
  if (training === 'EXPIRING') issues.push('การอบรมใกล้หมดอายุ');

  if (!issues.length) return <div className="mb-4"><Alert kind="success"><b>ข้อมูลครบ</b> — อบรมแล้วและยังไม่หมดอายุ</Alert></div>;
  const red = training === 'EXPIRED';
  return (
    <div className="mb-4">
      <Alert kind={red ? 'error' : 'warning'}>
        <b>{red ? 'ควรตรวจสอบก่อนอนุญาตให้เข้าพื้นที่' : 'ข้อมูลยังไม่ครบ'}</b> — {issues.join(' · ')}
      </Alert>
    </div>
  );
}

const SUGGESTIONS = ['อบรมความปลอดภัยในการทำงาน', 'อบรมก่อนเข้าพื้นที่โรงงาน'];
const OTHER = '__other__';
const bkkToday = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Bangkok' });
const addDays = (d: string, n: number) => { const t = new Date(d + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };

function RecordModal({ record, personRef, onClose, onDone }: {
  record: PersonRecord | 'new' | null;
  personRef: number;
  onClose: () => void;
  onDone: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const existing = record && record !== 'new' ? record : null;
  // ชื่อรายการ = เลือกจากชุดอบรม (คนที่มาอบรมกับ จป. โดยตรง) หรือพิมพ์เอง (user, 25 ธ.ค. 2569)
  const sets = useApi<TrainingSetOption[]>('/training/sets');
  const [title, setTitle] = useState(existing?.title ?? '');
  const [custom, setCustom] = useState(false);
  const [issuedAt, setIssuedAt] = useState(existing ? existing.issuedAt?.slice(0, 10) ?? '' : bkkToday());
  const [expiresAt, setExpiresAt] = useState(existing?.expiresAt?.slice(0, 10) ?? '');
  // records saved from a set are stored as "อบรมความปลอดภัย: ชื่อชุด" (same as passes from the quiz)
  const chosen = sets.data?.find((s) => s.name === title || `อบรมความปลอดภัย: ${s.name}` === title);
  const typing = custom || (!!title && !chosen && !SUGGESTIONS.includes(title));
  // ชุดอบรม → วันหมดอายุ = วันที่อบรม + อายุผลผ่านของชุด (validDays) ระบบกำหนดเอง แก้ไม่ได้ (user, 25 ธ.ค. 2569)
  const unchanged = !!existing && title === existing.title && issuedAt === (existing.issuedAt?.slice(0, 10) ?? '');
  const autoExpiry = unchanged ? (existing!.expiresAt?.slice(0, 10) ?? '') : chosen && issuedAt ? addDays(issuedAt, chosen.validDays) : '';

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const form = new FormData(e.currentTarget);
      if (existing) {
        await api(`/people/records/${existing.id}`, {
          method: 'PUT',
          body: Object.fromEntries([...form.entries()].filter(([k]) => k !== 'file')),
        });
      } else {
        await api(`/people/${personRef}/records`, { body: form });
      }
      onDone();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={!!record} title={existing ? 'แก้ไขบันทึกอบรม' : 'เพิ่มบันทึกอบรม'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        {/* only อบรม now (ใบเซอร์ hidden) */}
        <input type="hidden" name="kind" value="TRAINING" />
        <Field label="ชื่อรายการ" required>
          <select className="input" value={chosen ? chosen.name : typing ? OTHER : title} required={!typing}
            onChange={(e) => {
              const v = e.target.value;
              if (v === OTHER) { setCustom(true); setTitle(''); return; }
              setCustom(false); setTitle(v);
            }}>
            <option value="" disabled>— เลือกชุดอบรม —</option>
            {(sets.data ?? []).length > 0 && (
              <optgroup label="ชุดอบรม">{sets.data!.map((s) => <option key={s.id} value={s.name}>{s.name}</option>)}</optgroup>
            )}
            <optgroup label="อื่น ๆ">
              {SUGGESTIONS.map((s) => <option key={s} value={s}>{s}</option>)}
              <option value={OTHER}>พิมพ์ชื่อเอง…</option>
            </optgroup>
          </select>
          {typing && (
            <input className="input mt-2" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="พิมพ์ชื่อรายการ" required maxLength={255} autoFocus={custom} />
          )}
          <input type="hidden" name="title" value={title} />
          {chosen && !existing && <p className="mt-1 text-xs text-emerald-700">บันทึกแล้วนับเป็นผ่านอบรมชุดนี้ทันที ป้อม 2 และแบบคำขอเห็นผลเลย</p>}
        </Field>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="วันที่อบรม"><DateInput name="issuedAt" className="input" value={issuedAt} required={!!chosen} onChange={(e) => setIssuedAt(e.target.value)} /></Field>
          {chosen ? (
            <Field label="วันหมดอายุ" hint={`ระบบกำหนดตามชุดอบรม (ใช้ได้ ${validityLabel({ validDays: chosen.validDays })})`}>
              <div className="input flex items-center bg-slate-50 text-slate-700">{autoExpiry ? fmtDate(autoExpiry) : 'เลือกวันที่อบรมก่อน'}</div>
              <input type="hidden" name="expiresAt" value={autoExpiry} />
            </Field>
          ) : (
            <Field label="วันหมดอายุ" hint="เว้นว่างถ้าไม่มีวันหมดอายุ"><DateInput name="expiresAt" className="input" value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} /></Field>
          )}
        </div>
        <Field label="หมายเหตุ"><textarea name="note" className="input" rows={2} defaultValue={existing?.note ?? ''} maxLength={1000} /></Field>
        {!existing && (
          <Field label="แนบไฟล์ (ไม่บังคับ)" hint="PDF หรือรูปภาพ ไม่เกิน 10 MB"><input name="file" type="file" className="input" accept=".pdf,image/*" /></Field>
        )}
        {error && <Alert>{error}</Alert>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>ยกเลิก</Button>
          <Button type="submit" loading={busy}>บันทึก</Button>
        </div>
      </form>
    </Modal>
  );
}
