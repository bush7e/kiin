'use client';

import { DONT_FORGET_ID, askConfirm } from '@/components/confirm';
import {
  BookOpenCheck,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Clock,
  Copy,
  GraduationCap,
  Hand,
  Link2,
  Loader2,
  Maximize,
  Pause,
  Play,
  PlayCircle,
  RotateCcw,
  Share2,
  ShieldCheck,
  Trophy,
  UserRound,
  Volume2,
  VolumeX,
  X,
  XCircle,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, useApi } from '@/lib/api';
import { fmtDate, fmtDateTime } from '@/lib/format';
import { normalizeIdCard, validIdCard } from '@/lib/idcard';

/** Training key of a person: "P:<name>|<birth date>", "N:<name>" (types without a birth date) or an ID number (older requests). */
const keyOf = (k: string) => (/^[PN]:/.test(k) ? k : normalizeIdCard(k));
const keyOk = (k: string) => (k.startsWith('P:') ? /\|\d{4}-\d{2}-\d{2}$/.test(k) : k.startsWith('N:') ? k.length > 2 : validIdCard(k));
import { Alert, Button, Card, cx, Modal, Spinner, HeroDecor } from './ui';
import { BASE_PATH, withBase } from '@/lib/base-path';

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
  validUntilVisitEnd?: boolean;
}

/** URL of a quiz picture (question or choice) stored by the API. */
export const trainingImage = (file: string) => withBase(`/api/training/images/${encodeURIComponent(file)}`);

export interface TakeData {
  id: number;
  name: string;
  rulesTitle: string | null;
  rules: string[];
  videoUrl: string | null;
  validDays: number;
  validUntilVisitEnd?: boolean;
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

/** How long a pass lasts: VISITOR = until the last day of the visit, else 1 ปี / 1 เดือน / N วัน (user, 14 ธ.ค. 2569). */
export const validityLabel = (s: { validDays: number; validUntilVisitEnd?: boolean }) =>
  s.validUntilVisitEnd ? 'ถึงวันสุดท้ายที่ขอเข้า' : s.validDays % 365 === 0 ? `${s.validDays / 365} ปี` : s.validDays === 30 ? '1 เดือน' : `${s.validDays} วัน`;
const fmtDuration = (s: number | null) => (s == null ? '' : s < 60 ? `${s} วินาที` : `${Math.floor(s / 60)} นาที ${s % 60} วินาที`);

// ---------- video ----------

export function youtubeId(url: string) {
  return url.match(/(?:youtu\.be\/|[?&]v=|\/embed\/|\/shorts\/|\/live\/)([\w-]{11})/)?.[1] ?? null;
}

interface YTPlayer {
  destroy(): void;
  getCurrentTime(): number;
  getDuration(): number;
  playVideo(): void;
  pauseVideo(): void;
  seekTo(sec: number, allowSeekAhead: boolean): void;
  setPlaybackRate(rate: number): void;
  mute(): void;
  unMute(): void;
}
interface YTNamespace {
  Player: new (el: HTMLElement, opts: Record<string, unknown>) => YTPlayer;
  PlayerState: { ENDED: number; PLAYING: number; PAUSED: number };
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

/** What the guard needs from a player — the same for YouTube and a plain video file. */
interface ClipEngine {
  time(): number;
  duration(): number;
  play(): void;
  pause(): void;
  seek(sec: number): void;
  mute(on: boolean): void;
}

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
/** Seconds the position may run ahead of the clock before it counts as a skip. */
const SKIP_SLACK = 2;

/**
 * Plays the clip and calls onEnded once it has really been watched to the end (YouTube or a plain video file).
 * No skipping ahead and normal speed only (user, 16 ธ.ค. 2569): the player's own controls are off, ours only go back,
 * and any jump past the watched part returns to it. `free` = จป.'s preview, with the normal controls.
 */
export function TrainingVideo({ url, onEnded, free = false }: { url: string; onEnded: () => void; free?: boolean }) {
  const wrap = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const file = useRef<HTMLVideoElement>(null);
  const engine = useRef<ClipEngine | null>(null);
  const ended = useRef(onEnded);
  ended.current = onEnded;
  /** furthest second watched, when it was last checked, and whether the clip was playing then */
  const guard = useRef({ max: 0, at: 0, playing: false });
  const yt = youtubeId(url);
  const [failed, setFailed] = useState(false);
  const [started, setStarted] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [finished, setFinished] = useState(false);
  const [muted, setMuted] = useState(false);
  const [pos, setPos] = useState({ now: 0, max: 0, total: 0 });

  /** Moves the watched mark along with the clock; a jump past it goes back. Returns false when it was a jump. */
  const check = useCallback(() => {
    const e = engine.current;
    if (!e) return true;
    const g = guard.current;
    const at = performance.now();
    const passed = g.playing ? (at - g.at) / 1000 : 0;
    g.at = at;
    const now = e.time() || 0;
    const ok = now <= g.max + passed + SKIP_SLACK;
    if (ok) g.max = Math.max(g.max, now);
    else e.seek(g.max);
    setPos({ now: ok ? now : g.max, max: g.max, total: e.duration() || 0 });
    return ok;
  }, []);

  const onState = useCallback(
    (state: 'playing' | 'paused' | 'ended') => {
      if (free) {
        if (state === 'ended') ended.current();
        return;
      }
      const ok = check();
      guard.current.playing = state === 'playing';
      setPlaying(state === 'playing');
      if (state === 'playing') {
        setStarted(true);
        setFinished(false);
      }
      if (state !== 'ended') return;
      const total = engine.current?.duration() ?? 0;
      if (ok && total > 0 && guard.current.max >= total - SKIP_SLACK) {
        setFinished(true);
        ended.current();
      }
      // Skipped to the end: check() has already gone back to the watched part, which also starts it playing again.
      else if (ok) engine.current?.seek(guard.current.max);
    },
    [check, free],
  );

  useEffect(() => {
    if (free) return;
    const id = setInterval(check, 250);
    return () => clearInterval(id);
  }, [check, free]);

  useEffect(() => {
    guard.current = { max: 0, at: performance.now(), playing: false };
    setStarted(false);
    setPlaying(false);
    setFinished(false);
    setMuted(false);
    setFailed(false);
    setPos({ now: 0, max: 0, total: 0 });
    const box = host.current;
    if (!yt) {
      const v = file.current;
      if (v) {
        engine.current = {
          time: () => v.currentTime,
          duration: () => (Number.isFinite(v.duration) ? v.duration : 0),
          play: () => void v.play().catch(() => undefined),
          pause: () => v.pause(),
          seek: (s) => void (v.currentTime = s),
          mute: (on) => void (v.muted = on),
        };
      }
      return () => {
        engine.current = null;
      };
    }
    if (!box) return;
    let player: YTPlayer | null = null;
    let cancelled = false;
    const el = document.createElement('div');
    box.appendChild(el);
    loadYouTube()
      .then((YT) => {
        if (cancelled) return;
        const p = new YT.Player(el, {
          videoId: yt,
          width: '100%',
          height: '100%',
          playerVars: { rel: 0, playsinline: 1, modestbranding: 1, ...(!free && { controls: 0, disablekb: 1, fs: 0, iv_load_policy: 3 }) },
          events: {
            onReady: () => {
              if (cancelled) return;
              engine.current = {
                time: () => p.getCurrentTime(),
                duration: () => p.getDuration(),
                play: () => p.playVideo(),
                pause: () => p.pauseVideo(),
                seek: (s) => p.seekTo(s, true),
                mute: (on) => (on ? p.mute() : p.unMute()),
              };
            },
            onStateChange: (e: { data: number }) => {
              if (cancelled) return;
              if (e.data === YT.PlayerState.ENDED) onState('ended');
              else if (e.data === YT.PlayerState.PLAYING) onState('playing');
              else if (e.data === YT.PlayerState.PAUSED) onState('paused');
            },
            onPlaybackRateChange: (e: { data: number }) => !free && e.data !== 1 && p.setPlaybackRate(1),
            onError: () => setFailed(true),
          },
        });
        player = p;
      })
      .catch(() => setFailed(true));
    return () => {
      cancelled = true;
      engine.current = null;
      try {
        player?.destroy();
      } catch {}
      box.innerHTML = '';
    };
  }, [yt, url, free, onState]);

  if (failed) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 bg-slate-900 p-6 text-center text-sm text-slate-200">
        <CircleAlert className="h-8 w-8 text-amber-400" />
        เปิดคลิปไม่ได้ (ไม่มีอินเทอร์เน็ต หรือคลิปถูกปิด)
        <span className="text-xs text-slate-400">ติดต่อ จป. เพื่ออบรมหน้างานและบันทึกผลแทน</span>
      </div>
    );
  }

