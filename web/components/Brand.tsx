import { withBase } from '@/lib/base-path';
/**
 * Company logo (user's new file, 19 ธ.ค. 2569), transparent — no white plate behind it (user).
 * The company's Thai name is part of the picture, so it is not repeated beside it.
 * public/logo.png = the original colours; public/logo-dark.png = the same with the name in white (red is unreadable on our dark bars).
 */
export function Brand({ className = 'h-12', onDark = false }: {
  className?: string;
  /** on a dark bar */
  onDark?: boolean;
}) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={withBase(onDark ? '/logo-dark.png' : '/logo.png')} alt="บริษัท น้ำตาลสุรินทร์ จำกัด — Korach Industry Sugar Group" className={`${className} w-auto shrink-0`} />
  );
}
