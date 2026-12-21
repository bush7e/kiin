import { BookOpen } from 'lucide-react';
import { cx } from '@/components/ui';
import { withBase } from '@/lib/base-path';

/** "คู่มือ" on the pages without a login (dark header): people there never see the manuals button of the top bar (user, 21 ธ.ค. 2569). */
export function ManualLink({ file, className }: { file: string; className?: string }) {
  return (
    <a
      href={withBase(`/manuals/${file}.pdf`)}
      target="_blank"
      rel="noopener noreferrer"
      className={cx('inline-flex min-h-11 items-center gap-2 rounded-full bg-white/15 px-4 text-sm font-semibold text-white ring-1 ring-white/30 transition hover:bg-white/25', className)}
    >
      <BookOpen className="h-5 w-5 shrink-0" /> คู่มือ
    </a>
  );
}
