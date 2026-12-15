/** Visitor ID numbers: Thai national ID (13 digits, checksum) or a passport number for foreigners. */
export const normalizeIdCard = (raw: string) => raw.replace(/[\s-]/g, '').toUpperCase();

function thaiIdOk(v: string) {
  if (!/^\d{13}$/.test(v)) return false;
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(v[i]) * (13 - i);
  return (11 - (sum % 11)) % 10 === Number(v[12]);
}

export function validIdCard(raw: string) {
  const v = normalizeIdCard(raw);
  return /^[\dx]{13}$/.test(v) ? thaiIdOk(v) : /^[A-Z0-9]{6,20}$/.test(v);
}

/** 1-2345-67890-12-3 for a Thai ID; other numbers are shown as they are. */
export function fmtIdCard(v?: string | null) {
  if (!v) return '';
  return /^[\dx]{13}$/.test(v) ? `${v[0]}-${v.slice(1, 5)}-${v.slice(5, 10)}-${v.slice(10, 12)}-${v[12]}` : v;
}

/** The document shown at ป้อม 1 (a driving licence when the ID card was forgotten). */
export type CardDoc = 'thai_id' | 'driving_licence' | 'passport';
export const CARD_DOC: Record<CardDoc, string> = { thai_id: 'บัตรประชาชน', driving_licence: 'ใบขับขี่', passport: 'พาสปอร์ต' };
/** "บัตร" when the document is not known (typed by hand, older records) */
export const cardDocName = (d?: string | null) => CARD_DOC[d as CardDoc] ?? 'บัตร';
