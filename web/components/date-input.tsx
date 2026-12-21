'use client';

import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { TH_MONTHS } from '@/lib/person-key';
import { cx } from './ui';

/**
 * Thai date field (user, 19 ธ.ค. 2569), used instead of <input type="date"> / "month": shows “19 ธ.ค. 2569”, opens a พ.ศ. calendar.
 * In and out it speaks the same language as the browser's field — value "YYYY-MM-DD" (ค.ศ.; "YYYY-MM" with `month`), onChange gets
 * `{ target: { value } }`. With a keyboard the date can be typed: 19/12/2569, 19122569 or 19/12/2026. Birth dates use BirthDateInput.
 */
const SHORT = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
const DAYS = ['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส'];
const two = (n: number) => String(n).padStart(2, '0');
const iso = (y: number, m: number, d: number) => { const t = new Date(Date.UTC(y, m - 1, d)); return t.toISOString().slice(0, 10); };
const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Bangkok' });
const split = (v: string) => { const [y, m, d] = v.split('-').map(Number); return { y, m, d: d || 1 }; };
const pretty = (v: string, month: boolean) => { if (!v) return ''; const { y, m, d } = split(v); return `${month ? '' : d + ' '}${SHORT[m - 1]} ${y + 543}`; };
const numeric = (v: string, month: boolean) => { if (!v) return ''; const { y, m, d } = split(v); return `${month ? '' : two(d) + '/'}${two(m)}/${y + 543}`; };

/** "19/12/2569", "19-12-2026", "19122569", "19/12/69" → ISO; null when it is not a real date. `full` = the year must have 4 digits. */
function parse(text: string, month: boolean, full: boolean): string | null {
  let p = text.trim().split(/[^0-9]+/).filter(Boolean);
  if (p.length === 1) {
    const s = p[0];
    if (month && s.length === 6) p = [s.slice(0, 2), s.slice(2)];
    if (!month && s.length === 8) p = [s.slice(0, 2), s.slice(2, 4), s.slice(4)];
  }
  if (month) p = ['1', ...p];
  if (p.length !== 3 || (full && p[2].length !== 4) || ![2, 4].includes(p[2].length)) return null;
  const [d, m] = p.map(Number);
  let y = Number(p[2]);
  if (p[2].length === 2) y += 2500;
  if (y >= 2400) y -= 543;
  if (y < 1900 || m < 1 || m > 12 || d < 1 || d > new Date(y, m, 0).getDate()) return null;
  return month ? `${y}-${two(m)}` : `${y}-${two(m)}-${two(d)}`;
}

interface Props {
  value?: string;
  /** uncontrolled use inside a <form> read with FormData, together with `name` */
  defaultValue?: string;
  name?: string;
  onChange?: (e: { target: { value: string } }) => void;
  min?: string;
  max?: string;
  required?: boolean;
  /** false: no “ล้าง” button (also hidden when required) */
  clearable?: boolean;
  /** pick a month, not a day */
  month?: boolean;
  className?: string;
  wrapperClassName?: string;
  title?: string;
  'aria-label'?: string;
}

