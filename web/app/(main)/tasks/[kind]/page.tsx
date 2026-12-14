'use client';

import { notFound } from 'next/navigation';
import { use, useState } from 'react';
import { RequestTable } from '@/components/RequestTable';
import { Alert, Card, PageHeader, Spinner } from '@/components/ui';
import { useApi } from '@/lib/api';
import type { Paged, RequestSummary } from '@/lib/types';

const KINDS = {
  assess: {
    title: 'ประเมินความเสี่ยง',
    subtitle: 'คำขอที่ผู้จัดการฝ่ายที่รับผิดชอบพื้นที่และผู้จัดการฝ่าย HR อนุมัติแล้ว รอ จป. ประเมินความเสี่ยง (ขั้นสุดท้าย) — อนุญาตแล้วระบบจะออก QR บัตรผ่าน',
    query: 'status=PENDING_SAFETY',
    done: 'status=APPROVED,IN_PROGRESS,COMPLETED,REJECTED,EXPIRED',
  },
  hr: {
    title: 'อนุมัติ (ผู้จัดการฝ่ายบริหารทรัพยากรบุคคล)',
    subtitle: 'คำขอที่ผู้จัดการฝ่ายอนุมัติแล้ว รอผู้จัดการฝ่าย HR ตรวจสอบ อนุมัติ / ไม่อนุมัติ',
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
  const { data, error, loading } = useApi<Paged<RequestSummary>>(`/requests?scope=all&${tab === 'todo' ? def.query : def.done}`);

  return (
    <>
      <PageHeader title={def.title} subtitle={def.subtitle} />
      <Card>
        <div className="mb-4 flex gap-1 rounded-lg bg-slate-100 p-1 text-sm sm:w-fit">
          {(['todo', 'done'] as const).map((t) => (
            <button key={t} onClick={() => setTab(t)}
              className={`flex-1 rounded-md px-4 py-1.5 font-medium ${tab === t ? 'bg-white text-brand-700 shadow-sm' : 'text-slate-600'}`}>
              {t === 'todo' ? `รอดำเนินการ${tab === 'todo' && data ? ` (${data.total})` : ''}` : 'ดำเนินการแล้ว'}
            </button>
          ))}
        </div>
        {error && <Alert>{error}</Alert>}
        {loading && !data ? <Spinner /> : data && (
          <RequestTable items={data.items}
            showTraining={kind === 'assess'}
            action={kind === 'assess' && tab === 'todo' ? { label: 'ประเมินความเสี่ยง', href: (r) => `/requests/${r.id}/assess` } : undefined}
            empty={tab === 'todo' ? 'ไม่มีรายการรอดำเนินการ 🎉' : 'ยังไม่มีรายการ'} />
        )}
      </Card>
    </>
  );
}
