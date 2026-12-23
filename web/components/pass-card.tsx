'use client';

/**
 * The QR pass card (บัตรเขียว / บัตรเหลือง) and its "บันทึกรูป / ส่งต่อ" buttons.
 * Used by the host's pass page (/print/[id]/passes) and the visitor's own page after ยื่นเองที่ป้อม (/self/[token]),
 * so both look the same (user, 18 ธ.ค. 2569).
 */
import { Camera, CameraOff, Car, CheckCircle2, Download, Hash, IdCard, Share2 } from 'lucide-react';
import { toPng } from 'html-to-image';
import { QRCodeSVG } from 'qrcode.react';
import { useState, type ReactNode } from 'react';
import { Brand } from '@/components/Brand';
import { DONT_FORGET_ID } from '@/components/confirm';
import { zoneCard } from '@/components/zone-card';
import { Button, cx } from '@/components/ui';
import { RISK_LABEL } from '@/lib/format';
import { passUrl, usePublicBase } from '@/lib/public-base';

const RISK_CHIP = {
  LOW: 'bg-green-50 text-green-700 ring-green-200',
  MEDIUM: 'bg-amber-50 text-amber-700 ring-amber-200',
  HIGH: 'bg-red-50 text-red-700 ring-red-200',
};

export function PassRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex gap-3 py-1 text-[13px]">
      <dt className="w-20 shrink-0 text-slate-500">{label}</dt>
      <dd className="min-w-0 flex-1 font-medium text-slate-800">{children}</dd>
    </div>
  );
}

async function renderPass(cardId: string) {
  const node = document.getElementById(cardId);
  if (!node) throw new Error('ไม่พบบัตร');
  return toPng(node, { pixelRatio: 3, backgroundColor: '#ffffff', cacheBust: true });
}

/** Downloads the pass card as a PNG. */
export async function savePass(cardId: string, fileName: string) {
  const a = document.createElement('a');
  a.href = await renderPass(cardId);
  a.download = `${fileName}.png`;
  a.click();
}

/** Renders the pass card to a PNG so it can be saved or sent (LINE, email…). */
export function PassActions({ cardId, fileName }: { cardId: string; fileName: string }) {
  const [busy, setBusy] = useState<'save' | 'share' | null>(null);
  const [note, setNote] = useState<string | null>(null);

  async function save() {
    setBusy('save');
    setNote(null);
    try {
      await savePass(cardId, fileName);
    } catch {
      setNote('บันทึกรูปไม่สำเร็จ ลองแคปหน้าจอแทน');
    } finally {
      setBusy(null);
    }
  }

  async function share() {
    setBusy('share');
    setNote(null);
    try {
      const blob = await (await fetch(await renderPass(cardId))).blob();
      const file = new File([blob], `${fileName}.png`, { type: 'image/png' });
      if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], title: 'บัตรผ่านเข้าพื้นที่' });
      else setNote('อุปกรณ์นี้ยังแชร์ตรงไม่ได้ กด "บันทึกรูป" แล้วส่งไฟล์เอง');
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setNote('แชร์ไม่สำเร็จ ลองกด "บันทึกรูป" แทน');
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="no-print w-full max-w-sm">
      <div className="grid grid-cols-2 gap-2">
        <Button variant="outline" loading={busy === 'save'} onClick={save}><Download className="h-4 w-4" /> บันทึกรูป</Button>
        <Button variant="outline" loading={busy === 'share'} onClick={share}><Share2 className="h-4 w-4" /> ส่งต่อ</Button>
      </div>
      {note && <p className="mt-2 text-xs text-amber-700">{note}</p>}
    </div>
  );
}

export interface PassCardProps {
  cardId: string;
  requestNo: string;
  /** the number on the เลขตรวจสอบ ticket: "2569/0029-2" when the request has several passes (default: requestNo) */
  checkNo?: string;
  /** "ใบที่ 2 จาก 6" under that number */
  passLabel?: string;
  org: string;
  /** under the company name, e.g. "รถคันที่ 1 จาก 2 · คนในรถ 3 คน" */
  note: string;
  token: string;
  /** true = บัตรเหลือง (โซนโรงงาน), false = บัตรเขียว, null = no zone chosen (plain blue) */
  zone: boolean | null;
  plate: string | null;
  /** code = เลขเข้าอบรม 6 หลัก, printed on บัตรเหลือง only (user, 23 ธ.ค. 2569) */
  people: { key: string | number; fullName: string; position?: string | null; code?: string | null }[];
  /** the label/value rows under the people (วัน-เวลา, ผู้พาเข้า, พื้นที่ …) */
  rows: ReactNode;
  photoRequested: boolean;
  risk?: keyof typeof RISK_CHIP | null;
  /** status chip under "เลขที่" at the top right (default: อนุมัติแล้ว) */
  status?: ReactNode;
}

