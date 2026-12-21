'use client';

import { Pencil } from 'lucide-react';
import { use } from 'react';
import { RequestForm } from '@/components/RequestForm';
import { Alert, PageHeader, Spinner } from '@/components/ui';
import { useApi } from '@/lib/api';
import type { RequestDetail } from '@/lib/types';

export default function EditRequestPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { data, error } = useApi<RequestDetail>(`/requests/${id}`);
  if (error) return <Alert>{error}</Alert>;
  if (!data) return <Spinner />;
  if (!['DRAFT', 'RETURNED'].includes(data.status)) return <Alert kind="warning">คำขออยู่ระหว่างพิจารณา แก้ไขไม่ได้</Alert>;
  return (
    <>
      <PageHeader icon={Pencil} title={`แก้ไขคำขอ ${data.requestNo}`} subtitle="แก้ไขแล้วกดส่งคำขออีกครั้ง" />
      <RequestForm existing={data} />
    </>
  );
}
