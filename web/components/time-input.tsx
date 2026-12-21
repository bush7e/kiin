'use client';

import { Clock } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { cx } from './ui';

/**
 * 24-hour time field (user, 19 ธ.ค. 2569), used instead of <input type="time">: shows “08:30 น.”, opens a grid of hours and minutes.
 * Value "HH:mm", onChange gets `{ target: { value } }` like the browser's field. Typed: 8:30, 08.30, 0830, 830, 8 — any minute, the grid has every 5.
 */
const two = (n: number) => String(n).padStart(2, '0');

/** null when it is not a time; `full` = only a finished one ("08:3" while typing is not) */
function parse(text: string, full: boolean): string | null {
  const t = text.replace(/น\.?/g, '').trim();
  const m = full ? /^(\d{2})[:.]?(\d{2})$/.exec(t) : /^(\d{1,2})(?:[:.]?(\d{2}))?$/.exec(t);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2] ?? 0);
  return h > 23 || min > 59 ? null : `${two(h)}:${two(min)}`;
}

export function TimeInput({ value, onChange, required, className = 'input', 'aria-label': ariaLabel }: {
  value: string;
  onChange: (e: { target: { value: string } }) => void;
  required?: boolean;
  className?: string;
  'aria-label'?: string;
}) {
  const [typed, setTyped] = useState<string | null>(null);
  const [focused, setFocused] = useState(false);
  const [touch, setTouch] = useState(false);
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLSpanElement>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => setTouch(!window.matchMedia('(hover: hover) and (pointer: fine)').matches), []);
  // what you type replaces the time (the text changes form on focus, so select after that)
  useEffect(() => { if (focused && !touch) input.current?.select(); }, [focused, touch]);

  const emit = (v: string) => { if (v !== value) onChange({ target: { value: v } }); };
  const commit = () => {
    if (typed == null) return;
    const v = typed.trim() ? parse(typed, false) : '';
    setTyped(null); // not a time: back to what it was
    if (v != null && !(v === '' && required)) emit(v);
  };
  const pick = (v: string, done: boolean) => {
    setTyped(null);
    emit(v);
    if (done) setOpen(false);
  };

  return (
    <span ref={wrap} className="@container relative block w-full [contain-intrinsic-inline-size:9rem]">
      <input ref={input} type="text" inputMode={touch ? 'none' : 'numeric'} autoComplete="off" required={required} aria-label={ariaLabel} aria-haspopup="dialog" aria-expanded={open}
        placeholder={focused && !touch ? 'ชช:นน' : 'เลือกเวลา'}
        className={cx(className, 'w-full pr-1 tabular-nums @[8.5rem]:pr-10', touch && 'cursor-pointer caret-transparent')}
        value={typed ?? (value && !(focused && !touch) ? `${value} น.` : value)}
        onFocus={() => setFocused(true)}
        onBlur={() => { setFocused(false); commit(); }}
        onClick={() => { if (typed == null && !touch) input.current?.select(); setOpen(true); }}
        onChange={(e) => {
          if (touch) return;
          setTyped(e.target.value);
          const v = parse(e.target.value, true);
          if (v) emit(v);
        }} />
      <button type="button" tabIndex={-1} aria-label="เปิดตัวเลือกเวลา" onMouseDown={(e) => e.preventDefault()}
        onClick={(e) => { e.preventDefault(); input.current?.focus({ preventScroll: true }); setOpen((o) => !o); }}
        className="absolute right-1 top-1/2 hidden h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-brand-700 @[8.5rem]:flex">
        <Clock className="h-[1.1rem] w-[1.1rem]" />
      </button>
      {open && createPortal(<Picker anchor={wrap} value={value} label={ariaLabel} onPick={pick} onClose={() => setOpen(false)} onEnter={() => { commit(); setOpen(false); }} />, document.body)}
    </span>
  );
}

const W = 296;

function Picker({ anchor, value, label, onPick, onClose, onEnter }: {
  anchor: React.RefObject<HTMLElement | null>;
  value: string;
  label?: string;
  onPick: (v: string, done: boolean) => void;
  onClose: () => void;
  onEnter: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const [h, m] = value ? value.split(':').map(Number) : [null, null];

  const live = useRef({ onClose, onEnter });
  live.current = { onClose, onEnter };

  useLayoutEffect(() => {
    const place = () => {
      const r = anchor.current?.getBoundingClientRect();
      const height = box.current?.offsetHeight ?? 340;
      if (!r) return;
      if (r.bottom < 0 || r.top > window.innerHeight) return live.current.onClose();
      const below = r.bottom + 6;
      const top = below + height + 8 <= window.innerHeight ? below : r.top - height - 6 >= 8 ? r.top - height - 6 : Math.max(8, window.innerHeight - height - 8);
      setPos({ left: Math.max(8, Math.min(r.left, document.documentElement.clientWidth - W - 8)), top });
    };
    place();
    const down = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!box.current?.contains(t) && !anchor.current?.contains(t)) live.current.onClose();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Tab') return live.current.onClose();
      if (e.key === 'Escape') live.current.onClose();
      else if (e.key === 'Enter') live.current.onEnter();
      else return;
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
  }, [anchor]);

  const cell = (on: boolean) => cx('flex h-9 items-center justify-center rounded-xl text-sm tabular-nums transition',
    on ? 'bg-brand-600 font-bold text-white shadow-sm' : 'text-slate-700 hover:bg-brand-50 hover:text-brand-700');
  const head = 'mb-1 px-1 text-xs font-semibold text-slate-400';

  return (
    <div ref={box} role="dialog" aria-label={label ?? 'เลือกเวลา'} onMouseDown={(e) => e.preventDefault()} onClick={(e) => e.stopPropagation()}
      style={{ width: W, left: pos?.left ?? 0, top: pos?.top ?? 0, visibility: pos ? 'visible' : 'hidden' }}
      className="no-print fixed z-[95] animate-[toastIn_.14s_ease-out] select-none rounded-3xl bg-white p-3 shadow-[0_24px_48px_-12px_rgb(15_23_42/0.35)] ring-1 ring-slate-900/10">
      <p className={head}>ชั่วโมง</p>
      <div className="grid grid-cols-6 gap-1">
        {Array.from({ length: 24 }, (_, x) => (
          <button key={x} type="button" tabIndex={-1} aria-label={`${x} นาฬิกา`} aria-pressed={x === h} className={cell(x === h)} onClick={() => onPick(`${two(x)}:${two(m ?? 0)}`, false)}>{two(x)}</button>
        ))}
      </div>
      <p className={cx(head, 'mt-2 border-t border-slate-100 pt-2')}>นาที</p>
      <div className="grid grid-cols-6 gap-1">
        {Array.from({ length: 12 }, (_, i) => i * 5).map((x) => (
          <button key={x} type="button" tabIndex={-1} aria-label={`${x} นาที`} aria-pressed={x === m} className={cell(x === m)} onClick={() => onPick(`${two(h ?? 8)}:${two(x)}`, true)}>{two(x)}</button>
        ))}
      </div>
      <div className="mt-2 flex items-center justify-between border-t border-slate-100 pt-2">
        <span className="px-2 text-sm font-bold tabular-nums text-navy-800">{value ? `${value} น.` : '–'}</span>
        <button type="button" onClick={onClose} className="rounded-xl px-3 py-1.5 text-sm font-semibold text-brand-700 transition hover:bg-brand-50">ตกลง</button>
      </div>
    </div>
  );
}
