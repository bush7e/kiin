/**
 * Passport machine-readable zone (ICAO 9303, TD3: two lines of 44 characters at the bottom of the photo page), e.g.
 *   P<GBRSMITH<<JOHN<PETER<<<<<<<<<<<<<<<<<<<<<<
 *   AB12345675GBR8503121M3001014<<<<<<<<<<<<<<02
 * Every passport in the world has it, and its check digits let us tell a good read from an OCR mistake.
 */
export interface MrzRead {
  passportNo: string;
  /** "John Peter Smith" */
  fullName: string | null;
  /** YYYY-MM-DD */
  birthDate: string | null;
  /** YYYY-MM-DD */
  expiryDate: string | null;
  /** issuing country, e.g. GBR */
  nationality: string | null;
  /** true when the passport-number check digit matched (otherwise the number may hold an OCR mistake) */
  numberChecked: boolean;
  /** the name words were confirmed against the printed (visual) part of the page */
  nameMatched: boolean;
}

const val = (c: string) => (c === '<' ? 0 : /\d/.test(c) ? Number(c) : c.charCodeAt(0) - 55);
export function checkDigit(s: string) {
  const w = [7, 3, 1];
  let sum = 0;
  for (let i = 0; i < s.length; i++) sum += val(s[i]) * w[i % 3];
  return sum % 10;
}

/** OCR often confuses letters and digits; in fields that can only be digits, map the look-alikes back. */
const DIGIT_FIX: Record<string, string> = { O: '0', Q: '0', D: '0', U: '0', I: '1', L: '1', Z: '2', S: '5', G: '6', B: '8', T: '7' };
const digits = (s: string) => s.replace(/[A-Z]/g, (c) => DIGIT_FIX[c] ?? c);

const okCheck = (field: string, check: string) => /\d/.test(check) && checkDigit(field) === Number(check);

