import { dateOnly } from './dates';
import { normalizeIdCard, validIdCard } from './idcard';

/**
 * Who a training pass belongs to (stored in the training tables' `idCardNo` column).
 * Since 12 ธ.ค. 2569 the form asks for name + birth date instead of the ID number, so a person is
 * "P:<name>|<YYYY-MM-DD>"; older visitors without a birth date keep their normalized ID number.
 * Same rule in web/lib/person-key.ts — keep them identical.
 */
export function personKeyOf(fullName: string, birthDate: string): string {
  return `P:${fullName.normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase()}|${birthDate}`;
}

export function personKey(v: { fullName: string; birthDate?: Date | null; idCardNo?: string | null }): string {
  if (v.birthDate) return personKeyOf(v.fullName, dateOnly(v.birthDate));
  return v.idCardNo ? normalizeIdCard(v.idCardNo) : '';
}

/** A key sent by the browser: a name+birth-date key or an ID number (normalized). '' when invalid. */
export function cleanKey(raw: string): string {
  const s = (raw ?? '').trim();
  if (s.startsWith('P:')) return /^P:.{1,150}\|\d{4}-\d{2}-\d{2}$/.test(s) ? s : '';
  const id = normalizeIdCard(s);
  return validIdCard(id) ? id : '';
}

/** Age in whole years on today's date (Bangkok). */
export function ageFrom(birth: string, today: string): number {
  const [y, m, d] = birth.split('-').map(Number);
  const [ty, tm, td] = today.split('-').map(Number);
  return ty - y - (tm < m || (tm === m && td < d) ? 1 : 0);
}

/** 6-digit code not used by anyone else on the same request. */
export function newTrainingCode(taken: Set<string>): string {
  for (;;) {
    const c = String(100000 + Math.floor(Math.random() * 900000));
    if (!taken.has(c)) { taken.add(c); return c; }
  }
}

/**
 * Name without the title, spaces and case — to tell whether the head of the party (ชื่อผู้ขออนุญาต) is in the visitor list
 * (user, 12 ธ.ค. 2569: the head takes the quiz like everyone else). Same in api/src/common/person-key.ts and web/lib/person-key.ts.
 */
const TITLE_RE = /^(นางสาว|น\.ส\.|นาง|นาย|ด\.ช\.|ด\.ญ\.|ดร\.|mrs\.?|mr\.?|ms\.?|miss|dr\.?)\s*/i;
export function nameKey(s: string): string {
  return s.normalize('NFC').trim().replace(TITLE_RE, '').replace(/\s+/g, '').toLowerCase();
}
