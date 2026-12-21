'use client';

import { askConfirm } from '@/components/confirm';
import { FileText, Trash2, Upload } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Alert, Button, Card, Empty, Field, Modal, PageHeader, Spinner, Table } from '@/components/ui';
import { api, useApi } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fmtDate } from '@/lib/format';
import { withBase } from '@/lib/base-path';

interface Doc {
  id: number;
  title: string;
  docCode: string | null;
  revision: string | null;
  fileName: string;
  category: 'FORM' | 'MANUAL' | 'PROCEDURE';
  createdAt: string;
}

const CATEGORY = { FORM: 'แบบฟอร์ม', PROCEDURE: 'ขั้นตอนการปฏิบัติงาน', MANUAL: 'คู่มือการใช้งาน' };

export default function DocumentsPage() {
  const { hasRole } = useAuth();
  const { data, reload } = useApi<Doc[]>('/documents');
  const [open, setOpen] = useState(false);

  async function remove(d: Doc) {
    if (!(await askConfirm(`ลบเอกสาร "${d.title}"?`))) return;
    await api(`/documents/${d.id}`, { method: 'DELETE' });
    void reload();
  }

  return (
    <>
      <PageHeader icon={FileText}
        title="เอกสาร / แบบฟอร์ม"
        subtitle="แบบฟอร์ม ขั้นตอนการปฏิบัติงาน และคู่มือที่เกี่ยวข้องกับการขออนุญาตเข้าพื้นที่"
        actions={hasRole('HR') && <Button onClick={() => setOpen(true)}><Upload className="h-4 w-4" /> อัปโหลดเอกสาร</Button>}
      />
      <Card>
        {!data ? <Spinner /> : !data.length ? <Empty>ยังไม่มีเอกสาร{hasRole('HR') && ' — กด "อัปโหลดเอกสาร" เพื่อเพิ่ม'}</Empty> : (
          <Table head={['เอกสาร', 'รหัส', 'ประเภท', 'วันที่เพิ่ม', '']}>
            {data.map((d) => (
              <tr key={d.id}>
                <td className="px-3 py-2.5">
                  <a href={withBase(`/api/documents/${d.id}/file`)} target="_blank" className="flex items-center gap-2 font-medium text-brand-700 hover:underline">
                    <FileText className="h-4 w-4" /> {d.title}
                  </a>
                </td>
                <td className="px-3 py-2.5">{d.docCode ?? '-'}{d.revision && ` Rev.${d.revision}`}</td>
                <td className="px-3 py-2.5">{CATEGORY[d.category]}</td>
                <td className="px-3 py-2.5">{fmtDate(d.createdAt)}</td>
                <td className="px-3 py-2.5 text-right">
                  {hasRole('HR') && <button onClick={() => remove(d)} className="rounded p-1.5 text-red-500 hover:bg-red-50"><Trash2 className="h-4 w-4" /></button>}
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
      <UploadModal open={open} onClose={() => setOpen(false)} onDone={reload} />
    </>
  );
}

function UploadModal({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api('/documents', { body: new FormData(e.currentTarget) });
      onClose();
      onDone();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={open} title="อัปโหลดเอกสาร" onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <Field label="ชื่อเอกสาร" required><input name="title" className="input" required /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="รหัสเอกสาร"><input name="docCode" className="input" placeholder="FM-51110-60" /></Field>
          <Field label="Rev."><input name="revision" className="input" placeholder="00" /></Field>
        </div>
        <Field label="ประเภท" required>
          <select name="category" className="input">
            {Object.entries(CATEGORY).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Field>
        <Field label="ไฟล์" required><input name="file" type="file" className="input" required /></Field>
        {error && <Alert>{error}</Alert>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>ยกเลิก</Button>
          <Button type="submit" loading={busy}>อัปโหลด</Button>
        </div>
      </form>
    </Modal>
  );
}
