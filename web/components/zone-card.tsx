import { CreditCard } from 'lucide-react';
import { cx } from './ui';

/**
 * Pass colour by zone (customer decision, 2 ธ.ค. 2569):
 * โซนนอก (office only, ป้อม 1) = บัตรเขียว, โซนใน (office + factory, ป้อม 1 + ป้อม 2) = บัตรเหลือง.
 * Change the colours here only — every page reads them from this file.
 * Web style since 19 ธ.ค. 2569 (user): vivid mint green / bright yellow, both with deep-indigo text, on a dark indigo pass header.
 * The zone colour stays the largest area of the pass — the guard tells the card by it from a distance.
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
  /** big zone panel on the pass: gradient + text colour */
  panel: string;
  /** pass outline and soft shadow */
  frame: string;
  /** the four scan corners around the QR */
  corner: string;
  /** thin band at the bottom of the pass */
  band: string;
  /** small dark pill on the panel (zone) */
  pill: string;
}

const GREEN: ZoneCard = {
  name: 'บัตรเขียว',
  zone: 'โซนนอก',
  gates: 'เฉพาะโซนออฟฟิศ (ป้อม 1) — ห้ามเข้าโรงงาน',
  solid: 'bg-[#1fd68c] text-navy-900',
  solidSub: 'text-navy-900/80',
  soft: 'bg-green-50 text-green-900 ring-green-300',
  swatch: 'bg-[#1fd68c] ring-[#0fb573]',
  en: 'GREEN PASS',
  panel: 'bg-gradient-to-br from-[#6dfbc0] via-[#1fd68c] to-[#0fb573] text-navy-900',
  frame: 'ring-2 ring-[#1fd68c] shadow-xl shadow-[#0fb573]/25',
  corner: 'border-[#0fb573]',
  band: 'bg-gradient-to-r from-[#6dfbc0] via-[#1fd68c] to-[#0fb573]',
  pill: 'bg-navy-900 text-[#6dfbc0]',
};

const YELLOW: ZoneCard = {
  name: 'บัตรเหลือง',
  zone: 'โซนใน',
  gates: 'โซนออฟฟิศ + โซนโรงงาน (ป้อม 1 แล้วเข้าป้อม 2)',
  solid: 'bg-[#ffd60a] text-navy-900',
  solidSub: 'text-navy-900/80',
  soft: 'bg-yellow-50 text-yellow-900 ring-yellow-400',
  swatch: 'bg-[#ffd60a] ring-[#f5b800]',
  en: 'YELLOW PASS',
  panel: 'bg-gradient-to-br from-[#fff47a] via-[#ffd60a] to-[#ffbf00] text-navy-900',
  frame: 'ring-2 ring-[#ffd60a] shadow-xl shadow-[#f5b800]/30',
  corner: 'border-[#f5b800]',
  band: 'bg-gradient-to-r from-[#fff47a] via-[#ffd60a] to-[#ffbf00]',
  pill: 'bg-navy-900 text-[#ffe14d]',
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
