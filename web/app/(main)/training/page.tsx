'use client';

import {
  ArrowDown,
  ArrowUp,
  BookOpenCheck,
  CheckCircle2,
  ClipboardPen,
  Eye,
  FileQuestion,
  GraduationCap,
  ImagePlus,
  Loader2,
  Pencil,
  PlayCircle,
  Plus,
  ShieldAlert,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { useState, type FormEvent, type ReactNode } from 'react';
import { LETTERS, trainingImage, TrainingVideo, validityLabel, youtubeId } from '@/components/training';
import { Alert, Button, Card, cx, Field, Modal, PageHeader, Spinner } from '@/components/ui';
import { api, useApi } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fmtDate, fmtDateTime } from '@/lib/format';
import { IdNumber } from '@/components/id-number';
import { fmtBirth } from '@/lib/person-key';
import { BirthDateInput } from '@/components/BirthDateInput';

interface Question {
  id?: number;
  text: string;
  choices: string[];
  correctIndex: number;
  image?: string | null;
  choiceImages?: string[];
}
interface Quiz {
  id: number;
  name: string;
  passScore: number;
  answersConfirmed: boolean;
  questions: Question[];
  sets: { id: number; name: string }[];
}
interface TSet {
  id: number;
  name: string;
  description: string | null;
  rulesTitle: string | null;
  rulesText: string | null;
  videoUrl: string | null;
  quizId: number | null;
  validDays: number;
  validUntilVisitEnd: boolean;
  isActive: boolean;
  sortOrder: number;
  passedCount: number;
  /** used by visitor types without a birth date: passes are kept by name only */
  nameOnly: boolean;
}
interface ManualRow {
  id: number;
  setName: string;
  fullName: string;
  idCardNo: string;
  note: string | null;
  by: string;
  finishedAt: string;
  expiresAt: string | null;
}
interface AdminData {
  sets: TSet[];
  quizzes: Quiz[];
  manual: ManualRow[];
}

const ruleCount = (t: string | null) => (t ? t.split('\n').filter((x) => x.trim()).length : 0);

