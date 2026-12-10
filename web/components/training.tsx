'use client';

import {
  BookOpenCheck,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Clock,
  Copy,
  GraduationCap,
  Hand,
  Link2,
  Loader2,
  PlayCircle,
  RotateCcw,
  Share2,
  ShieldCheck,
  Trophy,
  UserRound,
  X,
  XCircle,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, useApi } from '@/lib/api';
import { fmtDate, fmtDateTime } from '@/lib/format';
import { normalizeIdCard, validIdCard } from '@/lib/idcard';
import { Alert, Button, Card, cx, Modal, Spinner } from './ui';

export const LETTERS = ['ก', 'ข', 'ค', 'ง', 'จ', 'ฉ'];

// ---------- types ----------

export interface TrainingSetOption {
  id: number;
  name: string;
  description: string | null;
  hasRules: boolean;
  hasVideo: boolean;
  questionCount: number;
  passScore: number;
  validDays: number;
}

/** URL of a quiz picture (question or choice) stored by the API. */
export const trainingImage = (file: string) => `/api/training/images/${encodeURIComponent(file)}`;

export interface TakeData {
  id: number;
  name: string;
  rulesTitle: string | null;
  rules: string[];
  videoUrl: string | null;
  validDays: number;
  passScore: number;
  questions: { id: number; seq: number; text: string; choices: string[]; image?: string | null; choiceImages?: string[] }[];
}

interface PassInfo {
  method: 'QUIZ' | 'MANUAL';
  score: number | null;
  total: number | null;
  finishedAt: string;
  expiresAt: string | null;
}

export interface PersonStatus {
  idCardNo: string;
  pass: PassInfo | null;
  last: { score: number | null; total: number | null; passed: boolean; finishedAt: string } | null;
  attempts: number;
}

export interface View {
  id: number;
  rulesAckAt: string | null;
  videoEndedAt: string | null;
}

export interface AttemptResult {
  score: number;
  total: number;
  passScore: number;
  passed: boolean;
  expiresAt: string | null;
  wrong: number[];
}

export interface Trainee {
  fullName: string;
  idCardNo: string;
}

/** White button on the dark gradient banners. */
const WHITE_BTN = 'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-white px-4 py-2.5 text-sm font-semibold shadow-sm transition hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-60 sm:py-2';

const validDaysLabel = (d: number) => (d % 365 === 0 ? `${d / 365} ปี` : `${d} วัน`);
const fmtDuration = (s: number | null) => (s == null ? '' : s < 60 ? `${s} วินาที` : `${Math.floor(s / 60)} นาที ${s % 60} วินาที`);

// ---------- video ----------

export function youtubeId(url: string) {
  return url.match(/(?:youtu\.be\/|[?&]v=|\/embed\/|\/shorts\/|\/live\/)([\w-]{11})/)?.[1] ?? null;
}

interface YTPlayer {
  destroy(): void;
}
interface YTNamespace {
  Player: new (el: HTMLElement, opts: Record<string, unknown>) => YTPlayer;
  PlayerState: { ENDED: number };
}
type YTWindow = Window & { YT?: YTNamespace; onYouTubeIframeAPIReady?: () => void };

let ytLoading: Promise<YTNamespace> | null = null;
function loadYouTube(): Promise<YTNamespace> {
  const w = window as YTWindow;
  if (w.YT?.Player) return Promise.resolve(w.YT);
  if (!ytLoading) {
    ytLoading = new Promise((resolve, reject) => {
      const prev = w.onYouTubeIframeAPIReady;
      w.onYouTubeIframeAPIReady = () => {
        prev?.();
        resolve(w.YT!);
      };
      const s = document.createElement('script');
      s.src = 'https://www.youtube.com/iframe_api';
      s.onerror = () => {
        ytLoading = null;
        reject(new Error('load'));
      };
      document.head.appendChild(s);
    });
  }
  return ytLoading;
}

/** Plays the clip and calls onEnded when it has played to the end (YouTube or a plain video file). */
export function TrainingVideo({ url, onEnded }: { url: string; onEnded: () => void }) {
  const host = useRef<HTMLDivElement>(null);
  const ended = useRef(onEnded);
  ended.current = onEnded;
  const yt = youtubeId(url);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const box = host.current;
    if (!yt || !box) return;
    let player: YTPlayer | null = null;
    let cancelled = false;
    const el = document.createElement('div');
    box.appendChild(el);
    loadYouTube()
      .then((YT) => {
        if (cancelled) return;
        player = new YT.Player(el, {
          videoId: yt,
          width: '100%',
          height: '100%',
          playerVars: { rel: 0, playsinline: 1, modestbranding: 1 },
          events: {
            onStateChange: (e: { data: number }) => e.data === YT.PlayerState.ENDED && ended.current(),
            onError: () => setFailed(true),
          },
        });
      })
      .catch(() => setFailed(true));
    return () => {
      cancelled = true;
      try {
        player?.destroy();
      } catch {}
      box.innerHTML = '';
    };
  }, [yt]);

  if (failed) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 bg-slate-900 p-6 text-center text-sm text-slate-200">
        <CircleAlert className="h-8 w-8 text-amber-400" />
        เปิดคลิปไม่ได้ (ไม่มีอินเทอร์เน็ต หรือคลิปถูกปิด)
        <span className="text-xs text-slate-400">ติดต่อ จป. เพื่ออบรมหน้างานและบันทึกผลแทน</span>
      </div>
    );
  }
  if (!yt) return <video src={url} controls playsInline className="h-full w-full bg-black" onEnded={() => ended.current()} />;
  return <div ref={host} className="h-full w-full [&>div]:h-full [&_iframe]:h-full [&_iframe]:w-full" />;
}

// ---------- status chip ----------

export function TrainingChip({ status, loading }: { status?: PersonStatus | null; loading?: boolean }) {
  const base = 'inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset';
  if (loading) return <span className={cx(base, 'bg-slate-50 text-slate-500 ring-slate-200')}><Loader2 className="h-3 w-3 animate-spin" /> ตรวจสอบ…</span>;
  if (!status) return <span className={cx(base, 'bg-slate-50 text-slate-500 ring-slate-200')}>กรอกเลขบัตรก่อน</span>;
  if (status.pass) {
    return (
      <span className={cx(base, 'bg-green-50 text-green-800 ring-green-200')}>
        <CheckCircle2 className="h-3.5 w-3.5" />
        {status.pass.method === 'MANUAL' ? 'ผ่าน (จป. บันทึก)' : `ผ่าน ${status.pass.score}/${status.pass.total}`}
        {status.pass.expiresAt && <span className="font-normal text-green-700">· ถึง {fmtDate(status.pass.expiresAt)}</span>}
      </span>
    );
  }
  if (status.last) {
    return <span className={cx(base, 'bg-red-50 text-red-700 ring-red-200')}><XCircle className="h-3.5 w-3.5" /> ไม่ผ่าน {status.last.score}/{status.last.total} — ทำใหม่ได้</span>;
  }
  return <span className={cx(base, 'bg-amber-50 text-amber-800 ring-amber-200')}><Clock className="h-3.5 w-3.5" /> ยังไม่ได้อบรม</span>;
}

