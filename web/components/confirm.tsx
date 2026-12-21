'use client';

import { AlertTriangle, CircleHelp, Info, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button, cx } from './ui';

/**
 * The app's own "ยืนยัน?" / message box instead of the browser's grey confirm() / alert() (user, 19 ธ.ค. 2569).
 * `if (!(await askConfirm('ลบเอกสาร?'))) return;` — first line (or everything up to the first "?") = heading, the rest = details.
 * One <ConfirmHost /> sits in the root layout; a second question waits for the first.
 */
interface Ask { text: string; kind: 'ask' | 'danger' | 'info'; ok: string; cancel?: string; done: (yes: boolean) => void }
const queue: Ask[] = [];
let refresh: (() => void) | null = null;

function push(text: string, kind: Ask['kind'], ok: string, cancel?: string) {
  return new Promise<boolean>((resolve) => {
    queue.push({ text, kind, ok, cancel, done: resolve });
    refresh?.();
  });
}
/** Red when something is deleted or switched off (`danger`, guessed from the first word). */
export function askConfirm(text: string, { danger = /^(ลบ|ปิด|เอา|ข้าม)/.test(text), ok = 'ยืนยัน', cancel }: { danger?: boolean; ok?: string; cancel?: string } = {}) {
  return push(text, danger ? 'danger' : 'ask', /^ลบ/.test(text) ? 'ลบ' : ok, cancel);
}
export const showMessage = (text: string) => push(text, 'info', 'ตกลง');
/** Shown each time a request (or a visitor's list) has been sent (user, 21 ธ.ค. 2569). */
export const BRING_ID = 'รบกวนนำบัตรประชาชน / ใบขับขี่ เพื่อบันทึกข้อมูลก่อนเข้าพื้นที่บริษัทฯ';
/** Same reminder in the visitor's own words: on every pass and in the texts sent to them (user, 21 ธ.ค. 2569: คนที่จะเข้ามาต้องไม่ลืมบัตร). */
export const DONT_FORGET_ID = 'อย่าลืมนำบัตรประชาชน / ใบขับขี่ มาด้วย';
export const showBringId = (sent = 'ส่งคำขอเรียบร้อยแล้ว') => showMessage(`${BRING_ID}\n${sent}`);

function parts(text: string) {
  const line = text.indexOf('\n');
  const mark = text.indexOf('? ');
  const cut = line >= 0 && (mark < 0 || line < mark) ? line : mark >= 0 ? mark + 1 : text.length;
  return { title: text.slice(0, cut).trim(), body: text.slice(cut).trim() };
}

export function ConfirmHost() {
  const [, tick] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    refresh = () => tick((n) => n + 1);
    refresh();
    return () => { refresh = null; };
  }, []);
  const cur = queue[0];

  useEffect(() => {
    if (!cur) return;
    const before = document.activeElement as HTMLElement | null;
    box.current?.querySelector<HTMLElement>('[data-focus]')?.focus();
    // capture + stop: the dialog underneath must not close too
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        answer(false);
      } else if (e.key === 'Tab') {
        const all = [...(box.current?.querySelectorAll<HTMLElement>('button') ?? [])];
        const i = all.indexOf(document.activeElement as HTMLElement);
        e.preventDefault();
        all[(i + (e.shiftKey ? all.length - 1 : 1)) % all.length]?.focus();
      }
    };
    window.addEventListener('keydown', key, true);
    return () => {
      window.removeEventListener('keydown', key, true);
      before?.focus?.();
    };
  }, [cur]);

  function answer(yes: boolean) {
    queue.shift()?.done(yes);
    tick((n) => n + 1);
  }
  if (!cur) return null;
  const { title, body } = parts(cur.text);
  const danger = cur.kind === 'danger';
  const Icon = cur.kind === 'info' ? Info : !danger ? CircleHelp : /^ลบ/.test(cur.text) ? Trash2 : AlertTriangle;
  return (
    <div className="no-print fixed inset-0 z-[90] flex items-end justify-center p-3 sm:items-center sm:p-4">
      <div className="absolute inset-0 animate-[fadeIn_.15s_ease-out] bg-navy-900/45 backdrop-blur-[3px]" onClick={() => answer(false)} />
      <div ref={box} role="alertdialog" aria-modal="true" aria-label={title} className="relative w-full max-w-sm animate-[popIn_.2s_cubic-bezier(.2,.9,.3,1.1)] rounded-3xl bg-white p-6 text-center shadow-2xl ring-1 ring-slate-900/5">
        <span className={cx('mx-auto flex h-14 w-14 items-center justify-center rounded-full ring-8', danger ? 'bg-red-100 text-red-600 ring-red-50' : 'bg-brand-100 text-brand-700 ring-brand-50')}>
          <Icon className="h-7 w-7" />
        </span>
        <h3 className="mt-5 whitespace-pre-line break-words text-lg font-bold text-navy-800">{title}</h3>
        {body && <p className="mt-2 max-h-[45vh] overflow-y-auto whitespace-pre-line break-words text-sm leading-relaxed text-slate-600">{body}</p>}
        <div className="mt-6 flex gap-2.5">
          {cur.kind !== 'info' && <Button type="button" variant="outline" className="flex-1 !py-2.5" data-focus={danger || undefined} onClick={() => answer(false)}>{cur.cancel ?? 'ยกเลิก'}</Button>}
          <Button type="button" variant={danger ? 'danger' : 'primary'} className="flex-1 !py-2.5" data-focus={!danger || undefined} onClick={() => answer(true)}>{cur.ok}</Button>
        </div>
      </div>
    </div>
  );
}
