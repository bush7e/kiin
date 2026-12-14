import { CreditCard } from 'lucide-react';
import { cx } from './ui';

/**
 * Pass colour by zone (customer decision, 2 ธ.ค. 2569):
 * โซนนอก (office only, ป้อม 1) = บัตรเขียว, โซนใน (office + factory, ป้อม 1 + ป้อม 2) = บัตรเหลือง.
 * Change the colours here only — every page reads them from this file.
 * Yellow is a bright yellow with dark text, kept apart from the amber the app uses for "waiting".
 */
export interface ZoneCard {
  name: string;
  zone: string;
  gates: string;
  /** solid band: pass header, chips */
  solid: string;
  /** secondary text on the solid band */
  solidSub: string;
  /** light box with border (gate dialog) */
  soft: string;
  /** colour swatch */
  swatch: string;
  /** English name printed on the pass */
  en: string;
  /** pass header: gradient + text colour */
  header: string;
  /** pass outline and soft shadow */
  frame: string;
  /** dashed frame around the QR and its tinted background */
  qr: string;
  /** thin band at the bottom of the pass */
  band: string;
  /** small pill on the header (zone + gates) */
  pill: string;
}

const GREEN: ZoneCard = {
  name: 'บัตรเขียว',
  zone: 'โซนนอก',
  gates: 'เฉพาะโซนออฟฟิศ (ป้อม 1) — ห้ามเข้าโรงงาน',
  solid: 'bg-green-600 text-white',
  solidSub: 'text-green-50',
  soft: 'bg-green-50 text-green-900 ring-green-300',
  swatch: 'bg-green-600 ring-green-700',
  en: 'GREEN PASS',
  header: 'bg-gradient-to-br from-emerald-500 via-green-600 to-green-800 text-white',
  frame: 'ring-2 ring-green-500 shadow-xl shadow-green-700/25',
  qr: 'border-green-400 bg-green-50/60',
  band: 'bg-gradient-to-r from-emerald-500 via-green-600 to-green-800',
  pill: 'bg-white/20 text-white ring-1 ring-white/40',
};

const YELLOW: ZoneCard = {
  name: 'บัตรเหลือง',
  zone: 'โซนใน',
  gates: 'โซนออฟฟิศ + โซนโรงงาน (ป้อม 1 แล้วเข้าป้อม 2)',
  solid: 'bg-yellow-400 text-slate-900',
  solidSub: 'text-slate-800',
  soft: 'bg-yellow-50 text-yellow-900 ring-yellow-400',
  swatch: 'bg-yellow-400 ring-yellow-500',
  en: 'YELLOW PASS',
  header: 'bg-gradient-to-br from-yellow-200 via-yellow-400 to-amber-400 text-slate-900',
  frame: 'ring-2 ring-yellow-400 shadow-xl shadow-yellow-600/25',
  qr: 'border-yellow-400 bg-yellow-50/70',
  band: 'bg-gradient-to-r from-yellow-300 via-yellow-400 to-amber-400',
  pill: 'bg-white/55 text-slate-900 ring-1 ring-yellow-600/30',
};

/** null while the zone has not been chosen yet (draft). */
export function zoneCard(factoryAccess: boolean | null | undefined): ZoneCard | null {
  if (factoryAccess === true) return YELLOW;
  if (factoryAccess === false) return GREEN;
  return null;
}

/** "บัตรเขียว · โซนนอก" pill. */
export function ZoneCardChip({ factoryAccess, className }: { factoryAccess: boolean | null | undefined; className?: string }) {
  const c = zoneCard(factoryAccess);
  if (!c) return <span className="text-slate-400">ยังไม่ได้เลือกโซน</span>;
  return (
    <span className={cx('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-bold', c.solid, className)}>
      <CreditCard className="h-3.5 w-3.5" /> {c.name} · {c.zone}
    </span>
  );
}

/** Chip plus the gates the card allows, for detail rows. */
export function ZoneCardInfo({ factoryAccess }: { factoryAccess: boolean | null | undefined }) {
  const c = zoneCard(factoryAccess);
  if (!c) return <span className="text-slate-400">ยังไม่ได้เลือกโซน</span>;
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
      <ZoneCardChip factoryAccess={factoryAccess} />
      <span>{c.gates}</span>
    </span>
  );
}

/** Big banner for the guard: which card colour this party must carry and where it may go. */
export function ZoneCardBanner({ factoryAccess, className }: { factoryAccess: boolean; className?: string }) {
  const c = zoneCard(factoryAccess)!;
  return (
    <div className={cx('flex items-center gap-3 rounded-xl px-3 py-2 ring-2', c.soft, className)}>
      <span className={cx('flex h-11 w-16 shrink-0 items-center justify-center rounded-lg text-xs font-extrabold shadow-sm ring-1', c.solid, c.swatch)}>
        <CreditCard className="h-6 w-6" />
      </span>
      <span className="min-w-0">
        <span className="block text-lg font-extrabold leading-tight">{c.name} · {c.zone}</span>
        <span className="block text-sm font-semibold">เข้าได้: {c.gates}</span>
      </span>
    </div>
  );
}

/**
 * Two big buttons: บัตรเขียว · โซนออฟฟิศ / บัตรเหลือง · เข้าโซนโรงงาน — the zone of one car, or of one person without a car
 * (user, 14 ธ.ค. 2569: zone and pass per car).
 */
export function ZonePicker({ value, onChange, className }: { value: boolean | null | undefined; onChange: (v: boolean) => void; className?: string }) {
  return (
    <div className={cx('grid grid-cols-2 gap-2', className)} role="radiogroup" aria-label="โซนที่จะเข้า">
      {([false, true] as const).map((z) => {
        const c = zoneCard(z)!;
        const on = value === z;
        return (
          <button
            key={String(z)}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(z)}
            className={cx(
              'flex min-h-11 items-center gap-2 rounded-xl border px-2.5 py-1.5 text-left text-xs transition',
              on ? cx(c.solid, 'border-transparent shadow-sm') : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50',
            )}
          >
            <span className={cx('h-4 w-4 shrink-0 rounded-full ring-2', on ? 'bg-white/90 ring-white/60' : cx(c.swatch))} />
            <span className="min-w-0 leading-tight">
              <b className="block text-[13px]">{c.name}</b>
              <span className={on ? '' : 'text-slate-500'}>{z ? 'เข้าโซนโรงงาน (ป้อม 2)' : 'โซนออฟฟิศเท่านั้น'}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
