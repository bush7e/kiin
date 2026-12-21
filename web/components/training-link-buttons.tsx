'use client';

import { Check, Copy, QrCode, Share2 } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useEffect, useState } from 'react';
import { copyText } from '@/components/training';
import { cx, Modal } from '@/components/ui';
import { BASE_PATH, withBase } from '@/lib/base-path';

/** Send one person their own training link (user 18 ธ.ค. 2569: more than one person in the car, each does it on their own phone).
 *  "ส่งลิงก์" opens the phone's share sheet (LINE, Messenger…) — only where the browser can share (https on a phone);
 *  "คัดลอกลิงก์" copies the link (it carries the person's code).
 *  `qr` = on a computer also a QR, to go on with a phone (user, 21 ธ.ค. 2569: คอม / มือถือ). `lanUrl` replaces localhost on the developer's machine. */
export function TrainingLinkButtons({ name, code, path, qr, lanUrl }: { name: string; code: string; path: string; qr?: boolean; lanUrl?: string | null }) {
  const [canShare, setCanShare] = useState(false);
  const [copied, setCopied] = useState(false);
  const [showQr, setShowQr] = useState(false);
  useEffect(() => setCanShare(typeof navigator.share === 'function'), []);
  const url = () => (lanUrl && /^(localhost|127\.)/.test(window.location.hostname) ? lanUrl + BASE_PATH + path : window.location.origin + withBase(path));
  const share = async () => {
    const text = `อบรมความปลอดภัย บริษัท น้ำตาลสุรินทร์ จำกัด\nสำหรับ ${name} · รหัสอบรม ${code}\nเปิดลิงก์แล้วดูคลิปและทำแบบทดสอบ:`;
    try { await navigator.share({ title: 'อบรมความปลอดภัย', text, url: url() }); } catch { /* cancelled */ }
  };
  const copy = async () => { if (await copyText(url())) { setCopied(true); setTimeout(() => setCopied(false), 2000); } };
  const look = 'items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-brand-200 bg-white px-3 py-2 text-sm font-semibold text-brand-700 hover:bg-brand-50';
  const btn = `inline-flex ${look}`;
  return (
    <>
      {canShare && <button type="button" onClick={() => void share()} className={btn}><Share2 className="h-4 w-4" /> ส่งลิงก์</button>}
      <button type="button" onClick={() => void copy()} className={cx(btn, !canShare && 'col-span-2', copied && 'border-green-300 bg-green-50 text-green-700')}>
        {copied ? <><Check className="h-4 w-4" /> คัดลอกแล้ว</> : <><Copy className="h-4 w-4" /> คัดลอกลิงก์</>}
      </button>
      {qr && <button type="button" onClick={() => setShowQr(true)} className={`hidden sm:inline-flex ${look}`}><QrCode className="h-4 w-4" /> ทำบนมือถือ</button>}
      {showQr && (
        <Modal open title="สแกนเพื่ออบรมบนมือถือ" onClose={() => setShowQr(false)}>
          <div className="text-center">
            <div className="font-semibold text-navy-800">{name}</div>
            <QRCodeSVG value={url()} size={240} marginSize={2} className="mx-auto mt-3 rounded-2xl ring-1 ring-slate-200" />
            <p className="mt-3 text-sm text-slate-600">เปิดกล้องมือถือสแกน QR นี้ · รหัสอบรม <b className="font-mono tracking-widest text-slate-800">{code}</b></p>
            <p className="mt-1 text-xs text-slate-500">QR นี้ใช้อบรมเท่านั้น ไม่ใช่ QR เข้าพื้นที่</p>
          </div>
        </Modal>
      )}
    </>
  );
}
