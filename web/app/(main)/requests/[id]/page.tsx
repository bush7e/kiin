'use client';

import {
  ArrowLeft,
  Ban,
  Camera,
  CheckCircle2,
  Circle,
  Clock,
  Paperclip,
  Pencil,
  Printer,
  QrCode,
  RotateCcw,
  Send,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { use, useState, type ReactNode } from 'react';
import { Alert, Button, Card, cx, LinkButton, Modal, RiskBadge, Spinner, StatusBadge, Table } from '@/components/ui';
import { api, useApi } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { ACTION_LABEL, fileSize, fmtDate, fmtDateTime, fmtVisitDate, RISK_LABEL, STEP_LABEL } from '@/lib/format';
import type { Master, RequestDetail, RequestStatus, RiskLevel } from '@/lib/types';

const GATE_LABEL = { NOT_ARRIVED: 'ยังไม่เข้า', INSIDE: 'อยู่ในพื้นที่', LEFT: 'ออกแล้ว' };
const GATE_STYLE = { NOT_ARRIVED: 'text-slate-500', INSIDE: 'text-blue-600 font-medium', LEFT: 'text-green-600' };

export default function RequestDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { user, hasRole, refreshTasks } = useAuth();
  const { data: r, error, reload } = useApi<RequestDetail>(`/requests/${id}`);
  const [showCancel, setShowCancel] = useState(false);

  if (error) return <Alert>{error}</Alert>;
  if (!r) return <Spinner />;

  const isOwner = r.requesterId === user.id;
  const editable = isOwner && ['DRAFT', 'RETURNED'].includes(r.status);
  const cancellable =
    (isOwner || hasRole('HR')) &&
    ['DRAFT', 'RETURNED', 'PENDING_SAFETY', 'PENDING_APPROVAL', 'PENDING_HR', 'APPROVED'].includes(r.status);
  const hasPasses = ['APPROVED', 'IN_PROGRESS'].includes(r.status) && (isOwner || hasRole('HR'));
  const assessment = r.assessments[0];
  const after = () => {
    void reload();
    refreshTasks();
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <Link href="/requests" className="rounded-lg p-2 text-slate-500 hover:bg-white"><ArrowLeft className="h-5 w-5" /></Link>
        <div className="flex-1">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-bold text-navy-800">คำขอเลขที่ {r.requestNo}</h1>
            <StatusBadge status={r.status} />
            {assessment && <RiskBadge level={assessment.riskLevel} />}
          </div>
          <p className="text-sm text-slate-500">
            สร้างโดย {r.requester.fullName} {r.department && `· ${r.department.name}`} · {fmtDateTime(r.createdAt)}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {editable && <LinkButton href={`/requests/${r.id}/edit`} variant="outline"><Pencil className="h-4 w-4" /> แก้ไข</LinkButton>}
          {editable && <SubmitButton id={r.id} returned={r.status === 'RETURNED'} onDone={after} />}
          {hasPasses && <LinkButton href={`/print/${r.id}/passes`} variant="success"><QrCode className="h-4 w-4" /> บัตรผ่าน QR</LinkButton>}
          <LinkButton href={`/print/${r.id}`} variant="outline"><Printer className="h-4 w-4" /> พิมพ์แบบฟอร์ม</LinkButton>
          {cancellable && <Button variant="ghost" className="text-red-600" onClick={() => setShowCancel(true)}><Ban className="h-4 w-4" /> ยกเลิกคำขอ</Button>}
        </div>
      </div>

      {r.status === 'RETURNED' && isOwner && (
        <Alert kind="warning">
          คำขอถูกส่งกลับให้แก้ไข: <b>{r.actions.filter((a) => a.action === 'RETURN').at(-1)?.comment}</b>
        </Alert>
      )}
      {r.status === 'REJECTED' && <Alert>ไม่อนุมัติ: {r.actions.filter((a) => a.action === 'REJECT').at(-1)?.comment}</Alert>}
      {r.status === 'CANCELLED' && <Alert kind="info">ยกเลิกแล้ว: {r.cancelReason}</Alert>}

      <div className="grid gap-5 xl:grid-cols-[1fr_360px]">
        <div className="min-w-0 space-y-5">
          <Card title="ส่วนที่ 1: ข้อมูลทั่วไป">
            <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
              <Info label="วันที่เข้าพื้นที่">{fmtVisitDate(r)}</Info>
              <Info label="เวลา">{r.timeFrom} – {r.timeTo} น.</Info>
              <Info label="ชื่อผู้ขออนุญาต">{r.applicantName}</Info>
              <Info label="หน่วยงาน / บริษัท">{r.applicantOrg}</Info>
              <Info label="ที่อยู่">{r.applicantAddress || '-'}</Info>
              <Info label="เบอร์ติดต่อ">{r.applicantPhone || '-'}</Info>
            </dl>
            <h3 className="mb-2 mt-5 font-semibold text-navy-800">รายชื่อผู้เข้าพื้นที่ ({r.visitors.length} คน)</h3>
            <Table head={['ลำดับ', 'ชื่อ - สกุล', 'ตำแหน่ง', 'ทะเบียนรถ', 'สถานะที่ป้อม']}>
              {r.visitors.map((v) => (
                <tr key={v.id}>
                  <td className="px-3 py-2">{v.seq}</td>
                  <td className="px-3 py-2">{v.fullName}</td>
                  <td className="px-3 py-2">{v.position || '-'}</td>
                  <td className="px-3 py-2">{v.vehiclePlate || '-'}</td>
                  <td className={cx('px-3 py-2', GATE_STYLE[v.gateStatus])}>{GATE_LABEL[v.gateStatus]}</td>
                </tr>
              ))}
            </Table>
            <h3 className="mb-2 mt-5 font-semibold text-navy-800">เอกสารแนบ</h3>
            {!r.attachments.length ? (
              <p className="text-sm text-slate-500">ไม่มี</p>
            ) : (
              <ul className="space-y-2">
                {r.attachments.map((a) => (
                  <li key={a.id}>
                    <a href={`/api/requests/${r.id}/attachments/${a.id}`} target="_blank" className="flex items-center gap-2 text-sm text-brand-700 hover:underline">
                      <Paperclip className="h-4 w-4" /> {a.fileName}
                      <span className="text-xs text-slate-500">
                        ({fileSize(a.fileSize)}){a.docSubject && ` · เรื่อง ${a.docSubject}`}{a.docNo && ` · เลขที่ ${a.docNo}`}{a.docDate && ` · ลงวันที่ ${fmtDate(a.docDate)}`}
                      </span>
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card title="ส่วนที่ 2–3: วัตถุประสงค์และประเภทบุคคลภายนอก">
            <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
              <Info label="วัตถุประสงค์" wide>{r.purpose}</Info>
              <Info label="พื้นที่ที่เข้า" wide>
                <div className="flex flex-wrap gap-1.5">
                  {r.areas.map((a) => (
                    <span key={a.area.id} className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs">{a.area.name}</span>
                  ))}
                </div>
              </Info>
              <Info label="การขออนุญาตถ่ายภาพ">
                {r.photoRequested ? <span className="flex items-center gap-1 text-amber-700"><Camera className="h-4 w-4" /> ต้องการ — {r.photoReason}</span> : 'ไม่ต้องการ'}
              </Info>
              <Info label="ประเภทบุคคลภายนอก">{r.visitorType.name}{r.visitorTypeOther && `: ${r.visitorTypeOther}`}</Info>
            </dl>
          </Card>

          {assessment && (
            <Card title="ผลการประเมินความเสี่ยง (จป.)" icon={<ShieldCheck className="h-5 w-5 text-cyan-600" />}>
              <div className="flex flex-wrap items-center gap-3 text-sm">
                <RiskBadge level={assessment.riskLevel} />
                <span className="text-slate-500">โดย {assessment.assessor.fullName} · {fmtDateTime(assessment.assessedAt)}</span>
              </div>
              {assessment.measures.length > 0 && (
                <>
                  <h4 className="mb-1 mt-3 text-sm font-medium text-slate-700">มาตรการควบคุม</h4>
                  <ul className="list-inside list-disc space-y-0.5 text-sm text-slate-700">
                    {assessment.measures.map((m) => <li key={m.measure.id}>{m.measure.name}</li>)}
                  </ul>
                </>
              )}
              {assessment.summary && <p className="mt-3 rounded-lg bg-slate-50 p-3 text-sm">{assessment.summary}</p>}
            </Card>
          )}
        </div>

        <div className="space-y-5">
          {r.status === 'PENDING_SAFETY' && hasRole('SAFETY') && <AssessPanel r={r} onDone={after} />}
          {r.status === 'PENDING_HR' && hasRole('HR') && (
            <DecisionPanel
              title="ผู้จัดการฝ่าย HR พิจารณา"
              hint="เมื่ออนุมัติ คำขอจะส่งต่อให้หัวหน้าฝ่ายของผู้ยื่นคำขออนุมัติเข้าพื้นที่"
              path={`/requests/${r.id}/hr-review`}
              options={DECISIONS}
              onDone={after}
            />
          )}
          {r.status === 'PENDING_APPROVAL' && hasRole('APPROVER') && (r.approverId === null || r.approverId === user.id || hasRole('ADMIN')) && (
            <DecisionPanel
              title="หัวหน้าฝ่ายอนุมัติเข้าพื้นที่"
              hint="เมื่ออนุมัติ ระบบจะออก QR Code บัตรผ่านให้ผู้เข้าพื้นที่ทุกคน"
              path={`/requests/${r.id}/approve`}
              options={DECISIONS}
              onDone={after}
            />
          )}
          {r.status === 'PENDING_APPROVAL' && r.approver && (
            <Alert kind="info">รอ <b>{r.approver.fullName}</b> ({r.approver.position ?? 'หัวหน้าฝ่าย'}) อนุมัติเข้าพื้นที่</Alert>
          )}
          <Progress status={r.status} />
          <Card title="ประวัติการดำเนินการ" icon={<Clock className="h-5 w-5 text-brand-600" />}>
            <ol className="relative space-y-4 border-l border-slate-200 pl-5">
              {r.actions.map((a) => (
                <li key={a.id} className="relative">
                  <span className={cx('absolute -left-[27px] top-1 h-3 w-3 rounded-full ring-4 ring-white',
                    ['REJECT', 'CANCEL'].includes(a.action) ? 'bg-red-500' : a.action === 'RETURN' ? 'bg-orange-400' : 'bg-brand-500')} />
                  <div className="text-sm font-medium text-slate-800">{ACTION_LABEL[a.action] ?? a.action}</div>
                  <div className="text-xs text-slate-500">
                    {STEP_LABEL[a.step]}{a.actor && ` · ${a.actor.fullName}`} · {fmtDateTime(a.createdAt)}
                  </div>
                  {a.comment && <div className="mt-1 rounded bg-slate-50 px-2 py-1 text-xs text-slate-600">{a.comment}</div>}
                </li>
              ))}
            </ol>
          </Card>
        </div>
      </div>

      <CancelModal open={showCancel} id={r.id} onClose={() => setShowCancel(false)} onDone={after} />
    </div>
  );
}

function Info({ label, wide, children }: { label: string; wide?: boolean; children: ReactNode }) {
  return (
    <div className={wide ? 'sm:col-span-2' : ''}>
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="mt-0.5 text-slate-800">{children}</dd>
    </div>
  );
}

const DECISIONS: DecisionOption[] = [
  { decision: 'APPROVE', label: 'อนุมัติ', variant: 'success', icon: CheckCircle2 },
  { decision: 'REJECT', label: 'ไม่อนุมัติ', variant: 'danger', icon: XCircle, needsComment: true },
  { decision: 'RETURN', label: 'ส่งกลับแก้ไข', variant: 'warning', icon: RotateCcw, needsComment: true },
];

// REJECTED is left out of "done" for later steps; the timeline shows who rejected it.
const PROGRESS: { label: string; done: RequestStatus[]; current: RequestStatus[] }[] = [
  { label: 'พนักงานยื่นคำขอ', done: ['PENDING_SAFETY', 'PENDING_HR', 'PENDING_APPROVAL', 'APPROVED', 'IN_PROGRESS', 'COMPLETED', 'REJECTED', 'EXPIRED'], current: ['DRAFT', 'RETURNED'] },
  { label: 'จป. ประเมินความเสี่ยง', done: ['PENDING_HR', 'PENDING_APPROVAL', 'APPROVED', 'IN_PROGRESS', 'COMPLETED', 'EXPIRED'], current: ['PENDING_SAFETY'] },
  { label: 'ผู้จัดการฝ่าย HR อนุมัติ', done: ['PENDING_APPROVAL', 'APPROVED', 'IN_PROGRESS', 'COMPLETED', 'EXPIRED'], current: ['PENDING_HR'] },
  { label: 'หัวหน้าฝ่ายอนุมัติเข้าพื้นที่', done: ['APPROVED', 'IN_PROGRESS', 'COMPLETED', 'EXPIRED'], current: ['PENDING_APPROVAL'] },
  { label: 'รปภ. ควบคุมการเข้า-ออก', done: ['COMPLETED'], current: ['APPROVED', 'IN_PROGRESS'] },
];

function Progress({ status }: { status: RequestStatus }) {
  return (
    <Card title="ขั้นตอน">
      <ol className="space-y-3">
        {PROGRESS.map((p) => {
          const done = p.done.includes(status);
          const current = p.current.includes(status);
          return (
            <li key={p.label} className="flex items-center gap-3 text-sm">
              {done ? <CheckCircle2 className="h-5 w-5 text-leaf-600" /> : current ? <Clock className="h-5 w-5 text-amber-500" /> : <Circle className="h-5 w-5 text-slate-300" />}
              <span className={cx(done ? 'text-slate-700' : current ? 'font-semibold text-amber-700' : 'text-slate-400')}>{p.label}</span>
            </li>
          );
        })}
      </ol>
    </Card>
  );
}

function SubmitButton({ id, returned, onDone }: { id: number; returned: boolean; onDone: () => void }) {
  const [loading, setLoading] = useState(false);
  return (
    <Button
      loading={loading}
      onClick={async () => {
        if (!confirm(returned ? 'ส่งคำขออีกครั้ง?' : 'ยืนยันส่งคำขอ? หลังส่งแล้วจะแก้ไขไม่ได้จนกว่าจะถูกส่งกลับ')) return;
        setLoading(true);
        try {
          await api(`/requests/${id}/submit`, { method: 'POST' });
          onDone();
        } catch (e) {
          alert((e as Error).message);
        } finally {
          setLoading(false);
        }
      }}
    >
      <Send className="h-4 w-4" /> {returned ? 'ส่งอีกครั้ง' : 'ส่งคำขอ'}
    </Button>
  );
}

function AssessPanel({ r, onDone }: { r: RequestDetail; onDone: () => void }) {
  const master = useApi<Master>('/master');
  const order: RiskLevel[] = ['LOW', 'MEDIUM', 'HIGH'];
  const suggested = r.areas.reduce<RiskLevel>(
    (max, a) => (order.indexOf(a.area.defaultRiskLevel) > order.indexOf(max) ? a.area.defaultRiskLevel : max),
    'LOW',
  );
  const [riskLevel, setRiskLevel] = useState<RiskLevel>(suggested);
  const [measureIds, setMeasureIds] = useState<number[]>([]);
  const [summary, setSummary] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function send(result: 'PASS' | 'RETURN') {
    if (result === 'RETURN' && !summary.trim()) return setError('กรุณาระบุเหตุผลที่ส่งกลับ');
    setBusy(result);
    setError(null);
    try {
      await api(`/requests/${r.id}/assess`, { body: { riskLevel, measureIds, summary, result } });
      onDone();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card title="ประเมินความเสี่ยง" icon={<ShieldCheck className="h-5 w-5 text-cyan-600" />} className="ring-2 ring-cyan-200">
      <div className="space-y-4">
        <div>
          <span className="mb-1.5 block text-sm font-medium text-slate-700">ระดับความเสี่ยง</span>
          <div className="grid grid-cols-3 gap-2">
            {order.map((lv) => (
              <button key={lv} type="button" onClick={() => setRiskLevel(lv)}
                className={cx('rounded-lg border py-2 text-sm font-medium', riskLevel === lv
                  ? { LOW: 'border-green-500 bg-green-50 text-green-700', MEDIUM: 'border-amber-500 bg-amber-50 text-amber-700', HIGH: 'border-red-500 bg-red-50 text-red-700' }[lv]
                  : 'border-slate-200 text-slate-600')}>
                {RISK_LABEL[lv]}
              </button>
            ))}
          </div>
          <p className="mt-1 text-xs text-slate-500">ค่าแนะนำจากพื้นที่ที่ขอเข้า: {RISK_LABEL[suggested]}</p>
        </div>
        <div>
          <span className="mb-1.5 block text-sm font-medium text-slate-700">มาตรการควบคุม</span>
          <div className="space-y-1.5">
            {master.data?.measures.map((m) => (
              <label key={m.id} className="flex items-start gap-2 text-sm">
                <input type="checkbox" className="mt-1" checked={measureIds.includes(m.id)}
                  onChange={(e) => setMeasureIds((ids) => (e.target.checked ? [...ids, m.id] : ids.filter((x) => x !== m.id)))} />
                {m.name}
              </label>
            ))}
          </div>
        </div>
        <label className="block">
          <span className="mb-1 block text-sm font-medium text-slate-700">สรุปผล / ความเห็น</span>
          <textarea className="input min-h-20" value={summary} onChange={(e) => setSummary(e.target.value)} />
        </label>
        {error && <Alert>{error}</Alert>}
        <div className="grid grid-cols-2 gap-2">
          <Button variant="warning" loading={busy === 'RETURN'} disabled={!!busy} onClick={() => send('RETURN')}><RotateCcw className="h-4 w-4" /> ส่งกลับแก้ไข</Button>
          <Button variant="success" loading={busy === 'PASS'} disabled={!!busy} onClick={() => send('PASS')}><CheckCircle2 className="h-4 w-4" /> ผ่าน ส่งอนุมัติ</Button>
        </div>
      </div>
    </Card>
  );
}

interface DecisionOption {
  decision: string;
  label: string;
  variant: 'success' | 'danger' | 'warning';
  icon: typeof CheckCircle2;
  needsComment?: boolean;
}

function DecisionPanel({ title, hint, path, options, onDone }: {
  title: string;
  hint?: string;
  path: string;
  options: DecisionOption[];
  onDone: () => void;
}) {
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function send(o: DecisionOption) {
    if (o.needsComment && !comment.trim()) return setError(`กรุณาระบุเหตุผลที่${o.label}`);
    if (!confirm(`ยืนยัน "${o.label}"?`)) return;
    setBusy(o.decision);
    setError(null);
    try {
      await api(path, { body: { decision: o.decision, comment } });
      onDone();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card title={title} icon={<CheckCircle2 className="h-5 w-5 text-leaf-600" />} className="ring-2 ring-green-200">
      <div className="space-y-3">
        {hint && <p className="text-sm text-slate-500">{hint}</p>}
        <label className="block">
          <span className="mb-1 block text-sm font-medium text-slate-700">ความเห็น</span>
          <textarea className="input min-h-20" value={comment} onChange={(e) => setComment(e.target.value)} placeholder="จำเป็นเมื่อไม่อนุมัติ หรือส่งกลับแก้ไข" />
        </label>
        {error && <Alert>{error}</Alert>}
        <div className="flex flex-col gap-2">
          {options.map((o) => (
            <Button key={o.decision} variant={o.variant} loading={busy === o.decision} disabled={!!busy} onClick={() => send(o)}>
              <o.icon className="h-4 w-4" /> {o.label}
            </Button>
          ))}
        </div>
      </div>
    </Card>
  );
}

function CancelModal({ open, id, onClose, onDone }: { open: boolean; id: number; onClose: () => void; onDone: () => void }) {
  const router = useRouter();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Modal open={open} title="ยกเลิกคำขอ" onClose={onClose}>
      <label className="block">
        <span className="mb-1 block text-sm font-medium text-slate-700">เหตุผลที่ยกเลิก *</span>
        <textarea className="input min-h-20" value={reason} onChange={(e) => setReason(e.target.value)} />
      </label>
      {error && <div className="mt-3"><Alert>{error}</Alert></div>}
      <div className="mt-4 flex justify-end gap-2">
        <Button variant="outline" onClick={onClose}>ปิด</Button>
        <Button
          variant="danger"
          loading={busy}
          onClick={async () => {
            if (!reason.trim()) return setError('กรุณาระบุเหตุผล');
            setBusy(true);
            try {
              await api(`/requests/${id}/cancel`, { body: { reason } });
              onClose();
              onDone();
              router.refresh();
            } catch (e) {
              setError((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          ยืนยันยกเลิก
        </Button>
      </div>
    </Modal>
  );
}
