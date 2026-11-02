/** Company logo (Korach Industry Sugar Group) with the company name beside it. The file lives in public/logo.png. */
export function Brand({ className = 'h-10', nameFrom = 'md', onDark = false }: {
  className?: string;
  /** breakpoint from which the name is shown; 'always' = every width, 'none' = logo only */
  nameFrom?: 'always' | 'sm' | 'md' | 'none';
  /** on a dark bar: logo sits on a white chip and the name is white */
  onDark?: boolean;
}) {
  const show = { always: 'block', sm: 'hidden sm:block', md: 'hidden md:block', none: 'hidden' }[nameFrom];
  return (
    <div className="flex items-center gap-3">
      <span className={onDark ? 'flex shrink-0 rounded-xl bg-white p-1 shadow-md ring-1 ring-white/40' : 'contents'}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/logo.png" alt="Korach Industry Sugar Group" className={`${className} w-auto shrink-0 rounded-sm`} />
      </span>
      <div className={`${show} text-base font-bold leading-tight ${onDark ? 'text-white' : 'text-navy-800'}`}>บริษัท น้ำตาลสุรินทร์ จำกัด</div>
    </div>
  );
}