/** YYMMDD → YYYY-MM-DD: a birth year after this year's two digits belongs to the 1900s. */
function birth(yymmdd: string) {
  if (!/^\d{6}$/.test(yymmdd)) return null;
  const yy = Number(yymmdd.slice(0, 2));
  const m = Number(yymmdd.slice(2, 4));
  const d = Number(yymmdd.slice(4, 6));
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const nowYy = new Date().getFullYear() % 100;
  const y = (yy > nowYy ? 1900 : 2000) + yy;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

const title = (s: string) => s.toLowerCase().replace(/(^|[\s'-])([a-z])/g, (_, p, c) => p + c.toUpperCase());

/** Cleaned candidate lines: only A-Z, 0-9 and '<', spaces dropped; OCR reads '<' as « or as spaced brackets sometimes. */
function lines(text: string) {
  return text
    .toUpperCase()
    .replace(/[«‹]/g, '<')
    .split('\n')
    .map((l) => l.replace(/\s+/g, '').replace(/[^A-Z0-9<]/g, ''))
    .filter((l) => l.length >= 30);
}

/** Characters OCR mixes up with each other (letters vs digits) — a passport number may hold either. */
const LOOKALIKE = ['0OQDU', '1IL', '2Z', '5S', '6G', '8B3', '7T', '4A'];
const cls = (c: string) => LOOKALIKE.find((g) => g.includes(c)) ?? c;

/** The page text without the MRZ lines (otherwise the strip would "confirm" its own misreads). */
function visualText(pageText?: string) {
  return (pageText ?? '')
    .toUpperCase()
    .split('\n')
    .filter((l) => !l.includes('<') && !/^[A-Z0-9]{25,}$/.test(l.replace(/\s+/g, '')))
    .join('\n');
}

/**
 * Fix the passport number with its check digit: first a number printed on the page that looks the same and passes
 * the check; else the fewest look-alike swaps that pass (only if exactly one such fix exists).
 */
function fixNumber(num: string, check: string, pageText?: string) {
  if (okCheck(num, check)) return { n: num, ok: true };
  // a number printed on the page that passes the check and differs from the MRZ read in at most 3 places
  for (const t of visualText(pageText).match(/[A-Z0-9]{5,9}/g) ?? []) {
    const tt = t.padEnd(num.length, '<');
    const diff = [...tt].filter((c, i) => c !== num[i]).length;
    if (tt.length === num.length && diff <= 3 && okCheck(tt, check)) return { n: tt, ok: true };
  }
  const pos = [...num].map((c, i) => (cls(c).length > 1 ? i : -1)).filter((i) => i >= 0).slice(0, 8);
  for (let changes = 1; changes <= 2; changes++) {
    const hits: string[] = [];
    const walk = (k: number, left: number, cur: string[]) => {
      if (left === 0) {
        const t = cur.join('');
        if (okCheck(t, check)) hits.push(t);
        return;
      }
      for (let j = k; j < pos.length; j++) {
        const i = pos[j];
        for (const a of cls(num[i])) if (a !== num[i]) {
          const next = [...cur];
          next[i] = a;
          walk(j + 1, left - 1, next);
        }
      }
    };
    walk(0, changes, [...num]);
    if (hits.length === 1) return { n: hits[0], ok: true };
    if (hits.length > 1) break; // ambiguous: keep what was read
  }
  return { n: num, ok: false };
}

/** Second line: number(9) check nationality(3) birth(6) check sex expiry(6) check ... */
function parseLine2(raw: string, pageText?: string) {
  // the line may have a little junk in front; slide until both the birth-date and expiry check digits match
  for (let off = 0; off <= 3 && off + 28 <= raw.length; off++) {
    const l = raw.slice(off);
    const num = l.slice(0, 9);
    const numCheck = digits(l[9]);
    const nat = l.slice(10, 13).replace(/[0-9]/g, (c) => ({ '0': 'O', '1': 'I', '5': 'S', '8': 'B' })[c] ?? c);
    const dob = digits(l.slice(13, 19));
    const dobCheck = digits(l[19]);
    const sex = l[20];
    const exp = digits(l.slice(21, 27));
    const expCheck = digits(l[27]);
    if (!/^[A-Z<]{3}$/.test(nat) || !/^[MFX<]$/.test(sex) || !okCheck(dob, dobCheck) || !okCheck(exp, expCheck)) continue;
    const fixed = fixNumber(num, numCheck, pageText);
    return { passportNo: fixed.n.replace(/</g, ''), nationality: nat.replace(/</g, '') || null, birthDate: birth(dob), expiryDate: /^\d{6}$/.test(exp) ? `20${exp.slice(0, 2)}-${exp.slice(2, 4)}-${exp.slice(4, 6)}` : null, numberChecked: fixed.ok };
  }
  return null;
}

/** Printed labels on passport pages — never part of a name. */
const LABELS = new Set(['PASSPORT', 'PASSEPORT', 'PASAPORTE', 'SURNAME', 'SURNAMES', 'NOM', 'GIVEN', 'NAMES', 'NAME', 'PRENOMS', 'DATE', 'OF', 'BIRTH',
  'NO', 'NUMBER', 'SEX', 'NATIONALITY', 'PLACE', 'ISSUE', 'EXPIRY', 'AUTHORITY', 'TYPE', 'CODE', 'COUNTRY', 'SPECIMEN', 'JAN', 'FEB', 'MAR', 'APR',
  'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC', 'REPUBLIC', 'KINGDOM']);

/**
 * First line: P<ISSUER SURNAME<<GIVEN<NAMES<<< — but OCR often reads the '<' filler as K, L or C. So the name words are
 * the words printed in the visual part of the page that also occur, in order, inside the MRZ name; without page text
 * we fall back to splitting on '<' and dropping filler-only pieces.
 */
function parseName(l1: string, pageText?: string): { name: string; matched: boolean } | null {
  const body = l1.slice(5);
  if (body.length < 4) return null;
  let matched = false;
  const words: string[] = [];
  if (pageText) {
    const seen = new Set<string>();
    const found: { at: number; w: string }[] = [];
    for (const w of visualText(pageText).match(/[A-Z]{2,}/g) ?? []) {
      if (LABELS.has(w) || seen.has(w) || /^[KLC]+$/.test(w) || /(.)\1{3,}/.test(w)) continue;
      seen.add(w);
      const at = body.indexOf(w);
      if (at >= 0) found.push({ at, w });
    }
    // longest first, keep non-overlapping, then in MRZ order (surname first)
    found.sort((a, b) => b.w.length - a.w.length);
    const taken: { at: number; w: string }[] = [];
    for (const f of found) if (!taken.some((t) => f.at < t.at + t.w.length && t.at < f.at + f.w.length)) taken.push(f);
    taken.sort((a, b) => a.at - b.at).forEach((t) => words.push(t.w));
    matched = words.length > 0;
  }
  if (!words.length) {
    const cut = body.replace(/[<KLC]{4,}.*$/, ''); // the name ends where the filler starts
    words.push(...cut.split(/<+/).map((w) => w.replace(/[0-9]/g, '')).filter((w) => w.length >= 2));
  }
  if (!words.length) return null;
  const [surname, ...given] = words;
  return { name: title([...given, surname].join(' ')), matched };
}

export function readMrz(text: string, pageText?: string): MrzRead | null {
  const ls = lines(text);
  for (let i = 0; i < ls.length; i++) {
    const l2 = parseLine2(ls[i], pageText);
    if (!l2 || !/^[A-Z0-9]{5,9}$/.test(l2.passportNo)) continue;
    // the name line is the one just above (its leading "P<" is sometimes misread)
    const above = i > 0 ? ls[i - 1] : null;
    const n = above ? parseName(above, pageText) : null;
    return { ...l2, fullName: n?.name ?? null, nameMatched: !!n?.matched };
  }
  return null;
}
