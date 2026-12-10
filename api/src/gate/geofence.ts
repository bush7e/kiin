import { BadRequestException } from '@nestjs/common';
import { GateKind } from '@prisma/client';
import { Type } from 'class-transformer';
import { IsNumber, IsOptional, Max, Min } from 'class-validator';
import type { AuthUser } from '../common/auth';
import { PrismaService } from '../common/prisma.service';

/**
 * พื้นที่ป้อม (geofence, user's request 9 ธ.ค. 2569): a guard may record entries / exits only while their phone is inside the circle of
 * ป้อม 1 or ป้อม 2. Any guard may work at either gate (shift swaps) — the gate of each scan is the one the phone is in, decided on the
 * server from the coordinates sent with the action. Admin sets centre + radius per gate and the on/off switch (ตั้งค่าระบบ → ป้อม รปภ.).
 * Stored as JSON in `system_settings` key below. ADMIN is not checked (testing / emergencies); the log then says "ไม่ได้ตรวจตำแหน่ง".
 * A phone can fake GPS — this stops recording from home / elsewhere, not a determined cheat.
 */
const KEY = 'gate.geofence';

/** Readings worse than this are refused ("ลองออกไปที่โล่ง") instead of guessing the gate. */
export const MAX_ACCURACY_M = 150;
export const MIN_RADIUS_M = 20;
export const MAX_RADIUS_M = 2000;

export type GatePoint = { lat: number; lng: number; radius: number };
export type Geofence = { enabled: boolean; gates: Record<GateKind, GatePoint | null> };

const EMPTY: Geofence = { enabled: false, gates: { ENTRANCE: null, FACTORY: null } };

/** Coordinates the phone sends with every gate action (all optional in the DTO; required only while the switch is on). */
export class GeoDto {
  @IsOptional() @Type(() => Number) @IsNumber() @Min(-90) @Max(90) lat?: number;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(-180) @Max(180) lng?: number;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) accuracy?: number;
}

function validPoint(p: unknown): GatePoint | null {
  if (!p || typeof p !== 'object') return null;
  const { lat, lng, radius } = p as Record<string, unknown>;
  if (typeof lat !== 'number' || typeof lng !== 'number' || typeof radius !== 'number') return null;
  if (!(Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && radius >= MIN_RADIUS_M && radius <= MAX_RADIUS_M)) return null;
  return { lat, lng, radius: Math.round(radius) };
}

export async function loadGeofence(prisma: PrismaService): Promise<Geofence> {
  const row = await prisma.systemSetting.findUnique({ where: { key: KEY } });
  if (!row) return EMPTY;
  try {
    const raw = JSON.parse(row.value) as { enabled?: unknown; gates?: Record<string, unknown> };
    return {
      enabled: raw.enabled === true,
      gates: { ENTRANCE: validPoint(raw.gates?.ENTRANCE), FACTORY: validPoint(raw.gates?.FACTORY) },
    };
  } catch {
    return EMPTY;
  }
}

/** Validates and saves; refuses to switch on before both gates are pinned. */
export async function saveGeofence(prisma: PrismaService, input: { enabled?: unknown; gates?: Record<string, unknown> }) {
  const gates: Geofence['gates'] = { ENTRANCE: null, FACTORY: null };
  for (const g of ['ENTRANCE', 'FACTORY'] as const) {
    const raw = input.gates?.[g];
    if (raw == null) continue;
    const p = validPoint(raw);
    if (!p) throw new BadRequestException(`พิกัดหรือรัศมีของ${g === 'ENTRANCE' ? 'ป้อม 1' : 'ป้อม 2'}ไม่ถูกต้อง (รัศมี ${MIN_RADIUS_M}–${MAX_RADIUS_M} ม.)`);
    gates[g] = p;
  }
  const enabled = input.enabled === true;
  if (enabled && (!gates.ENTRANCE || !gates.FACTORY)) throw new BadRequestException('ต้องปักหมุดทั้งป้อม 1 และป้อม 2 ก่อนเปิดการตรวจตำแหน่ง');
  const value: Geofence = { enabled, gates };
  await prisma.systemSetting.upsert({ where: { key: KEY }, create: { key: KEY, value: JSON.stringify(value) }, update: { value: JSON.stringify(value) } });
  return value;
}

