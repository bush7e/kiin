'use client';

import { GraduationCap } from 'lucide-react';
import type { Master } from '@/lib/types';
import { type TrainingSetOption, validityLabel } from './training';
import { Field } from './ui';

/**
 * Visitor type + training set, chosen per person (user, 16 ธ.ค. 2569). One list: the visitor types, then the jobs under "อื่นๆ"
 * (the training sets no type points to), then "อื่นๆ (ระบุเอง)". The server applies the same rule (api/src/common/visitor-type.ts).
 */
export interface TypeValue {
  /** 0 = not chosen yet */
  visitorTypeId: number;
  visitorTypeOther: string;
  /** "อื่นๆ (ระบุเอง)" was picked */
  otherCustom: boolean;
  /** only used when the type does not decide the set; 0 = none */
  trainingSetId: number;
}
export const NO_TYPE: TypeValue = { visitorTypeId: 0, visitorTypeOther: '', otherCustom: false, trainingSetId: 0 };

type Types = Master['visitorTypes'];
type Choice = Pick<TypeValue, 'visitorTypeId' | 'visitorTypeOther' | 'otherCustom' | 'trainingSetId'>;

/** Sets offered under "อื่นๆ": the ones no visitor type points to. */
export function otherSetsOf(types: Types, sets: TrainingSetOption[]) {
  const mapped = new Set(types.map((t) => t.trainingSetId).filter(Boolean));
  return sets.filter((s) => !mapped.has(s.id));
}

/** Everything the form needs to know about one person's choice. */
export function typeInfo(types: Types, sets: TrainingSetOption[], v: Choice) {
  const type = types.find((t) => t.id === v.visitorTypeId) ?? null;
  const other = !!type?.requiresOtherText;
  const named = other && !v.otherCustom ? (otherSetsOf(types, sets).find((s) => s.name === v.visitorTypeOther) ?? null) : null;
  const custom = other && (v.otherCustom || (!!v.visitorTypeOther.trim() && !named));
  /** the host picks the set by hand: free text, or a type without a set of its own */
  const pickSet = !!type && (custom || (!other && !type.trainingSetId));
  const set = type?.trainingSetId ? (sets.find((s) => s.id === type.trainingSetId) ?? null) : (named ?? (pickSet ? (sets.find((s) => s.id === v.trainingSetId) ?? null) : null));
  return {
    type,
    custom,
    pickSet,
    /** switched-on training set of this person, null = nothing to pass */
    set,
    needsBirth: !!type?.requiresBirthDate,
    done: !!type && (!other || !!v.visitorTypeOther.trim()),
  };
}

export function VisitorTypeFields({ types, sets, value, office = false, onChange }: { /** office zone only (บัตรเขียว): no training (user, 19 ธ.ค. 2569) */ office?: boolean; types: Types; sets: TrainingSetOption[]; value: Choice; onChange: (v: TypeValue) => void }) {
  const info = typeInfo(types, sets, value);
  const others = otherSetsOf(types, sets);
  const plain = types.filter((t) => !t.requiresOtherText);
  const selected = !info.type ? '' : info.custom ? `c:${info.type.id}` : info.type.requiresOtherText ? `o:${info.type.id}:${value.visitorTypeOther}` : `t:${info.type.id}`;
  const pick = (key: string) => {
    const [kind, id, ...rest] = key.split(':');
    if (!kind) return onChange(NO_TYPE);
    onChange({ visitorTypeId: Number(id), visitorTypeOther: kind === 'o' ? rest.join(':') : '', otherCustom: kind === 'c', trainingSetId: 0 });
  };
  return (
    <div className="space-y-2">
      <Field label="ประเภทบุคคลภายนอก" required>
        <select className="input" value={selected} onChange={(e) => pick(e.target.value)}>
          <option value="">— เลือกประเภท —</option>
          {plain.map((t) => <option key={t.id} value={`t:${t.id}`}>{t.name}</option>)}
          {types.filter((t) => t.requiresOtherText).map((t) => (
            <optgroup key={t.id} label={t.name}>
              {others.map((s) => <option key={s.id} value={`o:${t.id}:${s.name}`}>{s.name}</option>)}
              <option value={`c:${t.id}`}>{t.name} (ระบุเอง)</option>
            </optgroup>
          ))}
        </select>
      </Field>
      {info.custom && (
        <input className="input" placeholder="โปรดระบุว่าเข้ามาทำอะไร" aria-label="ระบุประเภทอื่นๆ" value={value.visitorTypeOther} maxLength={200}
          onChange={(e) => onChange({ ...value, visitorTypeOther: e.target.value, otherCustom: true })} />
      )}
      {info.pickSet && !office && (
        <select className="input" aria-label="ชุดอบรมความปลอดภัย" value={value.trainingSetId || ''} onChange={(e) => onChange({ ...value, trainingSetId: Number(e.target.value) })}>
          <option value="">ไม่มีชุดอบรมสำหรับงานนี้</option>
          {sets.map((s) => <option key={s.id} value={s.id}>ชุดอบรม: {s.name}</option>)}
        </select>
      )}
      {info.type && (
        <p className="flex items-start gap-1.5 text-xs text-slate-500">
          <GraduationCap className="h-4 w-4 shrink-0 text-brand-600" />
          {office ? <span>เข้าเฉพาะโซนออฟฟิศ — ไม่ต้องอบรม</span> : info.set
            ? <span>ชุดอบรม <b className="text-slate-700">{info.set.name}</b> · แบบทดสอบ {info.set.questionCount} ข้อ · ผลใช้ได้ {validityLabel(info.set)}</span>
            : info.pickSet ? <span>ไม่ต้องอบรม — จป. จะเห็นตอนประเมิน และส่งกลับได้ถ้างานนี้ต้องอบรม</span> : <span>ชุดอบรมของประเภทนี้ปิดอยู่ ไม่ต้องอบรม</span>}
        </p>
      )}
    </div>
  );
}
