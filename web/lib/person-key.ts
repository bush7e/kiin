/**
 * Who a training pass belongs to — same rule as api/src/common/person-key.ts (keep them identical).
 * New requests: "P:<name>|<YYYY-MM-DD birth date>"; older ones without a birth date use the ID number.
 * Visitor types without a birth date (user, 16 ธ.ค. 2569) use "N:<name>".
 */
export function nameOnlyKey(fullName: string): string {
  const n = fullName.normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();
  return n ? `N:${n}` : '';
}
export function personKeyOf(fullName: string, birthDate: string): string {
  return `P:${fullName.normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase()}|${birthDate}`;
}

/** Thai month names for the birth-date picker. */
export const TH_MONTHS = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];

/** "2533-05-14"-style display: 14 พ.ค. 2533 */
export function fmtBirth(iso: string | null | undefined): string {
  if (!iso) return '-';
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return `${d} ${TH_MONTHS[m - 1]} ${y + 543}`;
}

export function ageOf(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number);
  const t = new Date();
  const [ty, tm, td] = [t.getFullYear(), t.getMonth() + 1, t.getDate()];
  return ty - y - (tm < m || (tm === m && td < d) ? 1 : 0);
}

/**
 * Name without the title, spaces and case — to tell whether the head of the party (ชื่อผู้ขออนุญาต) is in the visitor list
 * (user, 12 ธ.ค. 2569: the head takes the quiz like everyone else). Same in api/src/common/person-key.ts and web/lib/person-key.ts.
 */
const TITLE_RE = /^(นางสาว|น\.ส\.|นาง|นาย|ด\.ช\.|ด\.ญ\.|ดร\.|mrs\.?|mr\.?|ms\.?|miss|dr\.?)\s*/i;
export function nameKey(s: string): string {
  return s.normalize('NFC').trim().replace(TITLE_RE, '').replace(/\s+/g, '').toLowerCase();
}
