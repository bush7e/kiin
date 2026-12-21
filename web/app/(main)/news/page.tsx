'use client';

import { Megaphone } from 'lucide-react';
import { useState } from 'react';
import { NewsChip, NewsIcon, NewsModal, type NewsItem } from '@/components/news';
import { Card, Empty, PageHeader, Spinner } from '@/components/ui';
import { useApi } from '@/lib/api';
import { fmtDate } from '@/lib/format';

export default function NewsPage() {
  const { data } = useApi<NewsItem[]>('/news');
  const [open, setOpen] = useState<NewsItem | null>(null);

  return (
    <>
      <PageHeader icon={Megaphone} title="ข่าวสาร / ประกาศ" subtitle="ประกาศ แนวทางปฏิบัติ และข้อควรระวังเกี่ยวกับการเข้าพื้นที่" />
      <Card>
        {!data ? (
          <Spinner />
        ) : !data.length ? (
          <Empty>ยังไม่มีข่าวสาร</Empty>
        ) : (
          <ul className="divide-y divide-slate-100">
            {data.map((n) => (
              <li key={n.id}>
                <button type="button" onClick={() => setOpen(n)} className="flex w-full items-start gap-3 px-1 py-4 text-left hover:bg-slate-50">
                  <NewsIcon category={n.category} className="mt-0.5 h-6 w-6" />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-navy-800">{n.title}</span>
                      <NewsChip category={n.category} />
                    </div>
                    {n.body && <p className="mt-1 line-clamp-2 whitespace-pre-line text-sm text-slate-600">{n.body}</p>}
                    <div className="mt-1 text-xs text-slate-400">{fmtDate(n.publishedAt)}</div>
                  </div>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <NewsModal item={open} onClose={() => setOpen(null)} />
    </>
  );
}