/** Great-circle distance in metres. */
export function distanceM(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const R = 6_371_000;
  const rad = (x: number) => (x * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export const GATE_SHORT: Record<GateKind, string> = { ENTRANCE: 'ป้อม 1', FACTORY: 'ป้อม 2' };

/** Where a reading puts the guard: the nearest gate whose circle contains it, or null (with the nearest one for the message). */
export function locate(fence: Geofence, at: { lat: number; lng: number }) {
  let inside: { gate: GateKind; distance: number } | null = null;
  let nearest: { gate: GateKind; distance: number } | null = null;
  for (const g of ['ENTRANCE', 'FACTORY'] as const) {
    const p = fence.gates[g];
    if (!p) continue;
    const d = distanceM(at, p);
    if (!nearest || d < nearest.distance) nearest = { gate: g, distance: d };
    if (d <= p.radius && (!inside || d < inside.distance)) inside = { gate: g, distance: d };
  }
  return { inside, nearest };
}

export type GateLocation = { gate: GateKind; geoChecked: boolean; geoLat: number | null; geoLng: number | null; geoAccuracyM: number | null; geoDistanceM: number | null };

/**
 * The gate an action is recorded at. Switch on + not ADMIN → from the coordinates (refused outside every circle);
 * otherwise the old rule: the guard's assigned gate, else the one picked on screen.
 */
export async function resolveGate(
  prisma: PrismaService,
  user: AuthUser,
  picked: GateKind | undefined,
  geo: GeoDto,
): Promise<GateLocation> {
  const fence = await loadGeofence(prisma);
  if (!fence.enabled || user.roles.includes('ADMIN')) {
    const me = await prisma.user.findUniqueOrThrow({ where: { id: user.id }, select: { gate: true } });
    // With the switch on, an admin works like an unassigned guard: the gate picked on screen.
    const gate = (fence.enabled ? picked ?? me.gate : me.gate ?? picked) ?? null;
    if (!gate) throw new BadRequestException('กรุณาเลือกป้อมที่ประจำอยู่ก่อนบันทึก');
    return { gate, geoChecked: false, geoLat: null, geoLng: null, geoAccuracyM: null, geoDistanceM: null };
  }
  if (geo.lat == null || geo.lng == null) throw new BadRequestException('ไม่ได้รับตำแหน่งของเครื่อง — เปิด GPS และอนุญาตให้เว็บใช้ตำแหน่ง แล้วลองอีกครั้ง');
  const accuracy = geo.accuracy ?? null;
  if (accuracy != null && accuracy > MAX_ACCURACY_M) throw new BadRequestException(`สัญญาณ GPS ยังไม่แม่นพอ (คลาด ~${Math.round(accuracy)} ม.) — ลองออกไปที่โล่งสักครู่แล้วลองใหม่`);
  const at = { lat: geo.lat, lng: geo.lng };
  const { inside, nearest } = locate(fence, at);
  if (!inside) {
    const where = nearest ? ` (ห่าง${GATE_SHORT[nearest.gate]} ${fmtDistance(nearest.distance)})` : '';
    throw new BadRequestException(`คุณอยู่นอกพื้นที่ป้อม${where} — สแกน / พิมพ์ค้นหา / บันทึกเข้า-ออกได้เฉพาะเมื่ออยู่ที่ป้อม 1 หรือป้อม 2`);
  }
  return {
    gate: inside.gate,
    geoChecked: true,
    geoLat: geo.lat,
    geoLng: geo.lng,
    geoAccuracyM: accuracy == null ? null : Math.round(accuracy),
    geoDistanceM: Math.round(inside.distance),
  };
}

export function fmtDistance(m: number) {
  return m >= 1000 ? `${(m / 1000).toFixed(1)} กม.` : `${Math.round(m)} ม.`;
}