export function DateInput({ value, defaultValue, name, onChange, min, max, required, clearable = true, month = false, className = 'input', wrapperClassName, title, 'aria-label': ariaLabel }: Props) {
  const [own, setOwn] = useState(defaultValue ?? '');
  const val = value ?? own;
  const [typed, setTyped] = useState<string | null>(null);
  const [focused, setFocused] = useState(false);
  const [touch, setTouch] = useState(false);
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLSpanElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const pop = useRef<HTMLDivElement>(null);

  useEffect(() => setTouch(!window.matchMedia('(hover: hover) and (pointer: fine)').matches), []);

  const outside = (v: string) => (!!min && v < min.slice(0, v.length)) || (!!max && v > max.slice(0, v.length));
  useEffect(() => {
    const bad = val && outside(val);
    input.current?.setCustomValidity(bad ? (min && val < min ? `เลือกได้ตั้งแต่ ${pretty(min, month)}` : `เลือกได้ถึง ${pretty(max!, month)}`) : '');
  });

  // like the browser's own field: what you type replaces the date (the text changes form on focus, so select after that)
  useEffect(() => { if (focused && !touch) input.current?.select(); }, [focused, touch]);

  const emit = (v: string) => {
    if (v === val) return;
    setOwn(v);
    onChange?.({ target: { value: v } });
  };
  const pick = (v: string) => {
    setTyped(null);
    setOpen(false);
    emit(v);
  };
  const commit = () => {
    if (typed == null) return;
    const v = typed.trim() ? parse(typed, month, false) : '';
    setTyped(null); // not a date: back to what it was
    if (v != null && !(v === '' && required)) emit(v);
  };

  // narrow box (two dates side by side on a phone): no icon, so the year is not cut off; a tap still opens the calendar
  // the box grows to its column, or stays short when the page asked for w-auto
  const short = /\bw-auto\b/.test(className);
  return (
    <span ref={wrap} className={cx('@container relative [contain-intrinsic-inline-size:11rem]', wrapperClassName ?? (short ? 'inline-block w-40 align-middle' : 'block w-full'))}>
      {name && <input type="hidden" name={name} value={val} />}
      <input ref={input} type="text" inputMode={touch ? 'none' : 'numeric'} autoComplete="off" required={required} title={title} aria-label={ariaLabel} aria-haspopup="dialog" aria-expanded={open}
        placeholder={month ? 'เดือน ปี พ.ศ.' : focused && !touch ? 'วว/ดด/ปปปป' : 'เลือกวันที่'}
        className={cx(className.replace(/!?\bw-auto\b/, ''), 'w-full pr-1 @[10rem]:pr-10', touch && 'cursor-pointer caret-transparent')}
        value={typed ?? (focused && !touch ? numeric(val, month) : pretty(val, month))}
        onFocus={() => setFocused(true)}
        onBlur={() => { setFocused(false); commit(); }}
        onClick={() => { if (typed == null && !touch) input.current?.select(); setOpen(true); }}
        onChange={(e) => {
          if (touch) return;
          setTyped(e.target.value);
          const v = parse(e.target.value, month, true);
          if (v) emit(v);
        }} />
      <button type="button" tabIndex={-1} aria-label="เปิดปฏิทิน" onMouseDown={(e) => e.preventDefault()}
        onClick={(e) => { e.preventDefault(); input.current?.focus({ preventScroll: true }); setOpen((o) => !o); }}
        className="absolute right-1 top-1/2 hidden h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 @[10rem]:flex transition hover:bg-slate-100 hover:text-brand-700">
        <CalendarDays className="h-[1.15rem] w-[1.15rem]" />
      </button>
      {open && createPortal(
        <Calendar boxRef={pop} anchor={wrap} field={input} value={val} month={month} off={outside} label={ariaLabel ?? title}
          onPick={pick} onClose={() => setOpen(false)} onClear={clearable && !required && val ? () => pick('') : undefined} />,
        document.body,
      )}
    </span>
  );
}

const W = 304;