/** Training standing of a list of people (by ID number) for one set; ID numbers that are not valid yet are skipped. */
export function useTrainingStatus(setId: number | null, people: Trainee[]) {
  const ids = useMemo(() => [...new Set(people.map((p) => normalizeIdCard(p.idCardNo)).filter((x) => validIdCard(x)))].sort(), [people]);
  const key = ids.join(',');
  const [map, setMap] = useState<Record<string, PersonStatus>>({});
  const [loading, setLoading] = useState(false);
  const load = useCallback(async () => {
    if (!setId || !key) return setMap({});
    setLoading(true);
    try {
      const rows = await api<PersonStatus[]>('/training/status', { body: { setId, idCardNos: key.split(',') } });
      setMap(Object.fromEntries(rows.map((r) => [r.idCardNo, r])));
    } catch {
      /* the section shows "checking" until the next try */
    } finally {
      setLoading(false);
    }
  }, [setId, key]);
  useEffect(() => {
    const t = setTimeout(load, 350);
    return () => clearTimeout(t);
  }, [load]);
  const of = (p: Trainee) => (validIdCard(p.idCardNo) ? (map[normalizeIdCard(p.idCardNo)] ?? null) : null);
  return { of, loading, reload: load };
}

// ---------- the form section (door 1) ----------

export function TrainingFormSection({ set, people, requestId, onAllPassed, onPrepareLink }: {
  set: TrainingSetOption;
  people: Trainee[];
  requestId?: number;
  onAllPassed: (ok: boolean) => void;
  /** Saves the form and returns the request id (null = the page is moving to the saved request). */
  onPrepareLink?: () => Promise<number | null>;
}) {
  const named = people.filter((p) => p.fullName.trim());
  const { of, loading, reload } = useTrainingStatus(set.id, named);
  const [open, setOpen] = useState(false);
  const [linkFor, setLinkFor] = useState<number | null>(null);
  const [linkBusy, setLinkBusy] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);
  // Visitors train on their own phones: keep checking while a link is out and someone has not passed yet.
  const [linkOut, setLinkOut] = useState(false);
  const missingId = named.filter((p) => !validIdCard(p.idCardNo));
  const passed = named.filter((p) => of(p)?.pass).length;
  const allPassed = named.length > 0 && passed === named.length;
  useEffect(() => onAllPassed(allPassed), [allPassed, onAllPassed]);
  const pct = named.length ? Math.round((passed / named.length) * 100) : 0;
  const canStart = named.length > 0 && missingId.length === 0 && !allPassed;

  useEffect(() => {
    if (!linkOut || allPassed) return;
    const t = setInterval(() => void reload(), 10_000);
    return () => clearInterval(t);
  }, [linkOut, allPassed, reload]);

  const openLink = useCallback(async () => {
    if (!onPrepareLink) return;
    setLinkBusy(true);
    setLinkError(null);
    try {
      const id = await onPrepareLink();
      if (id) {
        setLinkFor(id);
        setLinkOut(true);
      }
    } catch (e) {
      setLinkError((e as Error).message);
    } finally {
      setLinkBusy(false);
    }
  }, [onPrepareLink]);

  // A new request was just saved for the link: its edit page opens with ?link=1 → show the dialog straight away.
  const autoOpened = useRef(false);
  useEffect(() => {
    if (autoOpened.current || !requestId || !onPrepareLink || !canStart) return;
    if (new URLSearchParams(window.location.search).get('link') !== '1') return;
    autoOpened.current = true;
    window.history.replaceState(null, '', window.location.pathname);
    setLinkFor(requestId);
    setLinkOut(true);
  }, [requestId, onPrepareLink, canStart]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-4 rounded-2xl bg-gradient-to-br from-navy-800 to-brand-600 p-4 text-white shadow-sm sm:p-5">
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white/15 ring-1 ring-white/25"><GraduationCap className="h-6 w-6" /></span>
        <div className="min-w-0 flex-1">
          <div className="text-xs text-blue-100">ชุดอบรม</div>
          <div className="font-bold">{set.name}</div>
          <div className="mt-1 flex flex-wrap gap-1.5 text-[11px]">
            {set.hasRules && <span className="rounded-full bg-white/15 px-2 py-0.5">อ่านกฎระเบียบ</span>}
            {set.hasVideo && <span className="rounded-full bg-white/15 px-2 py-0.5">ดูคลิปให้จบ</span>}
            <span className="rounded-full bg-white/15 px-2 py-0.5">แบบทดสอบ {set.questionCount} ข้อ · ผ่าน {set.passScore} ข้อ</span>
            <span className="rounded-full bg-white/15 px-2 py-0.5">ผลใช้ได้ {validDaysLabel(set.validDays)}</span>
          </div>
        </div>
        <div className="flex w-full flex-col gap-2 sm:w-auto">
          <button type="button" className={cx(WHITE_BTN, 'text-brand-700')} disabled={!canStart} onClick={() => setOpen(true)}>
            <PlayCircle className="h-4 w-4" /> {allPassed ? 'อบรมครบแล้ว' : passed ? 'อบรมต่อบนเครื่องนี้' : 'เริ่มโหมดอบรม'}
          </button>
          {onPrepareLink && !allPassed && (
            <button type="button" className="inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-white/15 px-4 py-2.5 text-sm font-semibold text-white ring-1 ring-white/40 transition hover:bg-white/25 disabled:cursor-not-allowed disabled:opacity-60 sm:py-2" disabled={!canStart || linkBusy} onClick={() => void openLink()}>
              {linkBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Link2 className="h-4 w-4" />} ส่งลิงก์ให้ผู้เข้าพื้นที่ทำเอง
            </button>
          )}
        </div>
      </div>
      {linkError && <Alert>{linkError}</Alert>}

      <div>
        <div className="mb-1.5 flex items-center justify-between text-sm">
          <span className="font-medium text-slate-700">ผ่านแล้ว {passed}/{named.length} คน</span>
          {loading && <span className="flex items-center gap-1 text-xs text-slate-500"><Loader2 className="h-3 w-3 animate-spin" /> กำลังตรวจสอบ</span>}
        </div>
        <div className="h-2.5 overflow-hidden rounded-full bg-slate-100">
          <div className={cx('h-full rounded-full transition-all duration-500', allPassed ? 'bg-leaf-500' : 'bg-brand-500')} style={{ width: `${pct}%` }} />
        </div>
      </div>

      {!named.length ? (
        <p className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-3 text-sm text-slate-600">กรอกรายชื่อผู้เข้าพื้นที่ (ส่วนที่ 1) ก่อน แล้วจึงเริ่มอบรม</p>
      ) : (
        <ul className="grid gap-2 sm:grid-cols-2">
          {named.map((p, i) => (
            <li key={i} className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-3 py-2.5">
              <span className={cx('flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-semibold', of(p)?.pass ? 'bg-green-100 text-green-700' : 'bg-slate-100 text-slate-600')}>
                {of(p)?.pass ? <Check className="h-4 w-4" /> : i + 1}
              </span>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium text-slate-800">{p.fullName}</div>
                <div className="mt-0.5"><TrainingChip status={of(p)} loading={loading && validIdCard(p.idCardNo) && !of(p)} /></div>
              </div>
            </li>
          ))}
        </ul>
      )}

      {missingId.length > 0 && <Alert kind="warning">กรอกเลขบัตรประชาชนให้ถูกต้องก่อนเริ่มอบรม: {missingId.map((p) => p.fullName).join(', ')} — ผลอบรมผูกกับเลขบัตร จึงใช้ได้กับทุกคำขอจนหมดอายุ</Alert>}
      {allPassed ? (
        <Alert kind="success">ผู้เข้าพื้นที่ทุกคนผ่านการอบรมแล้ว — ส่งคำขอได้</Alert>
      ) : (
        <div className="space-y-1 text-xs text-slate-500">
          <p><b className="text-slate-600">ทำบนเครื่องนี้</b> (มีผู้เข้าพื้นที่อยู่ด้วย): อ่านกฎ → ดูคลิปพร้อมกันครั้งเดียว → แต่ละคนแตะชื่อตัวเองทำแบบทดสอบ</p>
          {onPrepareLink && <p><b className="text-slate-600">หรือส่งลิงก์</b> ให้ผู้เข้าพื้นที่ทำเองบนมือถือ — แต่ละคนกรอกเลขบัตรของตัวเอง ผลจะขึ้นในรายชื่อด้านบนเอง</p>}
          <p>คนที่เคยผ่านชุดนี้และยังไม่หมดอายุไม่ต้องทำซ้ำ · ส่งคำขอได้เมื่อทุกคนผ่าน</p>
        </div>
      )}

      {linkFor && (
        <TrainingLinkDialog
          requestId={linkFor}
          setName={set.name}
          passed={passed}
          total={named.length}
          onClose={() => {
            setLinkFor(null);
            void reload();
          }}
        />
      )}

      {open && (
        <TrainingRunner
          setId={set.id}
          people={named}
          requestId={requestId}
          onClose={() => {
            setOpen(false);
            void reload();
          }}
        />
      )}
    </div>
  );
}

