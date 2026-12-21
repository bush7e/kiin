'use client';

/**
 * ลิงก์ให้ผู้มาเยือนกรอก (user, 21 ธ.ค. 2569): the employee makes a link per party, sends it, and takes what came back into the request form
 * (/requests/new?invite=<id>), sends it back with a note, or declines it. Everyone sees only their own links.
 */
import { Car, Check, CheckCircle2, Clock, Copy, Link2, Phone, Plus, Send, Share2, Undo2, XCircle } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { askConfirm, DONT_FORGET_ID } from '@/components/confirm';
import { copyText, type TrainingSetOption } from '@/components/training';
import { Alert, Button, Card, cx, Empty, Field, LinkButton, Modal, PageHeader, Spinner, StatusBadge } from '@/components/ui';
import { NO_TYPE, typeInfo, type TypeValue, VisitorTypeFields } from '@/components/visitor-type';
import { ZoneCardChip, ZonePicker } from '@/components/zone-card';
import { api, useApi } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { BASE_PATH } from '@/lib/base-path';
import { fmtDate, fmtDateTime } from '@/lib/format';
import type { Invite, InviteStatus } from '@/lib/invite';
import type { Master, RequestStatus } from '@/lib/types';

type Row = Invite & { trained: boolean[] | null; expired: boolean; typeName: string; request: { id: number; requestNo: string; status: RequestStatus } | null };
interface List { baseUrl: string | null; lanUrl: string | null; items: Row[] }

const STATE: Record<InviteStatus, { label: string; cls: string }> = {
  OPEN: { label: 'รอผู้มาเยือนกรอก', cls: 'bg-blue-50 text-blue-700' },
  SUBMITTED: { label: 'กรอกแล้ว รอคุณรับ', cls: 'bg-brand-600 text-white' },
  RETURNED: { label: 'รอผู้มาเยือนแก้ไข', cls: 'bg-blue-50 text-blue-700' },
  USED: { label: 'รับแล้ว', cls: 'bg-green-100 text-green-800' },
  DECLINED: { label: 'ไม่รับ', cls: 'bg-slate-100 text-slate-600' },
  CANCELLED: { label: 'ยกเลิก', cls: 'bg-slate-100 text-slate-600' },
};

/** approved: the party's own link now shows their passes */
const hasPass = (r: Row) => !!r.request && ['APPROVED', 'IN_PROGRESS'].includes(r.request.status);

