'use client';

import { useCallback, useEffect, useState } from 'react';
import { stripBase, withBase } from './base-path';
import { syncClock } from './clock';

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

type Body = Record<string, unknown> | unknown[] | FormData;

export async function api<T = unknown>(path: string, init: { method?: string; body?: Body } = {}): Promise<T> {
  const isForm = init.body instanceof FormData;
  const res = await fetch(withBase(`/api${path}`), {
    method: init.method ?? (init.body ? 'POST' : 'GET'),
    headers: init.body && !isForm ? { 'Content-Type': 'application/json' } : undefined,
    body: isForm ? (init.body as FormData) : init.body ? JSON.stringify(init.body) : undefined,
    credentials: 'same-origin',
  });
  syncClock(res.headers.get('date'));

  if (res.status === 401 && !path.startsWith('/auth/login')) {
    // next = path without the base path: the login page hands it to router.replace(), which adds the base path itself
    const next = encodeURIComponent(stripBase(location.pathname) + location.search);
    location.href = withBase(`/login?next=${next}`);
    throw new ApiError(401, 'กรุณาเข้าสู่ระบบ');
  }
  if (!res.ok) {
    let message = 'เกิดข้อผิดพลาด กรุณาลองใหม่';
    try {
      const data = await res.json();
      message = Array.isArray(data.message) ? data.message.join(', ') : (data.message ?? message);
    } catch {}
    throw new ApiError(res.status, message);
  }
  const text = await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

/** Fetch on mount and whenever `path` changes. Pass null to skip. */
export function useApi<T>(path: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(!!path);

  const load = useCallback(async () => {
    if (!path) return;
    setLoading(true);
    try {
      setData(await api<T>(path));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [path]);

  useEffect(() => {
    void load();
  }, [load]);

  return { data, error, loading, reload: load, setData };
}