// ---------- the self-service link (door 2) — share dialog in the form ----------

interface LinkInfo {
  token: string | null;
  createdAt: string | null;
  expiresOn: string;
  open: boolean;
  closedReason: string | null;
  baseUrl: string | null;
  lanUrl?: string | null;
}

/** Copy that also works on plain http (LAN address), where navigator.clipboard is not available. */
async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  }
}

export function TrainingLinkDialog({ requestId, setName, passed, total, onClose }: { requestId: number; setName: string; passed: number; total: number; onClose: () => void }) {
  const [info, setInfo] = useState<LinkInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Which copy button was pressed last ('link' = the address only, 'message' = text + address), for its "copied" tick.
  const [copied, setCopied] = useState<'link' | 'message' | null>(null);

  const make = useCallback(
    async (renew = false) => {
      setBusy(true);
      setError(null);
      try {
        setInfo(await api<LinkInfo>(`/training/request/${requestId}/link`, { body: { renew } }));
      } catch (e) {
        setError((e as Error).message);
      } finally {
        setBusy(false);
      }
    },
    [requestId],
  );
  useEffect(() => void make(false), [make]);

  // On localhost nobody else can open the link, so use this PC's office-network address instead (when known).
  const here = typeof window !== 'undefined' && /^(localhost|127.)/.test(window.location.hostname) ? (info?.lanUrl ?? null) : null;
  const url = info?.token ? `${info.baseUrl ?? here ?? window.location.origin}/t/${info.token}` : '';
  const message = `อบรมความปลอดภัยก่อนเข้าพื้นที่ บริษัท น้ำตาลสุรินทร์ จำกัด (${setName})\nเปิดลิงก์แล้วกรอกเลขบัตรประชาชนของคุณ ดูคลิปและทำแบบทดสอบให้ผ่าน:\n${url}`;
  const lan = /^http:\/\/(localhost|127\.|192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(url);

  const copy = async (what: 'link' | 'message') => {
    if (await copyText(what === 'link' ? url : message)) {
      setCopied(what);
      setTimeout(() => setCopied(null), 2000);
    }
  };
  const share = async () => {
    try {
      await navigator.share({ title: 'ลิงก์อบรมความปลอดภัย', text: message });
    } catch {
      /* closed the share sheet */
    }
  };

  return (
    <Modal open title="ส่งลิงก์ให้ผู้เข้าพื้นที่ทำเอง" onClose={onClose}>
      {error && <div className="mb-3"><Alert>{error}</Alert></div>}
      {!info ? (
        !error && <Spinner label="กำลังสร้างลิงก์…" />
      ) : !info.open || !info.token ? (
        <Alert kind="warning">{info.closedReason ?? 'สร้างลิงก์ไม่ได้'}</Alert>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-start">
            <div className="shrink-0 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-200">
              <QRCodeSVG value={url} size={164} level="M" />
            </div>
            <div className="min-w-0 flex-1 space-y-2 text-sm text-slate-600">
              <p>ส่งลิงก์นี้ให้ผู้เข้าพื้นที่ทุกคน (ทาง LINE หรือให้สแกน QR) — <b className="text-slate-800">ใช้ลิงก์เดียวกันได้ทั้งคณะ</b> แต่ละคนกรอกเลขบัตรประชาชนของตัวเอง แล้วดูคลิปและทำแบบทดสอบบนมือถือ</p>
              <p className="flex items-center gap-1.5 text-xs"><Clock className="h-3.5 w-3.5" /> ใช้ได้จนกว่าจะส่งคำขอ หรือถึงวันที่ {fmtDate(info.expiresOn, 'long')}</p>
              {total > 0 && passed >= total ? (
                <div className="flex items-center gap-2 rounded-xl bg-green-50 px-3 py-2 text-xs font-medium text-green-800 ring-1 ring-green-200">
                  <CheckCircle2 className="h-4 w-4 shrink-0" /> อบรมผ่านครบทุกคนแล้ว — ปิดหน้าต่างนี้แล้วกด “ส่งคำขอ” ได้เลย
                </div>
              ) : (
                <div className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 text-xs ring-1 ring-slate-200">
                  <span>ผ่านแล้ว <b className="text-slate-800">{passed}/{total}</b> คน</span>
                  <span className="flex items-center gap-1 text-slate-500"><Loader2 className="h-3 w-3 animate-spin" /> อัปเดตเองทุก 10 วินาที</span>
                </div>
              )}
            </div>
          </div>
          <div className="flex gap-2">
            <input readOnly className="input min-w-0 flex-1 text-xs" value={url} onFocus={(e) => e.target.select()} aria-label="ลิงก์อบรม" />
            <Button type="button" variant={copied === 'link' ? 'success' : 'outline'} className="shrink-0" onClick={() => void copy('link')}>
              {copied === 'link' ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />} {copied === 'link' ? 'Copied' : 'Copy'}
            </Button>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" onClick={() => void copy('message')}>{copied === 'message' ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />} {copied === 'message' ? 'คัดลอกแล้ว' : 'คัดลอกข้อความ + ลิงก์'}</Button>
            {typeof navigator !== 'undefined' && 'share' in navigator && (
              <Button type="button" variant="outline" onClick={() => void share()}><Share2 className="h-4 w-4" /> แชร์ (LINE ฯลฯ)</Button>
            )}
            <Button type="button" variant="ghost" loading={busy} onClick={() => confirm('สร้างลิงก์ใหม่? ลิงก์เดิมที่ส่งไปแล้วจะใช้ไม่ได้ทันที') && void make(true)}>
              <RotateCcw className="h-4 w-4" /> ยกเลิกลิงก์เดิม / สร้างใหม่
            </Button>
          </div>
          {lan && (
            <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800 ring-1 ring-amber-200">
              ตอนนี้ลิงก์เปิดได้เฉพาะในเครือข่ายของบริษัท (Wi-Fi โรงงาน) — เมื่อฝ่าย IT เปิดเว็บสู่อินเทอร์เน็ตแล้ว ผู้เข้าพื้นที่จะเปิดจากที่ไหนก็ได้
            </p>
          )}
        </div>
      )}
    </Modal>
  );
}

// ---------- pieces shared by the training mode (door 1) and the self-service link page (door 2) ----------

type Question = TakeData['questions'][number];

export function RulesCard({ rulesTitle, rules, hint }: { rulesTitle: string | null; rules: string[]; hint: string }) {
  return (
      <div className="rounded-3xl bg-white p-4 shadow-sm ring-1 ring-slate-200 sm:p-6">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-700"><BookOpenCheck className="h-5 w-5" /></span>
          <div>
            <h3 className="font-bold text-navy-800">{rulesTitle || 'กฎระเบียบความปลอดภัย'}</h3>
            <p className="text-xs text-slate-500">{rules.length} ข้อ — {hint}</p>
          </div>
        </div>
        <ol className="mt-4 space-y-2">
          {rules.map((r, i) => (
            <li key={i} className="flex gap-3 rounded-xl bg-slate-50 px-3 py-2.5 text-sm leading-relaxed text-slate-700">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-600 text-[11px] font-bold text-white">{i + 1}</span>
              <span>{r}</span>
            </li>
          ))}
        </ol>
      </div>
  );
}

export function QuizCard({ name, questions, q, setQ, answers, setAnswers }: {
  name: string;
  questions: Question[];
  q: number;
  setQ: React.Dispatch<React.SetStateAction<number>>;
  answers: (number | null)[];
  setAnswers: React.Dispatch<React.SetStateAction<(number | null)[]>>;
}) {
  const answered = answers.filter((a) => a !== null).length;
  return (
      <div className="mx-auto max-w-2xl space-y-2.5 sm:space-y-4">
        <div className="flex items-center gap-3 rounded-2xl bg-white px-3 py-2 shadow-sm ring-1 ring-slate-200 sm:px-4 sm:py-3">
          <span className="hidden h-10 w-10 shrink-0 sm:flex items-center justify-center rounded-full bg-brand-50 text-brand-700"><UserRound className="h-5 w-5" /></span>
          <div className="min-w-0 flex-1">
            <div className="hidden text-xs text-slate-500 sm:block">ผู้ทำแบบทดสอบ</div>
            <div className="truncate font-bold text-navy-800">{name}</div>
          </div>
          <div className="text-right text-xs text-slate-500">ตอบแล้ว<div className="font-bold text-brand-700 sm:text-lg">{answered}/{questions.length}</div></div>
        </div>

        <div className="flex flex-wrap justify-center gap-1 sm:gap-1.5">
          {questions.map((_, i) => (
            <button
              key={i}
              type="button"
              onClick={() => setQ(i)}
              aria-label={`ข้อ ${i + 1}`}
              className={cx('h-7 w-7 rounded-full text-xs font-semibold transition sm:h-8 sm:w-8', i === q ? 'bg-brand-600 text-white ring-2 ring-brand-100 sm:ring-4' : answers[i] !== null ? 'bg-brand-100 text-brand-700' : 'bg-white text-slate-500 ring-1 ring-slate-200')}
            >
              {i + 1}
            </button>
          ))}
        </div>

        <div className="rounded-3xl bg-white p-4 shadow-sm ring-1 ring-slate-200 sm:p-6">
          <div className="text-xs font-semibold text-brand-600">ข้อ {q + 1} จาก {questions.length}</div>
          <h3 className="mt-1 text-base font-bold leading-snug text-navy-800 sm:text-lg">{questions[q].text}</h3>
          <div className={cx(questions[q].image && 'md:mt-4 md:grid md:grid-cols-2 md:items-center md:gap-5')}>
          {questions[q].image && (
            <div className="mt-3 flex justify-center rounded-2xl bg-slate-50 p-2 ring-1 ring-slate-200 sm:mt-4 md:mt-0">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={trainingImage(questions[q].image!)} alt="รูปประกอบคำถาม" className="max-h-[15vh] w-auto max-w-full rounded-lg object-contain md:max-h-[40vh]" />
            </div>
          )}
          {(() => {
            const pics = questions[q].choiceImages ?? [];
            const withPics = pics.some(Boolean);
            const pick = (ci: number) => {
              setAnswers((a) => a.map((x, j) => (j === q ? ci : x)));
              if (q < questions.length - 1) setTimeout(() => setQ((n) => Math.min(n + 1, questions.length - 1)), 220);
            };
            return (
              <div className={cx('mt-3 grid sm:mt-4', questions[q].image && 'md:mt-0', withPics ? cx('grid-cols-2 gap-2 sm:gap-3', questions[q].choices.length <= 4 ? 'md:grid-cols-4' : 'md:grid-cols-3') : 'gap-2 sm:gap-2.5')}>
                {questions[q].choices.map((c, ci) => {
                  const sel = answers[q] === ci;
                  const badge = <span className={cx('flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-bold', sel ? 'bg-brand-600 text-white' : 'bg-slate-100 text-slate-600')}>{LETTERS[ci]}</span>;
                  if (withPics) {
                    return (
                      <button key={ci} type="button" onClick={() => pick(ci)}
                        className={cx('group flex flex-col overflow-hidden rounded-2xl border-2 text-left transition', sel ? 'border-brand-500 bg-brand-50 shadow-md ring-2 ring-brand-200' : 'border-slate-200 bg-white hover:border-brand-200 hover:shadow-sm')}>
                        <span className="flex h-[12vh] max-h-40 min-h-20 items-center justify-center bg-slate-50 p-1.5 sm:h-[18vh] sm:p-2">
                          {pics[ci] ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={trainingImage(pics[ci])} alt={c} className="max-h-full max-w-full rounded-md object-contain" />
                          ) : <span className="text-xs text-slate-400">ไม่มีรูป</span>}
                        </span>
                        <span className={cx('flex items-center gap-2 border-t px-2.5 py-2 text-[15px] sm:px-3 sm:py-2.5', sel ? 'border-brand-200 text-navy-800' : 'border-slate-100 text-slate-700')}>
                          {badge}
                          <span className="min-w-0 flex-1 font-medium">{c}</span>
                          {sel && <CheckCircle2 className="h-5 w-5 shrink-0 text-brand-600" />}
                        </span>
                      </button>
                    );
                  }
                  return (
                    <button key={ci} type="button" onClick={() => pick(ci)}
                      className={cx('flex items-center gap-3 rounded-2xl border-2 px-3 py-2.5 text-left text-[15px] transition sm:px-4 sm:py-3', sel ? 'border-brand-500 bg-brand-50 text-navy-800' : 'border-slate-200 bg-white text-slate-700 hover:border-brand-200 hover:bg-slate-50')}>
                      {badge}
                      <span className="flex-1">{c}</span>
                      {sel && <CheckCircle2 className="h-5 w-5 text-brand-600" />}
                    </button>
                  );
                })}
              </div>
            );
          })()}
          </div>
        </div>
      </div>
  );
}