export default function InvitesPage() {
  const router = useRouter();
  const { refreshTasks } = useAuth();
  const { data, error, reload } = useApi<List>('/invites');
  const [creating, setCreating] = useState(false);
  const [sharing, setSharing] = useState<number | null>(null);
  const [asking, setAsking] = useState<{ row: Row; kind: 'return' | 'decline' } | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // the party may be filling it in right now
  useEffect(() => {
    const t = setInterval(() => void reload(), 20_000);
    return () => clearInterval(t);
  }, [reload]);

  const urlOf = (r: Row) => {
    // the developer's machine: its .env may still name the live site, where this link does not exist
    const local = /^(localhost|127\.)/.test(window.location.hostname) && data?.lanUrl ? data.lanUrl + BASE_PATH : null;
    return `${local ?? data?.baseUrl ?? window.location.origin + BASE_PATH}/i/${r.token}`;
  };
  const refresh = async () => {
    await reload();
    refreshTasks();
  };
  async function cancel(r: Row) {
    if (!(await askConfirm(`ยกเลิกลิงก์ “${r.label}”? ผู้มาเยือนจะเปิดลิงก์นี้ไม่ได้อีก${r.data ? ' และข้อมูลที่กรอกไว้จะถูกลบ' : ''}`, { danger: true, ok: 'ยกเลิกลิงก์' }))) return;
    try {
      setActionError(null);
      await api(`/invites/${r.id}/cancel`, { method: 'POST' });
    } catch (e) {
      setActionError((e as Error).message);
    }
    await refresh();
  }

  const waiting = data?.items.filter((r) => r.status === 'SUBMITTED') ?? [];
  const sent = data?.items.filter((r) => ['OPEN', 'RETURNED'].includes(r.status)) ?? [];
  const done = data?.items.filter((r) => ['USED', 'DECLINED'].includes(r.status)) ?? [];
  const shared = data?.items.find((r) => r.id === sharing) ?? null;

  return (
    <>
      <PageHeader icon={Link2} title="ลิงก์ให้ผู้มาเยือนกรอก" subtitle="ส่งลิงก์ให้คนที่จะพาเข้ากรอกข้อมูลเอง แล้วคุณกดรับมากรอกต่อ"
        actions={<Button onClick={() => setCreating(true)}><Plus className="h-4 w-4" /> สร้างลิงก์ใหม่</Button>} />
      {error && <Alert>{error}</Alert>}
      {actionError && <div className="mb-4"><Alert>{actionError}</Alert></div>}
      {!data ? !error && <Spinner /> : (
        <div className="space-y-5">
          {waiting.map((r) => (
            <Card key={r.id} icon={<Send className="text-brand-600" />} actions={<State status={r.status} />}
              title={<span>{r.label} {r.factoryAccess !== null && <ZoneCardChip factoryAccess={r.factoryAccess} className="ml-1 align-middle" />}<span className="block text-xs font-normal text-slate-500">{r.typeName} · ส่งมาเมื่อ {fmtDateTime(r.submittedAt)} · รับได้ถึง {fmtDate(r.expiresOn)}</span></span>}>
              {r.data && (
                <>
                  <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm text-slate-600">
                    <b className="text-navy-800">{r.data.org}</b>
                    <span className="inline-flex items-center gap-1.5"><Phone className="h-4 w-4" /> {r.data.phone}</span>
                    <span>{r.data.address}</span>
                  </div>
                  <ul className="mt-3 divide-y divide-slate-100 rounded-2xl bg-slate-50/60 px-4 ring-1 ring-slate-200/70">
                    {r.data.people.map((p, i) => (
                      <li key={i} className="flex flex-wrap items-center gap-x-4 gap-y-0.5 py-2.5 text-sm">
                        <span className="min-w-48 flex-1 font-semibold text-slate-800">{i + 1}. {p.fullName}{i === 0 && <span className="ml-2 text-xs font-medium text-brand-700">หัวหน้าคณะ</span>}</span>
                        <span className="text-slate-600">{p.position}</span>
                        {p.birthDate && <span className="text-slate-500">เกิด {fmtDate(p.birthDate)}</span>}
                        <span className="inline-flex items-center gap-1 text-slate-600"><Car className="h-4 w-4" /> {p.plate || 'ไม่ได้นำรถมา'}</span>
                        {r.trained && <span className={cx('rounded-full px-2.5 py-0.5 text-xs font-semibold', r.trained[i] ? 'bg-green-100 text-green-800' : 'bg-slate-200/70 text-slate-600')}>{r.trained[i] ? 'อบรมผ่านแล้ว' : 'ยังไม่อบรม'}</span>}
                      </li>
                    ))}
                  </ul>
                </>
              )}
              <div className="mt-4 flex flex-wrap gap-2">
                <Button variant="success" onClick={() => router.push(`/requests/new?invite=${r.id}`)}><Check className="h-4 w-4" /> รับและกรอกต่อ</Button>
                <Button variant="outline" onClick={() => setAsking({ row: r, kind: 'return' })}><Undo2 className="h-4 w-4" /> ให้แก้ไข</Button>
                <Button variant="ghost" onClick={() => setAsking({ row: r, kind: 'decline' })}><XCircle className="h-4 w-4" /> ไม่รับ</Button>
              </div>
            </Card>
          ))}

          <Card title={`รอผู้มาเยือนกรอก (${sent.length})`} icon={<Clock className="text-brand-600" />}>
            {!sent.length ? <Empty>ไม่มีลิงก์ที่รออยู่ — กด “สร้างลิงก์ใหม่” แล้วส่งให้คนที่จะพาเข้า</Empty> : (
              <ul className="divide-y divide-slate-100">
                {sent.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center gap-3 py-3 first:pt-0 last:pb-0">
                    <div className="min-w-48 flex-1 text-sm">
                      <div className="font-semibold text-navy-800">{r.label} {r.factoryAccess !== null && <ZoneCardChip factoryAccess={r.factoryAccess} className="ml-1" />}</div>
                      <div className="text-slate-500">{r.typeName} · {r.expired ? 'หมดอายุแล้ว' : `กรอกได้ถึง ${fmtDate(r.expiresOn)}`}</div>
                      {r.message && <div className="text-slate-600">ให้แก้: {r.message}</div>}
                    </div>
                    {r.expired ? <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600">หมดอายุ</span> : <State status={r.status} />}
                    {!r.expired && <Button size="sm" variant="outline" onClick={() => setSharing(r.id)}><Share2 className="h-4 w-4" /> ส่งลิงก์</Button>}
                    <Button size="sm" variant="ghost" onClick={() => void cancel(r)}>ยกเลิก</Button>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          {done.length > 0 && (
            <Card title="เสร็จแล้ว" icon={<CheckCircle2 className="text-green-600" />}>
              <ul className="divide-y divide-slate-100">
                {done.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center gap-3 py-3 text-sm first:pt-0 last:pb-0">
                    <div className="min-w-48 flex-1"><div className="font-semibold text-navy-800">{r.label}</div><div className="text-slate-500">{r.typeName}{r.message && ` · ${r.message}`}</div></div>
                    {r.request ? <><StatusBadge status={r.request.status} />{hasPass(r) && <Button size="sm" variant="outline" onClick={() => setSharing(r.id)}><Share2 className="h-4 w-4" /> ส่งบัตรผ่าน</Button>}<LinkButton size="sm" variant="outline" href={`/requests/${r.request.id}`}>คำขอ {r.request.requestNo}</LinkButton></> : <State status={r.status} />}
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      )}

      {creating && <CreateDialog onClose={() => setCreating(false)} onMade={async (id) => { await reload(); setCreating(false); setSharing(id); }} />}
      {shared && <ShareDialog row={shared} url={urlOf(shared)} onClose={() => setSharing(null)} />}
      {asking && (
        <MessageDialog {...asking} onClose={() => setAsking(null)} onDone={async () => {
          const { row, kind } = asking;
          setAsking(null);
          await refresh();
          // they have to be told: the same link opens again with what they typed
          if (kind === 'return') setSharing(row.id);
        }} />
      )}
    </>
  );
}

function State({ status }: { status: InviteStatus }) {
  return <span className={cx('shrink-0 whitespace-nowrap rounded-full px-3 py-1 text-xs font-semibold', STATE[status].cls)}>{STATE[status].label}</span>;
}

function CreateDialog({ onClose, onMade }: { onClose: () => void; onMade: (id: number) => Promise<void> }) {
  const master = useApi<Master>('/master');
  const sets = useApi<TrainingSetOption[]>('/training/sets');
  const [label, setLabel] = useState('');
  const [type, setType] = useState<TypeValue>(NO_TYPE);
  const [zone, setZone] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function make() {
    if (label.trim().length < 2) return setError('กรุณาตั้งชื่อลิงก์');
    const info = typeInfo(master.data!.visitorTypes, sets.data ?? [], type);
    if (!info.done) return setError('กรุณาเลือกประเภทบุคคลภายนอก');
    if (zone === null) return setError('กรุณาเลือกบัตรเขียวหรือบัตรเหลือง');
    if (zone && info.pickSet && !info.set) return setError('บัตรเหลืองต้องอบรม กรุณาเลือกชุดอบรม');
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ id: number }>('/invites', { body: { label, visitorTypeId: type.visitorTypeId, visitorTypeOther: type.visitorTypeOther.trim() || null, trainingSetId: type.trainingSetId || null, factoryAccess: zone } });
      await onMade(r.id);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <Modal open title="สร้างลิงก์ให้ผู้มาเยือนกรอก" onClose={onClose}>
      {!master.data || !sets.data ? <Spinner /> : (
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void make(); }}>
          {error && <Alert>{error}</Alert>}
          <Field label="ชื่อลิงก์ (ไว้ให้คุณจำ)" required>
            <input className="input" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="เช่น ทีมซ่อมหม้อไอน้ำ" maxLength={100} autoFocus />
          </Field>
          <VisitorTypeFields types={master.data.visitorTypes} sets={sets.data} value={type} onChange={setType} office={zone === false} />
          <div>
            <span className="mb-1.5 block text-sm font-medium text-slate-700">บัตรผ่าน <span className="text-red-500">*</span></span>
            <ZonePicker value={zone} onChange={setZone} />
            {zone !== null && <p className="mt-1.5 text-xs text-slate-500">{zone ? 'บัตรเหลือง: ทุกคนต้องอบรมและทำข้อสอบให้ผ่านก่อนเข้าป้อม 2' : 'บัตรเขียว: ไม่ต้องอบรม ไม่ต้องทำข้อสอบ'}</p>}
          </div>
          <p className="text-xs text-slate-500">1 ลิงก์ใช้ได้ทั้งคณะ หัวหน้าคณะกรอกให้ทุกคนได้ · ลิงก์มีอายุ 7 วัน · วันเวลาและสถานที่ คุณกรอกหลังรับข้อมูล · ถ้าในคณะได้บัตรคนละสี เปลี่ยนรายคันหรือรายคนได้ตอนนั้น</p>
          <Button type="submit" className="w-full" loading={busy}><Link2 className="h-4 w-4" /> สร้างลิงก์</Button>
        </form>
      )}
    </Modal>
  );
}

function ShareDialog({ row, url, onClose }: { row: Row; url: string; onClose: () => void }) {
  const [copied, setCopied] = useState<string | null>(null);
  const text = `${hasPass(row)
    ? `อนุมัติให้เข้าพื้นที่ บริษัท น้ำตาลสุรินทร์ จำกัด แล้ว (คำขอ ${row.request!.requestNo})\nเปิดลิงก์เดิมเพื่อรับบัตรผ่าน QR และทำอบรมความปลอดภัย (ถ้ายังไม่ได้ทำ):\n${url}`
    : row.status === 'RETURNED'
    ? `รบกวนแก้ไขข้อมูลขอเข้าพื้นที่ บริษัท น้ำตาลสุรินทร์ จำกัด\n${row.message}\nเปิดลิงก์เดิมเพื่อแก้ไขแล้วส่งอีกครั้ง:\n${url}`
    : `กรุณากรอกข้อมูลเพื่อขอเข้าพื้นที่ บริษัท น้ำตาลสุรินทร์ จำกัด\nหัวหน้าคณะกรอกให้ทุกคนได้ (กรอกได้ถึง ${fmtDate(row.expiresOn)})${row.factoryAccess ? '\nส่งรายชื่อแล้วทำอบรมความปลอดภัยในลิงก์เดิม ต้องผ่านก่อนเข้าโซนโรงงาน' : ''}:\n${url}`}\nวันที่เข้าพื้นที่ ${DONT_FORGET_ID}ทุกคน`;
  const copy = async (what: string, value: string) => {
    if (await copyText(value)) {
      setCopied(what);
      setTimeout(() => setCopied(null), 2000);
    }
  };
  return (
    <Modal open title={`${hasPass(row) ? 'ส่งบัตรผ่าน' : 'ส่งลิงก์'} — ${row.label}`} onClose={onClose}>
      <div className="space-y-4">
        <p className="whitespace-pre-wrap break-words rounded-2xl bg-slate-50 p-4 text-sm text-slate-700 ring-1 ring-slate-200">{text}</p>
        <div className="grid gap-2 sm:grid-cols-2">
          <Button variant={copied === 'text' ? 'success' : 'primary'} onClick={() => void copy('text', text)}>{copied === 'text' ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />} {copied === 'text' ? 'คัดลอกแล้ว' : 'คัดลอกข้อความ + ลิงก์'}</Button>
          <Button variant={copied === 'url' ? 'success' : 'outline'} onClick={() => void copy('url', url)}>{copied === 'url' ? <Check className="h-4 w-4" /> : <Link2 className="h-4 w-4" />} {copied === 'url' ? 'คัดลอกแล้ว' : 'คัดลอกเฉพาะลิงก์'}</Button>
          {typeof navigator !== 'undefined' && 'share' in navigator && (
            <Button variant="outline" className="sm:col-span-2" onClick={() => void navigator.share({ text }).catch(() => undefined)}><Share2 className="h-4 w-4" /> แชร์ (LINE ฯลฯ)</Button>
          )}
        </div>
        <p className="text-xs text-slate-500">{hasPass(row) ? 'คนที่มีลิงก์นี้จะเห็นบัตรผ่านของทั้งคณะ' : 'เมื่อผู้มาเยือนกรอกเสร็จ คุณจะได้รับแจ้งเตือนที่กระดิ่ง'}</p>
      </div>
    </Modal>
  );
}

function MessageDialog({ row, kind, onClose, onDone }: { row: Row; kind: 'return' | 'decline'; onClose: () => void; onDone: () => Promise<void> }) {
  const [message, setMessage] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const back = kind === 'return';
  async function send() {
    if (message.trim().length < 2) return setError('กรุณาระบุข้อความถึงผู้กรอก');
    setBusy(true);
    try {
      await api(`/invites/${row.id}/${kind}`, { body: { message } });
      await onDone();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <Modal open title={back ? `ให้แก้ไข — ${row.label}` : `ไม่รับ — ${row.label}`} onClose={onClose}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void send(); }}>
        {error && <Alert>{error}</Alert>}
        <Field label={back ? 'ต้องแก้อะไร' : 'เหตุผลที่ไม่รับ'} required hint="ผู้มาเยือนจะเห็นข้อความนี้เมื่อเปิดลิงก์">
          <textarea className="input min-h-24" value={message} onChange={(e) => setMessage(e.target.value)} maxLength={500} autoFocus placeholder={back ? 'เช่น นามสกุลคนที่ 2 สะกดผิด' : 'เช่น เลื่อนงานออกไปก่อน'} />
        </Field>
        {!back && <p className="text-xs text-slate-500">ข้อมูลที่ผู้มาเยือนกรอกจะถูกลบ และลิงก์นี้ใช้ต่อไม่ได้</p>}
        <Button type="submit" variant={back ? 'primary' : 'danger'} className="w-full" loading={busy}>{back ? 'ส่งกลับให้แก้ไข' : 'ยืนยันไม่รับ'}</Button>
      </form>
    </Modal>
  );
}
