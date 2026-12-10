'use client';

import { Download, Smartphone } from 'lucide-react';
import { useEffect, useState } from 'react';
import { cx, Modal } from './ui';

/** The browser's "install" event (Chrome / Edge on Android and desktop; not available on iPhone Safari). */
type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> };

/**
 * "ติดตั้งแอปบนมือถือ" — puts an icon of this site on the phone's home screen so it opens full-screen like an app (PWA; manifest in app/manifest.ts).
 * Android Chrome: one tap shows the browser's install box. iPhone: Safari has no such box, so we show the 3 steps. Hidden once installed.
 * Needs HTTPS (or localhost) — on plain http the browser only offers a plain shortcut, not the app install.
 */
export function InstallApp({ className }: { className?: string }) {
  const [evt, setEvt] = useState<InstallEvent | null>(null);
  const [installed, setInstalled] = useState(true); // hidden until we know
  const [help, setHelp] = useState(false);
  const [ios, setIos] = useState(false);

  useEffect(() => {
    const standalone = window.matchMedia('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true;
    setInstalled(standalone);
    setIos(/iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setEvt(e as InstallEvent);
    };
    const onInstalled = () => {
      setInstalled(true);
      setEvt(null);
    };
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  if (installed) return null;

  async function click() {
    if (evt) {
      await evt.prompt();
      const { outcome } = await evt.userChoice;
      if (outcome === 'accepted') setInstalled(true);
      setEvt(null);
    } else {
      setHelp(true);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => void click()}
        className={cx('flex w-full items-center gap-3 rounded-xl bg-white/10 px-3 py-2.5 text-sm font-medium text-white ring-1 ring-white/15 transition hover:bg-white/20', className)}
      >
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/15"><Download className="h-4 w-4" /></span>
        <span className="flex-1 text-left">ติดตั้งแอปบนมือถือ</span>
      </button>

      <Modal open={help} title="ติดตั้งแอปบนมือถือ" onClose={() => setHelp(false)}>
        <div className="space-y-4 text-sm text-slate-700">
          <p className="flex items-center gap-2 text-slate-600"><Smartphone className="h-5 w-5 shrink-0 text-brand-600" /> จะได้ไอคอนบนหน้าจอมือถือ แตะแล้วเข้าระบบได้ทันที เหมือนแอป</p>
          {ios ? (
            <ol className="list-decimal space-y-2 pl-5">
              <li>เปิดหน้านี้ด้วย <b>Safari</b> (ไม่ใช่ Chrome ใน iPhone)</li>
              <li>แตะปุ่ม <b>แชร์</b> (สี่เหลี่ยมมีลูกศรชี้ขึ้น) ที่แถบด้านล่าง</li>
              <li>เลื่อนลงแล้วแตะ <b>เพิ่มไปยังหน้าจอโฮม</b> → <b>เพิ่ม</b></li>
            </ol>
          ) : (
            <ol className="list-decimal space-y-2 pl-5">
              <li>เปิดหน้านี้ด้วย <b>Chrome</b></li>
              <li>แตะเมนู <b>⋮</b> (จุดสามจุด) มุมขวาบน</li>
              <li>แตะ <b>ติดตั้งแอป</b> หรือ <b>เพิ่มลงในหน้าจอหลัก</b> → <b>ติดตั้ง</b></li>
            </ol>
          )}
          <p className="rounded-xl bg-amber-50 p-3 text-xs text-amber-800 ring-1 ring-amber-200">
            ถ้าไม่เห็นตัวเลือกติดตั้ง แปลว่าเว็บยังไม่ได้เปิดผ่าน https ที่เชื่อถือได้ — แจ้งผู้ดูแลระบบ (IT)
          </p>
          <button type="button" onClick={() => setHelp(false)} className="w-full rounded-xl bg-brand-600 py-3 text-base font-semibold text-white">เข้าใจแล้ว</button>
        </div>
      </Modal>
    </>
  );
}
