/** ID numbers of visitors: Thai national ID (13 digits, checksum verified) or a passport number for foreigners. */
export const normalizeIdCard = (raw: string) => raw.replace(/[\s-]/g, '').toUpperCase();

export function isThaiNationalId(v: string) {
  if (!/^\d{13}$/.test(v)) return false;
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(v[i]) * (13 - i);
  return (11 - (sum % 11)) % 10 === Number(v[12]);
}

export function validIdCard(raw: string) {
  const v = normalizeIdCard(raw);
  return /^\d{13}$/.test(v) ? isThaiNationalId(v) : /^[A-Z0-9]{6,20}$/.test(v);
}

/** For viewers who do not need the full number: keep only the first and last characters. */
export function maskIdCard(v: string | null) {
  if (!v) return v;
  return v.length <= 2 ? v : `${v[0]}${'x'.repeat(v.length - 2)}${v[v.length - 1]}`;
}
