import type { RequestStatus, RiskLevel, RoleCode } from './types';

export const STATUS_LABEL: Record<RequestStatus, string> = {
  DRAFT: 'ร่าง',
  PENDING_SAFETY: 'รอ จป. ประเมิน',
  PENDING_HR: 'รอผู้จัดการฝ่าย HR อนุมัติ',
  PENDING_APPROVAL: 'รอผู้จัดการฝ่ายอนุมัติ',
  APPROVED: 'อนุมัติแล้ว',
  IN_PROGRESS: 'อยู่ในพื้นที่',
  COMPLETED: 'เสร็จสิ้น',
  RETURNED: 'ส่งกลับแก้ไข',
  REJECTED: 'ไม่อนุมัติ',
  CANCELLED: 'ยกเลิก',
  EXPIRED: 'หมดอายุ',
};

export const STATUS_STYLE: Record<RequestStatus, string> = {
  DRAFT: 'bg-slate-100 text-slate-600 ring-slate-200',
  PENDING_SAFETY: 'bg-amber-50 text-amber-700 ring-amber-200',
  PENDING_APPROVAL: 'bg-amber-50 text-amber-700 ring-amber-200',
  PENDING_HR: 'bg-amber-50 text-amber-700 ring-amber-200',
  APPROVED: 'bg-green-50 text-green-700 ring-green-200',
  IN_PROGRESS: 'bg-blue-50 text-blue-700 ring-blue-200',
  COMPLETED: 'bg-teal-50 text-teal-700 ring-teal-200',
  RETURNED: 'bg-orange-50 text-orange-700 ring-orange-200',
  REJECTED: 'bg-red-50 text-red-700 ring-red-200',
  CANCELLED: 'bg-slate-100 text-slate-600 ring-slate-200',
  EXPIRED: 'bg-slate-100 text-slate-600 ring-slate-200',
};

export const RISK_LABEL: Record<RiskLevel, string> = { LOW: 'ต่ำ', MEDIUM: 'ปานกลาง', HIGH: 'สูง' };
export const RISK_STYLE: Record<RiskLevel, string> = {
  LOW: 'bg-green-50 text-green-700 ring-green-200',
  MEDIUM: 'bg-amber-50 text-amber-700 ring-amber-200',
  HIGH: 'bg-red-50 text-red-700 ring-red-200',
};

export const RESULT_LABEL = {
  PASS: 'อนุญาตเข้าพื้นที่ได้',
  CONDITIONAL: 'อนุญาตแบบมีเงื่อนไข',
  REJECT: 'ไม่อนุญาต',
  RETURN: 'ส่งกลับแก้ไข',
} as const;

export const ROLE_LABEL: Record<RoleCode, string> = {
  REQUESTER: 'ผู้ขออนุญาต',
  SAFETY: 'จป. (ผู้ประเมินความเสี่ยง)',
  APPROVER: 'ผู้จัดการฝ่าย (ผู้อนุมัติ)',
  HR: 'ผู้จัดการฝ่ายบริหารทรัพยากรบุคคล',
  SECURITY: 'รปภ.',
  CLERK: 'ธุรการ',
  TRACKER: 'ผู้ติดตามคำขอ',
  ADMIN: 'ผู้ดูแลระบบ',
};

export const ACTION_LABEL: Record<string, string> = {
  CREATE: 'สร้างคำขอ',
  SUBMIT: 'ส่งคำขอ',
  RESUBMIT: 'ส่งคำขออีกครั้ง',
  PASS: 'ประเมินความเสี่ยงผ่าน',
  APPROVE: 'อนุมัติ',
  REJECT: 'ไม่อนุมัติ',
  RETURN: 'ส่งกลับแก้ไข',
  CANCEL: 'ยกเลิกคำขอ',
  ENTER: 'เริ่มเข้าพื้นที่',
  EXPIRE: 'หมดอายุ',
  COMPLETE: 'ปิดคำขอ',
  EXTEND: 'ขยายวัน/เวลา',
};

export const STEP_LABEL = { REQUESTER: 'ผู้ขออนุญาต', SAFETY: 'จป.', APPROVER: 'ผู้จัดการฝ่าย', HR: 'ผู้จัดการฝ่าย HR', SYSTEM: 'ระบบ' };

/** Date-only values come back as UTC midnight; format them without shifting the day. */
export function fmtDate(value: string | null | undefined, month: 'short' | 'long' = 'short') {
  if (!value) return '-';
  return new Intl.DateTimeFormat('th-TH', { day: 'numeric', month, year: 'numeric', timeZone: 'UTC' }).format(
    new Date(value),
  );
}

export function fmtDateTime(value: string | null | undefined) {
  if (!value) return '-';
  return new Intl.DateTimeFormat('th-TH', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Bangkok',
  }).format(new Date(value));
}

export function fmtTime(value: string | null | undefined) {
  if (!value) return '-';
  return new Intl.DateTimeFormat('th-TH', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Bangkok' }).format(
    new Date(value),
  );
}

/** Daily window of a request. Cards made by the visitors themselves run all day once they last longer than a day. */
export const isAllDay = (r: { timeFrom: string; timeTo: string }) => r.timeFrom === '00:00' && r.timeTo === '23:59';
export const fmtWindow = (r: { timeFrom: string; timeTo: string }) => (isAllDay(r) ? 'ทั้งวัน' : `${r.timeFrom}–${r.timeTo} น.`);

export function fmtVisitDate(r: { visitDateFrom: string; visitDateTo: string }) {
  return r.visitDateFrom.slice(0, 10) === r.visitDateTo.slice(0, 10)
    ? fmtDate(r.visitDateFrom)
    : `${fmtDate(r.visitDateFrom)} – ${fmtDate(r.visitDateTo)}`;
}

export function todayIso() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date());
}

export function fileSize(bytes: number) {
  return bytes < 1024 * 1024 ? `${Math.ceil(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
