import { Logger } from '@nestjs/common';
import Anthropic from '@anthropic-ai/sdk';
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { createWorker, OEM, PSM, type Worker } from 'tesseract.js';
import { isThaiNationalId } from './idcard';
import { readMrz } from './mrz';

/**
 * Reads a photo / scan of a Thai national ID card — or a passport photo page (foreigners, via its machine-readable zone) —
 * and pulls out the fields the request form needs.
 *
 * Two engines:
 *  - local (default): Tesseract OCR on this server, Thai + English language data from npm — nothing leaves the server.
 *  - claude: used only when `ANTHROPIC_API_KEY` is set in api/.env (IT's choice). Much better at Thai names, but the
 *    card image is sent to Anthropic's API. Falls back to local OCR on any error.
 * `IDCARD_OCR=local` forces the local engine even when a key is present.
 *
 * Every field is a suggestion: the form shows it for the employee to check before saving.
 */
export interface IdCardRead {
  idCardNo: string | null;
  fullName: string | null;
  /** YYYY-MM-DD (Christian era) */
  birthDate: string | null;
  /** YYYY-MM-DD card / passport expiry (null = not read, or a lifelong card) */
  expiryDate?: string | null;
  age: number | null;
  /** what was recognised: Thai ID card, passport, or nothing */
  docType: 'thai_id' | 'passport' | null;
  /** passports: issuing country code, e.g. GBR */
  nationality?: string | null;
  /** passports: the number failed its check digit (likely an O/0-type misread) — the form asks to check it */
  numberUncertain?: boolean;
  engine: 'local' | 'claude';
}

const log = new Logger('IdCardOcr');
const MODEL = 'claude-opus-5-5';

// ---------------------------------------------------------------- shared parsing

const TH_DIGITS = '๐๑๒๓๔๕๖๗๘๙';
const toArabic = (s: string) => s.replace(/[๐-๙]/g, (d) => String(TH_DIGITS.indexOf(d)));

const EN_MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const TH_MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
const TH_MONTHS_LOOSE = TH_MONTHS.map((m) => m.replace(/\./g, ''));

export function ageOn(birth: string, on = new Date()) {
  const [y, m, d] = birth.split('-').map(Number);
  let age = on.getFullYear() - y;
  if (on.getMonth() + 1 < m || (on.getMonth() + 1 === m && on.getDate() < d)) age--;
  return age >= 0 && age < 130 ? age : null;
}

