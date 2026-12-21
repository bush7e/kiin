'use client';

import { Check, Search } from 'lucide-react';
import { usePathname } from 'next/navigation';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { cx } from './ui';

/**
 * The app's own drop-down list for every <select> (user, 19 ธ.ค. 2569), instead of the browser's grey one.
 * Pages keep writing plain <select><option>: this host (one in the root layout) catches the click / key, draws the list
 * from the real options and sends a normal `change` event back. With a finger (phones, tablets) the system picker stays:
 * it is bigger and scrolls better.
 */
interface Opt { i: number; text: string; group: string | null; disabled: boolean }
interface Open { el: HTMLSelectElement; opts: Opt[]; label: string }

const SEARCH_FROM = 10;
const mouse = () => window.matchMedia('(hover: hover) and (pointer: fine)').matches;
const squash = (s: string) => s.toLowerCase().replace(/\s+/g, '');

function read(el: HTMLSelectElement): Open {
  const opts = [...el.options].filter((o) => !o.hidden).map((o) => {
    const g = o.parentElement instanceof HTMLOptGroupElement ? o.parentElement : null;
    return { i: o.index, text: o.text, group: g?.label ?? null, disabled: o.disabled || !!g?.disabled };
  });
  return { el, opts, label: el.getAttribute('aria-label') ?? 'ตัวเลือก' };
}

