'use client';

import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronDown,
  ClipboardList,
  ExternalLink,
  FileText,
  GraduationCap,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Send,
  ShieldCheck,
  type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { fmtBirth } from '@/lib/person-key';
import { useRouter } from 'next/navigation';
import { use, useEffect, useState, type ReactNode } from 'react';
import { StandingBadge, type Standing } from '@/components/people';
import { Alert, Button, cx, LinkButton, Spinner } from '@/components/ui';
import { TrainingPanel } from '@/components/training';
import { isAssessable } from '@/components/safety-state';
import { ZoneCardInfo } from '@/components/zone-card';
import { api, useApi } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { BehaviorLine, BehaviorTag, type BehaviorHit } from '@/components/behavior';
import { fmtDate, fmtVisitDate, RISK_LABEL } from '@/lib/format';
import { fmtIdCard } from '@/lib/idcard';
import type { AssessmentResult, Master, RequestDetail, RiskItem, RiskLevel } from '@/lib/types';
import { withBase } from '@/lib/base-path';

interface Draft {
  items: RiskItem[] | null;
  summary: string | null;
  conditions: string | null;
  result: AssessmentResult;
  measures: { measureId: number }[];
}

interface VisitorCheckRow {
  visitorId: number;
  fullName: string;
  position: string | null;
  idCardNo: string | null;
  birthDate: string | null;
  canOpen: boolean;
  priorVisitChecked: boolean;
  previousVisits: number;
  /** ประวัติพฤติกรรมที่ HR บันทึก */
  behavior?: BehaviorHit;
  lastVisit: { requestId: number; requestNo: string; org: string; purpose: string; date: string } | null;
  training: Standing;
  certificate: Standing;
  trainingRecord: { title: string; expiresAt: string | null } | null;
  certificateRecord: { title: string; expiresAt: string | null } | null;
}

const ORDER: RiskLevel[] = ['LOW', 'MEDIUM', 'HIGH'];
const LEVEL_STYLE: Record<RiskLevel, string> = {
  LOW: 'border-green-300 bg-green-50 text-green-700',
  MEDIUM: 'border-amber-300 bg-amber-50 text-amber-700',
  HIGH: 'border-red-300 bg-red-50 text-red-700',
};
/** Risk buttons: not chosen = white with a coloured label, chosen = solid colour. */
const LEVEL_IDLE: Record<RiskLevel, string> = {
  LOW: 'border-slate-300 bg-white text-green-700 hover:bg-green-50',
  MEDIUM: 'border-slate-300 bg-white text-amber-700 hover:bg-amber-50',
  HIGH: 'border-slate-300 bg-white text-red-700 hover:bg-red-50',
};
const LEVEL_PICKED: Record<RiskLevel, string> = {
  LOW: 'border-green-600 bg-green-600 text-white',
  MEDIUM: 'border-amber-500 bg-amber-500 text-white',
  HIGH: 'border-red-600 bg-red-600 text-white',
};

const RESULTS: { value: Exclude<AssessmentResult, 'RETURN'>; label: string; style: string }[] = [
  { value: 'PASS', label: 'อนุญาตเข้าโซนโรงงาน', style: 'border-green-500 bg-green-50 text-green-800' },
  { value: 'CONDITIONAL', label: 'อนุญาตแบบมีเงื่อนไข', style: 'border-amber-500 bg-amber-50 text-amber-800' },
  { value: 'REJECT', label: 'ไม่อนุญาต (เข้าได้แค่ป้อม 1)', style: 'border-red-500 bg-red-50 text-red-800' },
];

