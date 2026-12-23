'use client';

import { Truck, Users, ShieldCheck, ClipboardCheck, Copy, XCircle } from 'lucide-react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { use, useState, type ReactNode } from 'react';
import { ACTION_BTN, VIEW_BTN, RequestTable, TrainingCell } from '@/components/RequestTable';
import { Alert, Card, PageHeader, Spinner, StatusBadge, Table, Tabs } from '@/components/ui';
import { SafetyChip } from '@/components/safety-state';
import { askConfirm, showMessage } from '@/components/confirm';
import { api, useApi } from '@/lib/api';
import { fmtDateTime } from '@/lib/format';
import type { Paged, RequestSummary } from '@/lib/types';

const KINDS = {
  assess: {
    title: 'ประเมินความเสี่ยง',
    subtitle: 'คำขอที่มีคนเข้าโซนโรงงาน — ได้ QR แล้ว (HR อนุมัติ หรือบุคคลภายนอกยื่นเองที่ป้อม) เข้าป้อม 1 ได้ · จป. อนุญาตและคนนั้นอบรมผ่านแล้วจึงเข้าป้อม 2 ได้',
    query: 'safety=wait',
    done: 'safety=done',
  },
  hr: {
    title: 'อนุมัติ (ผู้จัดการฝ่ายบริหารทรัพยากรบุคคล)',
    subtitle: 'คำขอที่ผู้จัดการฝ่ายอนุมัติแล้ว รอผู้จัดการฝ่าย HR ตรวจสอบ อนุมัติ / ไม่อนุมัติ — อนุมัติแล้วระบบออก QR ให้ทันที',
    query: 'status=PENDING_HR',
    done: 'status=PENDING_SAFETY,APPROVED,IN_PROGRESS,COMPLETED,REJECTED,EXPIRED',
  },
  approve: {
    title: 'อนุมัติ (ผู้จัดการฝ่าย)',
    subtitle: 'คำขอที่พนักงานส่งมา ให้ทำงานในฝ่ายของคุณ — อนุมัติแล้วส่งต่อผู้จัดการฝ่าย HR',
    query: 'status=PENDING_APPROVAL&approver=me',
    done: 'status=PENDING_HR,PENDING_SAFETY,APPROVED,IN_PROGRESS,COMPLETED,REJECTED,EXPIRED&approver=me',
  },
};

export default function TasksPage({ params }: { params: Promise<{ kind: string }> }) {
  const { kind } = use(params);
  const def = KINDS[kind as keyof typeof KINDS];
  if (!def) notFound();
  const [tab, setTab] = useState<'todo' | 'done'>('todo');
  const assess = kind === 'assess';
  const q = tab === 'todo' ? def.query : def.done;
  const { data, error, loading } = useApi<Paged<RequestSummary>>(`/requests?scope=all&${q}${assess ? '&self=no' : ''}`);
  // จป.: requests the drivers made themselves at ป้อม 1 get their own box on top, oldest first (user, 18 ธ.ค. 2569)
  const own = useApi<Paged<RequestSummary>>(assess ? `/requests?scope=all&${q}&self=yes${tab === 'todo' ? '&order=asc' : ''}` : null);
  const total = (data?.total ?? 0) + (own.data?.total ?? 0);

  return (
    <>
      <PageHeader icon={kind === 'assess' ? ShieldCheck : ClipboardCheck} title={def.title} subtitle={def.subtitle} />
      <Card>
        <Tabs className="mb-4" value={tab} onChange={setTab} items={[
          { key: 'todo', label: 'รอดำเนินการ', count: tab === 'todo' && data ? total : undefined },
          { key: 'done', label: 'ดำเนินการแล้ว' },
        ]} />
        {(error || own.error) && <Alert>{error ?? own.error}</Alert>}
        {assess ? (
          <div className="space-y-5">
            {/* มีพนักงานพาเข้า first, ยื่นเข้าเอง below (user, 18 ธ.ค. 2569) */}
            <Box tone="blue" icon={<Users className="h-5 w-5" />} title="มีพนักงานพาเข้า" count={data?.total}>
              {loading && !data ? <Spinner /> : data && (
                <RequestTable items={data.items} showTraining showPlates
                  action={tab === 'todo' ? { label: 'ประเมินความเสี่ยง', href: (r) => `/requests/${r.id}/assess` } : undefined}
                  empty="ไม่มีรายการ" />
              )}
            </Box>
            <Box tone="orange" icon={<Truck className="h-5 w-5" />} title="ยื่นเข้าเอง (หน้าป้อม)" count={own.data?.total}
              hint={tab === 'todo' ? 'รถส่งของ / น้ำตาล-โมลาส-ไม้สับ / น้ำมัน-สารเคมี ที่กรอกเองที่ป้อม 1 — ไม่มีพนักงานพาเข้า รออยู่หน้าป้อม เรียงจากรอนานสุด' : undefined}>
              {own.loading && !own.data ? <Spinner /> : own.data && <SelfList items={own.data.items} todo={tab === 'todo'} onChange={own.reload} />}
            </Box>
          </div>
        ) : loading && !data ? <Spinner /> : data && (
          <RequestTable items={data.items}
            empty={tab === 'todo' ? 'ไม่มีรายการรอดำเนินการ 🎉' : 'ยังไม่มีรายการ'} />
        )}
      </Card>
    </>
  );
}