function iso(y: number, m: number, d: number) {
  if (y > 2400) y -= 543; // Buddhist era
  if (y < 1900 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/**
 * 13 digits with a valid checksum, written as one group on a line ("1 1037 02345 67 9", "1-1037-...", or run together).
 * Digits glued from different places are NOT accepted: one window in ten passes the checksum by chance, so a loose
 * search "finds" an ID number in any page full of digits (a passport, for instance).
 */
function findIdNumber(text: string) {
  for (const line of text.split('\n')) {
    for (const m of line.matchAll(/(?<![0-9A-Za-z<])[0-9](?:[\s-]{0,2}[0-9]){12}(?![\s-]{0,2}[0-9A-Za-z<])/g)) {
      const cand = m[0].replace(/\D/g, '');
      if (isThaiNationalId(cand)) return cand;
    }
  }
  return null;
}

/** The text around a match on its own line (labels may be before or after the date). */
function sameLine(text: string, at: number, len: number) {
  const start = text.lastIndexOf('\n', at - 1) + 1;
  const nl = text.indexOf('\n', at + len);
  const end = nl < 0 ? text.length : nl;
  const before = text.slice(Math.max(start, at - 25), at);
  const after = text.slice(at + len, Math.min(end, at + len + 25));
  // The label that belongs to this date: the first one after it on the line, else the last one before it.
  const kind = (t: string, first: boolean) => {
    const hits = [...t.matchAll(/expir|หมดอายุ|issue|ออกบัตร/gi)];
    const h = first ? hits[0] : hits[hits.length - 1];
    return h ? (/expir|หมดอายุ/i.test(h[0]) ? 'expiry' : 'issue') : null;
  };
  return kind(after, true) ?? kind(before, false) ?? '';
}

/** Expiry: the date labelled "Date of Expiry" / "วันบัตรหมดอายุ", else the latest of 3+ dates on the card (birth < issue < expiry). */
function findExpiry(text: string) {
  const dates: { iso: string; label: string }[] = [];
  const en = /(\d{1,2})\s*([A-Za-z]{3})[a-z]*\.?\s*(\d{4})/g;
  for (const m of text.matchAll(en)) {
    const mon = EN_MONTHS.indexOf(m[2].toLowerCase()) + 1;
    const d = mon ? iso(Number(m[3]), mon, Number(m[1])) : null;
    if (d) dates.push({ iso: d, label: sameLine(text, m.index!, m[0].length) });
  }
  const th = /(\d{1,2})\s*([ก-ฮ]{1,3}\s*\.?\s*[ก-ฮ]{1,2}\s*\.?)\s*(\d{4})/g;
  for (const m of text.matchAll(th)) {
    const mon = TH_MONTHS_LOOSE.indexOf(m[2].replace(/[\s.]/g, '')) + 1;
    const d = mon ? iso(Number(m[3]), mon, Number(m[1])) : null;
    if (d) dates.push({ iso: d, label: sameLine(text, m.index!, m[0].length) });
  }
  // Thai cards print the label under/after the date ("13 พ.ค. 2574  วันบัตรหมดอายุ"); never take the issue date.
  const marked = dates.find((x) => x.label === 'expiry');
  if (marked) return marked.iso;
  const uniq = [...new Set(dates.map((x) => x.iso))].sort();
  return uniq.length >= 3 ? uniq[uniq.length - 1] : null;
}

/** Birth date: the date next to "Date of Birth" / "เกิดวันที่", else the earliest date on the card (issue/expiry are later). */
function findBirthDate(text: string) {
  const dates: { iso: string; birth: boolean }[] = [];
  const en = /(\d{1,2})\s*([A-Za-z]{3})[a-z]*\.?\s*(\d{4})/g;
  for (const m of text.matchAll(en)) {
    const mon = EN_MONTHS.indexOf(m[2].toLowerCase()) + 1;
    const d = mon ? iso(Number(m[3]), mon, Number(m[1])) : null;
    if (d) dates.push({ iso: d, birth: /birth/i.test(text.slice(Math.max(0, m.index! - 20), m.index)) });
  }
  const th = /(\d{1,2})\s*([ก-ฮ]{1,3}\s*\.?\s*[ก-ฮ]{1,2}\s*\.?)\s*(\d{4})/g;
  for (const m of text.matchAll(th)) {
    const key = m[2].replace(/[\s.]/g, '');
    const mon = TH_MONTHS_LOOSE.indexOf(key) + 1;
    const d = mon ? iso(Number(m[3]), mon, Number(m[1])) : null;
    if (d) dates.push({ iso: d, birth: /เกิด/.test(text.slice(Math.max(0, m.index! - 20), m.index)) });
  }
  const marked = dates.find((x) => x.birth);
  if (marked) return marked.iso;
  return dates.map((x) => x.iso).sort()[0] ?? null;
}

const PREFIXES = ['นางสาว', 'นาย', 'นาง', 'เด็กชาย', 'เด็กหญิง', 'ด.ช.', 'ด.ญ.', 'น.ส.'];

function findThaiName(text: string) {
  const lines = text.split('\n').map((l) => l.trim());
  // prefer the line labelled "ชื่อตัวและชื่อสกุล", then any line starting with a title
  const labelled = lines.find((l) => /ชื่อตัว|ชื่อสกุล/.test(l));
  const candidates = [labelled, ...lines].filter(Boolean) as string[];
  const re = new RegExp(`(${PREFIXES.map((p) => p.replace(/\./g, '\\.')).join('|')})\\s*([ก-๏]{2,})\\s+([ก-๏]{2,})`);
  for (const l of candidates) {
    const m = l.replace(/ชื่อตัวและชื่อสกุล|ชื่อตัว|ชื่อสกุล/g, ' ').match(re);
    if (m) return `${m[1]}${m[2]} ${m[3]}`;
  }
  return null;
}

function findEnglishName(text: string) {
  const first = text.match(/Name\s*[:.]?\s*(Mr|Mrs|Miss|Ms|Master)\.?\s*([A-Z][A-Za-z-]+)/);
  const last = text.match(/Last\s*name\s*[:.]?\s*([A-Z][A-Za-z-]+)/i);
  return first && last ? `${first[1]}. ${first[2]} ${last[1]}` : null;
}

// ---------------------------------------------------------------- local engine (Tesseract)

const DATA_DIR = path.resolve(process.env.TESSDATA_DIR ?? './.tessdata');
let workerP: Promise<Worker> | null = null;
let mrzWorkerP: Promise<Worker> | null = null;

function ensureLangData() {
  mkdirSync(DATA_DIR, { recursive: true });
  for (const lang of ['tha', 'eng']) {
    const dest = path.join(DATA_DIR, `${lang}.traineddata.gz`);
    if (!existsSync(dest)) {
      const src = path.join(path.dirname(require.resolve(`@tesseract.js-data/${lang}/package.json`)), '4.0.0_best_int', `${lang}.traineddata.gz`);
      copyFileSync(src, dest);
    }
  }
}

function worker() {
  workerP ??= (async () => {
    ensureLangData();
    return createWorker(['tha', 'eng'], OEM.LSTM_ONLY, { langPath: DATA_DIR, cachePath: DATA_DIR, gzip: true });
  })().catch((e) => {
    workerP = null;
    throw e;
  });
  return workerP;
}

/** English-only worker limited to the MRZ alphabet (A-Z, 0-9, <) — reads the passport strip far better. */
function mrzWorker() {
  mrzWorkerP ??= (async () => {
    ensureLangData();
    const w = await createWorker('eng', OEM.LSTM_ONLY, { langPath: DATA_DIR, cachePath: DATA_DIR, gzip: true });
    await w.setParameters({ tessedit_char_whitelist: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789<', tessedit_pageseg_mode: PSM.SINGLE_BLOCK });
    return w;
  })().catch((e) => {
    mrzWorkerP = null;
    throw e;
  });
  return mrzWorkerP;
}

/** Passport: the MRZ sits at the bottom of the photo page — read the bottom part first, then the whole page, then sideways. */
async function readPassport(img: Buffer, pageText: string): Promise<IdCardRead | null> {
  const w = await mrzWorker();
  const meta = await sharp(img).metadata();
  const H = meta.height ?? 0;
  const W = meta.width ?? 0;
  const tries: Buffer[] = [];
  if (H > 100) tries.push(await sharp(img).extract({ left: 0, top: Math.round(H * 0.6), width: W, height: H - Math.round(H * 0.6) }).toBuffer());
  tries.push(img);
  for (const angle of [180, 90, 270]) tries.push(await sharp(img).rotate(angle).toBuffer());
  for (const t of tries) {
    let m = readMrz((await w.recognize(t)).data.text, pageText);
    if (m && (!m.nameMatched || !m.numberChecked) && t !== img) {
      // read only the bottom strip: read the whole page too, so the printed name / number can confirm the MRZ
      const whole = (await w.recognize(img)).data.text;
      m = readMrz((await w.recognize(t)).data.text, `${pageText}
${whole}`) ?? m;
    }
    if (m) {
      return {
        idCardNo: m.passportNo,
        fullName: m.fullName,
        birthDate: m.birthDate,
        expiryDate: m.expiryDate,
        age: m.birthDate ? ageOn(m.birthDate) : null,
        docType: 'passport',
        nationality: m.nationality,
        numberUncertain: !m.numberChecked,
        engine: 'local',
      };
    }
  }
  return null;
}

/** Large, grey, contrast-stretched image — what Tesseract reads best. */
async function prepare(buf: Buffer) {
  return sharp(buf).rotate().resize({ width: 2000, withoutEnlargement: false }).grayscale().normalize().sharpen().png().toBuffer();
}

function extract(text: string) {
  return { idCardNo: findIdNumber(text), thai: findThaiName(text), english: findEnglishName(text), birthDate: findBirthDate(text), expiryDate: findExpiry(text) };
}

async function readLocal(buf: Buffer): Promise<IdCardRead> {
  const w = await worker();
  const img = await prepare(buf);
  // One page-layout mode does not fit every photo (a tilted card can lose a whole line), so read with up to
  // three settings — and sideways if nothing is found — and fill each field from the first read that has it.
  const reads: ReturnType<typeof extract>[] = [];
  const done = () => {
    const f = merged();
    return !!(f.idCardNo && f.thai && f.birthDate);
  };
  const merged = () => ({
    idCardNo: reads.find((r) => r.idCardNo)?.idCardNo ?? null,
    thai: reads.find((r) => r.thai)?.thai ?? null,
    english: reads.find((r) => r.english)?.english ?? null,
    birthDate: reads.find((r) => r.birthDate)?.birthDate ?? null,
    expiryDate: reads.find((r) => r.expiryDate)?.expiryDate ?? null,
  });
  let pageText = '';
  const run = async (image: Buffer, psm: PSM) => {
    await w.setParameters({ tessedit_pageseg_mode: psm });
    const text = toArabic((await w.recognize(image)).data.text);
    pageText ||= text;
    reads.push(extract(text));
  };
  await run(img, PSM.SINGLE_BLOCK);
  // No Thai ID number on the first read: maybe it is a passport (foreign visitor).
  if (!merged().idCardNo) {
    const pass = await readPassport(img, pageText);
    if (pass) return pass;
  }
  for (const psm of [PSM.AUTO, PSM.SPARSE_TEXT]) {
    if (done()) break;
    await run(img, psm);
  }
  if (!merged().idCardNo) {
    for (const angle of [90, 270, 180]) {
      await run(await sharp(img).rotate(angle).toBuffer(), PSM.AUTO);
      if (merged().idCardNo) break;
    }
  }
  const f = merged();
  return {
    idCardNo: f.idCardNo,
    fullName: f.thai ?? f.english,
    birthDate: f.birthDate,
    expiryDate: f.expiryDate,
    age: f.birthDate ? ageOn(f.birthDate) : null,
    docType: f.idCardNo ? 'thai_id' : null,
    engine: 'local',
  };
}

// ---------------------------------------------------------------- Claude engine (optional)

const SCHEMA = {
  type: 'object',
  properties: {
    document: { type: 'string', enum: ['thai_id', 'passport', 'other'] },
    id_number: { type: ['string', 'null'], description: 'Thai ID: 13 digits. Passport: the passport number. No spaces or dashes.' },
    full_name: { type: ['string', 'null'], description: 'Thai ID: Thai title + given name + surname, e.g. นายสมชาย ใจดี. Passport: given names then surname in Latin letters, e.g. John Smith' },
    nationality: { type: ['string', 'null'], description: 'Passport only: 3-letter issuing country code, e.g. GBR' },
    birth_date: { type: ['string', 'null'], description: 'YYYY-MM-DD in the Christian era (convert from the Buddhist year by subtracting 543)' },
    expiry_date: { type: ['string', 'null'], description: 'Card / passport expiry, YYYY-MM-DD in the Christian era; null if lifelong (ตลอดชีพ) or unreadable' },
  },
  required: ['document', 'id_number', 'full_name', 'nationality', 'birth_date', 'expiry_date'],
  additionalProperties: false,
} as const;

async function readClaude(buf: Buffer): Promise<IdCardRead> {
  const client = new Anthropic();
  const jpeg = await sharp(buf).rotate().resize({ width: 1600, withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer();
  const res = await client.beta.messages.create({
    model: MODEL,
    max_tokens: 2000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
    messages: [
      {
        role: 'user',
        content: [
          { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: jpeg.toString('base64') } },
          {
            type: 'text',
            text:
              'This is a photo or photocopy of a Thai national ID card or a passport photo page, uploaded by a company employee registering a visitor. ' +
              'Read the ID or passport number, the full name, the date of birth and the expiry date (for a passport, the machine-readable lines at the bottom are the most reliable). ' +
              'Use null for anything you cannot read clearly — never guess.',
          },
        ],
      },
    ],
  } as never);
  const msg = res as unknown as Anthropic.Beta.BetaMessage;
  if (msg.stop_reason === 'refusal') throw new Error('refusal');
  const textBlock = msg.content.find((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text');
  if (!textBlock) throw new Error('no text');
  const out = JSON.parse(textBlock.text) as { document: 'thai_id' | 'passport' | 'other'; id_number: string | null; full_name: string | null; nationality: string | null; birth_date: string | null; expiry_date?: string | null };
  const raw = out.id_number?.toUpperCase().replace(/[^A-Z0-9]/g, '') ?? '';
  const idCardNo = out.document === 'passport' ? (/^[A-Z0-9]{5,20}$/.test(raw) ? raw : null) : isThaiNationalId(raw) ? raw : null;
  const birthDate = out.birth_date && /^\d{4}-\d{2}-\d{2}$/.test(out.birth_date) ? out.birth_date : null;
  return {
    idCardNo,
    fullName: out.full_name?.trim() || null,
    birthDate,
    expiryDate: out.expiry_date && /^\d{4}-\d{2}-\d{2}$/.test(out.expiry_date) ? out.expiry_date : null,
    age: birthDate ? ageOn(birthDate) : null,
    docType: out.document === 'other' ? null : out.document,
    nationality: out.document === 'passport' ? out.nationality : null,
    engine: 'claude',
  };
}

export const ocrEngine = () => (process.env.ANTHROPIC_API_KEY && process.env.IDCARD_OCR !== 'local' ? 'claude' : 'local');

/** One Tesseract worker, one card at a time (its settings are changed per read). */
let queue: Promise<unknown> = Promise.resolve();
function readLocalQueued(buf: Buffer) {
  const p = queue.then(() => readLocal(buf));
  queue = p.catch(() => undefined);
  return p;
}

export async function readIdCard(buf: Buffer): Promise<IdCardRead> {
  if (ocrEngine() === 'claude') {
    try {
      return await readClaude(buf);
    } catch (e) {
      log.warn(`Claude could not read the card, using local OCR: ${(e as Error).message}`);
    }
  }
  return readLocalQueued(buf);
}
