'use client';

/**
 * The address visitors' phones can open (PUBLIC_URL / the tunnel, from GET /training/base), else this page's own address.
 * Used for QR codes that a visitor scans with their own camera: the pass QR and the training QR at ป้อม 2 (user, 23 ธ.ค. 2569).
 */
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { BASE_PATH } from '@/lib/base-path';

let cached: Promise<string> | null = null;

function load() {
  cached ??= api<{ baseUrl: string | null }>('/training/base')
    .then((r) => r.baseUrl ?? window.location.origin + BASE_PATH)
    .catch(() => window.location.origin + BASE_PATH);
  return cached;
}

/** null while loading — callers wait, so a saved pass never carries the wrong address. */
export function usePublicBase() {
  const [base, setBase] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void load().then((b) => live && setBase(b));
    return () => {
      live = false;
    };
  }, []);
  return base;
}

/** The pass QR: a link, so a phone camera opens /p/<token> (training); the guards' scanner keeps only the last part = the token. */
export const passUrl = (base: string, token: string) => `${base}/p/${encodeURIComponent(token)}`;