  const toggle = () => (playing ? engine.current?.pause() : engine.current?.play());
  const goTo = (s: number) => {
    const to = Math.max(0, Math.min(s, guard.current.max));
    engine.current?.seek(to);
    setPos((p) => ({ ...p, now: to }));
  };
  const fullScreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void wrap.current?.requestFullscreen?.().catch(() => undefined);
  };
  const pct = (s: number) => `${pos.total ? Math.min(100, (s / pos.total) * 100) : 0}%`;
  const ctl = 'flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white hover:bg-white/20';

  return (
    <div ref={wrap} className="relative h-full w-full bg-black">
      {yt ? (
        <div ref={host} className="h-full w-full [&>div]:h-full [&_iframe]:h-full [&_iframe]:w-full" />
      ) : (
        <video
          ref={file}
          src={url}
          controls={free}
          playsInline
          disablePictureInPicture={!free}
          className="h-full w-full bg-black"
          onPlay={() => onState('playing')}
          onPause={(e) => !e.currentTarget.ended && onState('paused')}
          onEnded={() => onState('ended')}
          onRateChange={(e) => {
            if (!free && e.currentTarget.playbackRate !== 1) e.currentTarget.playbackRate = 1;
          }}
          onError={() => setFailed(true)}
        />
      )}
      {/* YouTube's first tap must land on the player itself (iPhones refuse to start it from outside); after that this layer takes every tap. */}
      {!free && (started || !yt) && (
        <>
          <button type="button" onClick={toggle} aria-label={playing ? 'หยุดชั่วคราว' : 'เล่นคลิป'} className={cx('absolute inset-0 flex items-center justify-center transition', finished ? 'bg-slate-900/90' : playing ? 'bg-transparent' : 'bg-black/40')}>
            {finished ? (
              <span className="flex flex-col items-center gap-2 text-sm font-semibold text-white"><CheckCircle2 className="h-12 w-12 text-green-400" /> ดูคลิปจบแล้ว</span>
            ) : (
              !playing && <PlayCircle className="h-16 w-16 text-white drop-shadow-lg" />
            )}
          </button>
          <div className="absolute inset-x-0 bottom-0 flex items-center gap-1 bg-gradient-to-t from-black/85 to-transparent px-2 pb-1 pt-6 text-xs text-white sm:gap-2 sm:px-3">
            <button type="button" className={ctl} onClick={toggle} aria-label={playing ? 'หยุด' : 'เล่น'}>{playing ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5" />}</button>
            <button type="button" className={ctl} onClick={() => goTo(pos.now - 10)} aria-label="ย้อนกลับ 10 วินาที" title="ย้อนกลับ 10 วินาที"><RotateCcw className="h-4 w-4" /></button>
            <div
              className="relative h-9 min-w-0 flex-1 cursor-pointer"
              title="ย้อนดูได้ แต่เลื่อนข้ามส่วนที่ยังไม่ได้ดูไม่ได้"
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                goTo(((e.clientX - r.left) / r.width) * pos.total);
              }}
            >
              <div className="absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 overflow-hidden rounded-full bg-white/25">
                <div className="absolute inset-y-0 left-0 bg-white/40" style={{ width: pct(pos.max) }} />
                <div className="absolute inset-y-0 left-0 bg-brand-500" style={{ width: pct(pos.now) }} />
              </div>
            </div>
            <span className="shrink-0 tabular-nums">{clock(pos.now)} / {clock(pos.total)}</span>
            <button
              type="button"
              className={ctl}
              onClick={() => {
                engine.current?.mute(!muted);
                setMuted(!muted);
              }}
              aria-label={muted ? 'เปิดเสียง' : 'ปิดเสียง'}
            >
              {muted ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}
            </button>
            {typeof document !== 'undefined' && document.fullscreenEnabled && (
              <button type="button" className={ctl} onClick={fullScreen} aria-label="เต็มจอ"><Maximize className="h-4 w-4" /></button>
            )}
          </div>
        </>
      )}
    </div>
  );
}

