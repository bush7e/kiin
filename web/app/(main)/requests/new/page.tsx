'use client';

import { FilePlus2 } from 'lucide-react';
import { RequestForm } from '@/components/RequestForm';
import { PageHeader } from '@/components/ui';

export default function NewRequestPage() {
  return (
    <>
      <PageHeader icon={FilePlus2} title="แบบคำขออนุญาตเข้าพื้นที่" subtitle="สำหรับบุคคลภายนอก (FM-51110-60) — กรอกข้อมูลให้ครบแล้วกดส่งคำขอ" />
      <RequestForm />
    </>
  );
}
