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
    subtitle: 'คำขอที่รอ จป. ประเมินระดับความเสี่ยงและกำหนดมาตรการควบคุม',
    query: 'status=PENDING_SAFETY',
    done: 'status=PENDING_APPROVAL,PENDING_HR,APPROVED,IN_PROGRESS,COMPLETED,REJECTED',
  },
  approve: {
    title: 'อนุมัติคำขอ',
    subtitle: 'คำขอที่ผ่านการประเมินความเสี่ยงแล้ว รอผู้มีอำนาจพิจารณา',
    query: 'status=PENDING_APPROVAL&approver=me',
    done: 'status=PENDING_HR,APPROVED,IN_PROGRESS,COMPLETED,REJECTED&approver=me',
  },
  hr: {
    title: 'HR รับทราบ / ออกบัตรผ่าน',
    subtitle: 'คำขอที่อนุมัติแล้ว รอฝ่ายบริหารทรัพยากรมนุษย์รับทราบและออก QR Code',
    query: 'status=PENDING_HR',
    done: 'status=APPROVED,IN_PROGRESS,COMPLETED',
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
          <RequestTable items={data.items} empty={tab === 'todo' ? 'ไม่มีรายการรอดำเนินการ 🎉' : 'ยังไม่มีรายการ'} />
        )}
      </Card>
    </>
  );
}
