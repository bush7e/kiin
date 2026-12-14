import fontkit from '@pdf-lib/fontkit';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PDFDocument, PDFFont, PDFPage, rgb } from 'pdf-lib';

/**
 * FM-51110-60 as a real PDF: the customer's own form is the background and the request's data is written onto it,
 * so the result matches the official form exactly. Coordinates are PDF points read from the template
 * (origin bottom-left, A4 595.2 x 841.68).
 */
const ASSETS = join(__dirname, '..', '..', 'assets');
const ROWS_PER_PAGE = 12;
const INK = rgb(0.05, 0.1, 0.35);

interface Actor { fullName: string }
interface Action { step: string; action: string; createdAt: Date | string; actor?: Actor | null }
export interface FormData {
  requestNo: string;
  applicantName: string;
  applicantOrg: string;
  applicantAddress: string | null;
  applicantPhone: string | null;
  visitDateFrom: Date;
  visitDateTo: Date;
  timeFrom: string;
  timeTo: string;
  purpose: string;
  photoRequested: boolean;
  photoReason: string | null;
  visitorTypeOther: string | null;
  visitorType: { name: string; requiresOtherText?: boolean };
  areaOther: string | null;
  factoryAccess: boolean | null;
  requester: { fullName: string; phone: string | null };
  department: { name: string } | null;
  approvalDepartment: { name: string } | null;
  areas: { area: { name: string } }[];
  visitors: { fullName: string; position: string | null; vehiclePlate: string | null }[];
  attachments: { docSubject: string | null; docNo: string | null; docDate: Date | string | null; fileName: string }[];
  actions: Action[];
}

const bkkParts = (d: Date | string, tz: string) => {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: tz, day: '2-digit', month: '2-digit', year: 'numeric' }).formatToParts(new Date(d));
  const get = (t: string) => parts.find((p) => p.type === t)!.value;
  return `${get('day')}/${get('month')}/${Number(get('year')) + 543}`;
};
/** Calendar dates (visit days) are stored as UTC midnight; moments in time are shown in Thai time. */
const calDate = (d: Date | string) => bkkParts(d, 'UTC');
const momentDate = (d: Date | string) => bkkParts(d, 'Asia/Bangkok');

function visitorTypeIndex(r: FormData) {
  const n = r.visitorType.name;
  if (r.visitorType.requiresOtherText) return 4;
  if (n.includes('ภาครัฐ')) return 0;
  if (n.includes('สื่อมวลชน')) return 1;
  if (n.includes('เยี่ยมชม')) return 2;
  if (n.includes('ตรวจประเมิน')) return 3;
  return 4;
}

export async function buildFormPdf(r: FormData): Promise<Buffer> {
  const out = await PDFDocument.create();
  out.registerFontkit(fontkit);
  const regular = await out.embedFont(readFileSync(join(ASSETS, 'fonts', 'THSarabunNew.ttf')), { subset: true });
  const bold = await out.embedFont(readFileSync(join(ASSETS, 'fonts', 'THSarabunNew-Bold.ttf')), { subset: true });
  const italic = await out.embedFont(readFileSync(join(ASSETS, 'fonts', 'THSarabunNew-Italic.ttf')), { subset: true });
  const template = await PDFDocument.load(readFileSync(join(ASSETS, 'FM-51110-60.pdf')));

  const pages = Math.max(1, Math.ceil(r.visitors.length / ROWS_PER_PAGE));
  for (let p = 0; p < pages; p++) {
    const [tpl] = await out.copyPages(template, [0]);
    const page = out.addPage(tpl);
    fill(page, r, p, pages, { regular, bold, italic });
  }
  return Buffer.from(await out.save());
}

interface Fonts { regular: PDFFont; bold: PDFFont; italic: PDFFont }

