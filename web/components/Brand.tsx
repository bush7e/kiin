/** Company logo (Korach Industry Sugar Group) with the company name beside it. The file lives in public/logo.png. */
export function Brand({ className = 'h-10', nameFrom = 'md' }: {
  className?: string;
  /** breakpoint from which the name is shown; 'always' = every width, 'none' = logo only */
  nameFrom?: 'always' | 'sm' | 'md' | 'none';
}) {
  const show = { always: 'block', sm: 'hidden sm:block', md: 'hidden md:block', none: 'hidden' }[nameFrom];
  return (
    <div className="flex items-center gap-3">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/logo.png" alt="Korach Industry Sugar Group" className={`${className} w-auto shrink-0 rounded-sm`} />
      <div className={`${show} text-base font-bold leading-tight text-navy-800`}>บริษัท น้ำตาลสุรินทร์ จำกัด</div>
    </div>
  );
}
