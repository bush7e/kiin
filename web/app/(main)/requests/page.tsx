'use client';

import { CalendarDays, FilePlus2, Search, Users } from 'lucide-react';
import { useState } from 'react';
import { canDeleteRequest, DeleteRequestModal } from '@/components/delete-request';
import { RequestTable } from '@/components/RequestTable';
import { Alert, Button, Card, LinkButton, PageHeader, Spinner } from '@/components/ui';
import { useApi } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { STATUS_LABEL, fmtVisitDate } from '@/lib/format';
import type { Paged, RequestStatus, RequestSummary } from '@/lib/types';

const STATUS_FILTERS: { value: string; label: string }[] = [
  { value: '', label: 'ทุกสถานะ' },
  { value: 'PENDING_SAFETY,PENDING_APPROVAL,PENDING_HR', label: 'อยู่ระหว่างพิจารณา' },
  ...(['DRAFT', 'RETURNED', 'APPROVED', 'IN_PROGRESS', 'COMPLETED', 'REJECTED', 'CANCELLED', 'EXPIRED'] as RequestStatus[]).map(
    (s) => ({ value: s, label: STATUS_LABEL[s] }),
  ),
];

const TH_MONTHS = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];

/** "2026-12" → "ธันวาคม 2569" */
function monthLabel(m: string) {
  const [y, mo] = m.split('-').map(Number);
  return `${TH_MONTHS[mo - 1]} ${y + 543}`;
}

/** This month (Bangkok time) through December of next year, in calendar order (user, 11 ธ.ค. 2569). */
function monthOptions() {
  const now = new Date(Date.now() + 7 * 3600_000);
  const y = now.getUTCFullYear();
  const out: string[] = [];
  for (let m = now.getUTCMonth(); m <= 23; m++) {
    const d = new Date(Date.UTC(y, m, 1));
    out.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`);
  }
  return out;
}

export default function RequestsPage() {
  const { hasRole, user, refreshTasks } = useAuth();
  // ผู้ติดตามคำขอ: "all" = the requests of the units chosen for them (the API limits it)
  const tracking = hasRole('TRACKER') && !hasRole('SAFETY', 'APPROVER', 'HR', 'CLERK');
  const canSeeAll = tracking || hasRole('SAFETY', 'APPROVER', 'HR');
  const [scope, setScope] = useState<'mine' | 'all'>(canSeeAll ? 'all' : 'mine');
  const [status, setStatus] = useState('');
  const [month, setMonth] = useState('');
  const [q, setQ] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [toDelete, setToDelete] = useState<RequestSummary | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const params = new URLSearchParams({ scope, page: String(page) });
  if (status) params.set('status', status);
  if (month) params.set('month', month);
  if (search) params.set('q', search);
  const { data, error, loading, reload } = useApi<Paged<RequestSummary>>(`/requests?${params}`);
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
              <option value="all">{tracking ? 'คำขอของหน่วยงานที่ติดตาม' : 'คำขอทั้งหมด'}</option>
              <option value="mine">คำขอของฉัน</option>
            </select>
          )}
          <select className="input w-auto" value={month} onChange={(e) => { setMonth(e.target.value); setPage(1); }} aria-label="เดือนที่เข้าพื้นที่">
            <option value="">ทุกเดือน</option>
            {monthOptions().map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}
          </select>
          <select className="input w-auto" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
            {STATUS_FILTERS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </select>
          <div className="relative min-w-56 flex-1">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input className="input pl-9" placeholder="ค้นหาเลขที่คำขอ, ชื่อ, บริษัท, วัตถุประสงค์" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <Button type="submit" variant="outline">ค้นหา</Button>
        </form>
        {data && (
          <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-brand-50 px-3 py-1 font-medium text-brand-800">
              <CalendarDays className="h-4 w-4" /> {month ? monthLabel(month) : 'ทุกเดือน'}
            </span>
            <span className="rounded-full bg-slate-100 px-3 py-1 text-slate-700">
              <b className="text-slate-900">{data.total.toLocaleString('th-TH')}</b> คำขอ
            </span>
            {data.visitors != null && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 text-slate-700">
                <Users className="h-4 w-4" /> <b className="text-slate-900">{data.visitors.toLocaleString('th-TH')}</b> คน
              </span>
            )}
          </div>
        )}
        {notice && <div className="mb-3 rounded-lg bg-green-50 px-3 py-2 text-sm text-green-800">{notice}</div>}
        {error && <Alert>{error}</Alert>}
        {loading && !data ? (
          <Spinner />
        ) : (
          data && (
            <RequestTable
              items={data.items}
              offset={(data.page - 1) * data.pageSize}
              empty={month ? `ไม่พบคำขอในเดือน${monthLabel(month)}` : 'ไม่พบคำขอ'}
              showTraining={!!user?.roles.some((x) => x === 'SAFETY' || x === 'ADMIN')}
              showUnit={tracking}
              canDelete={(r) => canDeleteRequest(user, r)}
              onDelete={(r) => { setNotice(null); setToDelete(r); }}
            />
          )
        )}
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

      <DeleteRequestModal
        request={toDelete}
        onClose={() => setToDelete(null)}
        onDeleted={async (r) => {
          setNotice(`ลบคำขอ ${r.requestNo} แล้ว`);
          setToDelete(null);
          refreshTasks();
          // The last row of a page was removed → step back a page.
          if (data && data.items.length === 1 && page > 1) setPage((p) => p - 1);
          else await reload();
        }}
      />
    </>
  );
}
