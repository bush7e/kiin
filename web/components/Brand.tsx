import { Leaf } from 'lucide-react';

export function Brand({ compact }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-leaf-500 to-leaf-600 text-white shadow">
        <Leaf className="h-5 w-5" />
      </div>
      {!compact && (
        <div className="hidden leading-tight sm:block">
          <div className="text-lg font-bold tracking-wide text-leaf-600">SURINSUGAR</div>
          <div className="text-[10px] font-medium tracking-wider text-slate-500">BETTER SUGAR BETTER TOMORROW</div>
        </div>
      )}
    </div>
  );
}
