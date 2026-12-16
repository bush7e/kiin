'use client';

import { Trash2 } from 'lucide-react';
import { useState } from 'react';
import { api } from '@/lib/api';
import { STATUS_LABEL, fmtVisitDate } from '@/lib/format';
import type { RequestStatus, RequestSummary } from '@/lib/types';
import { Alert, Button, Modal } from './ui';

/** Statuses in which the person who made the request may delete it (same list in api requests.service.ts). Approved ones are cancelled first. */
const OWNER_DELETABLE: RequestStatus[] = ['DRAFT', 'RETURNED', 'PENDING_SAFETY', 'PENDING_APPROVAL', 'PENDING_HR', 'REJECTED', 'CANCELLED', 'EXPIRED'];

/** ADMIN deletes any request; everyone else only their own, before anyone has come in (user, 16 ธ.ค. 2569). */
export const canDeleteRequest = (user: { id: number; roles: string[] } | null | undefined, r: { status: RequestStatus; requester: { id: number } }) =>
  !!user && (user.roles.includes('ADMIN') || (r.requester.id === user.id && OWNER_DELETABLE.includes(r.status)));

type Target = Pick<RequestSummary, 'id' | 'requestNo' | 'applicantOrg' | 'applicantName' | 'visitorCount' | 'status' | 'visitDateFrom' | 'visitDateTo'>;

export function DeleteRequestModal({ request, onClose, onDeleted }: { request: Target | null; onClose: () => void; onDeleted: (r: Target) => void | Promise<void> }) {
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function close() {
    if (deleting) return;
    setError(null);
    onClose();
  }

  async function confirmDelete() {
    if (!request) return;
    setDeleting(true);
    setError(null);
    try {
      await api(`/requests/${request.id}`, { method: 'DELETE' });
      await onDeleted(request);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <Modal open={!!request} title="ลบคำขอถาวร" onClose={close}>
      {request && (
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 p-3 text-sm">
            <div className="text-lg font-bold text-navy-800">{request.requestNo}</div>
            <div className="mt-1 text-slate-700">{request.applicantOrg}</div>
            <div className="text-slate-500">{request.applicantName} · {fmtVisitDate(request)} · {request.visitorCount} คน</div>
            <div className="mt-1 text-slate-500">สถานะ: {STATUS_LABEL[request.status]}</div>
          </div>
          <div className="rounded-xl bg-red-50 p-3 text-sm text-red-800">
            ข้อมูลทั้งหมดของคำขอนี้จะถูกลบ <b>และกู้คืนไม่ได้</b> — รายชื่อผู้เข้าพื้นที่, บันทึกเข้า-ออกที่ป้อม, ไฟล์แนบ, สำเนาบัตร และการแจ้งเตือน
            <div className="mt-1 text-red-700">เลขที่คำขอนี้จะไม่ถูกนำกลับมาใช้อีก · ระบบบันทึกว่าใครเป็นผู้ลบ</div>
          </div>
          {error && <Alert>{error}</Alert>}
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={close} disabled={deleting}>ไม่ลบ</Button>
            <Button variant="danger" onClick={confirmDelete} loading={deleting}>
              <Trash2 className="h-4 w-4" /> ลบถาวร
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}