function fill(page: PDFPage, r: FormData, pageNo: number, pages: number, f: Fonts) {
  /** Writes text on a baseline, shrinking (never below `min`) and finally truncating so it stays inside `w`. */
  const put = (text: string | null | undefined, x: number, y: number, w: number, o: { size?: number; font?: PDFFont; align?: 'left' | 'center' | 'right'; min?: number } = {}) => {
    let s = (text ?? '').replace(/\s+/g, ' ').trim();
    if (!s) return;
    const font = o.font ?? f.regular;
    let size = o.size ?? 13;
    const min = o.min ?? 9;
    while (size > min && font.widthOfTextAtSize(s, size) > w) size -= 0.5;
    while (s.length > 1 && font.widthOfTextAtSize(s, size) > w) s = s.slice(0, -1);
    if (s !== (text ?? '').replace(/\s+/g, ' ').trim()) s = s.slice(0, -1) + '…';
    const tw = font.widthOfTextAtSize(s, size);
    const px = o.align === 'center' ? x + (w - tw) / 2 : o.align === 'right' ? x + w - tw : x;
    page.drawText(s, { x: px, y, size, font, color: INK });
  };
  /** A hand-drawn tick inside one of the template's ❑ boxes (box origin = the glyph's x / baseline). */
  const tick = (bx: number, by: number) => {
    const t = { thickness: 1.4, color: INK };
    page.drawLine({ start: { x: bx + 1.8, y: by + 4.2 }, end: { x: bx + 4.3, y: by + 1.6 }, ...t });
    page.drawLine({ start: { x: bx + 4.3, y: by + 1.6 }, end: { x: bx + 9.4, y: by + 9 }, ...t });
  };

  // ----- top margin: request number, host, areas, zone (the paper form has no lines for these) -----
  const areas = [...r.areas.map((a) => a.area.name), ...(r.areaOther ? [`อื่นๆ: ${r.areaOther}`] : [])].join(', ') || '-';
  const zone = r.factoryAccess === false ? 'เฉพาะโซนออฟฟิศ' : 'โซนออฟฟิศ + โซนโรงงาน';
  put(`เลขที่คำขอ ${r.requestNo}${pages > 1 ? `   (แผ่นที่ ${pageNo + 1}/${pages})` : ''}`, 66, 826, 200, { size: 12, font: f.bold });
  put(
    `พนักงานผู้พาเข้า: ${r.requester.fullName}${r.department ? ` · ${r.department.name}` : ''}${r.requester.phone ? ` · โทร ${r.requester.phone}` : ''}`,
    268, 826, 290, { size: 11, align: 'right', min: 8 },
  );
  put(`พื้นที่ที่เข้า: ${areas}  ·  โซน: ${zone}  ·  ขออนุมัติจากฝ่าย: ${r.approvalDepartment?.name ?? '-'}`, 66, 814.5, 492, { size: 11, min: 7.5 });

  // ----- ส่วนที่ 1 -----
  const sameDay = calDate(r.visitDateFrom) === calDate(r.visitDateTo);
  put(sameDay ? calDate(r.visitDateFrom) : `${calDate(r.visitDateFrom)} ถึง ${calDate(r.visitDateTo)}`, 166, 727.6, 143);
  put(`${r.timeFrom} - ${r.timeTo} น.`, 331, 727.6, 190);
  put(r.applicantName, 149, 708.6, 160);
  put(r.applicantOrg, 356, 708.6, 166);
  put(r.applicantAddress, 116, 689.7, 193);
  put(r.applicantPhone, 350, 689.7, 172);
  put(String(r.visitors.length), 166, 670.7, 50, { align: 'center' });

  // table: 12 rows, first row top = 642.8, pitch 18.95
  const slice = r.visitors.slice(pageNo * ROWS_PER_PAGE, (pageNo + 1) * ROWS_PER_PAGE);
  slice.forEach((v, i) => {
    const y = 642.8 - 18.95 * (i + 1) + 5.6;
    put(String(pageNo * ROWS_PER_PAGE + i + 1), 97, y, 31, { align: 'center' });
    put(v.fullName, 132, y, 177);
    put(v.position, 315, y, 109);
    put(v.vehiclePlate, 430, y, 125);
  });

  // attachments
  const att = r.attachments[0];
  if (att) {
    tick(162.4, 383.8);
    put(att.docSubject || att.fileName, 209, 385.3, 111);
    put(att.docNo, 361, 385.3, 65);
    if (att.docDate) put(calDate(att.docDate), 450, 385.3, 70);
    if (r.attachments.length > 1) put(`(รวม ${r.attachments.length} ไฟล์)`, 524, 385.3, 40, { size: 9, min: 7 });
  } else {
    tick(162.4, 403.4);
  }

  // ----- ส่วนที่ 2 -----
  const purposeWords = r.purpose.replace(/\s+/g, ' ').trim();
  const size = 13;
  const fit = (text: string, w: number) => {
    let n = text.length;
    while (n > 0 && f.regular.widthOfTextAtSize(text.slice(0, n), size) > w) n--;
    return n;
  };
  const first = fit(purposeWords, 463);
  put(purposeWords.slice(0, first), 129, 348, 465, { size });
  if (first < purposeWords.length) put(purposeWords.slice(first), 69, 329, 517, { size, min: 9 });
  tick(r.photoRequested ? 239.8 : 182.5, 309.7);
  if (r.photoRequested) put(r.photoReason, 314, 311.2, 210);

  // ----- ส่วนที่ 3 -----
  const typeBaselines = [271.8, 252.9, 233.9, 214.9, 195];
  const ti = visitorTypeIndex(r);
  tick(98.3, typeBaselines[ti]);
  if (ti === 4) put(r.visitorTypeOther || (r.visitorType.requiresOtherText ? null : r.visitorType.name), 157, 196.5, 350);

  // ----- ส่วนที่ 4 (signatures from the recorded workflow) -----
  const last = (step: string, actions: string[]) => [...r.actions].reverse().find((a) => a.step === step && actions.includes(a.action));
  const sign = [
    { a: last('REQUESTER', ['SUBMIT', 'RESUBMIT']), dots: 102.7, name: 103.3, date: 126.4, role: null as string | null },
    { a: last('SAFETY', ['PASS']), dots: 210.3, name: 210.9, date: 233.9, role: null },
    { a: last('APPROVER', ['APPROVE']), dots: 322.8, name: 323.4, date: 346.4, role: 'หัวหน้าฝ่าย' },
    { a: last('HR', ['APPROVE']), dots: 445.8, name: 446.5, date: 469.5, role: 'ผู้จัดการฝ่าย' },
  ];
  for (const s of sign) {
    if (!s.a) continue;
    put('ลงนามในระบบ', s.dots, 122.5, 93.5, { font: f.italic, size: 12, align: 'center' });
    put(s.a.actor?.fullName, s.name + 1, 87.4, 90.4, { size: 12, align: 'center', min: 8 });
    put(momentDate(s.a.createdAt), s.date, 49.5, 61.6, { size: 12, align: 'center' });
    if (s.role) put(s.role, s.dots, 67.5, 93.5, { size: 12, align: 'center' });
  }
}
