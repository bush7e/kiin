'use client';

import { FilePlus2, Search } from 'lucide-react';
import { useState } from 'react';
import { RequestTable } from '@/components/RequestTable';
import { Alert, Button, Card, LinkButton, PageHeader, Spinner } from '@/components/ui';
import { useApi } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { STATUS_LABEL } from '@/lib/format';
import type { Paged, RequestStatus, RequestSummary } from '@/lib/types';

const STATUS_FILTERS: { value: string; label: string }[] = [
  { value: '', label: 'ทุกสถานะ' },
  { value: 'PENDING_SAFETY,PENDING_APPROVAL,PENDING_HR', label: 'อยู่ระหว่างพิจารณา' },
  ...(['DRAFT', 'RETURNED', 'APPROVED', 'IN_PROGRESS', 'COMPLETED', 'REJECTED', 'CANCELLED', 'EXPIRED'] as RequestStatus[]).map(
    (s) => ({ value: s, label: STATUS_LABEL[s] }),
  ),
];

export default function RequestsPage() {
  const { hasRole } = useAuth();
  const canSeeAll = hasRole('SAFETY', 'APPROVER', 'HR');
  const [scope, setScope] = useState<'mine' | 'all'>(canSeeAll ? 'all' : 'mine');
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  const params = new URLSearchParams({ scope, page: String(page) });
  if (status) params.set('status', status);
  if (search) params.set('q', search);
  const { data, error, loading } = useApi<Paged<RequestSummary>>(`/requests?${params}`);
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <>
      <PageHeader
        title="รายการคำขอ"
        subtitle="ค้นหาและติดตามสถานะคำขอเข้าพื้นที่"
        actions={hasRole('REQUESTER') && <LinkButton href="/requests/new"><FilePlus2 className="h-4 w-4" /> สร้างคำขอใหม่</LinkButton>}
      />
      <Card>
        <form
          className="mb-4 flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            setPage(1);
            setSearch(q.trim());
          }}
        >
          {canSeeAll && hasRole('REQUESTER') && (
            <select className="input w-auto" value={scope} onChange={(e) => { setScope(e.target.value as 'mine' | 'all'); setPage(1); }}>
              <option value="all">คำขอทั้งหมด</option>
              <option value="mine">คำขอของฉัน</option>
            </select>
          )}
          <select className="input w-auto" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
            {STATUS_FILTERS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </select>
          <div className="relative min-w-56 flex-1">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input className="input pl-9" placeholder="ค้นหาเลขที่คำขอ, ชื่อ, บริษัท, วัตถุประสงค์" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <Button type="submit" variant="outline">ค้นหา</Button>
        </form>
        {error && <Alert>{error}</Alert>}
        {loading && !data ? <Spinner /> : data && <RequestTable items={data.items} offset={(data.page - 1) * data.pageSize} empty="ไม่พบคำขอ" />}
        {data && data.total > data.pageSize && (
          <div className="mt-4 flex items-center justify-between text-sm text-slate-600">
            <span>ทั้งหมด {data.total} รายการ</span>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>ก่อนหน้า</Button>
              <span>หน้า {page} / {pages}</span>
              <Button variant="outline" size="sm" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>ถัดไป</Button>
            </div>
          </div>
        )}
      </Card>
    </>
  );
}
