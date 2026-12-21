'use client';

import { CalendarDays, ChevronLeft, ChevronRight, FilePlus2, Search, Users, ListChecks } from 'lucide-react';
import { useState } from 'react';
import { canDeleteRequest, DeleteRequestModal } from '@/components/delete-request';
import { RequestTable } from '@/components/RequestTable';
import { Alert, Button, Card, cx, LinkButton, PageHeader, Pager, Spinner } from '@/components/ui';
import { useRemembered } from '@/lib/remember';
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

const ym = (y: number, m: number) => { const d = new Date(Date.UTC(y, m, 1)); return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`; };
const nowBkk = () => new Date(Date.now() + 7 * 3600_000);
/** This month (Bangkok time) — the list opens on it (user, 18 ธ.ค. 2569). */
const thisMonth = () => { const n = nowBkk(); return ym(n.getUTCFullYear(), n.getUTCMonth()); };

const TH_SHORT = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];

/** ‹ 📅 รอบ ธ.ค. 2569 › [เดือนนี้] — step a month back or forward; เดือนนี้ shows once you have left it (user, 18 ธ.ค. 2569). */
/** "ทุกเดือน" = no month filter (month ''); the arrows then start from this month. */
function MonthStepper({ month, onChange }: { month: string; onChange: (m: string) => void }) {
  const all = !month;
  const [y, mo] = (month || thisMonth()).split('-').map(Number);
  const step = (d: number) => onChange(ym(y, mo - 1 + d));
  const arrow = 'flex h-10 w-9 items-center justify-center text-slate-500 transition hover:bg-slate-50 hover:text-brand-700';
  return (
    <div className="inline-flex h-10 items-stretch overflow-hidden rounded-xl border border-slate-300 bg-white text-sm" role="group" aria-label="เดือนที่เข้าพื้นที่">
      <button type="button" className={arrow} onClick={() => step(-1)} aria-label="เดือนก่อน"><ChevronLeft className="h-4 w-4" /></button>
      <span className="flex min-w-32 items-center justify-center gap-1.5 px-1 text-slate-500">
        <CalendarDays className="h-4 w-4" /> {all ? <b className="text-slate-900">ทุกเดือน</b> : <>รอบ <b className="text-slate-900">{TH_SHORT[mo - 1]} {y + 543}</b></>}
      </span>
      <button type="button" className={arrow} onClick={() => step(1)} aria-label="เดือนถัดไป"><ChevronRight className="h-4 w-4" /></button>
      {month !== thisMonth() && !all && (
        <button type="button" onClick={() => onChange(thisMonth())} className="border-l border-slate-200 px-3 font-medium text-brand-700 hover:bg-brand-50">เดือนนี้</button>
      )}
      <button type="button" onClick={() => onChange(all ? thisMonth() : '')} aria-pressed={all}
        className={cx('border-l border-slate-200 px-3 font-medium', all ? 'bg-brand-600 text-white hover:bg-brand-700' : 'text-slate-600 hover:bg-slate-50')}>ทุกเดือน</button>
    </div>
  );
}

export default function RequestsPage() {
  const { hasRole, user, refreshTasks } = useAuth();
  // ผู้ติดตามคำขอ: "all" = the requests of the units chosen for them (the API limits it)
  const tracking = hasRole('TRACKER') && !hasRole('SAFETY', 'APPROVER', 'HR', 'CLERK');
  // ผู้จัดการฝ่าย: "all" = the requests of their own unit
  const unitOnly = hasRole('APPROVER') && !hasRole('SAFETY', 'HR', 'CLERK');
  const canSeeAll = tracking || hasRole('SAFETY', 'APPROVER', 'HR');
  // remembered: open a request from page 3, press back, land on page 3 with the same filters (user, 18 ธ.ค. 2569)
  const [saved, setSaved] = useRemembered(`requests2:${user?.id ?? 0}`, {
    scope: (canSeeAll ? 'all' : 'mine') as 'mine' | 'all', status: '', month: thisMonth(), q: '', search: '', page: 1,
  });
  const { scope, status, month, q, search, page } = saved;
  const field = <K extends keyof typeof saved>(k: K) => (v: (typeof saved)[K]) => setSaved((s) => ({ ...s, [k]: v }));
  const setScope = field('scope');
  const setStatus = field('status');
  const setMonth = field('month');
  const setQ = field('q');
  const setSearch = field('search');
  const setPage = (p: number | ((p: number) => number)) => setSaved((s) => ({ ...s, page: typeof p === 'function' ? p(s.page) : p }));
  const [toDelete, setToDelete] = useState<RequestSummary | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const params = new URLSearchParams({ scope, page: String(page) });
  if (status) params.set('status', status);
  if (month) params.set('month', month);
  if (search) params.set('q', search);
  const { data, error, loading, reload } = useApi<Paged<RequestSummary>>(`/requests?${params}`);

  return (
    <>
      <PageHeader icon={ListChecks}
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
              <option value="all">{tracking ? 'คำขอของหน่วยงานที่ติดตาม' : unitOnly ? 'คำขอของฝ่าย' : 'คำขอทั้งหมด'}</option>
              <option value="mine">คำขอของฉัน</option>
            </select>
          )}
          <MonthStepper month={month} onChange={(m) => { setMonth(m); setPage(1); }} />
          <select className="input w-auto" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
            {STATUS_FILTERS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </select>
          <div className="relative min-w-56 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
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
        {data && <Pager page={page} total={data.total} pageSize={data.pageSize} onChange={setPage} />}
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
