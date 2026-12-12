'use client';

/**
 * Door 2 — the self-service training page a visitor opens from the link the employee sent (no login).
 * The visitor types their own ID number (it must be one on that request), reads the rules, watches the clip
 * and takes the quiz on their own phone. The page never lists anyone's name or ID number.
 */
import { Check, ChevronLeft, ChevronRight, CircleAlert, KeyRound, PlayCircle, RotateCcw, ShieldCheck, Trophy } from 'lucide-react';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Brand } from '@/components/Brand';
import { type AttemptResult, QuizCard, ResultCard, RulesCard, type TakeData, TrainingVideo, type View } from '@/components/training';
import { Alert, Button, cx, Spinner } from '@/components/ui';
import { api } from '@/lib/api';
import { fmtDate } from '@/lib/format';

interface LinkInfo {
  org: string;
  visitDateFrom: string;
  visitDateTo: string;
  open: boolean;
  closedReason: string | null;
  set: TakeData | null;
}

interface Me {
  fullName: string;
  pass: { score: number | null; total: number | null; expiresAt: string | null; method: string } | null;
}

type Step = 'id' | 'done' | 'rules' | 'video' | 'quiz' | 'result';

export default function LinkTrainingPage() {
  const { token } = useParams<{ token: string }>();
  const base = `/training/link/${encodeURIComponent(token)}`;
  const [info, setInfo] = useState<LinkInfo | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [step, setStep] = useState<Step>('id');
  const [idInput, setIdInput] = useState('');
  const [idCardNo, setIdCardNo] = useState('');
  const [me, setMe] = useState<Me | null>(null);
  const [view, setView] = useState<View | null>(null);
  const [ack, setAck] = useState(false);
  const [answers, setAnswers] = useState<(number | null)[]>([]);
  const [q, setQ] = useState(0);
  const [startedAt, setStartedAt] = useState(0);
  const [result, setResult] = useState<AttemptResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<LinkInfo>(base).then(setInfo).catch((e: Error) => setLoadError(e.message));
  }, [base]);

  // Every step change starts at the top of the page (phones).
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [step, q]);

  const t = info?.set ?? null;
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const startQuiz = () => {
    setAnswers(Array(t?.questions.length ?? 0).fill(null));
    setQ(0);
    setResult(null);
    setStartedAt(Date.now());
    setStep('quiz');
  };

  const identify = () =>
    run(async () => {
      // Since 12 ธ.ค. 2569 each visitor gets a 6-digit code from the host instead of typing their ID number.
      const id = idInput.replace(/\D/g, '');
      if (!/^\d{6}$/.test(id)) throw new Error('กรอกรหัส 6 หลักที่ได้รับจากพนักงานผู้พาเข้า');
      const r = await api<Me>(`${base}/identify`, { body: { idCardNo: id } });
      setIdCardNo(id);
      setMe(r);
      if (r.pass) return setStep('done');
      const v = await api<View>(`${base}/views`, { body: { idCardNo: id } });
      setView(v);
      setAck(false);
      if (t?.rules.length) setStep('rules');
      else if (t?.videoUrl) setStep('video');
      else startQuiz();
    });

  const markView = (patch: { rulesAck?: boolean; videoEnded?: boolean }) =>
    run(async () => {
      if (!view) return;
      setView(await api<View>(`${base}/views/${view.id}`, { method: 'PUT', body: { idCardNo, ...patch } }));
    });

  const submit = () =>
    run(async () => {
      if (!view) return;
      const r = await api<AttemptResult>(`${base}/attempts`, {
        body: { idCardNo, viewId: view.id, answers, durationSec: Math.round((Date.now() - startedAt) / 1000) },
      });
      setResult(r);
      setStep('result');
    });

  const restart = () => {
    setStep('id');
    setIdInput('');
    setIdCardNo('');
    setMe(null);
    setView(null);
    setResult(null);
    setError(null);
  };

  const steps: { keys: Step[]; label: string; done: boolean }[] = t
    ? [
        { keys: ['id'], label: 'ยืนยันตัวตน', done: !!me },
        ...(t.rules.length ? [{ keys: ['rules'] as Step[], label: 'อ่านกฎ', done: !!view?.rulesAckAt || step === 'done' }] : []),
        ...(t.videoUrl ? [{ keys: ['video'] as Step[], label: 'ดูคลิป', done: !!view?.videoEndedAt || step === 'done' }] : []),
        { keys: ['quiz', 'result', 'done'], label: 'แบบทดสอบ', done: step === 'done' || !!result?.passed },
      ]
    : [];
  const answered = answers.filter((a) => a !== null).length;

  return (
    <div className="flex min-h-dvh flex-col bg-slate-50">
      {/* header */}
      <header className="relative overflow-hidden bg-gradient-to-br from-navy-900 via-navy-800 to-brand-600 px-4 pb-4 pt-3 text-white sm:px-6">
        <div className="absolute -right-10 -top-16 h-44 w-44 rounded-full bg-white/10" />
        <div className="relative mx-auto max-w-3xl">
          <Brand className="h-9" nameFrom="always" onDark />
          <div className="mt-3 flex items-start gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white/15 ring-1 ring-white/25"><ShieldCheck className="h-6 w-6" /></span>
            <div className="min-w-0 flex-1">
              <div className="text-xs text-blue-100">อบรมความปลอดภัยก่อนเข้าพื้นที่</div>
              <div className="text-lg font-bold leading-snug">{t?.name ?? (info ? 'ลิงก์อบรม' : '…')}</div>
              {info && (
                <div className="mt-0.5 text-xs text-blue-100">
                  {info.org} · เข้าพื้นที่ {fmtDate(info.visitDateFrom)}{info.visitDateTo !== info.visitDateFrom && ` – ${fmtDate(info.visitDateTo)}`}
                </div>
              )}
            </div>
          </div>
          {steps.length > 0 && (
            <ol className="mt-4 grid gap-1.5" style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }}>
              {steps.map((s, i) => {
                const on = s.keys.includes(step);
                return (
                  <li key={s.label} className={cx('flex min-w-0 items-center gap-1.5 rounded-xl px-2 py-1.5 text-[11px] font-medium ring-1 sm:text-xs', s.done ? 'bg-leaf-500/25 ring-green-300/40' : on ? 'bg-white/20 ring-white/40' : 'bg-white/5 text-blue-100 ring-white/10')}>
                    <span className={cx('flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold', s.done ? 'bg-leaf-500 text-white' : on ? 'bg-white text-brand-700' : 'bg-white/15')}>
                      {s.done ? <Check className="h-3 w-3" /> : i + 1}
                    </span>
                    <span className="truncate">{s.label}</span>
                  </li>
                );
              })}
            </ol>
          )}
        </div>
      </header>

      {/* body */}
      <main className="mx-auto w-full max-w-3xl flex-1 p-4 sm:p-6">
        {error && <div className="mb-4"><Alert>{error}</Alert></div>}
        {loadError ? (
          <Closed text={loadError} />
        ) : !info ? (
          <Spinner />
        ) : !info.open || !t ? (
          <Closed text={info.closedReason ?? 'ลิงก์นี้ใช้ไม่ได้แล้ว'} />
        ) : step === 'id' ? (
          <div className="rounded-3xl bg-white p-5 shadow-sm ring-1 ring-slate-200 sm:p-6">
            <div className="flex items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-700"><KeyRound className="h-5 w-5" /></span>
              <div>
                <h1 className="font-bold text-navy-800">กรอกรหัสของคุณ</h1>
                <p className="text-sm text-slate-500">รหัส 6 หลักที่พนักงานผู้พาเข้าส่งให้คุณ (แต่ละคนมีรหัสของตัวเอง)</p>
              </div>
            </div>
            <form
              className="mt-4 space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                void identify();
              }}
            >
              <input
                className="input text-center font-mono text-2xl tracking-[0.4em]"
                inputMode="numeric"
                autoComplete="off"
                placeholder="______"
                value={idInput}
                onChange={(e) => setIdInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                maxLength={6}
                aria-label="รหัส 6 หลัก"
              />
              <Button type="submit" className="w-full" loading={busy} disabled={idInput.length !== 6}>
                เริ่มอบรม <ChevronRight className="h-4 w-4" />
              </Button>
            </form>
            <ul className="mt-5 space-y-1.5 text-xs text-slate-500">
              {t.rules.length > 0 && <li>• อ่านกฎระเบียบ {t.rules.length} ข้อ</li>}
              {t.videoUrl && <li>• ดูคลิปความปลอดภัยให้จบ</li>}
              <li>• ทำแบบทดสอบ {t.questions.length} ข้อ ตอบถูก {t.passScore} ข้อขึ้นไปจึงผ่าน (ไม่ผ่านทำใหม่ได้)</li>
              <li>• ผ่านแล้วใช้ได้ {t.validDays % 365 === 0 ? `${t.validDays / 365} ปี` : `${t.validDays} วัน`} — มาครั้งหน้าไม่ต้องสอบซ้ำ</li>
            </ul>
          </div>
        ) : step === 'done' && me ? (
          <Done name={me.fullName} expiresAt={me.pass?.expiresAt ?? null} already onNext={restart} />
        ) : step === 'rules' ? (
          <RulesCard rulesTitle={t.rulesTitle} rules={t.rules} hint="อ่านให้ครบทุกข้อ" />
        ) : step === 'video' ? (
          <div className="space-y-4">
            <div className="aspect-video w-full overflow-hidden rounded-3xl bg-black shadow-lg ring-1 ring-slate-900/10">
              <TrainingVideo url={t.videoUrl!} onEnded={() => void markView({ videoEnded: true })} />
            </div>
            <div className={cx('flex items-center gap-3 rounded-2xl px-4 py-3 text-sm', view?.videoEndedAt ? 'bg-green-50 text-green-800 ring-1 ring-green-200' : 'bg-white text-slate-600 ring-1 ring-slate-200')}>
              {view?.videoEndedAt ? <Check className="h-5 w-5 shrink-0" /> : <PlayCircle className="h-5 w-5 shrink-0 text-brand-600" />}
              {view?.videoEndedAt ? 'ดูคลิปจบแล้ว — ไปทำแบบทดสอบได้' : 'กดเล่นและดูคลิปให้จบ ปุ่ม “ถัดไป” จะเปิดเมื่อคลิปเล่นจบ'}
            </div>
          </div>
        ) : step === 'quiz' && me ? (
          <QuizCard name={me.fullName} questions={t.questions} q={q} setQ={setQ} answers={answers} setAnswers={setAnswers} />
        ) : step === 'result' && result && me ? (
          result.passed ? (
            <Done name={me.fullName} expiresAt={result.expiresAt} score={`${result.score}/${result.total}`} onNext={restart} />
          ) : (
            <ResultCard result={result} name={me.fullName} retryHint="ดูคลิปหรืออ่านกฎอีกครั้งได้ แล้วกด “ทำใหม่”" />
          )
        ) : null}
      </main>

      {/* footer actions */}
      {info?.open && t && ['rules', 'video', 'quiz', 'result'].includes(step) && !(step === 'result' && result?.passed) && (
        <footer className="sticky bottom-0 border-t border-slate-200 bg-white/95 px-4 py-3 backdrop-blur sm:px-6">
          <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-2">
            {step === 'rules' ? (
              <>
                <label className="flex cursor-pointer items-center gap-2.5 text-sm font-medium text-slate-700">
                  <input type="checkbox" className="h-5 w-5 accent-green-600" checked={ack || !!view?.rulesAckAt} onChange={(e) => setAck(e.target.checked)} />
                  อ่านและรับทราบกฎระเบียบแล้ว
                </label>
                <Button
                  type="button"
                  loading={busy}
                  disabled={!ack && !view?.rulesAckAt}
                  onClick={async () => {
                    if (!view?.rulesAckAt) await markView({ rulesAck: true });
                    if (t.videoUrl) setStep('video');
                    else startQuiz();
                  }}
                >
                  ถัดไป <ChevronRight className="h-4 w-4" />
                </Button>
              </>
            ) : step === 'video' ? (
              <>
                {t.rules.length ? <Button type="button" variant="ghost" onClick={() => setStep('rules')}><ChevronLeft className="h-4 w-4" /> กฎระเบียบ</Button> : <span />}
                <Button type="button" disabled={!view?.videoEndedAt} onClick={startQuiz}>
                  ถัดไป: ทำแบบทดสอบ <ChevronRight className="h-4 w-4" />
                </Button>
              </>
            ) : step === 'quiz' ? (
              <>
                <Button type="button" variant="outline" disabled={q === 0} onClick={() => setQ(q - 1)}><ChevronLeft className="h-4 w-4" /> ก่อนหน้า</Button>
                {q < t.questions.length - 1 ? (
                  <Button type="button" variant="outline" onClick={() => setQ(q + 1)}>ถัดไป <ChevronRight className="h-4 w-4" /></Button>
                ) : (
                  <Button type="button" variant="success" loading={busy} disabled={answered < t.questions.length} onClick={submit}><Check className="h-4 w-4" /> ส่งคำตอบ</Button>
                )}
              </>
            ) : (
              <>
                <Button type="button" variant="ghost" onClick={() => setStep(t.videoUrl ? 'video' : t.rules.length ? 'rules' : 'quiz')}>
                  {t.videoUrl ? 'ดูคลิปอีกครั้ง' : t.rules.length ? 'อ่านกฎอีกครั้ง' : ''}
                </Button>
                <Button type="button" onClick={startQuiz}><RotateCcw className="h-4 w-4" /> ทำใหม่</Button>
              </>
            )}
          </div>
        </footer>
      )}
    </div>
  );
}