export function SelectHost() {
  const [open, setOpen] = useState<Open | null>(null);
  const [q, setQ] = useState('');
  const [at, setAt] = useState(-1); // highlighted option (its index in the select)
  const [pos, setPos] = useState<{ left: number; width: number; top?: number; bottom?: number; max: number } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const cur = useRef<Open | null>(null);
  cur.current = open;
  const pathname = usePathname();

  const close = (focus = true) => {
    const el = cur.current?.el;
    if (!el) return;
    el.removeAttribute('data-open');
    setOpen(null);
    if (focus && el.isConnected) el.focus({ preventScroll: true });
  };
  const show = (el: HTMLSelectElement) => {
    cur.current?.el.removeAttribute('data-open');
    el.setAttribute('data-open', '');
    setQ('');
    setAt(el.selectedIndex);
    setPos(null);
    setOpen(read(el));
  };
  const pick = (o: Opt) => {
    const el = cur.current?.el;
    if (!el || o.disabled) return;
    const changed = el.selectedIndex !== o.i;
    close();
    if (!changed || !el.isConnected) return;
    el.selectedIndex = o.i;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  };

  useEffect(() => close(false), [pathname]);

  const term = squash(q);
  const shown = open ? open.opts.filter((o) => !term || squash(o.text).includes(term)) : [];
  const live = useRef({ shown, at, show, close, pick });
  live.current = { shown, at, show, close, pick };

  useEffect(() => {
    const usable = (t: EventTarget | null): t is HTMLSelectElement => t instanceof HTMLSelectElement && !t.disabled && !t.multiple && t.size <= 1;
    const down = (e: MouseEvent) => {
      const t = e.target as Node;
      if (cur.current && box.current?.contains(t)) return;
      const el = t instanceof HTMLOptionElement ? t.closest('select') : t;
      if (usable(el) && e.button === 0 && mouse()) {
        e.preventDefault();
        if (cur.current?.el === el) live.current.close();
        else live.current.show(el);
      } else if (cur.current) live.current.close(false);
    };
    const key = (e: KeyboardEvent) => {
      if (!cur.current) {
        if (usable(e.target) && mouse() && !e.ctrlKey && !e.metaKey && ['ArrowDown', 'ArrowUp', ' '].includes(e.key)) {
          e.preventDefault();
          live.current.show(e.target);
        }
        return;
      }
      const { shown: s, at: a } = live.current;
      const can = s.filter((o) => !o.disabled);
      const k = can.findIndex((o) => o.i === a);
      const go = (n: number) => can.length && setAt(can[Math.max(0, Math.min(can.length - 1, n))].i);
      if (e.key === 'Escape' || e.key === 'Tab') live.current.close();
      else if (e.key === 'ArrowDown') go(k + 1);
      else if (e.key === 'ArrowUp') go(k < 0 ? 0 : k - 1);
      else if (e.key === 'Home') go(0);
      else if (e.key === 'End') go(can.length - 1);
      else if (e.key === 'Enter' && !e.isComposing) { const o = can[k]; if (o) live.current.pick(o); }
      else return; // typing goes to the search box
      e.preventDefault();
      e.stopPropagation(); // a dialog underneath must not see Esc
    };
    const moved = (e: Event) => { if (cur.current && !(e.target instanceof Node && box.current?.contains(e.target))) live.current.close(false); };
    window.addEventListener('mousedown', down, true);
    window.addEventListener('keydown', key, true);
    window.addEventListener('scroll', moved, true);
    window.addEventListener('resize', moved);
    return () => {
      window.removeEventListener('mousedown', down, true);
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('scroll', moved, true);
      window.removeEventListener('resize', moved);
    };
  }, []);

  // below the field, or above it when there is more room there
  useLayoutEffect(() => {
    if (!open) return;
    const r = open.el.getBoundingClientRect();
    const below = window.innerHeight - r.bottom - 16;
    const above = r.top - 16;
    const up = below < 260 && above > below;
    const width = Math.min(Math.max(r.width, 208), window.innerWidth - 16);
    setPos({ width, left: Math.max(8, Math.min(r.left, window.innerWidth - width - 8)), max: Math.min(380, up ? above : below), ...(up ? { bottom: window.innerHeight - r.top + 6 } : { top: r.bottom + 6 }) });
  }, [open]);
  const ready = !!pos;
  useEffect(() => {
    if (open && ready) (box.current?.querySelector<HTMLElement>('input') ?? list.current)?.focus({ preventScroll: true });
  }, [open, ready]);
  useEffect(() => {
    list.current?.querySelector(`[data-i="${at}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [at, ready]);

  if (!open || !pos) return null;
  const search = open.opts.length >= SEARCH_FROM;
  return (
    <div ref={box} style={{ left: pos.left, width: pos.width, top: pos.top, bottom: pos.bottom, maxHeight: pos.max }}
      className="no-print fixed z-[95] flex animate-[toastIn_.14s_ease-out] flex-col overflow-hidden rounded-2xl bg-white shadow-[0_24px_48px_-12px_rgb(15_23_42/0.35)] ring-1 ring-slate-900/10">
      {search && (
        <div className="relative shrink-0 border-b border-slate-100 p-2">
          <Search className="pointer-events-none absolute left-5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input value={q} placeholder="พิมพ์เพื่อค้นหา" aria-label="ค้นหาตัวเลือก" aria-controls="select-host-list" aria-activedescendant={at >= 0 ? `select-host-${at}` : undefined}
            onChange={(e) => {
              const t = squash(e.target.value);
              setQ(e.target.value);
              setAt(open.opts.find((o) => !o.disabled && (!t || squash(o.text).includes(t)))?.i ?? -1);
            }}
            className="w-full rounded-xl bg-slate-50 py-2 pl-9 pr-3 text-sm text-slate-900 outline-none ring-1 ring-inset ring-slate-200 focus:ring-brand-400" />
        </div>
      )}
      <div ref={list} id="select-host-list" role="listbox" tabIndex={-1} aria-label={open.label} aria-activedescendant={at >= 0 ? `select-host-${at}` : undefined}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-1.5 outline-none">
        {!shown.length && <p className="px-3 py-4 text-center text-sm text-slate-500">ไม่พบตัวเลือก</p>}
        {shown.map((o, n) => {
          const on = o.i === open.el.selectedIndex;
          return (
            <div key={o.i}>
              {o.group && o.group !== shown[n - 1]?.group && <div className="px-3 pb-1 pt-2.5 text-[11px] font-bold tracking-wide text-slate-400">{o.group}</div>}
              <div id={`select-host-${o.i}`} data-i={o.i} role="option" aria-selected={on} aria-disabled={o.disabled || undefined}
                onMouseMove={() => !o.disabled && at !== o.i && setAt(o.i)} onClick={() => pick(o)}
                className={cx('flex items-center gap-2 rounded-xl px-3 py-2 text-sm leading-snug',
                  o.disabled ? 'cursor-not-allowed text-slate-300' : 'cursor-pointer',
                  on ? 'font-semibold text-brand-700' : !o.disabled && 'text-slate-700', at === o.i && !o.disabled && (on ? 'bg-brand-100' : 'bg-slate-100'), on && at !== o.i && 'bg-brand-50')}>
                <span className="min-w-0 flex-1 break-words">{o.text}</span>
                {on && <Check className="h-4 w-4 shrink-0" strokeWidth={2.75} />}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
