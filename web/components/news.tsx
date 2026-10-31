'use client';

import { AlertTriangle, FileText, Megaphone } from 'lucide-react';
import { fmtDate } from '@/lib/format';
import { cx, Modal } from './ui';

export interface NewsItem {
  id: number;
  title: string;
  body: string | null;
  category: 'ANNOUNCE' | 'GUIDELINE' | 'WARNING';
  publishedAt: string;
}

export const NEWS_LABEL = { ANNOUNCE: 'ประกาศ', GUIDELINE: 'แนวทางปฏิบัติ', WARNING: 'ข้อควรระวัง' };
const ICON = { ANNOUNCE: Megaphone, GUIDELINE: FileText, WARNING: AlertTriangle };
const COLOR = { ANNOUNCE: 'text-red-500', GUIDELINE: 'text-brand-600', WARNING: 'text-amber-500' };
const CHIP = {
  ANNOUNCE: 'bg-red-50 text-red-700 ring-red-200',
  GUIDELINE: 'bg-blue-50 text-blue-700 ring-blue-200',
  WARNING: 'bg-amber-50 text-amber-700 ring-amber-200',
};

export function NewsIcon({ category, className }: { category: NewsItem['category']; className?: string }) {
  const Icon = ICON[category];
  return <Icon className={cx('shrink-0', COLOR[category], className)} />;
}

export function NewsChip({ category }: { category: NewsItem['category'] }) {
  return (
    <span className={cx('inline-flex rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset', CHIP[category])}>
      {NEWS_LABEL[category]}
    </span>
  );
}

/** Full text of one announcement. Line breaks typed by HR are kept. */
export function NewsModal({ item, onClose }: { item: NewsItem | null; onClose: () => void }) {
  return (
    <Modal open={!!item} title={item?.title ?? ''} onClose={onClose}>
      {item && (
        <div>
          <div className="mb-3 flex items-center gap-2 text-sm text-slate-500">
            <NewsChip category={item.category} />
            <span>{fmtDate(item.publishedAt, 'long')}</span>
          </div>
          {item.body ? (
            <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-800">{item.body}</p>
          ) : (
            <p className="text-sm text-slate-500">ไม่มีรายละเอียดเพิ่มเติม</p>
          )}
        </div>
      )}
    </Modal>
  );
}
