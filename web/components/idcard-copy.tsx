'use client';

import { Eye, IdCard, Loader2, RefreshCw, ScanText, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { PhotoViewer } from './photo-viewer';
import { api } from '@/lib/api';
import { cx } from './ui';
import { withBase } from '@/lib/base-path';

/** What the server could read from the card (each field may be missing). */
export interface IdCardRead {
  idCardNo: string | null;
  fullName: string | null;
  birthDate: string | null;
  age: number | null;
  docType: 'thai_id' | 'driving_licence' | 'passport' | null;
  /** passport issuing country, e.g. GBR */
  nationality?: string | null;
  /** passport number failed its check digit — probably an O/0-type misread */
  numberUncertain?: boolean;
  engine: 'local' | 'claude';
}

const MAX = 10 * 1024 * 1024;
export const idCardCopyUrl = (id: number) => withBase(`/api/requests/id-card-copies/${id}`);

/** Full-size card copy over the page (see PhotoViewer). */
export function IdCardCopyViewer({ copyId, onClose }: { copyId: number | null; onClose: () => void }) {
  return <PhotoViewer src={copyId ? idCardCopyUrl(copyId) : null} title="สำเนาบัตรประชาชน / พาสปอร์ต" icon={<IdCard className="h-5 w-5" />} onClose={onClose} />;
}

/** "ดูสำเนา" link-style button that opens the viewer. */
export function IdCardCopyLink({ copyId, children, className }: { copyId: number; children: React.ReactNode; className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={className}>{children}</button>
      <IdCardCopyViewer copyId={open ? copyId : null} onClose={() => setOpen(false)} />
    </>
  );
}

/**
 * "สำเนาบัตรประชาชน" box on each visitor of the request form: take a photo or pick a scan, the server keeps the file
 * and reads the card; the form then fills the empty fields (name / ID number / age) for the employee to check.
 */
export function IdCardCopyField({ copyId, onChange, filledNote }: {
  copyId: number | null;
  onChange: (copyId: number | null, read: IdCardRead | null) => void;
  /** Result line from the form, e.g. "กรอกให้แล้ว: ชื่อ, เลขบัตร, อายุ — กรุณาตรวจสอบ" */
  filledNote?: string | null;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState(false);

  async function upload(file?: File | null) {
    if (!file) return;
    setError(null);
    if (!file.type.startsWith('image/')) return setError('แนบเป็นรูปภาพ (JPG หรือ PNG) — ถ่ายรูปบัตร หรือสแกนเป็นรูป');
    if (file.size > MAX) return setError('รูปใหญ่เกิน 10 MB');
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await api<{ id: number; read: IdCardRead | null }>('/requests/id-card-copies', { body: fd });
      onChange(res.id, res.read);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const picker = (label: React.ReactNode, className: string) => (
    <label className={className}>
      {label}
      <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" disabled={busy}
        onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ''; }} />
    </label>
  );

  return (
    <div className="min-w-0">
      <span className="mb-1.5 block text-sm font-medium text-slate-700">
        สำเนาบัตรประชาชน / พาสปอร์ต<span className="text-red-500"> *</span>
      </span>
      {busy ? (
        <div className="flex items-center gap-3 rounded-xl border-2 border-dashed border-brand-300 bg-brand-50 px-4 py-3 text-sm text-brand-800">
          <Loader2 className="h-5 w-5 shrink-0 animate-spin" />
          <span>กำลังอ่านข้อมูลจากบัตร… <span className="text-brand-600">(ประมาณ 5–10 วินาที)</span></span>
        </div>
      ) : copyId ? (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50/60 p-2.5">
          <button type="button" onClick={() => setView(true)} className="shrink-0" title="ดูสำเนาบัตร">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={idCardCopyUrl(copyId)} alt="สำเนาบัตร" className="h-14 w-[5.5rem] rounded-md border border-white object-cover shadow-sm" />
          </button>
          <div className="min-w-0 flex-1 basis-40">
            <p className="flex items-center gap-1.5 text-sm font-medium text-emerald-800"><IdCard className="h-4 w-4" /> แนบสำเนาบัตรแล้ว</p>
            {filledNote && <p className="mt-0.5 text-xs text-amber-700">{filledNote}</p>}
          </div>
          <div className="flex gap-1">
            <button type="button" onClick={() => setView(true)} className="rounded-full p-2 text-slate-600 hover:bg-white" aria-label="ดูสำเนาบัตร" title="ดูรูปเต็ม">
              <Eye className="h-4 w-4" />
            </button>
            {picker(<RefreshCw className="h-4 w-4" />, 'cursor-pointer rounded-full p-2 text-slate-600 hover:bg-white')}
            <button type="button" onClick={() => onChange(null, null)} className="rounded-full p-2 text-red-500 hover:bg-white" aria-label="ลบสำเนาบัตร" title="ลบ">
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        </div>
      ) : (
        picker(
          <>
            <ScanText className="h-7 w-7 shrink-0 text-brand-500" />
            <span className="min-w-0">
              <span className="block text-sm font-medium text-brand-700">ถ่ายรูป / แนบสำเนาบัตร</span>
              <span className="block text-xs text-slate-500">ระบบจะกรอกชื่อ เลขบัตร และอายุให้เอง — บัตรประชาชนไทย หรือหน้าพาสปอร์ตที่มีรูป (ต่างชาติ)</span>
            </span>
          </>,
          cx('flex cursor-pointer items-center gap-3 rounded-xl border-2 border-dashed border-brand-200 bg-white px-4 py-3 transition hover:border-brand-400 hover:bg-brand-50'),
        )
      )}
      {error && <p className="mt-1 text-xs text-red-600">{error}</p>}
      <IdCardCopyViewer copyId={view ? copyId : null} onClose={() => setView(false)} />
    </div>
  );
}
