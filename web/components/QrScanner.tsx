'use client';

import { useEffect, useId, useRef, useState } from 'react';

/** Camera QR scanner. Needs HTTPS (or localhost) for camera access in the browser. */
export function QrScanner({ onScan }: { onScan: (text: string) => void }) {
  const id = useId().replace(/:/g, '');
  const [error, setError] = useState<string | null>(null);
  const onScanRef = useRef(onScan);
  onScanRef.current = onScan;

  useEffect(() => {
    let scanner: import('html5-qrcode').Html5Qrcode | null = null;
    let stopped = false;
    (async () => {
      const { Html5Qrcode } = await import('html5-qrcode');
      if (stopped) return;
      scanner = new Html5Qrcode(`qr-${id}`);
      try {
        await scanner.start(
          { facingMode: 'environment' },
          { fps: 10, qrbox: { width: 240, height: 240 } },
          (text) => onScanRef.current(text),
          () => undefined,
        );
      } catch {
        setError('เปิดกล้องไม่ได้ กรุณาอนุญาตการใช้กล้อง หรือพิมพ์เลขที่บนบัตรแทน');
      }
    })();
    return () => {
      stopped = true;
      if (scanner?.isScanning) void scanner.stop().then(() => scanner?.clear());
    };
  }, [id]);

  return (
    <div>
      <div id={`qr-${id}`} className="overflow-hidden rounded-lg bg-black" />
      {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
    </div>
  );
}
