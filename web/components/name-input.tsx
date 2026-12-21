'use client';

import { useState } from 'react';
import { cx } from './ui';

/**
 * คำนำหน้าชื่อ (user, 12 ธ.ค. 2569): เลือกจากรายการ เพื่อให้ชื่อเขียนเหมือนกันทุกครั้ง — ระบบจำคนที่เคยมา/เคยอบรมด้วยชื่อเต็ม + วันเกิด.
 * ไทยต่อชื่อไม่เว้นวรรค (นายสมชาย), อังกฤษเว้นวรรค (Mr. John).
 */
export const TITLES = ['นาย', 'นาง', 'นางสาว', 'Mr.', 'Mrs.', 'Ms.'] as const;
export const OTHER_TITLE = 'อื่นๆ';
export function composeName(title: string, titleOther: string, name: string) {
  const t = (title === OTHER_TITLE ? titleOther : title).trim();
  const n = name.trim();
  if (!t || !n) return n;
  return /[A-Za-z.]$/.test(t) && /^[A-Za-z]/.test(n) ? `${t} ${n}` : `${t}${n}`;
}

/**
 * ชื่อ and นามสกุล in two boxes (user, 19 ธ.ค. 2569). The form still keeps one `name` ("สมชาย ใจดี"), joined with one space,
 * so full names — which returning visitors and training passes are matched on — are always written the same way.
 */
const join = (first: string, last: string) => [first, last].map((s) => s.trim().replace(/\s+/g, ' ')).filter(Boolean).join(' ');
/** first word = ชื่อ, the rest = นามสกุล ("สมชาย ณ อยุธยา") */
function split(name: string) {
  const [first = '', ...rest] = name.trim().split(/\s+/);
  return { first, last: rest.join(' ') };
}

/** Thai titles always come with a surname; foreigners and "อื่นๆ" (e.g. พระ) may have a single name. */
export const missingSurname = (title: string, name: string) => ['นาย', 'นาง', 'นางสาว'].includes(title) && !/\s/.test(name.trim());

export function NameInputs({ value, onChange, className, who = '', autoFill }: { value: string; onChange: (name: string) => void; className?: string; /** let the phone offer its owner's name */ autoFill?: boolean; /** added to the aria-labels */ who?: string }) {
  const [typed, setTyped] = useState(() => split(value));
  // what was typed, unless the name changed from outside (row deleted, request loaded)
  const parts = join(typed.first, typed.last) === value.trim() ? typed : split(value);
  const set = (p: { first: string; last: string }) => {
    setTyped(p);
    onChange(join(p.first, p.last));
  };
  return (
    <>
      <input className={cx('input min-w-[8rem] flex-1', className)} placeholder="ชื่อ" aria-label={`ชื่อ${who}`} value={parts.first} maxLength={100} autoComplete={autoFill ? 'given-name' : 'off'}
        onChange={(e) => set({ ...parts, first: e.target.value })}
        // whole name typed or pasted into the first box → move the surname over
        onBlur={() => { if (!parts.last.trim() && /\S\s+\S/.test(parts.first)) set(split(parts.first)); }} />
      <input className={cx('input min-w-[8rem] flex-1', className)} placeholder="นามสกุล" aria-label={`นามสกุล${who}`} value={parts.last} maxLength={100} autoComplete={autoFill ? 'family-name' : 'off'} onChange={(e) => set({ ...parts, last: e.target.value })} />
    </>
  );
}

export interface PersonName { title: string; titleOther: string; name: string }
export const NO_NAME: PersonName = { title: '', titleOther: '', name: '' };
export const fullNameOf = (p: PersonName) => composeName(p.title, p.titleOther, p.name);
/** What is still missing in a name, or null when it is complete. */
export function nameProblem(p: PersonName): string | null {
  if (!p.title || (p.title === OTHER_TITLE && !p.titleOther.trim())) return 'กรุณาเลือกคำนำหน้า';
  if (!p.name.trim()) return 'กรุณากรอกชื่อ';
  return missingSurname(p.title, p.name) ? 'กรุณากรอกทั้งชื่อและนามสกุล' : null;
}
/**
 * "นายสมชาย" typed in the name box although the title has its own → take it out, so the pass never reads "นายนายสมชาย".
 * Not when a vowel follows (นางาม is a name, not นาง + าม).
 */
function liftTitle(p: PersonName): PersonName {
  const t = [...TITLES].sort((a, b) => b.length - a.length).find((x) => p.name.startsWith(x));
  const rest = t ? p.name.slice(t.length).trim() : '';
  if (!t || rest.length < 2 || /^[\u0E30-\u0E3A\u0E45-\u0E4E]/.test(rest) || (p.title && p.title !== t)) return p;
  return { title: t, titleOther: '', name: rest };
}

/** คำนำหน้า + ชื่อ + นามสกุล for the public self-submit page (large text for phones). */
export function TitledNameInputs({ value, onChange, who = '', autoFill }: { value: PersonName; onChange: (p: PersonName) => void; who?: string; autoFill?: boolean }) {
  return (
    <div
      className="flex flex-wrap gap-2"
      onBlur={(e) => {
        if (!(e.target instanceof HTMLInputElement)) return;
        const next = liftTitle(value);
        if (next !== value) onChange(next);
      }}
    >
      <select className="input w-32 shrink-0 text-base" aria-label={`คำนำหน้า${who}`} value={value.title} onChange={(e) => onChange({ ...value, title: e.target.value })}>
        <option value="">คำนำหน้า</option>
        {TITLES.map((t) => <option key={t} value={t}>{t}</option>)}
        <option value={OTHER_TITLE}>{OTHER_TITLE}</option>
      </select>
      {value.title === OTHER_TITLE && <input className="input w-24 shrink-0 text-base" placeholder="เช่น ดร." aria-label={`คำนำหน้าอื่นๆ${who}`} maxLength={30} value={value.titleOther} onChange={(e) => onChange({ ...value, titleOther: e.target.value })} />}
      <NameInputs className="text-base" who={who} autoFill={autoFill} value={value.name} onChange={(name) => onChange({ ...value, name })} />
    </div>
  );
}
