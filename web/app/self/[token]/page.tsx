'use client';

/**
 * QR + progress of a request the visitor made themselves (ยื่นเองที่ป้อม, user 18 ธ.ค. 2569). No login: the token in the URL is the key.
 * Shows the QR for ป้อม 1, whether ป้อม 2 is open (จป. + training) and each person's training code with a link to the quiz.
 */
import { Check, CheckCircle2, Clock, Copy, GraduationCap, PlayCircle, RefreshCw, Share2, ShieldAlert, ShieldCheck, Truck, XCircle } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { Brand } from '@/components/Brand';
import { PassActions, PassCard, PassRow } from '@/components/pass-card';
import { copyText } from '@/components/training';
import { Alert, Button, cx, Spinner } from '@/components/ui';
import { api } from '@/lib/api';
import { withBase } from '@/lib/base-path';
import { fmtDate, fmtWindow } from '@/lib/format';

interface SelfStatus {
  requestNo: string;
  status: string;
  safetyState: 'WAIT' | 'PASS' | 'REJECT' | null;
  groupToken: string | null;
  org: string;
  purpose: string;
  job: string | null;
  date: string;
  dateTo: string;
  validDays: number | null;
  timeFrom: string;
  timeTo: string;
  plate: string | null;
  trainingLink: string | null;
  people: { fullName: string; trainingCode: string | null; gateStatus: 'NOT_ARRIVED' | 'INSIDE' | 'LEFT'; inFactory: boolean; trained: boolean; trainedUntil: string | null }[];
}

const LAST_SELF_KEY = 'svp_self_last';