export default function AssessPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const { hasRole, refreshTasks } = useAuth();
  const { data: r, error } = useApi<RequestDetail>(`/requests/${id}`);
  const master = useApi<Master>('/master');
  const draft = useApi<Draft | null>(hasRole('SAFETY') ? `/requests/${id}/assessment-draft` : null);
  const visitors = useApi<VisitorCheckRow[]>(hasRole('SAFETY') ? `/people/by-request/${id}` : null);
  // จป. may allow before everyone has passed the training; ป้อม 2 still stops each person who has not.
  const training = useApi<{ sets: { name: string }[]; visitors: { fullName: string; set: { name: string } | null; pass: unknown }[] }>(`/training/request/${id}`);
  const reloadTraining = training.reload;
  const notTrained = training.data ? (training.data.sets.length ? training.data.visitors.filter((v) => v.set && !v.pass).map((v) => v.fullName) : null) : [];
  const trainBlock = !training.data ? null : notTrained === null ? 'คำขอนี้ไม่ได้เลือกชุดอบรมความปลอดภัย' : notTrained.length ? `ยังอบรม/สอบไม่ผ่าน ${notTrained.length} คน: ${notTrained.join(', ')}` : null;
  useEffect(() => {
    if (!trainBlock) return;
    const t = setInterval(() => void reloadTraining(), 15_000);
    return () => clearInterval(t);
  }, [trainBlock, reloadTraining]);
  const reloadVisitors = visitors.reload;
  /** visitor cards opened in "ตรวจประวัติผู้เข้าพื้นที่" — all closed at first, the summary chips stay visible */
  const [openChecks, setOpenChecks] = useState<number[]>([]);
  const allChecksOpen = !!visitors.data?.length && visitors.data.every((v) => openChecks.includes(v.visitorId));
  // Training saved in another tab ("ค้นหาบุคคล") shows up as soon as จป. comes back to this one.
  useEffect(() => {
    const onVisible = () => document.visibilityState === 'visible' && void reloadVisitors();
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [reloadVisitors]);

  const [items, setItems] = useState<Record<string, { level?: RiskLevel; note: string }>>({});
  const [measureIds, setMeasureIds] = useState<number[]>([]);
  const [summary, setSummary] = useState('');
  const [conditions, setConditions] = useState('');
  const [result, setResult] = useState<AssessmentResult | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);
  const [initialised, setInitialised] = useState(false);

  // Prefill once from a saved draft, otherwise suggest the area criterion from the requested areas.
  useEffect(() => {
    if (initialised || !r || draft.loading) return;
    const d = draft.data;
    if (d) {
      setItems(Object.fromEntries((d.items ?? []).map((i) => [i.key, { level: i.level, note: i.note ?? '' }])));
      setMeasureIds(d.measures.map((m) => m.measureId));
      setSummary(d.summary ?? '');
      setConditions(d.conditions ?? '');
      setResult(d.result === 'RETURN' ? null : d.result);
      setMessage({ kind: 'success', text: 'โหลดฉบับร่างที่บันทึกไว้แล้ว' });
    } else {
      const areaRisk = r.areas.reduce<RiskLevel>(
        (max, a) => (ORDER.indexOf(a.area.defaultRiskLevel) > ORDER.indexOf(max) ? a.area.defaultRiskLevel : max),
        'LOW',
      );
      setItems({ area: { level: areaRisk, note: [...r.areas.map((a) => a.area.name), ...(r.areaOther ? [`อื่นๆ: ${r.areaOther}`] : [])].join(', ') } });
    }
    setInitialised(true);
  }, [initialised, r, draft.loading, draft.data]);

  if (error) return <Alert>{error}</Alert>;
  if (!r || !master.data || !initialised) return <Spinner />;
  if (!hasRole('SAFETY')) return <Alert>หน้านี้สำหรับ จป. เท่านั้น</Alert>;
  if (!isAssessable(r)) {
    return (
      <Alert kind="info">
        คำขอนี้ไม่ได้อยู่ในขั้นประเมินความเสี่ยงแล้ว — <Link href={`/requests/${r.id}`} className="underline">ดูรายละเอียดคำขอ</Link>
      </Alert>
    );
  }

  const criteria = master.data.riskCriteria;
  const filled = criteria.filter((c) => items[c.key]?.level);
  const complete = filled.length === criteria.length;
  const overall = filled.reduce<RiskLevel | null>((max, c) => {
    const lv = items[c.key].level!;
    return !max || ORDER.indexOf(lv) > ORDER.indexOf(max) ? lv : max;
  }, null);

  // 1 ตรวจสอบข้อมูล is done on arrival; each later step completes as its part of the form is filled.
  const stepDone = [true, complete, complete && measureIds.length > 0, !!result];
  const current = stepDone.findIndex((d) => !d);

  const payload = (res: AssessmentResult | null, isDraft = false) => ({
    items: criteria.filter((c) => items[c.key]?.level).map((c) => ({ key: c.key, level: items[c.key].level, note: items[c.key].note })),
    measureIds,
    summary,
    conditions,
    ...(res && { result: res }),
    ...(isDraft && { draft: true }),
  });

  async function send(kind: 'draft' | 'submit' | 'return') {
    setMessage(null);
    if (kind === 'submit') {
      if (!complete) return setMessage({ kind: 'error', text: `กรุณาประเมินให้ครบทั้ง ${criteria.length} หัวข้อ` });
      if (!result) return setMessage({ kind: 'error', text: 'กรุณาเลือกผลการประเมิน' });
      if (result === 'CONDITIONAL' && !conditions.trim()) return setMessage({ kind: 'error', text: 'กรุณาระบุเงื่อนไขในหมายเหตุเพิ่มเติม' });
      if (result === 'REJECT' && !conditions.trim() && !summary.trim()) return setMessage({ kind: 'error', text: 'กรุณาระบุเหตุผลที่ไม่อนุญาต' });
      if (!confirm(`ยืนยันส่งผลการประเมิน: ${RESULTS.find((x) => x.value === result)?.label}?`)) return;
    }
    if (kind === 'return') {
      if (!conditions.trim() && !summary.trim()) return setMessage({ kind: 'error', text: 'กรุณาระบุสิ่งที่ต้องแก้ไขในหมายเหตุเพิ่มเติม' });
      if (!confirm('ส่งคำขอกลับให้ผู้ยื่นแก้ไข? QR ที่ออกไปแล้วจะใช้ไม่ได้ และต้องผ่านผู้จัดการฝ่ายกับ HR ใหม่')) return;
    }
    setBusy(kind);
    try {
      await api(`/requests/${id}/assess`, {
        body: kind === 'draft' ? payload(result, true) : payload(kind === 'return' ? 'RETURN' : result),
      });
      if (kind === 'draft') {
        setMessage({ kind: 'success', text: 'บันทึกฉบับร่างแล้ว' });
      } else {
        refreshTasks();
        router.push(`/requests/${id}`);
      }
    } catch (e) {
      setMessage({ kind: 'error', text: (e as Error).message });
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-4">
      <div className="relative overflow-hidden rounded-[2rem] bg-gradient-to-br from-navy-900 via-navy-800 to-brand-600 text-white shadow-xl shadow-brand-600/20 flex flex-wrap items-center gap-4 p-5 sm:p-6">
        <div className="absolute -right-16 -top-20 h-56 w-56 rounded-full bg-white/10" />
        <div className="absolute -bottom-24 left-1/3 h-48 w-48 rounded-full bg-white/5" />
        <div className="relative flex h-14 w-14 items-center justify-center rounded-2xl bg-white/15 text-white ring-1 ring-white/30">
          <ShieldCheck className="h-8 w-8" />
        </div>
        <div className="relative flex-1">
          <h1 className="text-2xl font-extrabold sm:text-3xl">ประเมินความเสี่ยงก่อนเข้าโซนโรงงาน (ป้อม 2)</h1>
          <p className="mt-1 text-sm text-blue-100">หน่วยงานความปลอดภัยและอาชีวอนามัย (จป.)</p>
        </div>
        <div className="relative hidden rounded-2xl border border-green-200 bg-green-50 px-5 py-3 text-sm font-medium text-green-800 lg:block">
          <span className="mr-1 text-2xl leading-none text-green-600">“</span>
          ประเมินความเสี่ยงอย่างรอบด้าน เพื่อความปลอดภัยของทุกคน”
        </div>
      </div>

      <Stepper done={stepDone} current={current} />

      <div className="grid gap-4 xl:grid-cols-[1fr_340px]">
        <div className="min-w-0 space-y-4">
          <Panel icon={ClipboardList} title="ข้อมูลคำขอ">
            <div className="grid gap-x-8 gap-y-2 text-sm md:grid-cols-2">
              <Row label="เลขที่คำขอ"><span className="rounded-md bg-brand-50 px-2 py-0.5 font-semibold text-brand-700">{r.requestNo}</span></Row>
              <Row label="ประเภทงาน">{r.purpose}</Row>
              <Row label="ชื่อบริษัท">{r.applicantOrg}</Row>
              <Row label="โซนที่เข้า"><ZoneCardInfo factoryAccess={r.factoryAccess} /></Row>
              <Row label="พื้นที่ปฏิบัติงาน">{[...r.areas.map((a) => a.area.name), ...(r.areaOther ? [`อื่นๆ: ${r.areaOther}`] : [])].join(', ')}</Row>
              <Row label="ผู้ประสานงาน">{r.requester.fullName}</Row>
              <Row label="จำนวนคน">{r.visitorCount} คน</Row>
              <Row label="เบอร์โทรศัพท์">{r.applicantPhone || r.requester.phone || '-'}</Row>
              <Row label="เอกสารแนบ">
                {r.attachments.length
                  ? <span className="inline-flex items-center gap-1 rounded-full bg-green-50 px-2 py-0.5 text-green-700"><CheckCircle2 className="h-4 w-4" /> {r.attachments.length} ไฟล์</span>
                  : <span className="text-slate-500">ไม่มี</span>}
              </Row>
              <Row label="วันที่เข้าพื้นที่">{fmtVisitDate(r)} {r.timeFrom} – {r.timeTo} น.</Row>
              <div className="flex items-center md:justify-end">
                <LinkButton href={`/requests/${r.id}`} variant="outline" size="sm">ดูรายละเอียดคำขอ</LinkButton>
              </div>
            </div>
          </Panel>

          <TrainingPanel requestId={r.id} variant="assess" />

          <Panel icon={GraduationCap} title="ตรวจประวัติผู้เข้าพื้นที่ (เคยมา / อบรม / ใบรับรอง)">
            <p className="mb-3 text-sm text-slate-600">
              ถ้าเคยมาแล้วและทำงานประเภทเดิม <b>ไม่ต้องอบรมซ้ำ</b> — ตรวจประวัติด้านล่างแล้วติ๊ก “เคยมาแล้ว” ·
              ถ้ายังไม่เคยอบรม ให้อบรมก่อนแล้วบันทึกอบรม/ใบรับรองที่หน้า “ค้นหาบุคคล” (กด “บันทึกอบรม/ใบรับรอง” ที่คนนั้น)
            </p>
            <div className="mb-3 flex flex-wrap gap-2">
              <a href={withBase('/people')} target="_blank" className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50">
                <Search className="h-4 w-4" /> ค้นหาบุคคลอื่น <ExternalLink className="h-3.5 w-3.5 text-slate-400" />
              </a>
              <button type="button" onClick={() => void reloadVisitors()} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50">
                <RefreshCw className="h-4 w-4" /> รีเฟรชข้อมูล
              </button>
              {!!visitors.data?.length && (
                <button
                  type="button"
                  onClick={() => setOpenChecks(allChecksOpen ? [] : visitors.data!.map((v) => v.visitorId))}
                  className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium text-brand-700 hover:bg-slate-50"
                >
                  <ChevronDown className={cx('h-4 w-4 transition-transform', allChecksOpen && 'rotate-180')} /> {allChecksOpen ? 'ปิดรายละเอียดทั้งหมด' : 'เปิดรายละเอียดทุกคน'}
                </button>
              )}
            </div>
            {!visitors.data ? (
              <Spinner />
            ) : (
              <ul className="space-y-3">
                {visitors.data.map((v) => (
                  <VisitorCheckCard
                    key={v.visitorId}
                    v={v}
                    onChanged={reloadVisitors}
                    open={openChecks.includes(v.visitorId)}
                    onToggle={() => setOpenChecks((o) => (o.includes(v.visitorId) ? o.filter((x) => x !== v.visitorId) : [...o, v.visitorId]))}
                  />
                ))}
              </ul>
            )}
          </Panel>

          <Panel icon={ShieldCheck} title="ประเมินความเสี่ยง">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-slate-50 text-slate-600">
                    <th className="w-14 px-3 py-2 font-medium">ลำดับ</th>
                    <th className="px-3 py-2 text-left font-medium">หัวข้อประเมิน</th>
                    <th className="w-64 px-3 py-2 font-medium">ระดับความเสี่ยง</th>
                    <th className="px-3 py-2 text-left font-medium">หมายเหตุ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {criteria.map((c, i) => {
                    const it = items[c.key] ?? { note: '' };
                    return (
                      <tr key={c.key}>
                        <td className="px-3 py-2 text-center text-slate-500">{i + 1}</td>
                        <td className="px-3 py-2">{c.label}</td>
                        <td className="px-3 py-2">
                          {/* 3 buttons instead of a dropdown (user, 12 ธ.ค. 2569: the grey dropdown looked disabled). Tap the chosen one again to clear. */}
                          <div className="flex gap-1.5" role="radiogroup" aria-label={`ระดับความเสี่ยง: ${c.label}`}>
                            {ORDER.map((lv) => {
                              const on = it.level === lv;
                              return (
                                <button
                                  key={lv}
                                  type="button"
                                  role="radio"
                                  aria-checked={on}
                                  onClick={() => setItems({ ...items, [c.key]: { ...it, level: on ? undefined : lv } })}
                                  className={cx('flex-1 whitespace-nowrap rounded-lg border px-2 py-1.5 text-sm font-semibold transition', on ? LEVEL_PICKED[lv] : LEVEL_IDLE[lv])}
                                >
                                  {RISK_LABEL[lv]}
                                </button>
                              );
                            })}
                          </div>
                        </td>
                        <td className="px-3 py-2">
                          <input className="input" value={it.note} placeholder="ระบุเพิ่มเติม" onChange={(e) => setItems({ ...items, [c.key]: { ...it, note: e.target.value } })} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Panel>

          <Panel icon={CheckCircle2} title="ผลการประเมิน">
            <div className="flex flex-wrap gap-3">
              {RESULTS.map((o) => {
                const locked = false;
                return (
                  <label key={o.value} className={cx('flex items-center gap-2 rounded-lg border-2 px-4 py-2 text-sm font-medium transition', locked ? 'cursor-not-allowed border-slate-200 text-slate-400 opacity-60' : 'cursor-pointer', !locked && (result === o.value ? o.style : 'border-slate-200 text-slate-600 hover:bg-slate-50'))}>
                    <input type="radio" name="result" className="h-4 w-4" disabled={locked} checked={result === o.value} onChange={() => setResult(o.value)} />
                    {o.label}
                  </label>
                );
              })}
            </div>
            {trainBlock && (
              <div className="mt-3 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900 ring-1 ring-amber-200">
                <b>โปรดทราบ</b> — {trainBlock}
                <div className="mt-1 text-xs text-amber-800">จป. อนุญาตก่อนได้ แต่คนที่ยังอบรมไม่ผ่านจะเข้าป้อม 2 ไม่ได้จนกว่าจะผ่าน · บันทึกผลอบรมหน้างานด้วยมือได้ที่เมนู “อบรมความปลอดภัย” · หน้านี้อัปเดตเองทุก 15 วินาที</div>
              </div>
            )}
            <label className="mt-4 block">
              <span className="mb-1 block text-sm font-medium text-slate-700">
                หมายเหตุเพิ่มเติม {result === 'CONDITIONAL' && <span className="text-red-500">* ระบุเงื่อนไข</span>}
                {result === 'REJECT' && <span className="text-red-500">* ระบุเหตุผล</span>}
              </span>
              <textarea className="input min-h-20" value={conditions} onChange={(e) => setConditions(e.target.value)}
                placeholder={result === 'CONDITIONAL' ? 'เช่น ต้องมีพนักงานความปลอดภัยควบคุมตลอดเวลา, ทำงานได้เฉพาะหลังหยุดเครื่อง' : 'เช่น อนุญาตเข้าพื้นที่ได้ โดยต้องปฏิบัติตามมาตรการควบคุมที่กำหนดอย่างเคร่งครัด'} />
            </label>
          </Panel>
        </div>

        <div className="space-y-4">
          <Panel icon={FileText} title="เอกสารประกอบ">
            {!r.attachments.length ? (
              <p className="text-sm text-slate-500">ผู้ยื่นไม่ได้แนบเอกสาร</p>
            ) : (
              <ul className="space-y-2">
                {r.attachments.map((a) => (
                  <li key={a.id} className="flex items-center gap-2 text-sm">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded bg-leaf-600 text-white"><Check className="h-3.5 w-3.5" /></span>
                    <span className="min-w-0 flex-1 truncate" title={a.fileName}>{a.docSubject || a.fileName}</span>
                    <a href={withBase(`/api/requests/${r.id}/attachments/${a.id}`)} target="_blank" className="rounded-md bg-brand-50 px-2 py-1 text-xs font-medium text-brand-700 hover:bg-brand-100">ดูไฟล์</a>
                  </li>
                ))}
              </ul>
            )}
            {r.attachments.some((a) => a.docDate) && <p className="mt-2 text-xs text-slate-400">ลงวันที่ล่าสุด {fmtDate(r.attachments.find((a) => a.docDate)?.docDate)}</p>}
          </Panel>

          <Panel icon={ClipboardList} title="สรุปผลการประเมิน">
            <div className={cx('rounded-xl border-2 p-4 text-center', overall ? LEVEL_STYLE[overall] : 'border-slate-200 bg-slate-50 text-slate-500')}>
              <div className="text-sm font-medium">ระดับความเสี่ยงโดยรวม</div>
              <div className="mt-1 flex items-center justify-center gap-2 text-3xl font-bold">
                {overall ? <><AlertCircle className="h-8 w-8" /> {RISK_LABEL[overall]}</> : <span className="text-base font-medium">ยังไม่ได้ประเมิน</span>}
              </div>
              {!complete && overall && <div className="mt-1 text-xs">ประเมินแล้ว {filled.length}/{criteria.length} หัวข้อ</div>}
            </div>
            <label className="mt-4 block">
              <span className="mb-1 block text-sm font-medium text-slate-700">ข้อสรุป / ความเห็นของ จป.</span>
              <textarea className="input min-h-24" value={summary} onChange={(e) => setSummary(e.target.value)} />
            </label>
            <div className="mt-4">
              <span className="mb-1.5 block text-sm font-medium text-slate-700">มาตรการควบคุมเพิ่มเติม</span>
              <div className="space-y-1.5">
                {master.data.measures.map((m) => (
                  <label key={m.id} className="flex items-start gap-2 text-sm">
                    <input type="checkbox" className="mt-0.5 h-4 w-4 accent-brand-600" checked={measureIds.includes(m.id)}
                      onChange={(e) => setMeasureIds((ids) => (e.target.checked ? [...ids, m.id] : ids.filter((x) => x !== m.id)))} />
                    {m.name}
                  </label>
                ))}
              </div>
            </div>
          </Panel>
        </div>
      </div>

      {message && <Alert kind={message.kind}>{message.text}</Alert>}

      <div className="sticky bottom-0 z-10 -mx-3 flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 bg-white/95 px-3 py-3 backdrop-blur sm:-mx-6 sm:px-6">
        <Button variant="outline" onClick={() => router.push(`/requests/${id}`)}><ArrowLeft className="h-4 w-4" /> ย้อนกลับ</Button>
        {/* the QR is already out: once someone has come through ป้อม 1 the request can't go back */}
        {r.status === 'APPROVED' && !r.gateLogs?.length && <Button variant="ghost" className="text-orange-600" loading={busy === 'return'} disabled={!!busy} onClick={() => send('return')}>
          <RotateCcw className="h-4 w-4" /> ส่งกลับให้ผู้ยื่นแก้ไข
        </Button>}
        <Button variant="outline" loading={busy === 'draft'} disabled={!!busy} onClick={() => send('draft')}><Save className="h-4 w-4" /> บันทึกฉบับร่าง</Button>
        <Button variant="success" className="px-6" loading={busy === 'submit'} disabled={!!busy} onClick={() => send('submit')}><Send className="h-4 w-4" /> ส่งผลการประเมิน</Button>
      </div>
    </div>
  );
}

function recordText(r: { title: string; expiresAt: string | null } | null) {
  return r ? `${r.title} · ${r.expiresAt ? `หมดอายุ ${fmtDate(r.expiresAt)}` : 'ไม่มีวันหมดอายุ'}` : null;
}

/** One visitor: what the system knows (earlier visits, training, certificate) and จป.'s “เคยมาแล้ว” tick. */
function VisitorCheckCard({ v, onChanged, open, onToggle }: { v: VisitorCheckRow; onChanged: () => void | Promise<unknown>; open: boolean; onToggle: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function toggle(checked: boolean) {
    setBusy(true);
    setError(null);
    try {
      await api(`/people/visitors/${v.visitorId}/prior-visit`, { method: 'PUT', body: { checked } });
      await onChanged();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const trained = v.training === 'VALID' || v.training === 'EXPIRING';
  return (
    <li className={cx('rounded-2xl border', v.priorVisitChecked ? 'border-blue-200 bg-blue-50/40' : 'border-slate-200')}>
      {/* Header = one tap to open/close; the chips keep the standing visible while closed. */}
      <button type="button" aria-expanded={open} onClick={onToggle} className="flex w-full flex-wrap items-center justify-between gap-2 rounded-2xl p-3 text-left hover:bg-slate-50/70 sm:px-4">
        <span className="flex min-w-0 items-center gap-2">
          <ChevronDown className={cx('h-4 w-4 shrink-0 text-slate-400 transition-transform', open && 'rotate-180')} />
          <span className="font-semibold text-navy-800">{v.fullName}{v.position && <span className="font-normal text-slate-500"> · {v.position}</span>}</span>
        </span>
        <span className="flex flex-wrap items-center gap-1.5 text-xs">
          <span className={cx('rounded-full px-2 py-0.5 ring-1 ring-inset', v.previousVisits > 0 ? 'bg-blue-50 text-blue-800 ring-blue-200' : 'bg-slate-50 text-slate-600 ring-slate-200')}>
            {v.previousVisits > 0 ? `เคยมา ${v.previousVisits} ครั้ง` : 'ไม่เคยมา'}
          </span>
          <span className="inline-flex items-center gap-1 text-slate-500">อบรม <StandingBadge value={v.training} /></span>
          <span className="inline-flex items-center gap-1 text-slate-500">ใบรับรอง <StandingBadge value={v.certificate} /></span>
          <BehaviorTag count={v.behavior?.count ?? 0} />
          {v.priorVisitChecked && <span className="inline-flex items-center gap-1 rounded-full bg-blue-600 px-2 py-0.5 font-semibold text-white"><Check className="h-3 w-3" /> ไม่ต้องอบรมซ้ำ</span>}
        </span>
      </button>
      {open && (
      <div className="px-3 pb-3 sm:px-4 sm:pb-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="text-xs text-slate-500">{v.birthDate && <>เกิด {fmtBirth(v.birthDate)} · </>}<span className="font-mono">{fmtIdCard(v.idCardNo) || 'ยังไม่มีเลขบัตร (รปภ. กรอกที่ป้อม 1)'}</span></div>
        </div>
        {v.canOpen && (
          <a href={withBase(`/people/${v.visitorId}`)} target="_blank" className="inline-flex items-center gap-1 rounded-lg bg-brand-50 px-3 py-1.5 text-sm font-medium text-brand-700 hover:bg-brand-100">
            ดูประวัติ / บันทึกอบรม-ใบรับรอง <ExternalLink className="h-3.5 w-3.5" />
          </a>
        )}
      </div>

      <div className="mt-2 text-sm">
        <BehaviorLine hit={v.behavior} />
        {v.previousVisits > 0 && v.lastVisit ? (
          <span className="text-slate-700">
            <b>เคยมาแล้ว {v.previousVisits} ครั้ง</b> · ล่าสุด {fmtDate(v.lastVisit.date)} ({v.lastVisit.requestNo}) · งานครั้งนั้น: {v.lastVisit.purpose}
          </span>
        ) : (
          <span className="text-slate-500">ไม่พบประวัติการมาก่อนในระบบ</span>
        )}
      </div>

      <div className="mt-2 grid gap-2 sm:grid-cols-2">
        <div className="rounded-xl bg-slate-50 p-2.5 text-sm">
          <div className="flex items-center gap-2"><span className="text-slate-600">อบรม</span><StandingBadge value={v.training} /></div>
          <div className="mt-1 text-xs text-slate-500">{recordText(v.trainingRecord) ?? 'ยังไม่มีบันทึกการอบรม'}</div>
        </div>
        <div className="rounded-xl bg-slate-50 p-2.5 text-sm">
          <div className="flex items-center gap-2"><span className="text-slate-600">ใบรับรอง</span><StandingBadge value={v.certificate} /></div>
          <div className="mt-1 text-xs text-slate-500">{recordText(v.certificateRecord) ?? 'ยังไม่มีบันทึกใบรับรอง'}</div>
        </div>
      </div>

      <label className={cx('mt-3 flex cursor-pointer items-start gap-2 rounded-xl border px-3 py-2 text-sm', v.priorVisitChecked ? 'border-blue-300 bg-white' : 'border-slate-200')}>
        <input type="checkbox" className="mt-0.5 h-4 w-4 accent-brand-600" checked={v.priorVisitChecked} disabled={busy} onChange={(e) => void toggle(e.target.checked)} />
        <span>
          <b>เคยมาแล้ว ทำงานประเภทเดิม — ไม่ต้องอบรมซ้ำ</b>
          {!v.priorVisitChecked && v.previousVisits === 0 && !trained && <span className="block text-xs text-amber-700">คนนี้ยังไม่มีประวัติและยังไม่มีบันทึกอบรม — ถ้ายังไม่เคยอบรม ให้อบรมแล้วบันทึกก่อน</span>}
        </span>
      </label>
      {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
      </div>
      )}
    </li>
  );
}

const STEPS = ['ตรวจสอบข้อมูล', 'ประเมินความเสี่ยง', 'กำหนดมาตรการ', 'สรุปผล'];

function Stepper({ done, current }: { done: boolean[]; current: number }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-5 py-4 shadow-sm">
      <ol className="flex items-center">
        {STEPS.map((label, i) => {
          const isDone = done[i] && i !== current;
          const isCurrent = i === current;
          return (
            <li key={label} className={cx('flex items-center', i < STEPS.length - 1 && 'flex-1')}>
              <div className="flex items-center gap-2">
                <span className={cx('flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-bold',
                  isDone ? 'bg-leaf-600 text-white' : isCurrent ? 'bg-brand-600 text-white ring-4 ring-brand-100' : 'bg-slate-200 text-slate-500')}>
                  {isDone ? <Check className="h-5 w-5" /> : i + 1}
                </span>
                <span className={cx('hidden whitespace-nowrap text-sm font-medium sm:inline', isCurrent ? 'text-brand-700' : isDone ? 'text-slate-700' : 'text-slate-400')}>{label}</span>
              </div>
              {i < STEPS.length - 1 && <div className={cx('mx-3 h-0.5 flex-1', isDone ? 'bg-leaf-500' : 'bg-slate-200')} />}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function Panel({ icon: Icon, title, children }: { icon: LucideIcon; title: string; children: ReactNode }) {
  return (
    <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
      <header className="flex items-center gap-2 border-b border-blue-100 bg-blue-50/60 px-4 py-2.5 font-semibold text-navy-800">
        <span className="flex h-6 w-6 items-center justify-center rounded-md bg-brand-600 text-white"><Icon className="h-4 w-4" /></span>
        {title}
      </header>
      <div className="p-4">{children}</div>
    </section>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[110px_12px_1fr] items-start py-0.5">
      <span className="font-medium text-slate-600">{label}</span>
      <span className="text-slate-400">:</span>
      <span className="text-slate-800">{children}</span>
    </div>
  );
}

