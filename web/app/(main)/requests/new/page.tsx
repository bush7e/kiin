'use client';

import { FilePlus2, Link2 } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { RequestForm } from '@/components/RequestForm';
import { Alert, LinkButton, PageHeader, Spinner } from '@/components/ui';
import { useApi } from '@/lib/api';
import type { Invite } from '@/lib/invite';

/** ?invite=<id>: the form opens with what the party typed on their link (user, 21 ธ.ค. 2569). */
function NewRequest() {
  const id = Number(useSearchParams().get('invite')) || null;
  const invite = useApi<Invite>(id ? `/invites/${id}` : null);
  if (!id) return <RequestForm />;
  if (invite.error) return <Alert>{invite.error}</Alert>;
  if (!invite.data) return <Spinner />;
  if (invite.data.status !== 'SUBMITTED' || !invite.data.data) return <Alert kind="info">ข้อมูลจากลิงก์นี้ถูกรับไปแล้ว หรือยังไม่ได้กรอก — ดูได้ที่หน้า “ลิงก์ให้ผู้มาเยือนกรอก”</Alert>;
  return <RequestForm key={id} invite={invite.data} />;
}

export default function NewRequestPage() {
  return (
    <>
      <PageHeader icon={FilePlus2} title="แบบคำขออนุญาตเข้าพื้นที่" subtitle="สำหรับบุคคลภายนอก (FM-51110-60) — กรอกข้อมูลให้ครบแล้วกดส่งคำขอ"
        actions={<LinkButton href="/invites" variant="outline"><Link2 className="h-4 w-4" /> ให้ผู้มาเยือนกรอกเอง</LinkButton>} />
      <Suspense fallback={<Spinner />}><NewRequest /></Suspense>
    </>
  );
}