// ---------- status chip ----------

export function TrainingChip({ status, loading }: { status?: PersonStatus | null; loading?: boolean }) {
  const base = 'inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset';
  if (loading) return <span className={cx(base, 'bg-slate-50 text-slate-500 ring-slate-200')}><Loader2 className="h-3 w-3 animate-spin" /> ตรวจสอบ…</span>;
  if (!status) return <span className={cx(base, 'bg-slate-50 text-slate-500 ring-slate-200')}>กรอกวันเกิดก่อน</span>;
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
  const ids = useMemo(() => [...new Set(people.filter((p) => keyOk(p.idCardNo)).map((p) => keyOf(p.idCardNo)))].sort(), [people]);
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
  const of = (p: Trainee) => (keyOk(p.idCardNo) ? (map[keyOf(p.idCardNo)] ?? null) : null);
  return { of, loading, reload: load };
}

// ---------- the form section (door 1) ----------

/** One training set with the people who need it — a party with several visitor types gets one of these per set. */
export function TrainingFormSection({ set, people, requestId, autoLink, onAllPassed, onPrepareLink }: {
  set: TrainingSetOption;
  people: Trainee[];
  requestId?: number;
  /** open the link dialog when the page was just saved for it (?link=1) — only one section of the page does */
  autoLink?: boolean;
  onAllPassed: (setId: number, ok: boolean) => void;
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
  const missingId = named.filter((p) => !keyOk(p.idCardNo));
  const passed = named.filter((p) => of(p)?.pass).length;
  const allPassed = named.length > 0 && passed === named.length;
  useEffect(() => onAllPassed(set.id, allPassed), [set.id, allPassed, onAllPassed]);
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
    if (!autoLink || autoOpened.current || !requestId || !onPrepareLink) return;
    if (new URLSearchParams(window.location.search).get('link') !== '1') return;
    autoOpened.current = true;
    window.history.replaceState(null, '', window.location.pathname);
    setLinkFor(requestId);
    setLinkOut(true);
  }, [requestId, onPrepareLink, autoLink]);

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
            <span className="rounded-full bg-white/15 px-2 py-0.5">ผลใช้ได้ {validityLabel(set)}</span>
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
        <p className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-3 text-sm text-slate-600">กรอกรายชื่อผู้เข้าพื้นที่ (ส่วนที่ 3) ก่อน แล้วจึงเริ่มอบรม</p>
      ) : (
        <ul className="grid gap-2 sm:grid-cols-2">
          {named.map((p, i) => (
            <li key={i} className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-3 py-2.5">
              <span className={cx('flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-semibold', of(p)?.pass ? 'bg-green-100 text-green-700' : 'bg-slate-100 text-slate-600')}>
                {of(p)?.pass ? <Check className="h-4 w-4" /> : i + 1}
              </span>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium text-slate-800">{p.fullName}</div>
                <div className="mt-0.5"><TrainingChip status={of(p)} loading={loading && keyOk(p.idCardNo) && !of(p)} /></div>
              </div>
            </li>
          ))}
        </ul>
      )}

      {missingId.length > 0 && <Alert kind="warning">เลือกวันเกิดให้ครบก่อนเริ่มอบรม: {missingId.map((p) => p.fullName).join(', ')} — ผลอบรมผูกกับชื่อ + วันเกิด จึงใช้ได้กับทุกคำขอจนหมดอายุ</Alert>}
      {allPassed ? (
        <Alert kind="success">ผู้เข้าพื้นที่ทุกคนผ่านการอบรมแล้ว</Alert>
      ) : (
        <div className="space-y-1 text-xs text-slate-500">
          <p><b className="text-slate-600">ทำบนเครื่องนี้</b> (มีผู้เข้าพื้นที่อยู่ด้วย): อ่านกฎ → ดูคลิปพร้อมกันครั้งเดียว → แต่ละคนแตะชื่อตัวเองทำแบบทดสอบ</p>
          {onPrepareLink && <p><b className="text-slate-600">หรือส่งลิงก์</b> ให้ผู้เข้าพื้นที่ทำเองบนมือถือ — แต่ละคนกรอกรหัส 6 หลักของตัวเอง ผลจะขึ้นในรายชื่อด้านบนเอง</p>}
          <p>คนที่เคยผ่านชุดนี้และยังไม่หมดอายุไม่ต้องทำซ้ำ</p>
          <p className="font-medium text-brand-700">ส่งคำขอได้เลยแม้ยังอบรมไม่ครบ — ผู้เข้าพื้นที่ทำต่อผ่านลิงก์ได้จนถึงวันเข้าพื้นที่ คนที่เข้าโซนโรงงานต้องผ่านก่อนจึงเข้าป้อม 2 ได้</p>
        </div>
      )}

      {linkFor && (
        <TrainingLinkDialog
          requestId={linkFor}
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
  /** each visitor's own 6-digit code */
  people?: { fullName: string; code: string | null; setName: string }[];
}

/** Copy that also works on plain http (LAN address), where navigator.clipboard is not available. */
export async function copyText(text: string) {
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

/** One link for the whole party, whatever each person's set is: the page asks for the code and shows that person's own training. */
export function TrainingLinkDialog({ requestId, onClose }: { requestId: number; onClose: () => void }) {
  const standing = useApi<RequestTraining>(`/training/request/${requestId}`);
  const need = (standing.data?.visitors ?? []).filter((v) => v.set?.isActive);
  const total = need.length;
  const passed = need.filter((v) => v.pass).length;
  const reloadStanding = standing.reload;
  useEffect(() => {
    const t = setInterval(() => void reloadStanding(), 10_000);
    return () => clearInterval(t);
  }, [reloadStanding]);
  const [info, setInfo] = useState<LinkInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Which copy button was pressed last ('link' = the address only, 'message' = text + address), for its "copied" tick.
  const [copied, setCopied] = useState<string | null>(null);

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
  const here = typeof window !== 'undefined' && /^(localhost|127.)/.test(window.location.hostname) ? (info?.lanUrl ? info.lanUrl + BASE_PATH : null) : null;
  const url = info?.token ? `${info.baseUrl ?? here ?? window.location.origin + BASE_PATH}/t/${info.token}` : '';
  const message = `อบรมความปลอดภัยก่อนเข้าพื้นที่ บริษัท น้ำตาลสุรินทร์ จำกัด\nเปิดลิงก์แล้วกรอกรหัส 6 หลักของคุณ ดูคลิปและทำแบบทดสอบให้ผ่าน:\n${url}\nวันที่เข้าพื้นที่ ${DONT_FORGET_ID}`;
  // One message per person: the link + that person's own code.
  const personMessage = (p: { fullName: string; code: string | null; setName: string }) =>
    `อบรมความปลอดภัยก่อนเข้าพื้นที่ บริษัท น้ำตาลสุรินทร์ จำกัด (${p.setName})\nคุณ ${p.fullName}\nรหัสของคุณ: ${p.code}\nเปิดลิงก์ กรอกรหัสนี้ แล้วดูคลิปและทำแบบทดสอบให้ผ่าน:\n${url}\nวันที่เข้าพื้นที่ ${DONT_FORGET_ID}`;
  const lan = /^http:\/\/(localhost|127\.|192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(url);

  const copy = async (what: string, text?: string) => {
    if (await copyText(text ?? (what === 'link' ? url : message))) {
      setCopied(what);
      setTimeout(() => setCopied(null), 2000);
    }
  };
  const share = async (text = message) => {
    try {
      await navigator.share({ title: 'ลิงก์อบรมความปลอดภัย', text });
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
              <p>ส่งลิงก์นี้ให้ผู้เข้าพื้นที่ทุกคน (ทาง LINE หรือให้สแกน QR) — <b className="text-slate-800">ใช้ลิงก์เดียวกันได้ทั้งคณะ</b> แต่ละคนกรอก<b className="text-slate-800">รหัส 6 หลักของตัวเอง</b> (รายชื่อด้านล่าง) แล้วดูคลิปและทำแบบทดสอบบนมือถือ</p>
              <p className="flex items-center gap-1.5 text-xs"><Clock className="h-3.5 w-3.5" /> ใช้ได้ถึงวันที่ {fmtDate(info.expiresOn, 'long')} (ส่งคำขอไปแล้วก็ยังใช้ได้)</p>
              {total > 0 && passed >= total ? (
                <div className="flex items-center gap-2 rounded-xl bg-green-50 px-3 py-2 text-xs font-medium text-green-800 ring-1 ring-green-200">
                  <CheckCircle2 className="h-4 w-4 shrink-0" /> อบรมผ่านครบทุกคนแล้ว
                </div>
              ) : (
                <div className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 text-xs ring-1 ring-slate-200">
                  <span>ผ่านแล้ว <b className="text-slate-800">{passed}/{total}</b> คน</span>
                  <span className="flex items-center gap-1 text-slate-500"><Loader2 className="h-3 w-3 animate-spin" /> อัปเดตเองทุก 10 วินาที</span>
                </div>
              )}
            </div>
          </div>
          {!!info.people?.length && (
            <div className="rounded-2xl ring-1 ring-brand-100">
              <div className="rounded-t-2xl bg-brand-50 px-3 py-2 text-sm font-semibold text-brand-800">ส่งให้ทีละคน — ลิงก์ + รหัสของคนนั้น</div>
              <ul className="divide-y divide-slate-100">
                {info.people.map((p, i) => (
                  <li key={i} className="flex flex-wrap items-center gap-2 px-3 py-2">
                    <span className="min-w-0 flex-1 text-sm font-medium text-slate-800">{p.fullName}<span className="block text-xs font-normal text-slate-500">{p.setName}</span></span>
                    <span className="rounded-md bg-slate-50 px-2 py-0.5 font-mono text-base font-bold tracking-[0.2em] text-navy-800 ring-1 ring-slate-200">{p.code}</span>
                    <Button type="button" size="sm" variant={copied === `p${i}` ? 'success' : 'outline'} onClick={() => void copy(`p${i}`, personMessage(p))}>
                      {copied === `p${i}` ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />} {copied === `p${i}` ? 'คัดลอกแล้ว' : 'คัดลอก'}
                    </Button>
                    {typeof navigator !== 'undefined' && 'share' in navigator && (
                      <Button type="button" size="sm" variant="outline" onClick={() => void share(personMessage(p))}><Share2 className="h-4 w-4" /> แชร์</Button>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="flex gap-2">
            <input readOnly className="input min-w-0 flex-1 text-xs" value={url} onFocus={(e) => e.target.select()} aria-label="ลิงก์อบรม" />
            <Button type="button" variant={copied === 'link' ? 'success' : 'outline'} className="shrink-0" onClick={() => void copy('link')}>
              {copied === 'link' ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />} {copied === 'link' ? 'Copied' : 'Copy'}
            </Button>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" onClick={() => void copy('message')}>{copied === 'message' ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />} {copied === 'message' ? 'คัดลอกแล้ว' : 'คัดลอกข้อความ + ลิงก์'}</Button>
            {typeof navigator !== 'undefined' && 'share' in navigator && (
              <Button type="button" variant="outline" onClick={() => void share()}><Share2 className="h-4 w-4" /> แชร์ลิงก์ (LINE ฯลฯ)</Button>
            )}
            <Button type="button" variant="ghost" loading={busy} onClick={async () => { if (await askConfirm('สร้างลิงก์ใหม่? ลิงก์เดิมที่ส่งไปแล้วจะใช้ไม่ได้ทันที')) void make(true); }}>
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
          <HeroDecor status />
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
          idCardNo: keyOf(p.idCardNo),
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
          <HeroDecor />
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
                {view?.videoEndedAt ? `ดูคลิปจบแล้ว (${fmtDateTime(view.videoEndedAt)}) — ไปทำแบบทดสอบได้` : 'ดูคลิปพร้อมกันทั้งคณะให้จบ (เลื่อนข้ามไม่ได้ ย้อนดูได้) ปุ่ม “ถัดไป” จะเปิดเมื่อคลิปเล่นจบ'}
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

type AnswerRow = { seq: number; text: string; choices: string[]; chosen: number; correct: number };

interface RequestTraining {
  /** every set used in the party (each person has the one of their visitor type); [] = no training at all */
  sets: { id: number; name: string; isActive: boolean }[];
  views: { id: number; setId: number; by: string; viaLink?: boolean; createdAt: string; rulesAckAt: string | null; videoEndedAt: string | null }[];
  canSeeAnswers: boolean;
  /** set for the host / admin: whether the self-service link can still be sent */
  link: { open: boolean } | null;
  visitors: {
    visitorId: number;
    fullName: string;
    /** บัตรเขียว: never goes to ป้อม 2, so no training */
    officeOnly: boolean;
    set: { id: number; name: string; isActive: boolean } | null;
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
      wrong?: AnswerRow[];
      answers?: AnswerRow[];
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
  const { data, error, reload } = useApi<RequestTraining>(`/training/request/${requestId}`);
  const [linkOpen, setLinkOpen] = useState(false);
  /** visitor rows whose details (pass line + every sitting) are shown; all closed at first, the status chip stays visible */
  const [openRows, setOpenRows] = useState<number[]>([]);
  // People whose visitor type has no training set do not count.
  const need = (data?.visitors ?? []).filter((v) => v.set);
  const passed = need.filter((v) => v.pass).length;
  const total = need.length;
  const hasSets = !!data?.sets.length;
  const allPassed = total > 0 && passed === total;
  // Visitors may still be training on their phones: keep the standing fresh while someone has not passed.
  useEffect(() => {
    if (!hasSets || allPassed) return;
    const t = setInterval(() => void reload(), 15_000);
    return () => clearInterval(t);
  }, [hasSets, allPassed, reload]);

  if (error) return <Alert>{error}</Alert>;
  if (!data) return null;
  if (!hasSets) {
    return variant === 'assess' ? (
      <Alert kind="warning">
        <b>คำขอนี้ไม่ได้เลือกชุดอบรมความปลอดภัย</b> — ถ้างานนี้ต้องอบรม ให้ “ส่งกลับแก้ไข” เพื่อให้ผู้ขอเลือกประเภท / ชุดอบรมของแต่ละคนในส่วนที่ 3
      </Alert>
    ) : null;
  }
  // latest sitting (rules read / clip finished) of each set
  const latest = data.sets.flatMap((s) => {
    const view = [...data.views].reverse().find((v) => v.setId === s.id && (v.videoEndedAt || v.rulesAckAt));
    return view ? [{ set: s, view }] : [];
  });
  const many = data.sets.length > 1;
  const noSet = data.visitors.filter((v) => !v.set && !v.officeOnly);
  const quizzes = (v: RequestTraining['visitors'][number]) => v.attempts.filter((a) => a.method === 'QUIZ');
  const showDetail = variant === 'assess' || data.canSeeAnswers;
  const allOpen = data.visitors.length > 0 && data.visitors.every((v) => openRows.includes(v.visitorId));

  return (
    <Card
      title="ผลอบรมความปลอดภัย"
      icon={<GraduationCap className="text-brand-700" />}
      actions={<span className={cx('rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset', allPassed ? 'bg-green-50 text-green-800 ring-green-200' : 'bg-amber-50 text-amber-800 ring-amber-200')}>ผ่าน {passed}/{total} คน</span>}
    >
      {/* Big, clear standing — what จป. checks before approving. */}
      <div className={cx('mb-4 flex items-center gap-3 rounded-2xl px-4 py-3 ring-1', allPassed ? 'bg-green-50 text-green-900 ring-green-200' : 'bg-red-50 text-red-900 ring-red-200')}>
        {allPassed ? <CheckCircle2 className="h-7 w-7 shrink-0 text-green-600" /> : <CircleAlert className="h-7 w-7 shrink-0 text-red-600" />}
        <div className="min-w-0 flex-1">
          <div className="text-base font-bold">{allPassed ? 'อบรมและสอบผ่านครบทุกคนแล้ว' : `ยังอบรม/สอบไม่ผ่าน ${total - passed} คน`}</div>
          <div className="text-sm">
            แบบทดสอบ: <b>{data.sets.map((s) => s.name).join(' + ')}</b>
            {!allPassed && <span> · ยังไม่ผ่าน: {need.filter((v) => !v.pass).map((v) => v.fullName).join(', ')}</span>}
          </div>
        </div>
        {data.link?.open && !allPassed && (
          <Button type="button" size="sm" onClick={() => setLinkOpen(true)}><Link2 className="h-4 w-4" /> ส่งลิงก์อบรม</Button>
        )}
      </div>
      <div className="mb-4 flex flex-wrap items-center gap-2 text-xs">
        {data.sets.filter((s) => !s.isActive).map((s) => <span key={s.id} className="rounded-full bg-slate-100 px-3 py-1 text-slate-600">{many ? `ชุด "${s.name}" ถูกปิดใช้แล้ว` : 'ชุดนี้ถูกปิดใช้แล้ว'}</span>)}
        {latest.map(({ set, view }) => (
          <Fragment key={set.id}>
            {many && <span className="font-semibold text-slate-600">{set.name}:</span>}
            {view.rulesAckAt && <span className="flex items-center gap-1 rounded-full bg-green-50 px-3 py-1 text-green-800 ring-1 ring-green-200"><Check className="h-3 w-3" /> อ่านกฎ {fmtDateTime(view.rulesAckAt)}</span>}
            {view.videoEndedAt && <span className="flex items-center gap-1 rounded-full bg-green-50 px-3 py-1 text-green-800 ring-1 ring-green-200"><Check className="h-3 w-3" /> ดูคลิปจบ {fmtDateTime(view.videoEndedAt)}</span>}
            {!view.viaLink && <span className="rounded-full bg-slate-100 px-3 py-1 text-slate-600">บนเครื่องของ {view.by}</span>}
          </Fragment>
        ))}
        {!allPassed && <span className="flex items-center gap-1 text-slate-500"><Loader2 className="h-3 w-3 animate-spin" /> อัปเดตเองทุก 15 วินาที</span>}
        <button
          type="button"
          onClick={() => setOpenRows(allOpen ? [] : data.visitors.map((v) => v.visitorId))}
          className="ml-auto inline-flex items-center gap-1 rounded-full bg-white px-3 py-1 font-semibold text-brand-700 ring-1 ring-slate-200 hover:bg-slate-50"
        >
          <ChevronDown className={cx('h-3.5 w-3.5 transition-transform', allOpen && 'rotate-180')} /> {allOpen ? 'ปิดรายละเอียดทั้งหมด' : 'เปิดรายละเอียดทุกคน'}
        </button>
      </div>
      {variant === 'assess' && noSet.length > 0 && (
        <div className="mb-4"><Alert kind="warning"><b>ไม่มีชุดอบรม {noSet.length} คน</b> ({noSet.map((v) => v.fullName).join(', ')}) — ถ้างานนี้ต้องอบรม ให้ “ส่งกลับแก้ไข” เพื่อเลือกประเภท / ชุดอบรมของคนนั้นในส่วนที่ 3</Alert></div>
      )}
      <ul className="space-y-2.5">
        {data.visitors.map((v) => {
          const isOpen = openRows.includes(v.visitorId);
          const n = quizzes(v).length;
          return (
          <li key={v.visitorId} className={cx('rounded-2xl border', v.pass || !v.set ? 'border-slate-200' : 'border-red-200 bg-red-50/40')}>
            <button
              type="button"
              aria-expanded={isOpen}
              onClick={() => setOpenRows((o) => (isOpen ? o.filter((x) => x !== v.visitorId) : [...o, v.visitorId]))}
              className="flex w-full flex-wrap items-center justify-between gap-2 rounded-2xl p-3 text-left hover:bg-slate-50/70 sm:px-4"
            >
              <span className="flex min-w-0 items-center gap-2">
                <ChevronDown className={cx('h-4 w-4 shrink-0 text-slate-400 transition-transform', isOpen && 'rotate-180')} />
                <span className="font-semibold text-navy-800">{v.fullName}{many && v.set && <span className="block text-xs font-normal text-slate-500">{v.set.name}</span>}</span>
                {n > 0 && <span className="text-xs text-slate-500">· สอบ {n} ครั้ง</span>}
              </span>
              {v.pass ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-green-50 px-2.5 py-0.5 text-xs font-semibold text-green-800 ring-1 ring-inset ring-green-200">
                  <CheckCircle2 className="h-3.5 w-3.5" /> {v.pass.method === 'MANUAL' ? 'ผ่าน (จป. บันทึก)' : `ผ่าน ${v.pass.score}/${v.pass.total}`}
                  {v.pass.expiresAt && <span className="font-normal">· ถึง {fmtDate(v.pass.expiresAt)}</span>}
                </span>
              ) : !v.set ? (
                <span className="rounded-full bg-slate-50 px-2.5 py-0.5 text-xs font-medium text-slate-600 ring-1 ring-inset ring-slate-200">{v.officeOnly ? 'โซนออฟฟิศ ไม่ต้องอบรม' : 'ไม่มีชุดอบรม'}</span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2.5 py-0.5 text-xs font-semibold text-red-700 ring-1 ring-inset ring-red-200">
                  <XCircle className="h-3.5 w-3.5" /> {quizzes(v).length ? 'สอบแล้วยังไม่ผ่าน' : 'ยังไม่ได้อบรม/สอบ'}
                </span>
              )}
            </button>
            {isOpen && (
              <div className="px-3 pb-3 sm:px-4 sm:pb-4">
                {v.pass && <p className="text-sm text-slate-600"><PassLine pass={v.pass} /></p>}
                {showDetail ? <AttemptsView attempts={quizzes(v)} canSeeAnswers={data.canSeeAnswers} /> : !v.pass && <p className="text-sm text-slate-500">ยังไม่มีผลอบรม</p>}
              </div>
            )}
          </li>
          );
        })}
      </ul>
      {variant === 'assess' && <p className="mt-3 text-xs text-slate-500">คนที่ยังไม่ผ่านจะเข้าป้อม 2 ไม่ได้ แม้ จป. อนุญาตคำขอแล้ว</p>}
      {linkOpen && (
        <TrainingLinkDialog requestId={requestId} onClose={() => { setLinkOpen(false); void reload(); }} />
      )}
    </Card>
  );
}

/** Gate: one line per visitor (or the whole party) with their training standing. */
export function TrainingGateInfo({ requestId, visitorId }: { requestId: number; visitorId?: number | null }) {
  const { data } = useApi<RequestTraining>(`/training/request/${requestId}`);
  if (!data?.sets.length) return null;
  const rows = data.visitors.filter((v) => v.set && (!visitorId || v.visitorId === visitorId));
  if (!rows.length) return null;
  const ok = rows.every((v) => v.pass);
  return (
    <div className={cx('mt-3 flex items-start gap-3 rounded-2xl px-4 py-3 text-sm ring-1', ok ? 'bg-green-50 text-green-900 ring-green-200' : 'bg-amber-50 text-amber-900 ring-amber-200')}>
      {ok ? <GraduationCap className="mt-0.5 h-5 w-5 shrink-0 text-green-700" /> : <CircleAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />}
      <div className="min-w-0">
        <b>{ok ? 'อบรมความปลอดภัยแล้ว' : 'อบรมความปลอดภัยยังไม่ครบ (ต้องผ่านก่อนเข้าป้อม 2)'}</b> · {[...new Set(rows.map((v) => v.set!.name))].join(' + ')}
        {rows.length === 1 ? (
          rows[0].pass?.expiresAt && <div className="text-xs">ใช้ได้ถึง {fmtDate(rows[0].pass.expiresAt, 'long')}</div>
        ) : (
          <div className="text-xs">ผ่าน {rows.filter((v) => v.pass).length}/{rows.length} คน{!ok && `: ยังไม่ผ่าน ${rows.filter((v) => !v.pass).map((v) => v.fullName).join(', ')}`}</div>
        )}
      </div>
    </div>
  );
}

type QuizAttempt = { id: number; score: number | null; total: number | null; passed: boolean; finishedAt: string; durationSec: number | null; answers?: AnswerRow[] };

/**
 * Every quiz sitting of one person, easy to compare: one row per sitting with a strip of ✓/✗ boxes (one per question),
 * click a row to see that sitting's answers — wrong ones first, as "ตอบ … / ที่ถูก …".
 */
function AttemptsView({ attempts, canSeeAnswers }: { attempts: QuizAttempt[]; canSeeAnswers: boolean }) {
  const [sel, setSel] = useState<number | null>(null);
  const [onlyWrong, setOnlyWrong] = useState(true);
  if (!attempts.length) return <p className="mt-2 text-sm text-slate-500">ยังไม่ได้ทำแบบทดสอบ</p>;
  const shown = attempts.find((a) => a.id === sel) ?? null;
  const rows = shown?.answers ?? [];
  const wrongCount = rows.filter((w) => w.chosen !== w.correct).length;
  const list = onlyWrong ? rows.filter((w) => w.chosen !== w.correct) : rows;
  return (
    <div className="mt-3">
      <div className="mb-1.5 text-xs font-semibold text-slate-500">ทำแบบทดสอบ {attempts.length} ครั้ง{canSeeAnswers && ' — แตะแถวเพื่อดูคำตอบ'}</div>
      <div className="overflow-hidden rounded-xl ring-1 ring-slate-200">
        {attempts.map((a, i) => {
          const active = a.id === sel;
          const clickable = canSeeAnswers && !!a.answers?.length;
          return (
            <button
              key={a.id}
              type="button"
              disabled={!clickable}
              onClick={() => setSel(active ? null : a.id)}
              className={cx('flex w-full flex-wrap items-center gap-x-3 gap-y-1 border-b border-slate-100 px-3 py-2 text-left last:border-b-0', active ? 'bg-brand-50' : 'bg-white', clickable && 'hover:bg-slate-50')}
            >
              <span className="w-16 shrink-0 text-sm font-semibold text-slate-700">ครั้งที่ {i + 1}</span>
              <span className={cx('inline-flex w-24 shrink-0 items-center gap-1 text-sm font-bold', a.passed ? 'text-green-700' : 'text-red-600')}>
                {a.passed ? <CheckCircle2 className="h-4 w-4" /> : <XCircle className="h-4 w-4" />} {a.score}/{a.total}
              </span>
              {a.answers?.length ? (
                <span className="flex gap-0.5" aria-label="ถูก/ผิดรายข้อ">
                  {a.answers.map((w) => (
                    <span key={w.seq} title={`ข้อ ${w.seq}`} className={cx('flex h-5 w-5 items-center justify-center rounded text-[10px] font-bold text-white', w.chosen === w.correct ? 'bg-green-500' : 'bg-red-400')}>{w.seq}</span>
                  ))}
                </span>
              ) : null}
              <span className="ml-auto text-xs text-slate-500">{fmtDateTime(a.finishedAt)}{a.durationSec != null && ` · ${fmtDuration(a.durationSec)}`}</span>
              {clickable && <ChevronRight className={cx('h-4 w-4 shrink-0 text-slate-400 transition', active && 'rotate-90')} />}
            </button>
          );
        })}
      </div>
      {shown && (
        <div className="mt-2 rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200">
          <div className="mb-2 flex flex-wrap items-center gap-2 text-sm">
            <b className="text-navy-800">คำตอบครั้งที่ {attempts.indexOf(shown) + 1}</b>
            <span className="text-green-700">ถูก {rows.length - wrongCount}</span>
            <span className="text-red-600">ผิด {wrongCount}</span>
            {wrongCount > 0 && (
              <span className="ml-auto inline-flex overflow-hidden rounded-lg text-xs ring-1 ring-slate-300">
                <button type="button" onClick={() => setOnlyWrong(true)} className={cx('px-2.5 py-1', onlyWrong ? 'bg-brand-600 text-white' : 'bg-white text-slate-600')}>เฉพาะข้อที่ผิด</button>
                <button type="button" onClick={() => setOnlyWrong(false)} className={cx('px-2.5 py-1', !onlyWrong ? 'bg-brand-600 text-white' : 'bg-white text-slate-600')}>ทุกข้อ</button>
              </span>
            )}
          </div>
          {list.length === 0 ? (
            <p className="text-sm text-green-700">ตอบถูกทุกข้อ</p>
          ) : (
            <table className="w-full text-xs">
              <thead><tr className="text-left text-slate-500"><th className="w-8 py-1">ข้อ</th><th className="py-1">คำถาม</th><th className="py-1">ตอบ</th><th className="py-1">ที่ถูก</th></tr></thead>
              <tbody className="divide-y divide-slate-200">
                {list.map((w) => {
                  const ok = w.chosen === w.correct;
                  return (
                    <tr key={w.seq} className="align-top">
                      <td className="py-1.5"><span className={cx('flex h-5 w-5 items-center justify-center rounded text-[10px] font-bold text-white', ok ? 'bg-green-500' : 'bg-red-400')}>{w.seq}</span></td>
                      <td className="py-1.5 pr-3 text-slate-700">{w.text}</td>
                      <td className={cx('py-1.5 pr-3 font-medium', ok ? 'text-green-700' : 'text-red-600')}>{LETTERS[w.chosen]}. {w.choices[w.chosen]}</td>
                      <td className="py-1.5 text-green-700">{ok ? '—' : `${LETTERS[w.correct]}. ${w.choices[w.correct]}`}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );
}