function Box({ tone, icon, title, count, hint, children }: { tone: 'orange' | 'blue'; icon: ReactNode; title: string; count?: number; hint?: string; children: ReactNode }) {
  const c = tone === 'orange'
    ? { ring: 'ring-slate-200', head: 'bg-slate-50 text-navy-800', pill: 'bg-orange-500 text-white' }
    : { ring: 'ring-slate-200', head: 'bg-brand-50 text-navy-800', pill: 'bg-brand-600 text-white' };
  return (
    <section className={`overflow-hidden rounded-2xl ring-1 ${c.ring}`}>
      <div className={`flex flex-wrap items-center gap-2 px-4 py-3 ${c.head}`}>
        {icon}
        <h2 className="text-base font-bold">{title}</h2>
        <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${c.pill}`}>{count ?? '…'} รายการ</span>
        {hint && <p className="w-full text-xs opacity-80">{hint}</p>}
      </div>
      <div className="p-3">{children}</div>
    </section>
  );
}

/** One row per driver: name · job · plate · time submitted · training · [ประเมิน] */
function SelfList({ items, todo, onChange }: { items: RequestSummary[]; todo: boolean; onChange: () => void }) {
  if (!items.length) return <p className="py-6 text-center text-sm text-slate-500">ไม่มีรายการ</p>;
  return (
    <>
    {/* computer: a table laid out like the มีพนักงานพาเข้า box below (user, 18 ธ.ค. 2569); phone: the list */}
    <div className="hidden md:block">
      <Table head={['ลำดับ', 'เลขที่คำขอ', 'ยื่นที่ป้อม', 'ผู้เข้าพื้นที่', 'บริษัท', 'ทะเบียนรถ', 'แบบทดสอบ / อบรม', 'สถานะ', '']}>
        {items.map((r, i) => (
          <tr key={r.id}>
            <td className="px-3 py-2.5 text-slate-500">{i + 1}</td>
            <td className="whitespace-nowrap px-3 py-2.5 font-medium text-brand-700">{r.requestNo}<Repeats r={r} todo={todo} onChange={onChange} /></td>
            <td className="whitespace-nowrap px-3 py-2.5">{fmtDateTime(r.createdAt)}</td>
            <td className="px-3 py-2.5">{(r.people ?? [r.applicantName]).map((n) => <div key={n} className="whitespace-nowrap">{n}</div>)}</td>
            <td className="px-3 py-2.5">{r.applicantOrg}</td>
            <td className="whitespace-nowrap px-3 py-2.5 font-semibold text-slate-800">{r.vehicles?.map((v) => v.plate).join(', ') || '-'}</td>
            <td className="px-3 py-2.5"><TrainingCell t={r.training} /></td>
            <td className="px-3 py-2.5"><span className="flex flex-col items-start gap-1"><StatusBadge status={r.status} /><SafetyChip r={r} /></span></td>
            <td className="whitespace-nowrap py-2.5 pl-2 pr-3 text-right">
              <Link href={todo ? `/requests/${r.id}/assess` : `/requests/${r.id}`}
                className={todo ? ACTION_BTN : VIEW_BTN}>
                {todo ? 'ประเมินความเสี่ยง' : 'ดูรายละเอียด'}
              </Link>
            </td>
          </tr>
        ))}
      </Table>
    </div>
    <ul className="divide-y divide-slate-100 md:hidden">
      {items.map((r) => {
        const t = r.training;
        const ok = !!t && t.total > 0 && t.passed >= t.total;
        return (
          <li key={r.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
            <div className="min-w-0 flex-1 basis-64">
              <div className="font-semibold text-navy-800">{(r.people ?? [r.applicantName]).join(', ')}</div>
              <div className="mt-0.5 flex flex-wrap gap-x-3 text-sm text-slate-600">
                <span>{t?.setName ?? '-'}</span>
                <span>รถ <b className="text-slate-800">{r.vehicles?.map((v) => v.plate).join(', ') || '-'}</b></span>
                <span>{r.applicantOrg}</span>
              </div>
              <div className="mt-0.5 text-xs text-slate-500">ยื่นที่ป้อม {fmtDateTime(r.createdAt)} · {r.requestNo}</div>
              <Repeats r={r} todo={todo} onChange={onChange} />
            </div>
            <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${ok ? 'bg-green-50 text-green-800 ring-green-200' : 'bg-amber-50 text-amber-800 ring-amber-200'}`}>
              {!t ? 'ไม่มีชุดอบรม' : ok ? `อบรมผ่าน ${t.passed}/${t.total}` : `ยังไม่อบรม / ไม่ผ่าน ${t.passed}/${t.total}`}
            </span>
            <Link href={todo ? `/requests/${r.id}/assess` : `/requests/${r.id}`}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-semibold ${todo ? 'border border-orange-200 bg-orange-50 text-orange-700 hover:bg-orange-100' : 'border border-slate-200 text-slate-700 hover:bg-slate-50'}`}>
              {todo ? 'ประเมินความเสี่ยง' : 'ดูรายละเอียด'}
            </Link>
          </li>
        );
      })}
    </ul>
    </>
  );
}

/**
 * The same driver submitting again and again at ป้อม 1 with the name / plate typed differently (user, 23 ธ.ค. 2569):
 * same day + same plate digits or birth date → "อาจยื่นซ้ำ" with the other numbers, and จป. can cancel this one.
 */
function Repeats({ r, todo, onChange }: { r: RequestSummary; todo: boolean; onChange: () => void }) {
  const [busy, setBusy] = useState(false);
  if (!r.repeats?.length) return null;
  const others = r.repeats.map((x) => x.requestNo).join(', ');
  const cancel = async () => {
    if (!(await askConfirm(`ยกเลิกคำขอ ${r.requestNo}?\nอาจเป็นการยื่นซ้ำกับ ${others} — QR ของใบนี้จะใช้ไม่ได้อีก`, { danger: true, ok: 'ยกเลิกใบนี้', cancel: 'ไม่ยกเลิก' }))) return;
    setBusy(true);
    try {
      await api(`/requests/${r.id}/cancel`, { body: { reason: `ยื่นซ้ำกับ ${others} (จป. ยกเลิก)` } });
      onChange();
    } catch (e) {
      await showMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mt-1 flex flex-col items-start gap-1">
      <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-800 ring-1 ring-inset ring-amber-200">
        <Copy className="h-3 w-3 shrink-0" />อาจซ้ำกับ {r.repeats.map((x, i) => (
          <span key={x.id}>{i > 0 && ', '}<Link href={`/requests/${x.id}`} className="underline">{x.requestNo.slice(5)}</Link></span>
        ))}
      </span>
      {todo && r.status === 'APPROVED' && (
        <button type="button" disabled={busy} onClick={cancel}
          className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50">
          <XCircle className="h-3.5 w-3.5" />{busy ? 'กำลังยกเลิก…' : 'ยกเลิกใบนี้'}
        </button>
      )}
    </div>
  );
}
