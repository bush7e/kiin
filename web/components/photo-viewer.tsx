'use client';

import { X } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';

/**
 * Full-size photo over the page — big ปิด button, tap outside or Esc closes. Used instead of opening the picture in a
 * new tab, where people (and the in-app browser) had no way back.
 */
export function PhotoViewer({ src, title, icon, onClose }: { src: string | null; title: string; icon?: ReactNode; onClose: () => void }) {
  useEffect(() => {
    if (!src) return;
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [src, onClose]);
  if (!src) return null;
  return (
    <div className="fixed inset-0 z-[70] flex flex-col bg-slate-950/85 p-3 sm:p-6" onClick={(e) => { e.stopPropagation(); onClose(); }} role="dialog" data-photo-viewer aria-label={title}>
      <div className="mb-3 flex items-center justify-between gap-3 text-white">
        <span className="flex items-center gap-2 text-sm font-medium">{icon} {title}</span>
        <button type="button" onClick={(e) => { e.stopPropagation(); onClose(); }} className="inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-2 text-sm font-semibold text-slate-800 shadow-lg hover:bg-slate-100">
          <X className="h-5 w-5" /> ปิด
        </button>
      </div>
      <div className="flex min-h-0 flex-1 items-center justify-center">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt={title} onClick={(e) => e.stopPropagation()} className="max-h-full max-w-full rounded-lg bg-white object-contain shadow-2xl" />
      </div>
      <p className="mt-3 text-center text-xs text-slate-300">แตะที่ว่างด้านนอก หรือกดปุ่ม ปิด เพื่อกลับ</p>
    </div>
  );
}

/** A button (any look) that opens the photo in the viewer. */
export function PhotoLink({ src, title, icon, className, children }: { src: string; title: string; icon?: ReactNode; className?: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={(e) => { e.stopPropagation(); setOpen(true); }} className={className}>{children}</button>
      <PhotoViewer src={open ? src : null} title={title} icon={icon} onClose={() => setOpen(false)} />
    </>
  );
}