export default function SelfStatusPage() {
  const { token } = useParams<{ token: string }>();
  const [data, setData] = useState<SelfStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    api<SelfStatus>(`/self/requests/${encodeURIComponent(token)}`)
      .then((d) => { setData(d); setError(null); })
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoading(false));
  }, [token]);

  useEffect(() => {
    load();
    try { localStorage.setItem(LAST_SELF_KEY, token); } catch {}
    const t = setInterval(load, 20_000);
    return () => clearInterval(t);
  }, [load, token]);

  const closed = data && !['APPROVED', 'IN_PROGRESS'].includes(data.status);
  const allTrained = !!data?.people.every((p) => p.trained);
  const monthCard = !!data && data.dateTo > data.date;
  const factoryOpen = data && data.safetyState !== 'WAIT' && data.safetyState !== 'REJECT' && allTrained;

  return (
    <main className="min-h-screen bg-slate-50 pb-10">
      <header className="bg-gradient-to-br from-navy-900 via-navy-800 to-brand-700 px-4 pb-6 pt-4 text-white">
        <div className="mx-auto max-w-xl">
          <div className="grid grid-cols-[auto_1fr] items-center gap-x-3.5 gap-y-2 sm:gap-x-5 sm:gap-y-0">
            <span className="sm:row-span-2"><Brand onDark className="h-14 sm:h-16" /></span>
            <h1 className="flex items-center gap-2 text-2xl font-extrabold leading-snug sm:self-end"><Truck className="h-7 w-7 shrink-0 max-sm:hidden" /> คำขอเข้าพื้นที่ของคุณ</h1>
            <p className="col-span-2 text-sm text-blue-100 sm:col-span-1 sm:self-start">เก็บหน้านี้ไว้ (หรือแคปหน้าจอ QR) — หน้านี้อัปเดตเองทุก 20 วินาที</p>
          </div>
        </div>
      </header>

      <div className="mx-auto -mt-3 max-w-xl space-y-4 px-3">
        {error && !data ? <Alert>{error}</Alert> : !data ? <Spinner /> : (
          <>
            {data.groupToken && !closed ? (
              <div className="flex flex-col items-center gap-2">
                <PassCard cardId="self-pass" requestNo={data.requestNo} org={data.org} token={data.groupToken} zone plate={data.plate}
                  note={`ยื่นเองที่ป้อม 1 · ${data.plate ? 'คนในรถ' : 'ผู้เข้าพื้นที่'} ${data.people.length} คน`}
                  people={data.people.map((p, i) => ({ key: i, fullName: p.fullName }))}
                  photoRequested={false}
                  rows={<>
                    {monthCard
                      ? <PassRow label="ใช้ได้ถึง">{fmtDate(data.dateTo)}</PassRow>
                      : <PassRow label="วัน-เวลา">{fmtDate(data.date)} · {fmtWindow(data)}</PassRow>}
                    <PassRow label="ประเภทงาน">{data.job ?? '-'}</PassRow>
                    <PassRow label="มาส่ง / รับ">{data.purpose}</PassRow>
                    <PassRow label="ผู้พาเข้า"><span className="font-normal text-slate-600">ยื่นเองที่ป้อม (ไม่มีพนักงานพาเข้า)</span></PassRow>
                  </>} />
                <PassActions cardId="self-pass" fileName={`บัตรผ่าน-${data.requestNo.replace('/', '-')}`} />
                <div className={cx('w-full rounded-2xl px-4 py-3 text-center text-sm ring-1', monthCard ? 'bg-green-50 text-green-900 ring-green-200' : 'bg-brand-50 text-brand-900 ring-brand-100')}>
                  {monthCard
                    ? <><b className="block text-base">ใช้บัตรนี้ได้ถึง {fmtDate(data.dateTo, 'long')}</b>เก็บบัตรไว้ยื่นให้ รปภ. สแกนทุกครั้ง</>
                    : data.safetyState === 'REJECT' ? <>บัตรนี้ใช้ได้เฉพาะวันนี้</>
                    : <><b className="block text-base">ตอนนี้บัตรใช้ได้เฉพาะวันนี้</b>อบรมผ่านแล้ว ใช้ได้ {data.validDays ?? 30} วัน ไม่ต้องยื่นใหม่</>}
                </div>
                <p className="text-center text-sm text-slate-600">ยื่น QR นี้ให้ <b>รปภ. ป้อม 1</b> สแกน พร้อมบัตรประชาชน (หรือใบขับขี่) ของทุกคนในรถ</p>
              </div>
            ) : (
              <section className="rounded-3xl bg-white p-5 text-center shadow-sm ring-1 ring-slate-200">
                <div className="text-sm text-slate-500">เลขที่คำขอ</div>
                <div className="text-3xl font-extrabold tracking-wide text-navy-800">{data.requestNo}</div>
                <div className="mt-3"><Alert kind="warning">คำขอนี้ปิดแล้ว ({data.status === 'COMPLETED' ? 'ออกจากพื้นที่ครบแล้ว' : data.status === 'EXPIRED' ? 'หมดเวลาแล้ว' : 'ยกเลิก'}) — ถ้าจะเข้าอีกครั้ง กรุณายื่นใหม่</Alert></div>
              </section>
            )}

            {!closed && (
              <section className={cx('rounded-3xl p-5 ring-1', factoryOpen ? 'bg-green-50 ring-green-200' : 'bg-amber-50 ring-amber-100')}>
                <div className={cx('flex items-center gap-2 text-lg font-bold', factoryOpen ? 'text-green-800' : 'text-amber-900')}>
                  {factoryOpen ? <ShieldCheck className="h-6 w-6" /> : <ShieldAlert className="h-6 w-6" />}
                  {factoryOpen ? 'เข้าโซนโรงงาน (ป้อม 2) ได้แล้ว' : 'ยังเข้าโซนโรงงาน (ป้อม 2) ไม่ได้'}
                </div>
                <ul className="mt-3 space-y-2 text-sm">
                  <li className="flex items-center gap-2">
                    {data.safetyState === 'WAIT' ? <Clock className="h-5 w-5 text-amber-600" /> : data.safetyState === 'REJECT' ? <XCircle className="h-5 w-5 text-red-600" /> : <CheckCircle2 className="h-5 w-5 text-green-600" />}
                    {data.safetyState === 'WAIT' ? 'รอ จป. ประเมินความเสี่ยง' : data.safetyState === 'REJECT' ? 'จป. ไม่อนุญาตให้เข้าโซนโรงงาน — เข้าได้เฉพาะป้อม 1' : 'จป. อนุญาตแล้ว'}
                  </li>
                  <li className="flex items-center gap-2">
                    {allTrained ? <CheckCircle2 className="h-5 w-5 text-green-600" /> : <Clock className="h-5 w-5 text-amber-600" />}
                    {allTrained ? 'อบรมความปลอดภัยผ่านครบทุกคน' : 'ยังมีคนที่ยังไม่ผ่านการอบรมความปลอดภัย'}
                  </li>
                </ul>
              </section>
            )}

            <section className="rounded-3xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
              <div className="flex items-center gap-2 text-lg font-bold text-navy-800"><GraduationCap className="h-6 w-6 text-brand-600" /> อบรมความปลอดภัย</div>
              <p className="mt-1 text-sm text-slate-600">ดูคลิปและทำแบบทดสอบบนมือถือระหว่างรอได้ หรือให้ จป. อบรมที่หน้างาน · แต่ละคนใช้รหัส 6 หลักของตัวเอง</p>
              {data.people.length > 1 && !closed && (
                <p className="mt-1 text-sm font-medium text-brand-700">มาหลายคน: กด <b>ส่งลิงก์</b> หรือ <b>คัดลอกลิงก์</b> ให้แต่ละคนทำบนมือถือของตัวเองได้</p>
              )}
              <ul className="mt-3 space-y-2">
                {data.people.map((p, i) => (
                  <li key={i} className="flex flex-wrap items-center gap-3 rounded-2xl bg-slate-50 px-3 py-2.5 ring-1 ring-slate-200">
                    <div className="min-w-0 flex-1">
                      <div className="font-semibold text-navy-800">{p.fullName}</div>
                      <div className="text-xs text-slate-500">
                        {p.gateStatus === 'INSIDE' ? (p.inFactory ? 'อยู่ในโซนโรงงาน' : 'อยู่ในพื้นที่ (ผ่านป้อม 1 แล้ว)') : p.gateStatus === 'LEFT' ? 'ออกแล้ว' : 'ยังไม่ผ่านป้อม 1'}
                        {p.trainingCode && <> · รหัสอบรม <b className="font-mono text-sm tracking-widest text-slate-800">{p.trainingCode}</b></>}
                      </div>
                    </div>
                    {p.trained ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-green-100 px-3 py-1 text-sm font-semibold text-green-800"><CheckCircle2 className="h-4 w-4" /> อบรมผ่านแล้ว{p.trainedUntil && ` · ถึง ${fmtDate(p.trainedUntil)}`}</span>
                    ) : data.trainingLink && p.trainingCode && !closed ? (
                      <span className={cx('gap-2', data.people.length > 1 ? 'grid w-full grid-cols-2 sm:flex sm:w-auto' : 'flex')}>
                      {data.people.length > 1 && <LinkButtons name={p.fullName} code={p.trainingCode} path={`/t/${data.trainingLink}?code=${p.trainingCode}`} />}
                      <a href={withBase(`/t/${data.trainingLink}?code=${p.trainingCode}`)} className="col-span-2 inline-flex items-center justify-center gap-1.5 rounded-xl bg-brand-600 px-3 py-2 text-sm font-semibold text-white hover:bg-brand-700">
                        <PlayCircle className="h-4 w-4" /> เริ่มอบรม
                      </a>
                      </span>
                    ) : (
                      <span className="text-sm text-slate-500">ยังไม่ผ่าน</span>
                    )}
                  </li>
                ))}
              </ul>
            </section>

            <Button variant="outline" className="w-full" loading={loading} onClick={load}><RefreshCw className="h-4 w-4" /> อัปเดตสถานะ</Button>
            <Link href="/self" className="block text-center text-sm text-slate-500 hover:text-brand-700">ยื่นคำขอใหม่</Link>
          </>
        )}
      </div>
    </main>
  );
}

