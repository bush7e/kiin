import { cx } from './ui';

/** Marks a person the host added at the site after approval (user, 14 ธ.ค. 2569) — shown to every role. */
export function NewTag({ at, className }: { at?: string | null; className?: string }) {
  if (!at) return null;
  return (
    <span title="เพิ่มหน้างานหลังอนุมัติ" className={cx('ml-2 inline-flex items-center whitespace-nowrap rounded-full bg-rose-600 px-2 py-0.5 text-[11px] font-extrabold tracking-wide text-white', className)}>
      NEW · เพิ่มหน้างาน
    </span>
  );
}
