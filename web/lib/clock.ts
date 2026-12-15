'use client';

import { useEffect, useState } from 'react';

/** Server time minus this device's time, so countdowns are right even on a PC / phone whose clock is wrong. */
let offset = 0;

/** Called on every API reply with its `Date` header (1 s precision; differences under 3 s are ignored to avoid jitter). */
export function syncClock(header: string | null) {
  const server = header ? Date.parse(header) : NaN;
  if (isNaN(server)) return;
  const diff = server + 500 - Date.now();
  offset = Math.abs(diff) < 3000 ? 0 : Math.abs(diff - offset) < 3000 ? offset : diff;
}

/** Server time now in ms, re-rendering the caller every second while `on`. */
export function useNow(on = true) {
  const [now, setNow] = useState(() => Date.now() + offset);
  useEffect(() => {
    if (!on) return;
    const tick = () => setNow(Date.now() + offset);
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [on]);
  return now;
}

/** 34:05, or 1:02:09 from one hour up. */
export function fmtClock(sec: number) {
  const s = Math.max(0, Math.floor(sec)), h = Math.floor(s / 3600), two = (n: number) => String(n).padStart(2, '0');
  return h ? `${h}:${two(Math.floor((s % 3600) / 60))}:${two(s % 60)}` : `${two(Math.floor(s / 60))}:${two(s % 60)}`;
}