function Closed({ text }: { text: string }) {
  return (
    <div className="rounded-3xl bg-white p-6 text-center shadow-sm ring-1 ring-slate-200">
      <CircleAlert className="mx-auto h-10 w-10 text-amber-500" />
      <div className="mt-3 font-bold text-navy-800">ลิงก์อบรมนี้ใช้ไม่ได้</div>
      <p className="mt-1 text-sm text-slate-600">{text}</p>
      <p className="mt-3 text-xs text-slate-500">ติดต่อพนักงานผู้พาเข้าเพื่อขอลิงก์ใหม่ หรือติดต่อ จป. ที่หน้างาน</p>
    </div>
  );
}

function Done({ name, expiresAt, score, already, onNext }: { name: string; expiresAt: string | null; score?: string; already?: boolean; onNext: () => void }) {
  return (
    <div className="mx-auto max-w-xl space-y-4 text-center">
      <div className="relative overflow-hidden rounded-[2rem] bg-gradient-to-br from-leaf-600 to-emerald-500 p-6 text-white shadow-xl sm:p-8">
        <div className="absolute -right-10 -top-10 h-40 w-40 rounded-full bg-white/10" />
        <Trophy className="relative mx-auto h-14 w-14" />
        <div className="relative mt-3 text-2xl font-extrabold">อบรมผ่าน</div>
        <div className="relative mt-1 text-sm text-white/90">
          {name}
          {score && <> · ได้ {score}</>}
          {expiresAt && <> · ใช้ได้ถึง {fmtDate(expiresAt, 'long')}</>}
        </div>
        {already && <div className="relative mt-2 text-sm text-white/90">คุณผ่านการอบรมชุดนี้แล้ว ไม่ต้องทำซ้ำ</div>}
      </div>
      <p className="text-sm text-slate-600">เรียบร้อยแล้ว — พนักงานผู้พาเข้าจะเห็นผลในระบบทันที ปิดหน้านี้ได้เลย</p>
      <button type="button" onClick={onNext} className="text-sm font-medium text-brand-700 underline underline-offset-4">
        มีคนอื่นต้องอบรมด้วยเครื่องนี้? เริ่มสำหรับคนถัดไป
      </button>
    </div>
  );
}