/** One pass: a car (บัตร 1 ใบต่อรถ 1 คัน, user 14 ธ.ค. 2569), one person without a car, or a self-submitted party. Colour = zone. */
/** "ตย 1234 สุรินทร์" → main "ตย 1234" + province "สุรินทร์" (no province → main only) */
function splitPlate(plate: string) {
  const m = plate.trim().match(/^(.*\d)\s+([^\d]+)$/);
  return m ? { main: m[1], province: m[2].trim() } : { main: plate.trim(), province: '' };
}

/** a car pass lists every name up to this many people; above it only the first PASS_SHOWN_NAMES + "และอีก N คน" */
const PASS_MAX_NAMES = 10;
const PASS_SHOWN_NAMES = 8;

export function PassCard({ cardId, requestNo, checkNo, passLabel, org, note, token, zone, plate, people, rows, photoRequested, risk, status }: PassCardProps) {
  const card = zoneCard(zone);
  // บัตรเหลือง: the QR is a link — the guard's scanner reads it as before, a phone camera opens the training (user, 23 ธ.ค. 2569)
  const base = usePublicBase();
  const qr = zone ? (base ? passUrl(base, token) : null) : token;
  // เลขเข้าอบรม: typed on the login page → "เข้าอบรมและสอบ" (only the yellow pass needs training)
  const codeOf = (v: { code?: string | null }) => (zone && v.code ? v.code : null);
  const anyCode = people.some((v) => codeOf(v));
  return (
    <article id={cardId} className={cx('flex w-full max-w-sm flex-1 flex-col overflow-hidden rounded-3xl bg-white text-left print:shadow-none', card ? card.frame : 'shadow-lg ring-1 ring-slate-200 print:ring-slate-400')}>
      {/* web style (user, 19 ธ.ค. 2569): dark indigo header with the neon glow, the zone colour on a big panel over its edge.
          Plain gradients only — masks and blurs get lost in the saved picture (html-to-image). */}
      <header className={cx('relative overflow-hidden bg-navy-900 px-4 pt-3.5 text-white', card ? 'pb-12' : 'pb-4')}>
        <div className="absolute inset-0" style={{ backgroundImage: 'radial-gradient(circle at 100% 0%, rgb(255 95 168 / 0.6), transparent 45%), radial-gradient(circle at 62% 120%, rgb(109 75 255 / 0.85), transparent 60%), radial-gradient(circle at 0% 100%, rgb(34 211 238 / 0.3), transparent 42%)' }} />
        <div className="absolute inset-0" style={{ backgroundImage: 'linear-gradient(rgb(255 255 255 / 0.06) 1px, transparent 1px), linear-gradient(90deg, rgb(255 255 255 / 0.06) 1px, transparent 1px)', backgroundSize: '22px 22px' }} />
        <div className="relative flex items-center gap-3">
          <Brand className="h-12" onDark />
          <div className="leading-tight">
            <div className="whitespace-nowrap text-base font-bold">บัตรผ่านเข้าพื้นที่</div>
            <div className="text-[11px] text-white/80">บริษัท น้ำตาลสุรินทร์ จำกัด</div>
          </div>
          <span className="accent-text ml-auto whitespace-nowrap text-[10px] font-semibold tracking-[0.2em] max-[400px]:hidden">VISITOR PASS</span>
        </div>
      </header>
      {card && (
        // same height for every colour: name on one line, the gate rule on its own line (user, 18 ธ.ค. 2569)
        <div className={cx('relative mx-3 -mt-9 overflow-hidden rounded-2xl px-4 py-3 shadow-lg shadow-navy-900/20', card.panel)}>
          <div className="absolute inset-0" style={{ backgroundImage: 'radial-gradient(circle at 92% 110%, rgb(255 255 255 / 0.5) 0 22%, transparent 22.5%), radial-gradient(circle at 92% 110%, rgb(255 255 255 / 0.22) 0 38%, transparent 38.5%)' }} />
          <div className="relative flex items-start justify-between gap-3">
            <div className="leading-none">
              <div className="whitespace-nowrap text-[2.2rem] font-black leading-none tracking-tight">{card.name}</div>
              <div className={cx('mt-1.5 text-[11px] font-bold tracking-[0.3em]', card.solidSub)}>{card.en}</div>
            </div>
            <span className={cx('shrink-0 whitespace-nowrap rounded-full px-3 py-1 text-sm font-extrabold', card.pill)}>{card.zone}</span>
          </div>
          <div className="relative mt-2 text-[11px] font-semibold">{zone ? 'เข้าได้: ป้อม 1 · ป้อม 2 เมื่ออบรมผ่าน + จป. อนุญาต' : 'เข้าได้: ป้อม 1 เท่านั้น'}</div>
        </div>
      )}

      <div className="flex-1 bg-white px-4 pt-4">
        {/* one row: company + note on the left, เลขที่ with the status chip under it on the right (user, 18 ธ.ค. 2569) */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <h2 className="break-words text-lg font-bold leading-snug text-navy-800">{org}</h2>
            <p className="text-xs text-slate-600">{note}</p>
          </div>
          <div className="flex shrink-0 flex-col items-end gap-1 pt-0.5">
            <span className="whitespace-nowrap text-[11px] text-slate-500">คำขอ {requestNo}</span>
            {status ?? (
              <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-green-50 px-2 py-0.5 text-[11px] font-semibold text-green-700 ring-1 ring-inset ring-green-200">
                <CheckCircle2 className="h-3.5 w-3.5" /> อนุมัติแล้ว
              </span>
            )}
          </div>
        </div>

        {/* the pass picture is often all the visitor gets, so the reminder is on it (user, 21 ธ.ค. 2569) */}
        <p className="mt-2.5 flex items-center justify-center gap-1.5 rounded-xl bg-navy-900 px-3 py-2 text-center text-[13px] font-bold leading-tight text-white">
          <IdCard className="h-4.5 w-4.5 shrink-0" /> {DONT_FORGET_ID}
        </p>

        {/* QR between four scan corners in the zone colour, like the gate's scan button */}
        <div className="my-3 flex justify-center">
          <div className="relative p-3">
            {['left-0 top-0 border-l-4 border-t-4 rounded-tl-2xl', 'right-0 top-0 border-r-4 border-t-4 rounded-tr-2xl', 'bottom-0 left-0 border-b-4 border-l-4 rounded-bl-2xl', 'bottom-0 right-0 border-b-4 border-r-4 rounded-br-2xl'].map((c) => (
              <span key={c} className={cx('absolute h-9 w-9', c, card?.corner ?? 'border-brand-500')} />
            ))}
            <div className="bg-white p-1">
              {qr ? <QRCodeSVG value={qr} size={152} level="M" fgColor="#120c3a" /> : <div className="h-[152px] w-[152px] animate-pulse rounded bg-slate-100" />}
            </div>
          </div>
        </div>
        {/* reference number for the guard — a ticket with side notches and a "เลขตรวจสอบ" tab, clearly not a plate (user, 18 ธ.ค. 2569) */}
        <div className="relative mx-auto mt-6 max-w-[16rem]">
          <span className="absolute -top-3 left-1/2 z-10 inline-flex -translate-x-1/2 items-center gap-1 whitespace-nowrap rounded-full bg-brand-600 px-3 py-0.5 text-[11px] font-bold text-white shadow-sm ring-2 ring-white">
            <Hash className="h-3.5 w-3.5" /> เลขตรวจสอบ
          </span>
          <div className="relative overflow-hidden rounded-xl bg-brand-50 px-5 pb-1.5 pt-3 text-center ring-1 ring-brand-200">
            <span className="absolute -left-2 top-[42%] h-4 w-4 -translate-y-1/2 rounded-full bg-white ring-1 ring-brand-200" />
            <span className="absolute -right-2 top-[42%] h-4 w-4 -translate-y-1/2 rounded-full bg-white ring-1 ring-brand-200" />
            <div className="font-mono text-[1.75rem] font-bold leading-tight tracking-wider text-navy-800">{checkNo ?? requestNo}</div>
            <div className="mt-1 border-t border-dashed border-brand-200 pt-1 text-[10.5px] leading-tight text-slate-500">{passLabel && <b className="block font-semibold text-slate-700">{passLabel}</b>}สแกน QR ไม่ได้ → บอกเลขนี้กับ รปภ.</div>
          </div>
        </div>
        {plate ? (
          // smaller, under the เลขตรวจสอบ ticket: a real-looking Thai plate (white, black frame, two bolts, province below) with a "ทะเบียนรถ" tab on top (user, 18 ธ.ค. 2569)
          <div className="relative mx-auto mt-6 max-w-[12.5rem]">
            <span className="absolute -top-3 left-1/2 z-10 inline-flex -translate-x-1/2 items-center gap-1 whitespace-nowrap rounded-full bg-navy-900 px-3 py-0.5 text-[10.5px] font-bold text-white shadow-md ring-2 ring-white">
              <Car className="h-3.5 w-3.5" /> ทะเบียนรถ
            </span>
            <div className="rounded-xl bg-gradient-to-b from-slate-200 to-slate-300 p-[3px] shadow-[0_6px_14px_-6px_rgba(15,23,42,0.45)]">
              <div className="relative rounded-[0.6rem] border-[2.5px] border-slate-900 bg-gradient-to-b from-white to-slate-50 px-3 pb-1 pt-2.5 text-center text-slate-900">
                <span className="absolute left-2 top-2 h-1.5 w-1.5 rounded-full bg-slate-300 ring-1 ring-slate-400" />
                <span className="absolute right-2 top-2 h-1.5 w-1.5 rounded-full bg-slate-300 ring-1 ring-slate-400" />
                <div className="break-words text-[1.3rem] font-black leading-none tracking-wider">{splitPlate(plate).main}</div>
                {splitPlate(plate).province && <div className="mt-1 text-[11px] font-bold leading-none tracking-wide text-slate-700">{splitPlate(plate).province}</div>}
              </div>
            </div>
            <p className="mt-1.5 text-center text-[11px] font-medium text-slate-500">ใช้กับรถคันนี้เท่านั้น</p>
          </div>
        ) : null}

        <div className="mt-2 border-t border-slate-100 pt-1.5">
          <div className="mb-0.5 text-[11px] font-medium text-slate-500">{plate ? 'คนในรถคันนี้' : 'ผู้ถือบัตร'}</div>
          {/* 3+ people: names in 2 columns, no job title, so a full van does not make the card twice as long (user, 18 ธ.ค. 2569) */}
          {/* 11+ people: first 8 names + "และอีก N คน" — the guard sees the full list when scanning the QR (user, 18 ธ.ค. 2569) */}
          {people.length > 2 ? (
            <>
            <ol className="grid grid-cols-2 gap-x-3 text-sm">
              {(people.length > PASS_MAX_NAMES ? people.slice(0, PASS_SHOWN_NAMES) : people).map((v, i) => (
                <li key={v.key} className="flex items-start gap-1.5 border-b border-slate-100 py-1" title={v.position ?? undefined}>
                  <span className="w-4 shrink-0 pt-px text-[11px] text-slate-400">{i + 1}</span>
                  <span className="min-w-0 flex-1 text-[12px] font-medium leading-tight text-slate-800">{v.fullName}{codeOf(v) && <span className="mt-0.5 block font-mono text-[11px] font-bold tracking-wider text-brand-700">อบรม {codeOf(v)}</span>}</span>
                </li>
              ))}
            </ol>
            {people.length > PASS_MAX_NAMES && (
              <p className="mt-1 rounded-md bg-slate-50 px-2 py-1 text-center text-[12px] text-slate-600">
                <b className="text-slate-800">และอีก {people.length - PASS_SHOWN_NAMES} คน</b> · รวม {people.length} คน — รายชื่อเต็มดูได้เมื่อสแกน QR
              </p>
            )}
            </>
          ) : (
            <ol className="divide-y divide-slate-100 text-sm">
              {people.map((v, i) => (
                <li key={v.key} className="flex items-start gap-2 py-1">
                  <span className="w-5 shrink-0 pt-0.5 text-xs text-slate-400">{i + 1}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[13px] font-medium leading-tight text-slate-800">{v.fullName}{v.position && <span className="text-[11px] font-normal text-slate-500"> · {v.position}</span>}</span>
                  </span>
                  {codeOf(v) && (
                    <span className="shrink-0 text-right leading-tight">
                      <span className="block text-[10px] text-slate-500">เลขเข้าอบรม</span>
                      <span className="font-mono text-[15px] font-bold tracking-widest text-brand-700">{codeOf(v)}</span>
                    </span>
                  )}
                </li>
              ))}
            </ol>
          )}
        </div>

        {anyCode && (
          <p className="mt-1.5 rounded-lg bg-brand-50 px-2.5 py-1.5 text-[11.5px] leading-snug text-brand-800 ring-1 ring-inset ring-brand-100">
            {/* the address itself, so the driver knows where to go (user, 23 ธ.ค. 2569) */}
            <b>อบรมก่อนเข้าโซนโรงงาน:</b> เปิด <b className="whitespace-nowrap font-mono">{base ? `${base.replace(/^https?:\/\//, '')}/train` : 'หน้าเว็บระบบ'}</b> แล้วใส่เลขเข้าอบรมของคุณ (หรือสแกน QR ด้วยกล้องมือถือ)
          </p>
        )}
        <dl className="mt-1 divide-y divide-slate-100 border-t border-slate-100">{rows}</dl>
      </div>

      <footer className="mt-3 flex items-center justify-between gap-2 border-t border-dashed border-brand-200 bg-brand-50/60 px-4 py-2">
        <span className={cx('inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold', photoRequested ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-700')}>
          {photoRequested ? <Camera className="h-4 w-4" /> : <CameraOff className="h-4 w-4" />}
          {photoRequested ? 'อนุญาตถ่ายภาพ' : 'ห้ามถ่ายภาพ'}
        </span>
        {risk && (
          <span className={cx('rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset', RISK_CHIP[risk])}>
            ความเสี่ยง{RISK_LABEL[risk]}
          </span>
        )}
      </footer>
      {card && <div className={cx('h-2.5', card.band)} />}
    </article>
  );
}