/** Send one person their own training link (user 18 ธ.ค. 2569: more than one person in the car, each does it on their own phone).
 *  "ส่งลิงก์" opens the phone's share sheet (LINE, Messenger…) — only where the browser can share (https on a phone);
 *  "คัดลอกลิงก์" copies the link (it carries the person's code). */
function LinkButtons({ name, code, path }: { name: string; code: string; path: string }) {
  const [canShare, setCanShare] = useState(false);
  const [copied, setCopied] = useState(false);
  useEffect(() => setCanShare(typeof navigator.share === 'function'), []);
  const url = () => window.location.origin + withBase(path);
  const share = async () => {
    const text = `อบรมความปลอดภัย บริษัท น้ำตาลสุรินทร์ จำกัด\nสำหรับ ${name} · รหัสอบรม ${code}\nเปิดลิงก์แล้วดูคลิปและทำแบบทดสอบ:`;
    try { await navigator.share({ title: 'อบรมความปลอดภัย', text, url: url() }); } catch { /* cancelled */ }
  };
  const copy = async () => { if (await copyText(url())) { setCopied(true); setTimeout(() => setCopied(false), 2000); } };
  const btn = 'inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-brand-200 bg-white px-3 py-2 text-sm font-semibold text-brand-700 hover:bg-brand-50';
  return (
    <>
      {canShare && <button type="button" onClick={() => void share()} className={btn}><Share2 className="h-4 w-4" /> ส่งลิงก์</button>}
      <button type="button" onClick={() => void copy()} className={cx(btn, !canShare && 'col-span-2', copied && 'border-green-300 bg-green-50 text-green-700')}>
        {copied ? <><Check className="h-4 w-4" /> คัดลอกแล้ว</> : <><Copy className="h-4 w-4" /> คัดลอกลิงก์</>}
      </button>
    </>
  );
}
