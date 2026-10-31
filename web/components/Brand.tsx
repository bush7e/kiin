/** Company logo (Korach Industry Sugar Group). The file lives in public/logo.png. */
export function Brand({ className = 'h-10' }: { className?: string }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src="/logo.png" alt="Korach Industry Sugar Group" className={`${className} w-auto shrink-0 rounded-sm`} />;
}
