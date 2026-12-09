'use client';

import { useEffect, useSyncExternalStore } from 'react';

/** พื้นที่ป้อม (geofence) — the phone's position for the gate page and the admin pin tool. The server re-checks everything (api/src/gate/geofence.ts). */

export type GateKey = 'ENTRANCE' | 'FACTORY';
export type GatePoint = { lat: number; lng: number; radius: number };
export type Fence = { enabled: boolean; gates: Record<GateKey, GatePoint | null> };
export type Fix = { lat: number; lng: number; accuracy: number; at: number };
export type GeoState = { status: 'idle' | 'waiting' | 'ok' | 'denied' | 'unsupported' | 'error'; fix: Fix | null; message?: string };

export const GATE_SHORT: Record<GateKey, string> = { ENTRANCE: 'ป้อม 1', FACTORY: 'ป้อม 2' };

export function distanceM(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const R = 6_371_000;
  const rad = (x: number) => (x * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export const fmtDistance = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(1)} กม.` : `${Math.round(m)} ม.`);

/** Same rule as the server: the nearest gate whose circle contains the point. */
export function locate(fence: Fence, at: { lat: number; lng: number }) {
  let inside: { gate: GateKey; distance: number } | null = null;
  let nearest: { gate: GateKey; distance: number } | null = null;
  for (const g of ['ENTRANCE', 'FACTORY'] as const) {
    const p = fence.gates[g];
    if (!p) continue;
    const d = distanceM(at, p);
    if (!nearest || d < nearest.distance) nearest = { gate: g, distance: d };
    if (d <= p.radius && (!inside || d < inside.distance)) inside = { gate: g, distance: d };
  }
  return { inside, nearest };
}

/** Parses "14.8812, 103.4931" (as copied from Google Maps) into a point. */
export function parseLatLng(s: string): { lat: number; lng: number } | null {
  const m = /^\s*(-?\d+(?:\.\d+)?)\s*[,\s]\s*(-?\d+(?:\.\d+)?)\s*$/.exec(s);
  if (!m) return null;
  const lat = Number(m[1]);
  const lng = Number(m[2]);
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
}

function errorText(e: GeolocationPositionError) {
  if (e.code === e.PERMISSION_DENIED) return 'เบราว์เซอร์ไม่อนุญาตให้ใช้ตำแหน่ง — กดรูปกุญแจหน้าที่อยู่เว็บ → อนุญาต "ตำแหน่ง" แล้วโหลดหน้าใหม่';
  if (e.code === e.POSITION_UNAVAILABLE) return 'หาตำแหน่งไม่ได้ — เปิด GPS / ตำแหน่ง ของมือถือ';
  return 'หาตำแหน่งไม่ทันเวลา — ลองออกไปที่โล่ง';
}

// ---- one shared watcher for the whole page ----
let state: GeoState = { status: 'idle', fix: null };
const listeners = new Set<() => void>();
let users = 0;
let watchId: number | null = null;
let poll: ReturnType<typeof setInterval> | null = null;

function set(next: GeoState) {
  state = next;
  listeners.forEach((l) => l());
}

function onPos(p: GeolocationPosition) {
  set({ status: 'ok', fix: { lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy, at: Date.now() } });
}
function onErr(e: GeolocationPositionError) {
  // Keep a recent good fix on a timeout; a denial always wins.
  if (e.code !== e.PERMISSION_DENIED && state.fix && Date.now() - state.fix.at < 120_000) return;
  set({ status: e.code === e.PERMISSION_DENIED ? 'denied' : 'error', fix: e.code === e.PERMISSION_DENIED ? null : state.fix, message: errorText(e) });
}

const OPTS: PositionOptions = { enableHighAccuracy: true, maximumAge: 10_000, timeout: 20_000 };

function start() {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    set({ status: 'unsupported', fix: null, message: 'เครื่องนี้หาตำแหน่งไม่ได้ — ใช้มือถือที่มี GPS เปิดหน้านี้ผ่าน https' });
    return;
  }
  if (state.status === 'idle') set({ status: 'waiting', fix: null });
  watchId = navigator.geolocation.watchPosition(onPos, onErr, OPTS);
  // A phone that stands still may not report again; ask every 20 s so the fix stays fresh.
  poll = setInterval(() => navigator.geolocation.getCurrentPosition(onPos, onErr, OPTS), 20_000);
}
function stop() {
  if (watchId != null) navigator.geolocation.clearWatch(watchId);
  if (poll) clearInterval(poll);
  watchId = null;
  poll = null;
}

/** Ask again (e.g. after the guard allowed location in the browser). */
export function retryGeo() {
  stop();
  set({ status: 'waiting', fix: null });
  if (users > 0) start();
}

/** Watches the position while `active`; every caller shares one watcher. */
export function useGeoWatch(active: boolean): GeoState {
  useEffect(() => {
    if (!active) return;
    if (users++ === 0) start();
    return () => {
      if (--users === 0) stop();
    };
  }, [active]);
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
    () => state,
  );
}

/** Coordinates to send with a gate action (empty when there is no reading; the server then refuses if it needs one). */
export function geoBody(): { lat?: number; lng?: number; accuracy?: number } {
  const f = state.fix;
  if (!f || Date.now() - f.at > 120_000) return {};
  return { lat: f.lat, lng: f.lng, accuracy: Math.round(f.accuracy) };
}

/** Admin pin tool: read GPS for `ms` and keep the most accurate reading. */
export function bestFix(ms = 10_000, onProgress?: (f: Fix) => void): Promise<Fix> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('เครื่องนี้หาตำแหน่งไม่ได้'));
    let best: Fix | null = null;
    const id = navigator.geolocation.watchPosition(
      (p) => {
        const f = { lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy, at: Date.now() };
        if (!best || f.accuracy < best.accuracy) best = f;
        onProgress?.(best);
      },
      (e) => {
        if (e.code === e.PERMISSION_DENIED) {
          navigator.geolocation.clearWatch(id);
          clearTimeout(t);
          reject(new Error(errorText(e)));
        }
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: ms },
    );
    const t = setTimeout(() => {
      navigator.geolocation.clearWatch(id);
      if (best) resolve(best);
      else reject(new Error('หาตำแหน่งไม่ได้ภายในเวลาที่กำหนด — เปิด GPS แล้วลองที่โล่ง'));
    }, ms);
  });
}