function Calendar({ boxRef, anchor, field, value, month, off, label, onPick, onClose, onClear }: {
  boxRef: React.RefObject<HTMLDivElement | null>;
  anchor: React.RefObject<HTMLElement | null>;
  field: React.RefObject<HTMLInputElement | null>;
  value: string;
  month: boolean;
  off: (v: string) => boolean;
  label?: string;
  onPick: (v: string) => void;
  onClose: () => void;
  onClear?: () => void;
}) {
  const now = today();
  const [at, setAt] = useState(() => { const v = value || now; return v.length === 7 ? v + '-01' : v; }); // highlighted day; its month is on show
  const [moved, setMoved] = useState(false);
  const [view, setView] = useState<'days' | 'months' | 'years'>(month ? 'months' : 'days');
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const { y, m, d } = split(at);

  // a date typed while the calendar is open moves it along
  useEffect(() => { if (value) setAt(value.length === 7 ? value + '-01' : value); }, [value]);

  const go = (days: number) => { setMoved(true); setAt(iso(y, m, d + days)); };
  const goMonth = (n: number) => {
    const t = new Date(Date.UTC(y, m - 1 + n, 1));
    const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
    setAt(iso(t.getUTCFullYear(), t.getUTCMonth() + 1, Math.min(d, last)));
  };
  const choose = (v: string) => { if (!off(v)) onPick(v); };

  const live = useRef({ go, goMonth, choose, onClose, at, view, moved });
  live.current = { go, goMonth, choose, onClose, at, view, moved };

  useLayoutEffect(() => {
    const place = () => {
      const r = anchor.current?.getBoundingClientRect();
      const h = boxRef.current?.offsetHeight ?? 340;
      if (!r) return;
      if (r.bottom < 0 || r.top > window.innerHeight) return live.current.onClose();
      const below = r.bottom + 6;
      const top = below + h + 8 <= window.innerHeight ? below : r.top - h - 6 >= 8 ? r.top - h - 6 : Math.max(8, window.innerHeight - h - 8);
      setPos({ left: Math.max(8, Math.min(r.left, document.documentElement.clientWidth - W - 8)), top });
    };
    place();
    const down = (e: MouseEvent | TouchEvent) => {
      const t = e.target as Node;
      if (!boxRef.current?.contains(t) && !anchor.current?.contains(t)) live.current.onClose();
    };
    const key = (e: KeyboardEvent) => {
      const l = live.current;
      if (e.key === 'Tab') return l.onClose();
      if (e.key === 'Escape') l.onClose();
      else if (e.key === 'Enter') { if (l.view === 'days' && l.moved) l.choose(l.at); else l.onClose(); }
      else if (l.view === 'days' && e.key === 'ArrowDown') l.go(7);
      else if (l.view === 'days' && e.key === 'ArrowUp') l.go(-7);
      else if (l.view === 'days' && l.moved && e.key === 'ArrowLeft') l.go(-1);
      else if (l.view === 'days' && l.moved && e.key === 'ArrowRight') l.go(1);
      else if (e.key === 'PageDown') l.goMonth(1);
      else if (e.key === 'PageUp') l.goMonth(-1);
      else return; // digits go to the field
      e.preventDefault();
      e.stopPropagation(); // a dialog underneath must not see Esc, a form must not see Enter
    };
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    window.addEventListener('mousedown', down, true);
    window.addEventListener('keydown', key, true);
    return () => {
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
      window.removeEventListener('mousedown', down, true);
      window.removeEventListener('keydown', key, true);
    };
  }, [view, anchor, boxRef]);

  const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  const count = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const from = y - ((y + 543) % 12); // 12 years a page
  const step = (n: number) => (view === 'days' ? goMonth(n) : view === 'months' ? goMonth(n * 12) : goMonth(n * 144));
  const arrow = 'flex h-9 w-9 items-center justify-center rounded-full text-slate-500 transition hover:bg-slate-100 hover:text-brand-700';
  const cell = (on: boolean, cur: boolean, dead: boolean) => cx('flex items-center justify-center text-sm tabular-nums transition',
    dead ? 'cursor-not-allowed text-slate-300' : on ? 'bg-brand-600 font-bold text-white shadow-sm' : cur ? 'font-bold text-brand-700 ring-1 ring-inset ring-brand-300 hover:bg-brand-50' : 'text-slate-700 hover:bg-brand-50 hover:text-brand-700');

  return (
    <div ref={boxRef} role="dialog" aria-label={label ?? (month ? 'เลือกเดือน' : 'เลือกวันที่')} onMouseDown={(e) => e.preventDefault()} onClick={(e) => e.stopPropagation()}
      style={{ width: W, left: pos?.left ?? 0, top: pos?.top ?? 0, visibility: pos ? 'visible' : 'hidden' }}
      className="no-print fixed z-[95] animate-[toastIn_.14s_ease-out] select-none rounded-3xl bg-white p-3 shadow-[0_24px_48px_-12px_rgb(15_23_42/0.35)] ring-1 ring-slate-900/10">
      <div className="mb-2 flex items-center justify-between">
        <button type="button" className={arrow} onClick={() => step(-1)} aria-label="ก่อนหน้า"><ChevronLeft className="h-5 w-5" /></button>
        <div className="flex items-center gap-0.5 text-[0.95rem] font-bold text-navy-800" aria-live="polite">
          {view === 'days' && <button type="button" onClick={() => setView('months')} className="rounded-lg px-2 py-1 hover:bg-slate-100">{TH_MONTHS[m - 1]}</button>}
          {view === 'years'
            ? <span className="px-2 py-1">{from + 543} – {from + 554}</span>
            : <button type="button" onClick={() => setView('years')} className="rounded-lg px-2 py-1 hover:bg-slate-100">{view === 'months' && 'พ.ศ. '}{y + 543}</button>}
        </div>
        <button type="button" className={arrow} onClick={() => step(1)} aria-label="ถัดไป"><ChevronRight className="h-5 w-5" /></button>
      </div>

      {view === 'days' && (
        <div className="grid grid-cols-7 justify-items-center gap-y-0.5">
          {DAYS.map((x, i) => <span key={x} className={cx('flex h-8 w-9 items-center justify-center text-xs font-semibold', i === 0 ? 'text-red-500' : 'text-slate-400')}>{x}</span>)}
          {Array.from({ length: first }, (_, i) => <span key={'b' + i} />)}
          {Array.from({ length: count }, (_, i) => {
            const v = iso(y, m, i + 1);
            return (
              <button key={v} type="button" tabIndex={-1} disabled={off(v)} onClick={() => choose(v)} aria-label={`${i + 1} ${TH_MONTHS[m - 1]} ${y + 543}`} aria-current={v === now ? 'date' : undefined} aria-pressed={v === value}
                className={cx(cell(v === value, v === now, off(v)), 'h-9 w-9 rounded-full', moved && v === at && v !== value && 'bg-slate-100 ring-2 ring-inset ring-brand-400')}>{i + 1}</button>
            );
          })}
        </div>
      )}
      {view === 'months' && (
        <div className="grid grid-cols-3 gap-1.5 py-1">
          {SHORT.map((x, i) => {
            const v = `${y}-${two(i + 1)}`;
            const dead = off(v);
            return <button key={x} type="button" tabIndex={-1} disabled={dead} title={TH_MONTHS[i]} onClick={() => { if (month) return choose(v); goMonth(i + 1 - m); setView('days'); }}
              className={cx(cell(value.slice(0, 7) === v, now.slice(0, 7) === v, dead), 'h-12 rounded-2xl')}>{x}</button>;
          })}
        </div>
      )}
      {view === 'years' && (
        <div className="grid grid-cols-3 gap-1.5 py-1">
          {Array.from({ length: 12 }, (_, i) => from + i).map((x) => {
            const dead = off(String(x));
            return <button key={x} type="button" tabIndex={-1} disabled={dead} onClick={() => { goMonth((x - y) * 12); setView('months'); }}
              className={cx(cell(value.slice(0, 4) === String(x), now.slice(0, 4) === String(x), dead), 'h-12 rounded-2xl')}>{x + 543}</button>;
          })}
        </div>
      )}

      <div className="mt-2 flex items-center justify-between border-t border-slate-100 pt-2 text-sm font-semibold">
        <button type="button" disabled={off(month ? now.slice(0, 7) : now)} onClick={() => choose(month ? now.slice(0, 7) : now)} className="rounded-xl px-3 py-1.5 text-brand-700 transition hover:bg-brand-50 disabled:text-slate-300">{month ? 'เดือนนี้' : 'วันนี้'}</button>
        {onClear && <button type="button" onClick={onClear} className="rounded-xl px-3 py-1.5 text-slate-500 transition hover:bg-slate-100">ล้าง</button>}
        <button type="button" onClick={() => { onClose(); field.current?.focus({ preventScroll: true }); }} className="rounded-xl px-3 py-1.5 text-slate-500 transition hover:bg-slate-100">ปิด</button>
      </div>
    </div>
  );
}