export function ResultCard({ result, name, retryHint = 'ทบทวนกับพนักงานผู้พาเข้าหรือ จป. แล้วทำใหม่ได้' }: { result: AttemptResult; name: string; retryHint?: string }) {
  return (
      <div className="mx-auto max-w-xl space-y-4 text-center">
        <div className={cx('relative overflow-hidden rounded-[2rem] p-6 text-white shadow-xl sm:p-8', result.passed ? 'bg-gradient-to-br from-leaf-600 to-emerald-500' : 'bg-gradient-to-br from-rose-600 to-red-500')}>
          <div className="absolute -right-10 -top-10 h-40 w-40 rounded-full bg-white/10" />
          <div className="relative mx-auto flex h-32 w-32 flex-col items-center justify-center rounded-full bg-white/15 ring-4 ring-white/30">
            <span className="text-4xl font-black">{result.score}</span>
            <span className="text-sm text-white/80">จาก {result.total}</span>
          </div>
          <div className="relative mt-4 text-2xl font-extrabold">{result.passed ? 'ผ่านการอบรม' : 'ยังไม่ผ่าน'}</div>
          <div className="relative mt-1 text-sm text-white/90">
            {name} · เกณฑ์ผ่าน {result.passScore} ข้อ
            {result.passed && result.expiresAt && <> · ใช้ได้ถึง {fmtDate(result.expiresAt, 'long')}</>}
          </div>
        </div>
        {!result.passed && (
          <div className="rounded-2xl bg-white p-4 text-left text-sm text-slate-700 shadow-sm ring-1 ring-slate-200">
            <b>ข้อที่ตอบผิด:</b> {result.wrong.join(', ')}
            <p className="mt-1 text-xs text-slate-500">{retryHint}</p>
          </div>
        )}
      </div>
  );
}