export default function TrainingAdminPage() {
  const { hasRole } = useAuth();
  const allowed = hasRole('SAFETY');
  const { data, error, reload } = useApi<AdminData>(allowed ? '/training/admin' : null);
  const [editSet, setEditSet] = useState<TSet | 'new' | null>(null);
  const [editQuiz, setEditQuiz] = useState<Quiz | 'new' | null>(null);
  const [preview, setPreview] = useState<TSet | null>(null);

  if (!allowed) return <Alert>หน้านี้สำหรับ จป. และผู้ดูแลระบบเท่านั้น</Alert>;

  return (
    <>
      <PageHeader icon={GraduationCap}
        title="ชุดอบรมความปลอดภัย"
        subtitle="กฎระเบียบ คลิป และแบบทดสอบที่ผู้เข้าพื้นที่ต้องผ่านก่อนส่งคำขอ — แยกตามประเภทงาน ผลผ่านผูกกับตัวคน ใช้ได้ทุกคำขอจนหมดอายุ"
        actions={<Button onClick={() => setEditSet('new')}><Plus className="h-4 w-4" /> เพิ่มชุดอบรม</Button>}
      />
      {error && <Alert>{error}</Alert>}
      {!data ? (
        <Spinner />
      ) : (
        <div className="space-y-5">
          <section>
            <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-navy-800"><GraduationCap className="h-4 w-4 text-brand-600" /> ชุดอบรมตามประเภทงาน</h2>
            <div className="grid gap-4 md:grid-cols-2">
              {data.sets.map((s) => {
                const quiz = data.quizzes.find((q) => q.id === s.quizId);
                return (
                  <article key={s.id} className={cx('flex flex-col rounded-3xl border bg-white p-5 shadow-sm transition', s.isActive ? 'border-brand-200 ring-1 ring-brand-100' : 'border-slate-200')}>
                    <div className="flex items-start gap-3">
                      <span className={cx('flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl', s.isActive ? 'bg-gradient-to-br from-brand-500 to-navy-800 text-white shadow' : 'bg-slate-100 text-slate-400')}>
                        <GraduationCap className="h-5 w-5" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <h3 className="font-bold leading-snug text-navy-800">{s.name}</h3>
                        {s.description && <p className="mt-0.5 text-xs text-slate-500">{s.description}</p>}
                      </div>
                      <span className={cx('shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset', s.isActive ? 'bg-green-50 text-green-800 ring-green-200' : 'bg-slate-50 text-slate-500 ring-slate-200')}>
                        {s.isActive ? 'เปิดใช้' : 'ปิด'}
                      </span>
                    </div>
                    <dl className="mt-4 grid grid-cols-2 gap-2 text-xs">
                      <Stat icon={<BookOpenCheck className="h-4 w-4" />} label="กฎระเบียบ" value={ruleCount(s.rulesText) ? `${ruleCount(s.rulesText)} ข้อ` : '—'} />
                      <Stat icon={<PlayCircle className="h-4 w-4" />} label="คลิป" value={s.videoUrl ? (youtubeId(s.videoUrl) ? 'YouTube' : 'ไฟล์วิดีโอ') : 'ยังไม่มี'} warn={!s.videoUrl} />
                      <Stat icon={<FileQuestion className="h-4 w-4" />} label="แบบทดสอบ" value={quiz ? `${quiz.questions.length} ข้อ · ผ่าน ${quiz.passScore}` : 'ยังไม่เลือก'} warn={!quiz} />
                      <Stat icon={<Users className="h-4 w-4" />} label="ผ่านแล้ว" value={`${s.passedCount} ครั้ง · ใช้ได้ ${validityLabel(s)}`} />
                    </dl>
                    {quiz && !quiz.answersConfirmed && (
                      <p className="mt-3 flex items-center gap-1.5 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800"><ShieldAlert className="h-4 w-4 shrink-0" /> เฉลยของ “{quiz.name}” ยังเป็นร่าง — ตรวจและกดยืนยันในชุดข้อสอบ</p>
                    )}
                    <div className="mt-4 flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-3">
                      <Button size="sm" variant="ghost" onClick={() => setPreview(s)}><Eye className="h-4 w-4" /> ดูตัวอย่าง</Button>
                      <Button size="sm" variant="outline" onClick={() => setEditSet(s)}><Pencil className="h-4 w-4" /> แก้ไข</Button>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>

          <Card
            title="ชุดข้อสอบ"
            icon={<FileQuestion className="text-brand-700" />}
            actions={<Button size="sm" variant="outline" onClick={() => setEditQuiz('new')}><Plus className="h-4 w-4" /> เพิ่มชุดข้อสอบ</Button>}
          >
            <p className="mb-3 text-xs text-slate-500">ชุดข้อสอบหนึ่งชุดใช้ร่วมกันได้หลายชุดอบรม (เช่น พัสดุ / น้ำตาล / น้ำมัน) — แก้ที่เดียวมีผลทุกชุดที่ใช้ · เฉลยเก็บที่เซิร์ฟเวอร์ ไม่ส่งไปที่เครื่องผู้ทำแบบทดสอบ</p>
            <ul className="divide-y divide-slate-100">
              {data.quizzes.map((q) => (
                <li key={q.id} className="flex flex-wrap items-center gap-3 py-3">
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold text-navy-800">{q.name}</div>
                    <div className="mt-0.5 text-xs text-slate-500">
                      {q.questions.length} ข้อ · ผ่าน {q.passScore} ข้อ · ใช้กับ: {q.sets.length ? q.sets.map((s) => s.name).join(', ') : '—'}
                    </div>
                  </div>
                  {q.answersConfirmed ? (
                    <span className="flex items-center gap-1 rounded-full bg-green-50 px-2.5 py-0.5 text-xs font-semibold text-green-800 ring-1 ring-inset ring-green-200"><CheckCircle2 className="h-3.5 w-3.5" /> ยืนยันเฉลยแล้ว</span>
                  ) : (
                    <span className="flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-800 ring-1 ring-inset ring-amber-200"><ShieldAlert className="h-3.5 w-3.5" /> เฉลยร่าง รอยืนยัน</span>
                  )}
                  <Button size="sm" variant="outline" onClick={() => setEditQuiz(q)}><Pencil className="h-4 w-4" /> แก้ไขข้อสอบ</Button>
                </li>
              ))}
            </ul>
          </Card>

          <ManualCard sets={data.sets} rows={data.manual} onSaved={reload} />
        </div>
      )}

      {editSet && data && <SetDialog set={editSet === 'new' ? null : editSet} quizzes={data.quizzes} onClose={() => setEditSet(null)} onSaved={() => { setEditSet(null); void reload(); }} />}
      {editQuiz && <QuizDialog quiz={editQuiz === 'new' ? null : editQuiz} onClose={() => setEditQuiz(null)} onSaved={() => { setEditQuiz(null); void reload(); }} />}
      {preview && data && <PreviewDialog set={preview} quiz={data.quizzes.find((q) => q.id === preview.quizId) ?? null} onClose={() => setPreview(null)} />}
    </>
  );
}

function Stat({ icon, label, value, warn }: { icon: ReactNode; label: string; value: string; warn?: boolean }) {
  return (
    <div className={cx('flex items-center gap-2 rounded-xl px-3 py-2', warn ? 'bg-amber-50 text-amber-800' : 'bg-slate-50 text-slate-700')}>
      <span className={warn ? 'text-amber-500' : 'text-brand-600'}>{icon}</span>
      <div className="min-w-0">
        <dt className="text-[11px] text-slate-500">{label}</dt>
        <dd className="truncate font-semibold">{value}</dd>
      </div>
    </div>
  );
}

// ---------- set editor ----------

function SetDialog({ set, quizzes, onClose, onSaved }: { set: TSet | null; quizzes: Quiz[]; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({
    name: set?.name ?? '',
    description: set?.description ?? '',
    rulesTitle: set?.rulesTitle ?? '',
    rulesText: set?.rulesText ?? '',
    videoUrl: set?.videoUrl ?? '',
    quizId: set?.quizId ?? 0,
    validDays: set?.validDays ?? 365,
    validUntilVisitEnd: set?.validUntilVisitEnd ?? false,
    isActive: set?.isActive ?? false,
  });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const up = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((p) => ({ ...p, [k]: v }));
  const yt = f.videoUrl ? youtubeId(f.videoUrl) : null;

  async function save(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const body = { ...f, quizId: f.quizId || null, validDays: Number(f.validDays) };
      await (set ? api(`/training/admin/sets/${set.id}`, { method: 'PUT', body }) : api('/training/admin/sets', { body }));
      onSaved();
    } catch (err) {
      setError((err as Error).message);
      setSaving(false);
    }
  }

  return (
    <Modal open wide title={set ? `แก้ไขชุดอบรม: ${set.name}` : 'เพิ่มชุดอบรม'} onClose={onClose}>
      <form onSubmit={save} className="space-y-4">
        <label className={cx('flex cursor-pointer items-center gap-3 rounded-2xl border p-3 text-sm transition', f.isActive ? 'border-brand-400 bg-brand-50' : 'border-slate-200')}>
          <input type="checkbox" className="h-5 w-5" checked={f.isActive} onChange={(e) => up('isActive', e.target.checked)} />
          <span><b>เปิดใช้ชุดอบรมนี้</b><span className="block text-xs text-slate-500">เปิด = ให้เลือกในแบบคำขอ และผู้เข้าพื้นที่ต้องผ่านก่อนส่ง · ปิด = คำขอที่เลือกชุดนี้ไว้ส่งได้โดยไม่ต้องอบรม</span></span>
        </label>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="ชื่อชุดอบรม" required className="sm:col-span-2"><input className="input" value={f.name} onChange={(e) => up('name', e.target.value)} required /></Field>
          <Field label="คำอธิบาย (แสดงให้ผู้ขอเห็น)" className="sm:col-span-2"><input className="input" value={f.description} onChange={(e) => up('description', e.target.value)} /></Field>
          <Field label="ชุดข้อสอบ">
            <select className="input" value={f.quizId || ''} onChange={(e) => up('quizId', Number(e.target.value))}>
              <option value="">— ยังไม่เลือก —</option>
              {quizzes.map((q) => <option key={q.id} value={q.id}>{q.name}</option>)}
            </select>
          </Field>
          <div className="space-y-2">
            <label className="flex cursor-pointer items-start gap-2 text-sm">
              <input type="checkbox" className="mt-0.5 h-4 w-4" checked={f.validUntilVisitEnd} onChange={(e) => up('validUntilVisitEnd', e.target.checked)} />
              <span><b>ผลผ่านใช้ได้ถึงวันสุดท้ายที่ขอเข้า</b><span className="block text-xs text-slate-500">เช่น VISITOR — มาครั้งใหม่ต้องอบรมใหม่</span></span>
            </label>
            <Field label={f.validUntilVisitEnd ? 'ถ้ายังไม่รู้วันเข้า (เช่น จป. บันทึกเอง) ใช้ได้ (วัน)' : 'ผลผ่านใช้ได้ (วัน)'} required hint="365 = 1 ปี · 30 = 1 เดือน"><input type="number" min={1} max={3650} className="input" value={f.validDays} onChange={(e) => up('validDays', Number(e.target.value))} required /></Field>
          </div>
          <Field label="ลิงก์คลิป (YouTube หรือไฟล์ .mp4)" className="sm:col-span-2" hint={f.videoUrl && !yt && !/\.(mp4|webm|ogg)(\?|$)/i.test(f.videoUrl) ? 'ไม่ใช่ลิงก์ YouTube — ตรวจว่าเป็นไฟล์วิดีโอที่เปิดได้' : undefined}>
            <input className="input" placeholder="https://www.youtube.com/watch?v=…" value={f.videoUrl} onChange={(e) => up('videoUrl', e.target.value)} />
          </Field>
          {yt && (
            <div className="flex items-center gap-3 rounded-2xl bg-slate-50 p-2 sm:col-span-2">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`https://i.ytimg.com/vi/${yt}/mqdefault.jpg`} alt="" className="h-16 w-28 rounded-lg object-cover" />
              <span className="text-xs text-slate-600">คลิป YouTube: {yt} — ผู้เข้าพื้นที่ต้องดูจนจบก่อนทำแบบทดสอบ</span>
            </div>
          )}
          <Field label="หัวข้อกฎระเบียบ (ถ้ามี)" className="sm:col-span-2"><input className="input" value={f.rulesTitle} onChange={(e) => up('rulesTitle', e.target.value)} /></Field>
          <Field label={`กฎระเบียบให้อ่านก่อนดูคลิป — 1 บรรทัด = 1 ข้อ (${ruleCount(f.rulesText)} ข้อ)`} className="sm:col-span-2" hint="เว้นว่างได้ ถ้าชุดนี้ไม่มีกฎให้อ่าน · ไม่ต้องพิมพ์เลขข้อ ระบบใส่ให้">
            <textarea className="input min-h-48 font-[inherit] text-sm leading-relaxed" value={f.rulesText} onChange={(e) => up('rulesText', e.target.value)} />
          </Field>
        </div>
        {error && <Alert>{error}</Alert>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>ยกเลิก</Button>
          <Button type="submit" loading={saving}>บันทึก</Button>
        </div>
      </form>
    </Modal>
  );
}

// ---------- quiz editor ----------

function QuizDialog({ quiz, onClose, onSaved }: { quiz: Quiz | null; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(quiz?.name ?? '');
  const [passScore, setPassScore] = useState(quiz?.passScore ?? 1);
  const [confirmed, setConfirmed] = useState(quiz?.answersConfirmed ?? false);
  const [qs, setQs] = useState<Question[]>(quiz?.questions.map((q) => ({ ...q, choices: [...q.choices], choiceImages: [...(q.choiceImages ?? [])] })) ?? [{ text: '', choices: ['', '', '', ''], correctIndex: 0 }]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const setQ = (i: number, patch: Partial<Question>) => setQs((all) => all.map((q, j) => (j === i ? { ...q, ...patch } : q)));
  const move = (i: number, d: -1 | 1) => setQs((all) => {
    const next = [...all];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    return next;
  });

  async function save(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const body = { name, passScore: Number(passScore), answersConfirmed: confirmed, questions: qs.map(({ text, choices, correctIndex, image, choiceImages }) => ({ text, choices, correctIndex, image: image || null, choiceImages: choices.map((_, k) => choiceImages?.[k] ?? '') })) };
      await (quiz ? api(`/training/admin/quizzes/${quiz.id}`, { method: 'PUT', body }) : api('/training/admin/quizzes', { body }));
      onSaved();
    } catch (err) {
      setError((err as Error).message);
      setSaving(false);
    }
  }

  return (
    <Modal open wide title={quiz ? `แก้ไขชุดข้อสอบ: ${quiz.name}` : 'เพิ่มชุดข้อสอบ'} onClose={onClose}>
      <form onSubmit={save} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-[1fr_180px]">
          <Field label="ชื่อชุดข้อสอบ" required><input className="input" value={name} onChange={(e) => setName(e.target.value)} required /></Field>
          <Field label={`เกณฑ์ผ่าน (จาก ${qs.length} ข้อ)`} required><input type="number" min={1} max={qs.length} className="input" value={passScore} onChange={(e) => setPassScore(Number(e.target.value))} required /></Field>
        </div>
        {quiz && quiz.sets.length > 0 && <Alert kind="info">ใช้กับ: {quiz.sets.map((s) => s.name).join(', ')} — ผลสอบที่บันทึกไปแล้วเก็บคำถามและคำตอบของตอนนั้นไว้ ไม่เปลี่ยนตาม</Alert>}

        <ol className="space-y-3">
          {qs.map((q, i) => (
            <li key={i} className="rounded-2xl border border-slate-200 bg-slate-50/60 p-3 sm:p-4">
              <div className="flex items-start gap-2">
                <span className="mt-1.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-600 text-xs font-bold text-white">{i + 1}</span>
                <textarea className="input min-h-[2.75rem] flex-1" rows={2} placeholder="คำถาม" value={q.text} onChange={(e) => setQ(i, { text: e.target.value })} required />
                <div className="flex shrink-0 flex-col">
                  <button type="button" disabled={i === 0} onClick={() => move(i, -1)} className="rounded p-1 text-slate-400 hover:bg-white disabled:opacity-30" aria-label="เลื่อนขึ้น"><ArrowUp className="h-4 w-4" /></button>
                  <button type="button" disabled={i === qs.length - 1} onClick={() => move(i, 1)} className="rounded p-1 text-slate-400 hover:bg-white disabled:opacity-30" aria-label="เลื่อนลง"><ArrowDown className="h-4 w-4" /></button>
                </div>
              </div>
              <div className="mt-2 pl-9">
                <ImagePicker value={q.image ?? null} onChange={(v) => setQ(i, { image: v })} label="รูปประกอบคำถาม" onError={setError} />
              </div>
              <div className="mt-3 grid gap-2 pl-9 sm:grid-cols-2">
                {q.choices.map((c, ci) => (
                  <div key={ci} className={cx('flex items-center gap-2 rounded-xl border bg-white px-2 py-1.5', q.correctIndex === ci ? 'border-leaf-500 ring-1 ring-leaf-500' : 'border-slate-200')}>
                    <input type="radio" name={`correct-${i}`} className="h-4 w-4 accent-green-600" checked={q.correctIndex === ci} onChange={() => setQ(i, { correctIndex: ci })} title="ข้อที่ถูก" />
                    <b className="text-sm text-brand-700">{LETTERS[ci]}.</b>
                    <input className="min-w-0 flex-1 bg-transparent py-1 text-sm outline-none" value={c} placeholder={`ตัวเลือก ${LETTERS[ci]}`} onChange={(e) => setQ(i, { choices: q.choices.map((x, j) => (j === ci ? e.target.value : x)) })} required />
                    <ImagePicker compact value={q.choiceImages?.[ci] || null} onError={setError}
                      onChange={(v) => setQ(i, { choiceImages: q.choices.map((_, k) => (k === ci ? v ?? '' : q.choiceImages?.[k] ?? '')) })} />
                    {q.choices.length > 2 && (
                      <button type="button" className="rounded p-1 text-slate-300 hover:text-red-500" aria-label="ลบตัวเลือก"
                        onClick={() => setQ(i, { choices: q.choices.filter((_, j) => j !== ci), choiceImages: (q.choiceImages ?? []).filter((_, j) => j !== ci), correctIndex: q.correctIndex === ci ? 0 : q.correctIndex > ci ? q.correctIndex - 1 : q.correctIndex })}>
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
              <div className="mt-2 flex flex-wrap justify-between gap-2 pl-9 text-xs">
                <span className="text-slate-500">วงกลมสีเขียว = ข้อที่ถูก · ใส่รูปให้ตัวเลือกได้ (เช่น ป้ายสัญลักษณ์) — ถ้ามีรูป ผู้ทำจะเห็นเป็นการ์ดรูป 2 คอลัมน์</span>
                <span className="flex gap-3">
                  {q.choices.length < 6 && <button type="button" className="font-medium text-brand-700 hover:underline" onClick={() => setQ(i, { choices: [...q.choices, ''] })}>+ ตัวเลือก</button>}
                  {qs.length > 1 && <button type="button" className="font-medium text-red-600 hover:underline" onClick={() => setQs((all) => all.filter((_, j) => j !== i))}>ลบข้อนี้</button>}
                </span>
              </div>
            </li>
          ))}
        </ol>
        <Button type="button" variant="outline" onClick={() => setQs((all) => [...all, { text: '', choices: ['', '', '', ''], correctIndex: 0 }])}><Plus className="h-4 w-4" /> เพิ่มคำถาม</Button>

        <label className={cx('flex cursor-pointer items-start gap-3 rounded-2xl border p-3 text-sm transition', confirmed ? 'border-brand-400 bg-brand-50' : 'border-slate-200 bg-white hover:border-brand-300')}>
          <input type="checkbox" className="mt-0.5 h-5 w-5" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
          <span><b>จป. ตรวจแล้ว เฉลยทุกข้อถูกต้อง</b><span className="block text-xs text-slate-600">ถ้ายังไม่ติ๊ก ระบบยังใช้งานได้ แต่จะขึ้นป้าย “เฉลยร่าง รอยืนยัน”</span></span>
        </label>
        {error && <Alert>{error}</Alert>}
        <div className="sticky bottom-0 -mx-4 flex justify-end gap-2 border-t bg-white px-4 pt-3 sm:-mx-5 sm:px-5">
          <Button type="button" variant="outline" onClick={onClose}>ยกเลิก</Button>
          <Button type="submit" loading={saving}>บันทึกชุดข้อสอบ</Button>
        </div>
      </form>
    </Modal>
  );
}

// ---------- picture for a question / choice ----------

function ImagePicker({ value, onChange, onError, label, compact }: { value: string | null; onChange: (v: string | null) => void; onError: (m: string | null) => void; label?: string; compact?: boolean }) {
  const [busy, setBusy] = useState(false);
  async function upload(file?: File) {
    if (!file) return;
    setBusy(true);
    onError(null);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const r = await api<{ file: string }>('/training/admin/images', { body: fd });
      onChange(r.file);
    } catch (e) {
      onError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  if (value) {
    return (
      <span className={cx('relative inline-flex shrink-0 rounded-lg bg-white ring-1 ring-slate-200', compact ? 'h-9 w-9' : 'h-24 p-1')}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={trainingImage(value)} alt="" className={cx('rounded-md object-contain', compact ? 'h-full w-full' : 'h-full w-auto')} />
        <button type="button" onClick={() => onChange(null)} aria-label="ลบรูป" title="ลบรูป"
          className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-red-500 text-white shadow hover:bg-red-600">
          <X className="h-3 w-3" />
        </button>
      </span>
    );
  }
  return (
    <label title={label ?? 'ใส่รูป'} className={cx('inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-dashed border-slate-300 text-slate-500 hover:border-brand-400 hover:bg-brand-50 hover:text-brand-700', compact ? 'h-9 w-9 justify-center' : 'px-3 py-1.5 text-xs font-medium')}>
      {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ImagePlus className="h-4 w-4" />}
      {!compact && (label ?? 'ใส่รูป')}
      <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="hidden" disabled={busy} onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = ''; }} />
    </label>
  );
}

// ---------- preview ----------

function PreviewDialog({ set, quiz, onClose }: { set: TSet; quiz: Quiz | null; onClose: () => void }) {
  const rules = (set.rulesText ?? '').split('\n').map((x) => x.trim()).filter(Boolean);
  return (
    <Modal open wide title={`ตัวอย่าง: ${set.name}`} onClose={onClose}>
      <div className="space-y-5">
        {rules.length > 0 && (
          <section>
            <h4 className="mb-2 text-sm font-semibold text-navy-800">① {set.rulesTitle || 'กฎระเบียบ'} ({rules.length} ข้อ)</h4>
            <ol className="max-h-64 space-y-1.5 overflow-y-auto rounded-2xl bg-slate-50 p-3 text-sm text-slate-700">
              {rules.map((r, i) => <li key={i} className="flex gap-2"><b className="w-6 shrink-0 text-right text-brand-700">{i + 1}.</b><span>{r}</span></li>)}
            </ol>
          </section>
        )}
        <section>
          <h4 className="mb-2 text-sm font-semibold text-navy-800">② คลิปอบรม</h4>
          {set.videoUrl ? <div className="aspect-video overflow-hidden rounded-2xl bg-black"><TrainingVideo free url={set.videoUrl} onEnded={() => undefined} /></div> : <Alert kind="warning">ยังไม่ได้ใส่ลิงก์คลิป</Alert>}
        </section>
        <section>
          <h4 className="mb-2 text-sm font-semibold text-navy-800">③ แบบทดสอบ {quiz ? `${quiz.questions.length} ข้อ · ผ่าน ${quiz.passScore} ข้อ (สีเขียว = เฉลย)` : ''}</h4>
          {!quiz ? (
            <Alert kind="warning">ยังไม่ได้เลือกชุดข้อสอบ</Alert>
          ) : (
            <ol className="space-y-3">
              {quiz.questions.map((q, i) => (
                <li key={i} className="rounded-2xl border border-slate-200 p-3 text-sm">
                  <div className="font-medium text-slate-800">{i + 1}. {q.text}</div>
                  {q.image && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={trainingImage(q.image)} alt="" className="mt-2 max-h-40 rounded-lg ring-1 ring-slate-200" />
                  )}
                  <ul className="mt-2 grid gap-1 sm:grid-cols-2">
                    {q.choices.map((c, ci) => (
                      <li key={ci} className={cx('flex items-center gap-2 rounded-lg px-2 py-1', ci === q.correctIndex ? 'bg-green-50 font-semibold text-green-800' : 'text-slate-600')}>
                        {q.choiceImages?.[ci] && (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={trainingImage(q.choiceImages[ci])} alt="" className="h-10 w-10 rounded object-contain ring-1 ring-slate-200" />
                        )}
                        {LETTERS[ci]}. {c}
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>
    </Modal>
  );
}

// ---------- door 3: จป. records an on-site training ----------

function ManualCard({ sets, rows, onSaved }: { sets: TSet[]; rows: ManualRow[]; onSaved: () => void }) {
  const [f, setF] = useState({ setId: sets.find((s) => s.isActive)?.id ?? sets[0]?.id ?? 0, fullName: '', birthDate: '', note: '' });
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const nameOnly = !!sets.find((s) => s.id === f.setId)?.nameOnly;

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!nameOnly && !f.birthDate) return setError('กรุณาเลือกวันเกิด (วัน เดือน ปี ให้ครบ)');
    setSaving(true);
    setError(null);
    setDone(null);
    try {
      const r = await api<{ expiresAt: string }>('/training/manual', { body: { setId: f.setId, fullName: f.fullName, note: f.note, ...(!nameOnly && { birthDate: f.birthDate }) } });
      setDone(`บันทึกแล้ว: ${f.fullName} ผ่านการอบรม ใช้ได้ถึง ${fmtDate(r.expiresAt, 'long')} — ในแบบคำขอจะขึ้น “ผ่าน” ให้อัตโนมัติ`);
      setF((p) => ({ ...p, fullName: '', birthDate: '', note: '' }));
      onSaved();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card title="บันทึกผลอบรมหน้างาน (จป.)" icon={<ClipboardPen className="text-brand-700" />}>
      <p className="mb-4 text-sm text-slate-600">
        ใช้เมื่อผู้เข้าพื้นที่ทำในระบบไม่ได้ เช่น ไม่มีมือถือ อ่านหนังสือไม่คล่อง หรืออินเทอร์เน็ต/คลิปใช้ไม่ได้ — จป. อบรมด้วยตัวเองแล้วบันทึกผลที่นี่
        {nameOnly ? 'ชุดนี้ผลผูกกับชื่ออย่างเดียว' : 'ผลผูกกับชื่อ + วันเกิด'} เหมือนสอบในระบบ (คำนำหน้าและชื่อต้องสะกดตรงกับในคำขอ)
      </p>
      <form onSubmit={save} className="grid gap-3 sm:grid-cols-2">
        <Field label="ชุดอบรม" required>
          <select className="input" value={f.setId} onChange={(e) => setF({ ...f, setId: Number(e.target.value) })}>
            {sets.map((s) => <option key={s.id} value={s.id}>{s.name}{!s.isActive && ' (ปิดอยู่)'}</option>)}
          </select>
        </Field>
        <Field label="ชื่อ - สกุล" required><input className="input" value={f.fullName} onChange={(e) => setF({ ...f, fullName: e.target.value })} required /></Field>
        {!nameOnly && <Field label="วันเดือนปีเกิด" required><BirthDateInput value={f.birthDate} onChange={(birthDate) => setF((p) => ({ ...p, birthDate }))} /></Field>}
        <Field label="หมายเหตุ (อบรมอย่างไร / ที่ไหน)" required><input className="input" placeholder="เช่น อบรมด้วยวาจาที่ป้อม 1 เพราะไม่มีมือถือ" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} required /></Field>
        <div className="sm:col-span-2">
          {error && <div className="mb-2"><Alert>{error}</Alert></div>}
          {done && <div className="mb-2"><Alert kind="success">{done}</Alert></div>}
          <div className="flex justify-end"><Button type="submit" variant="success" loading={saving}><CheckCircle2 className="h-4 w-4" /> บันทึกว่าผ่านการอบรม</Button></div>
        </div>
      </form>
      {rows.length > 0 && (
        <div className="mt-5 border-t border-slate-100 pt-4">
          <h4 className="mb-2 text-xs font-semibold text-slate-500">บันทึกล่าสุด</h4>
          <ul className="space-y-1.5 text-sm">
            {rows.map((r) => (
              <li key={r.id} className="flex flex-wrap items-baseline gap-x-2 rounded-xl bg-slate-50 px-3 py-2">
                <b className="text-slate-800">{r.fullName}</b>
                <span className="font-mono text-xs text-slate-500">{r.idCardNo.startsWith('N:') ? 'ชื่ออย่างเดียว' : r.idCardNo.startsWith('P:') ? `เกิด ${fmtBirth(r.idCardNo.split('|')[1])}` : <IdNumber value={r.idCardNo} />}</span>
                <span className="text-xs text-slate-600">· {r.setName} · โดย {r.by} {fmtDateTime(r.finishedAt)}{r.expiresAt && ` · ถึง ${fmtDate(r.expiresAt)}`}</span>
                {r.note && <span className="w-full text-xs text-slate-500">{r.note}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}