// ---------- the training mode (full screen) ----------

type Step = 'rules' | 'video' | 'people' | 'quiz' | 'result';

export function TrainingRunner({ setId, people, requestId, onClose }: { setId: number; people: Trainee[]; requestId?: number; onClose: () => void }) {
  const take = useApi<TakeData>(`/training/sets/${setId}/take`);
  const { of, reload } = useTrainingStatus(setId, people);
  const [view, setView] = useState<View | null>(null);
  const [step, setStep] = useState<Step | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ack, setAck] = useState(false);
  const [who, setWho] = useState<number | null>(null);
  const [answers, setAnswers] = useState<(number | null)[]>([]);
  const [q, setQ] = useState(0);
  const [startedAt, setStartedAt] = useState(0);
  const [result, setResult] = useState<AttemptResult | null>(null);
  const [busy, setBusy] = useState(false);
  const started = useRef(false);

  // One sitting = one view record (rules read / clip finished once for the whole party).
  useEffect(() => {
    if (!take.data || started.current) return;
    started.current = true;
    const t = take.data;
    api<View>('/training/views', { body: { setId, ...(requestId && { requestId }) } })
      .then((v) => {
        setView(v);
        setStep(t.rules.length ? 'rules' : t.videoUrl ? 'video' : 'people');
      })
      .catch((e: Error) => setError(e.message));
  }, [take.data, setId, requestId]);

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  const t = take.data;
  const markView = async (patch: { rulesAck?: boolean; videoEnded?: boolean }) => {
    if (!view) return;
    try {
      setView(await api<View>(`/training/views/${view.id}`, { method: 'PUT', body: patch }));
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const startQuiz = (i: number) => {
    setWho(i);
    setAnswers(Array(t?.questions.length ?? 0).fill(null));
    setQ(0);
    setResult(null);
    setError(null);
    setStartedAt(Date.now());
    setStep('quiz');
  };

  const submit = async () => {
    if (!t || !view || who === null) return;
    setBusy(true);
    setError(null);
    try {
      const p = people[who];
      const r = await api<AttemptResult>('/training/attempts', {
        body: {
          setId,
          viewId: view.id,
          idCardNo: normalizeIdCard(p.idCardNo),
          fullName: p.fullName.trim(),
          answers,
          durationSec: Math.round((Date.now() - startedAt) / 1000),
          ...(requestId && { requestId }),
        },
      });
      setResult(r);
      setStep('result');
      void reload();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const steps: { key: Step[]; label: string; done: boolean }[] = t
    ? [
        ...(t.rules.length ? [{ key: ['rules'] as Step[], label: 'อ่านกฎระเบียบ', done: !!view?.rulesAckAt }] : []),
        ...(t.videoUrl ? [{ key: ['video'] as Step[], label: 'ดูคลิปให้จบ', done: !!view?.videoEndedAt }] : []),
        { key: ['people', 'quiz', 'result'], label: 'ทำแบบทดสอบรายคน', done: people.every((p) => of(p)?.pass) },
      ]
    : [];
  const answered = answers.filter((a) => a !== null).length;
  const allPassed = people.length > 0 && people.every((p) => of(p)?.pass);

  return (
    <div className="fixed inset-0 z-[60] flex items-stretch justify-center bg-slate-950/70 backdrop-blur-sm sm:items-center sm:p-4">
      <div className="flex h-full w-full max-w-4xl flex-col overflow-hidden bg-slate-50 shadow-2xl sm:h-[94vh] sm:rounded-[2rem]">
        {/* header */}
        <header className="relative shrink-0 overflow-hidden bg-gradient-to-br from-navy-900 via-navy-800 to-brand-600 px-4 pb-4 pt-4 text-white sm:px-6">
          <div className="absolute -right-10 -top-16 h-44 w-44 rounded-full bg-white/10" />
          <div className="relative flex items-start gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white/15 ring-1 ring-white/25"><ShieldCheck className="h-6 w-6" /></span>
            <div className="min-w-0 flex-1">
              <div className="text-xs text-blue-100">อบรมความปลอดภัยก่อนเข้าพื้นที่</div>
              <div className="truncate text-lg font-bold">{t?.name ?? '…'}</div>
            </div>
            <button type="button" onClick={onClose} className="rounded-full p-2 text-white/80 hover:bg-white/15" aria-label="ปิดโหมดอบรม"><X className="h-5 w-5" /></button>
          </div>
          {steps.length > 0 && (
            <ol className="relative mt-4 flex gap-2">
              {steps.map((s, i) => {
                const on = step && s.key.includes(step);
                return (
                  <li key={s.label} className={cx('flex min-w-0 flex-1 items-center gap-2 rounded-xl px-2.5 py-2 text-xs font-medium ring-1', s.done ? 'bg-leaf-500/25 ring-green-300/40' : on ? 'bg-white/20 ring-white/40' : 'bg-white/5 ring-white/10 text-blue-100')}>
                    <span className={cx('flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold', s.done ? 'bg-leaf-500 text-white' : on ? 'bg-white text-brand-700' : 'bg-white/15')}>
                      {s.done ? <Check className="h-3.5 w-3.5" /> : i + 1}
                    </span>
                    <span className="truncate">{s.label}</span>
                  </li>
                );
              })}
            </ol>
          )}
        </header>

        {/* body */}
        <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
          {error && <div className="mb-4"><Alert>{error}</Alert></div>}
          {!t || !step ? (
            take.error ? <Alert>{take.error}</Alert> : <Spinner />
          ) : step === 'rules' ? (
            <RulesCard rulesTitle={t.rulesTitle} rules={t.rules} hint="อ่านให้ผู้เข้าพื้นที่ฟัง หรือให้อ่านพร้อมกัน" />
          ) : step === 'video' ? (
            <div className="space-y-4">
              <div className="aspect-video w-full overflow-hidden rounded-3xl bg-black shadow-lg ring-1 ring-slate-900/10">
                <TrainingVideo url={t.videoUrl!} onEnded={() => void markView({ videoEnded: true })} />
              </div>
              <div className={cx('flex items-center gap-3 rounded-2xl px-4 py-3 text-sm', view?.videoEndedAt ? 'bg-green-50 text-green-800 ring-1 ring-green-200' : 'bg-white text-slate-600 ring-1 ring-slate-200')}>
                {view?.videoEndedAt ? <CheckCircle2 className="h-5 w-5 shrink-0" /> : <PlayCircle className="h-5 w-5 shrink-0 text-brand-600" />}
                {view?.videoEndedAt ? `ดูคลิปจบแล้ว (${fmtDateTime(view.videoEndedAt)}) — ไปทำแบบทดสอบได้` : 'ดูคลิปพร้อมกันทั้งคณะให้จบ ปุ่ม “ถัดไป” จะเปิดเมื่อคลิปเล่นจบ'}
              </div>
            </div>
          ) : step === 'people' ? (
            <div className="space-y-4">
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-700"><Hand className="h-5 w-5" /></span>
                <div>
                  <h3 className="font-bold text-navy-800">แตะชื่อตัวเองเพื่อเริ่มทำแบบทดสอบ</h3>
                  <p className="text-xs text-slate-500">ทำทีละคน {t.questions.length} ข้อ · ตอบถูก {t.passScore} ข้อขึ้นไปจึงผ่าน · ไม่ผ่านทำใหม่ได้</p>
                </div>
              </div>
              <ul className="grid gap-3 sm:grid-cols-2">
                {people.map((p, i) => {
                  const s = of(p);
                  return (
                    <li key={i}>
                      <button
                        type="button"
                        disabled={!!s?.pass}
                        onClick={() => startQuiz(i)}
                        className={cx(
                          'group flex w-full items-center gap-3 rounded-2xl p-4 text-left shadow-sm ring-1 transition',
                          s?.pass ? 'cursor-default bg-green-50 ring-green-200' : 'bg-white ring-slate-200 hover:-translate-y-0.5 hover:shadow-md hover:ring-brand-300',
                        )}
                      >
                        <span className={cx('flex h-12 w-12 shrink-0 items-center justify-center rounded-full', s?.pass ? 'bg-leaf-500 text-white' : 'bg-brand-50 text-brand-700')}>
                          {s?.pass ? <Check className="h-6 w-6" /> : <UserRound className="h-6 w-6" />}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-semibold text-slate-800">{p.fullName}</span>
                          <span className="mt-1 block"><TrainingChip status={s} /></span>
                        </span>
                        {!s?.pass && <ChevronRight className="h-5 w-5 text-slate-300 transition group-hover:text-brand-600" />}
                      </button>
                    </li>
                  );
                })}
              </ul>
              {allPassed && (
                <div className="flex flex-wrap items-center gap-3 rounded-3xl bg-gradient-to-r from-leaf-600 to-green-500 p-5 text-white shadow-lg">
                  <Trophy className="h-9 w-9 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="text-lg font-bold">ผ่านการอบรมครบทุกคนแล้ว</div>
                    <div className="text-sm text-green-50">ส่งเครื่องคืนพนักงานผู้พาเข้า เพื่อกด “ส่งคำขอ”</div>
                  </div>
                  <button type="button" className={cx(WHITE_BTN, 'text-green-700')} onClick={onClose}>กลับไปที่แบบคำขอ</button>
                </div>
              )}
            </div>
          ) : step === 'quiz' && who !== null ? (
            <QuizCard name={people[who].fullName} questions={t.questions} q={q} setQ={setQ} answers={answers} setAnswers={setAnswers} />
          ) : step === 'result' && result && who !== null ? (
            <ResultCard result={result} name={people[who].fullName} />
          ) : null}
        </div>

        {/* footer */}
        {t && step && (
          <footer className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-white px-4 py-3 sm:px-6">
            {step === 'rules' ? (
              <>
                <label className="flex cursor-pointer items-center gap-2.5 text-sm font-medium text-slate-700">
                  <input type="checkbox" className="h-5 w-5 accent-green-600" checked={ack || !!view?.rulesAckAt} onChange={(e) => setAck(e.target.checked)} />
                  ทุกคนในคณะได้อ่านและรับทราบกฎระเบียบแล้ว
                </label>
                <Button
                  type="button"
                  disabled={!ack && !view?.rulesAckAt}
                  onClick={async () => {
                    if (!view?.rulesAckAt) await markView({ rulesAck: true });
                    setStep(t.videoUrl ? 'video' : 'people');
                  }}
                >
                  ถัดไป <ChevronRight className="h-4 w-4" />
                </Button>
              </>
            ) : step === 'video' ? (
              <>
                <span className="text-xs text-slate-500">ดูพร้อมกันทั้งคณะ 1 ครั้ง</span>
                <Button type="button" disabled={!view?.videoEndedAt} onClick={() => setStep('people')}>
                  ถัดไป: ทำแบบทดสอบ <ChevronRight className="h-4 w-4" />
                </Button>
              </>
            ) : step === 'people' ? (
              <>
                <span className="text-xs text-slate-500">ผ่านแล้ว {people.filter((p) => of(p)?.pass).length}/{people.length} คน</span>
                <Button type="button" variant="outline" onClick={onClose}>ปิดโหมดอบรม</Button>
              </>
            ) : step === 'quiz' ? (
              <>
                <Button type="button" variant="ghost" onClick={() => setStep('people')}>ยกเลิก</Button>
                <div className="flex gap-2">
                  <Button type="button" variant="outline" disabled={q === 0} onClick={() => setQ(q - 1)}><ChevronLeft className="h-4 w-4" /> ก่อนหน้า</Button>
                  {q < t.questions.length - 1 ? (
                    <Button type="button" variant="outline" onClick={() => setQ(q + 1)}>ถัดไป <ChevronRight className="h-4 w-4" /></Button>
                  ) : (
                    <Button type="button" variant="success" loading={busy} disabled={answered < t.questions.length} onClick={submit}><Check className="h-4 w-4" /> ส่งคำตอบ</Button>
                  )}
                </div>
              </>
            ) : (
              <>
                {result && !result.passed ? (
                  <Button type="button" variant="outline" onClick={() => startQuiz(who!)}><RotateCcw className="h-4 w-4" /> ทำใหม่</Button>
                ) : (
                  <span />
                )}
                <Button type="button" onClick={() => setStep('people')}>กลับไปที่รายชื่อ <ChevronRight className="h-4 w-4" /></Button>
              </>
            )}
          </footer>
        )}
      </div>
    </div>
  );
}

// ---------- results for one request (assessment page, request page, gate) ----------

interface RequestTraining {
  set: { id: number; name: string; isActive: boolean } | null;
  views: { id: number; by: string; viaLink?: boolean; createdAt: string; rulesAckAt: string | null; videoEndedAt: string | null }[];
  canSeeAnswers: boolean;
  visitors: {
    visitorId: number;
    fullName: string;
    pass: (PassInfo & { note: string | null; by: string; thisRequest: boolean; requestNo: string | null }) | null;
    attempts: {
      id: number;
      method: 'QUIZ' | 'MANUAL';
      score: number | null;
      total: number | null;
      passed: boolean;
      finishedAt: string;
      durationSec: number | null;
      note: string | null;
      by: string;
      wrong?: { seq: number; text: string; choices: string[]; chosen: number; correct: number }[];
    }[];
  }[];
}

function PassLine({ pass }: { pass: NonNullable<RequestTraining['visitors'][number]['pass']> }) {
  if (pass.method === 'MANUAL') {
    return <>จป. ({pass.by}) บันทึกผลอบรมหน้างาน {fmtDate(pass.finishedAt)}{pass.note && ` — ${pass.note}`}</>;
  }
  if (!pass.thisRequest) return <>ผ่านจากการอบรมครั้งก่อน {fmtDate(pass.finishedAt)}{pass.requestNo && ` (คำขอ ${pass.requestNo})`} · ไม่ต้องสอบซ้ำ</>;
  return <>สอบผ่าน {pass.score}/{pass.total} เมื่อ {fmtDateTime(pass.finishedAt)}</>;
}

export function TrainingPanel({ requestId, variant }: { requestId: number; variant: 'assess' | 'detail' }) {
  const { data, error } = useApi<RequestTraining>(`/training/request/${requestId}`);
  if (error) return <Alert>{error}</Alert>;
  if (!data) return null;
  if (!data.set) {
    return variant === 'assess' ? (
      <Alert kind="warning">
        <b>คำขอนี้ไม่ได้เลือกชุดอบรมความปลอดภัย</b> — ถ้างานนี้ต้องอบรม ให้ “ส่งกลับแก้ไข” เพื่อให้ผู้ขอเลือกชุดอบรมในส่วนที่ 3
      </Alert>
    ) : null;
  }
  const passed = data.visitors.filter((v) => v.pass).length;
  const view = [...data.views].reverse().find((v) => v.videoEndedAt || v.rulesAckAt);

  return (
    <Card
      title="ผลอบรมความปลอดภัย"
      icon={<GraduationCap className="text-brand-700" />}
      actions={<span className={cx('rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset', passed === data.visitors.length ? 'bg-green-50 text-green-800 ring-green-200' : 'bg-amber-50 text-amber-800 ring-amber-200')}>ผ่าน {passed}/{data.visitors.length} คน</span>}
    >
      <div className="mb-4 flex flex-wrap items-center gap-2 text-xs">
        <span className="rounded-full bg-brand-50 px-3 py-1 font-semibold text-brand-700 ring-1 ring-brand-100">{data.set.name}</span>
        {!data.set.isActive && <span className="rounded-full bg-slate-100 px-3 py-1 text-slate-600">ชุดนี้ถูกปิดใช้แล้ว</span>}
        {view && (
          <>
            {view.rulesAckAt && <span className="flex items-center gap-1 rounded-full bg-green-50 px-3 py-1 text-green-800 ring-1 ring-green-200"><Check className="h-3 w-3" /> อ่านกฎ {fmtDateTime(view.rulesAckAt)}</span>}
            {view.videoEndedAt && <span className="flex items-center gap-1 rounded-full bg-green-50 px-3 py-1 text-green-800 ring-1 ring-green-200"><Check className="h-3 w-3" /> ดูคลิปจบ {fmtDateTime(view.videoEndedAt)}</span>}
            {!view.viaLink && <span className="rounded-full bg-slate-100 px-3 py-1 text-slate-600">บนเครื่องของ {view.by}</span>}
          </>
        )}
      </div>
      <ul className="space-y-2.5">
        {data.visitors.map((v) => (
          <li key={v.visitorId} className="rounded-2xl border border-slate-200 p-3 sm:p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-navy-800">{v.fullName}</span>
              {v.pass ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-green-50 px-2.5 py-0.5 text-xs font-semibold text-green-800 ring-1 ring-inset ring-green-200">
                  <CheckCircle2 className="h-3.5 w-3.5" /> {v.pass.method === 'MANUAL' ? 'ผ่าน (จป. บันทึก)' : `ผ่าน ${v.pass.score}/${v.pass.total}`}
                  {v.pass.expiresAt && <span className="font-normal">· ถึง {fmtDate(v.pass.expiresAt)}</span>}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2.5 py-0.5 text-xs font-semibold text-red-700 ring-1 ring-inset ring-red-200"><XCircle className="h-3.5 w-3.5" /> ยังไม่ผ่าน</span>
              )}
            </div>
            {v.pass && <p className="mt-1 text-sm text-slate-600"><PassLine pass={v.pass} /></p>}
            {variant === 'assess' && v.attempts.filter((a) => a.method === 'QUIZ').length > 0 && (
              <div className="mt-2 text-sm text-slate-600">
                ทำแบบทดสอบ <b>{v.attempts.filter((a) => a.method === 'QUIZ').length}</b> ครั้ง:{' '}
                {v.attempts.filter((a) => a.method === 'QUIZ').map((a, i) => (
                  <span key={a.id} className={cx('mr-1.5 inline-block rounded-md px-1.5 py-0.5 text-xs', a.passed ? 'bg-green-50 text-green-800' : 'bg-red-50 text-red-700')}>
                    ครั้งที่ {i + 1}: {a.score}/{a.total}{a.durationSec != null && ` · ${fmtDuration(a.durationSec)}`}
                  </span>
                ))}
                {data.canSeeAnswers && v.attempts.some((a) => a.wrong?.length) && (
                  <details className="mt-2">
                    <summary className="cursor-pointer text-sm font-medium text-brand-700">ดูข้อที่ตอบผิด</summary>
                    <div className="mt-2 space-y-3">
                      {v.attempts.filter((a) => a.wrong?.length).map((a) => (
                        <div key={a.id}>
                          <div className="text-xs font-semibold text-slate-500">ครั้งที่ {v.attempts.filter((x) => x.method === 'QUIZ').indexOf(a) + 1} ({a.score}/{a.total})</div>
                          <ul className="mt-1 space-y-1.5">
                            {a.wrong!.map((w) => (
                              <li key={w.seq} className="rounded-xl bg-slate-50 px-3 py-2 text-xs">
                                <div className="font-medium text-slate-700">{w.seq}. {w.text}</div>
                                <div className="mt-0.5 text-red-700">ตอบ: {LETTERS[w.chosen]}. {w.choices[w.chosen]}</div>
                                <div className="text-green-700">ที่ถูก: {LETTERS[w.correct]}. {w.choices[w.correct]}</div>
                              </li>
                            ))}
                          </ul>
                        </div>
                      ))}
                    </div>
                  </details>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
      {variant === 'assess' && <p className="mt-3 text-xs text-slate-500">ข้อมูลประกอบการประเมิน — จป. ยังเลือกผลประเมินเองเหมือนเดิม</p>}
    </Card>
  );
}

/** Gate: one line per visitor (or the whole party) with their training standing. */
export function TrainingGateInfo({ requestId, visitorId }: { requestId: number; visitorId?: number | null }) {
  const { data } = useApi<RequestTraining>(`/training/request/${requestId}`);
  if (!data?.set) return null;
  const rows = visitorId ? data.visitors.filter((v) => v.visitorId === visitorId) : data.visitors;
  if (!rows.length) return null;
  const ok = rows.every((v) => v.pass);
  return (
    <div className={cx('mt-3 flex items-start gap-3 rounded-2xl px-4 py-3 text-sm ring-1', ok ? 'bg-green-50 text-green-900 ring-green-200' : 'bg-amber-50 text-amber-900 ring-amber-200')}>
      {ok ? <GraduationCap className="mt-0.5 h-5 w-5 shrink-0 text-green-700" /> : <CircleAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />}
      <div className="min-w-0">
        <b>{ok ? 'อบรมความปลอดภัยแล้ว' : 'อบรมความปลอดภัยยังไม่ครบ'}</b> · {data.set.name}
        {rows.length === 1 ? (
          rows[0].pass?.expiresAt && <div className="text-xs">ใช้ได้ถึง {fmtDate(rows[0].pass.expiresAt, 'long')}</div>
        ) : (
          <div className="text-xs">ผ่าน {rows.filter((v) => v.pass).length}/{rows.length} คน{!ok && `: ยังไม่ผ่าน ${rows.filter((v) => !v.pass).map((v) => v.fullName).join(', ')}`}</div>
        )}
      </div>
    </div>
  );
}
